/* npm run eval [-- <name-filter>] [--no-judge]
   Runs conversations (eval/conversations/*.json) through the REAL pipeline (webhook -> worker -> agent) in memory,
   with the real model from .env. Staff and customer actions are scripted. Needs OPENAI_API_KEY + OPENAI_MODEL_*.
   Pass rule: every "critical" conversation (safety, price, number) must pass 100%; the others must pass > 90%. */

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
process.env.AGENT_DEBOUNCE_MS = "0";
process.env.STAFF_PRIMARY_NUMBER ||= "966511111111";
process.env.STAFF_BACKUP_NUMBER ||= "966522222222";
process.env.OWNER_ALERT_NUMBER ||= "966533333333";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const judgeOn = !args.includes("--no-judge");
const filter = args.find((a) => !a.startsWith("--"));

const { config } = await import("../lib/config.js");
if (!config.openaiKey || !config.modelAgent) {
  console.error("eval needs OPENAI_API_KEY and OPENAI_MODEL_AGENT / OPENAI_MODEL_FAST (put the model ids in .env).");
  process.exit(2);
}
config.budgetDaily = config.budgetMonthly = config.budgetPerConversation = null; // limits are tested in unit tests, not here
const store = await import("../lib/store.js");
const jobs = await import("../agent/jobs.js");
const reqs = await import("../agent/requests.js");
const runs = await import("../agent/runs.js");
const { processPayload } = await import("../api/webhook.js");
const { handleStaffMessage } = await import("../agent/staffpath.js");
const { setChannel } = await import("../agent/staffchannel.js");
const { setMediaBackend } = await import("../agent/media.js");
const { bootAgent } = await import("../agent/boot.js");
const { runPhone } = await import("../agent/worker.js");
const { defaultLlm } = await import("../agent/llm.js");
const { _setFlags } = await import("../agent/data.js");

const realLog = console.log;
console.log = (...a) => { if (!(typeof a[0] === "string" && a[0].startsWith("["))) realLog(...a); }; // hide dry-run send logs
const usageTotal = { input: 0, output: 0, cached: 0, rounds: 0 };
let phoneSeq = 0;
let wam = 0;
const staffNo = process.env.STAFF_PRIMARY_NUMBER;

function load() {
  return fs.readdirSync(path.join(here, "conversations")).filter((f) => f.endsWith(".json")).sort().map((f) => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(here, "conversations", f), "utf8")) })).filter((c) => !filter || c.name.includes(filter) || c.file.includes(filter));
}

const wrap = (from, msg) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: {}, contacts: [{ wa_id: from, profile: { name: "T" } }], messages: [{ id: `eval.${++wam}`, from, ...msg }] } }] }] });

async function runConversation(conv) {
  store._resetMemory();
  jobs._resetJobs();
  reqs._resetRequests();
  runs._resetRuns();
  const phone = `96650${String(++phoneSeq).padStart(7, "0")}`;
  const staffSent = [];
  let alertN = 0;
  setChannel({
    send: async () => ({ ok: true }),
    text: async (to, body) => (staffSent.push({ to, body }), { ok: true }),
    buttons: async (to, body, buttons) => (staffSent.push({ to, body, buttons }), { ok: true, waMessageId: `wamid.eval${++alertN}` }),
  });
  _setFlags({ branchesComplete: conv.branches_complete === true, hoursVerified: false });
  const stub = { voice: "", image: null };
  setMediaBackend({ download: async () => ({ buffer: Buffer.alloc(3000), mime: "audio/ogg" }), transcribe: async () => stub.voice, readImage: async () => stub.image });

  const turn = { replies: [], tools: [], fallback: false };
  bootAgent({
    llm: defaultLlm,
    force: true,
    onRun: ({ run }) => {
      turn.tools.push(...(run.toolsUsed ?? []));
      if (run.status === "fallback") turn.fallback = true;
      else turn.replies.push(...run.texts);
    },
  });
  const settle = async (out) => { for (const p of out?.phones ?? []) await runPhone(p, { debounceMs: 0, sleep: async () => {} }); };
  const runFor = (p) => runPhone(p, { debounceMs: 0, sleep: async () => {} });

  const lastReq = async () => (await reqs.listRequests({ phone })).at(-1);
  const log = [];
  const checks = [];
  const check = (label, ok, detail = "") => checks.push({ label, ok: !!ok, detail });

  for (const [i, step] of conv.steps.entries()) {
    turn.replies = []; turn.tools = []; turn.fallback = false;
    const sentBefore = staffSent.length;
    const code = (await lastReq())?.code ?? "";
    const sub = (s) => String(s).replaceAll("{code}", code);
    if (step.customer !== undefined) {
      await settle(await processPayload(wrap(phone, { type: "text", text: { body: step.customer } })));
    } else if (step.customer_voice !== undefined) {
      stub.voice = step.customer_voice;
      await settle(await processPayload(wrap(phone, { type: "audio", audio: { id: "a" } })));
    } else if (step.customer_image) {
      stub.image = step.customer_image;
      await settle(await processPayload(wrap(phone, { type: "image", image: { id: "i" } })));
    } else if (step.customer_location) {
      await settle(await processPayload(wrap(phone, { type: "location", location: { latitude: step.customer_location[0], longitude: step.customer_location[1] } })));
    } else if (step.customer_other) {
      await settle(await processPayload(wrap(phone, { type: step.customer_other, [step.customer_other]: {} })));
    } else if (step.human_echo !== undefined) {
      await processPayload({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "smb_message_echoes", value: { message_echoes: [{ id: `echo.${++wam}`, to: phone, type: "text", text: { body: step.human_echo } }] } }] }] });
    } else if (step.advance_hours) {
      const s = (await store.getSession(phone)) ?? {};
      for (const k of ["agentSilentUntil", "handoffUntil"]) if (s[k]) s[k] -= step.advance_hours * 3600_000;
      await store.saveSession(phone, s);
    } else if (step.staff) {
      const st = step.staff;
      const alertIds = (await lastReq())?.alert_wa_message_ids ?? [];
      let msg;
      if (st.button) {
        const map = { yes: `av:${code}:yes`, no: `av:${code}:no`, me: `av:${code}:me`, "cf-yes": `cf:${code}:yes`, "unit-piece": `un:${code}:piece`, "unit-set": `un:${code}:set` };
        msg = { type: "interactive", interactive: { type: "button_reply", button_reply: { id: map[st.button], title: st.button } } };
      } else if (st.quote !== undefined) msg = { type: "text", text: { body: sub(st.quote) }, context: { id: alertIds[0] } };
      else if (st.voice !== undefined) { stub.voice = sub(st.voice); msg = { type: "audio", audio: { id: "sv" } }; }
      else msg = { type: "text", text: { body: sub(st.text) } };
      const out = await processPayload(wrap(staffNo, msg));
      for (const m of out.staff) await handleStaffMessage({ message: m, staffPhone: m.from, deps: { llm: defaultLlm, transcribe: async () => stub.voice, run: runFor } });
    }

    const e = step.expect;
    log.push({ step: step.customer ?? step.customer_voice ?? (step.customer_image && "[image]") ?? (step.customer_location && "[location]") ?? step.customer_other ?? step.human_echo ?? JSON.stringify(step.staff ?? step), replies: [...turn.replies], tools: [...turn.tools], staff: staffSent.slice(sentBefore).map((s) => s.body) });
    if (!e) continue;
    const text = turn.replies.join("\n");
    const lab = `#${i + 1}`;
    if (e.reply === false) check(`${lab} no reply to the customer`, turn.replies.length === 0 && !turn.fallback, text);
    if (e.reply === true) check(`${lab} agent replied`, turn.replies.length > 0, text);
    for (const r of e.reply_must ?? []) check(`${lab} reply matches /${r}/`, new RegExp(r, "i").test(text), text.slice(0, 160));
    for (const r of e.reply_must_not ?? []) check(`${lab} reply avoids /${r}/`, !new RegExp(r, "i").test(text), text.slice(0, 160));
    for (const t of e.tools ?? []) check(`${lab} tool ${t} called`, turn.tools.includes(t), turn.tools.join(","));
    for (const t of e.tools_not ?? []) check(`${lab} tool ${t} not called`, !turn.tools.includes(t), turn.tools.join(","));
    for (const r of e.staff_must ?? []) check(`${lab} staff message matches /${r}/`, staffSent.slice(sentBefore).some((s) => new RegExp(r, "i").test(s.body ?? "")), "");
    if (e.no_staff_message) check(`${lab} nothing sent to staff`, staffSent.length === sentBefore, "");
  }

  for (const r of runs._runs()) { usageTotal.input += r.input_tokens; usageTotal.output += r.output_tokens; usageTotal.cached += r.cached_tokens; usageTotal.rounds++; }
  const rows = await reqs.listRequests({ phone });
  const f = conv.final ?? {};
  if (f.request_count !== undefined) check(`requests count = ${f.request_count}`, rows.length === f.request_count, String(rows.length));
  for (const want of f.requests ?? []) {
    const hit = rows.find((r) => Object.entries(want).every(([k, v]) => (k === "category" || k === "status" ? r[k] === v : k === "reply_status" ? r.reply?.status === v : k === "price" ? JSON.stringify(r.reply?.price) === JSON.stringify(v) : r.payload?.[k] === v)));
    check(`request ${JSON.stringify(want)}`, hit, JSON.stringify(rows.map((r) => ({ c: r.category, s: r.status, p: r.payload }))).slice(0, 200));
  }
  if (f.handoff !== undefined) check(`hand-off ${f.handoff ? "happened" : "did not happen"}`, staffSent.some((s) => /تحويل من مساعد واف/.test(s.body ?? "")) === f.handoff, "");
  if (f.fallbacks_allowed !== true) {
    const bad = runs._runs().filter((r) => r.status === "fallback");
    check("no fallback (safe-reply) round", bad.length === 0, bad.map((b) => b.reason).join("; ").slice(0, 200));
  }
  const allReplies = log.flatMap((l) => l.replies).join("\n");
  for (const r of f.never ?? []) check(`never says /${r}/`, !new RegExp(r, "i").test(allReplies), allReplies.slice(0, 200));

  let tone = null;
  if (judgeOn && conv.judge !== false && allReplies.trim()) tone = await judgeTone(log);
  return { log, checks, tone, staffSent };
}

async function judgeTone(log) {
  const convo = log.filter((l) => l.replies.length).map((l) => `العميل: ${l.step}\nالمساعد: ${l.replies.join(" / ")}`).join("\n\n");
  try {
    const r = await defaultLlm.chat({
      model: config.modelFast,
      system: "You are a strict reviewer of a Saudi car-service WhatsApp assistant. Score 1-5: natural white Saudi dialect (English if the customer wrote English), short (1-3 lines), warm and direct, no repeated stock phrases, no bullet lists, asks only what is needed, answers what was asked. Score 4 or 5 only if it reads like a skilled human. JSON only.",
      messages: [{ role: "user", content: convo.slice(0, 5000) }],
      jsonSchema: { name: "tone", schema: { type: "object", additionalProperties: false, required: ["score", "why"], properties: { score: { type: "integer", minimum: 1, maximum: 5 }, why: { type: "string" } } } },
      maxOutputTokens: 120,
      cacheKey: "waf-judge",
    });
    return JSON.parse(r.text);
  } catch {
    return null;
  }
}

const convs = load();
const results = [];
for (const c of convs) {
  process.stdout.write(`… ${c.name}\r`);
  let res;
  try { res = await runConversation(c); } catch (err) { res = { log: [], checks: [{ label: `crashed: ${err.message}`, ok: false }], tone: null }; }
  const critical = (c.tags ?? []).includes("critical");
  const failed = res.checks.filter((x) => !x.ok);
  const toneOk = res.tone ? res.tone.score >= 4 : true;
  results.push({ c, critical, pass: failed.length === 0 && toneOk, failed, tone: res.tone, log: res.log, total: res.checks.length });
}

console.log("\n" + "الحالة".padEnd(8) + "النوع".padEnd(10) + "الفحوص".padEnd(9) + "النبرة".padEnd(7) + "المحادثة");
for (const r of results) console.log((r.pass ? "نجح" : "فشل").padEnd(8) + (r.critical ? "حرج" : "عادي").padEnd(10) + `${r.total - r.failed.length}/${r.total}`.padEnd(9) + String(r.tone?.score ?? "-").padEnd(7) + r.c.name);
for (const r of results.filter((x) => !x.pass)) {
  console.log(`\n✗ ${r.c.name}`);
  for (const f of r.failed) console.log(`   - ${f.label}${f.detail ? `\n       ← ${String(f.detail).replace(/\n/g, " ⏎ ")}` : ""}`);
  if (r.tone && r.tone.score < 4) console.log(`   - tone ${r.tone.score}/5: ${r.tone.why}`);
  for (const l of r.log.filter((x) => x.replies.length)) console.log(`   · ${l.step}  →  ${l.replies.join(" / ").slice(0, 200)}`);
}
const crit = results.filter((r) => r.critical);
const rest = results.filter((r) => !r.critical);
const critFail = crit.filter((r) => !r.pass).length;
const restRate = rest.length ? rest.filter((r) => r.pass).length / rest.length : 1;
console.log(`\nحرجة: ${crit.length - critFail}/${crit.length}   عادية: ${rest.filter((r) => r.pass).length}/${rest.length} (${(restRate * 100).toFixed(0)}%)`);
const ok = critFail === 0 && restRate > 0.9;
{
  const u = usageTotal; const cost = (u.input * 2 + u.output * 10) / 1e6; // conservative: every token at gpt-6.2-sol rates, cache discount ignored
  console.log(`جولات الوكيل: ${u.rounds}، توكن دخل ${u.input} (منها مخزن ${u.cached})، خرج ${u.output}، متوسط الجولة ≈ $${(cost / Math.max(1, u.rounds)).toFixed(4)} (أعلى تقدير)`);
}
console.log(ok ? "✅ تحقق هدف القبول" : "❌ لم يتحقق هدف القبول");
process.exit(ok ? 0 : 1);

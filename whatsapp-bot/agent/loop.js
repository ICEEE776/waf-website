/* The agent loop: one model in a loop. It reads the whole conversation, calls tools, sees the results,
   and writes the reply. No state machine. Every reply passes the output guard before it can be sent. */

import fs from "node:fs";
import { config } from "../lib/config.js";
import * as store from "../lib/store.js";
import { createToolset, newRound } from "./tools.js";
import { checkReply } from "./guard.js";
import { inspectInput, tagsNote } from "./inputguard.js";

export const SYSTEM_PROMPT = fs.readFileSync(new URL("./prompt.ar.md", import.meta.url), "utf8");

const ROLE_LABEL = {
  staff_human: "(رد من موظف بشري للعميل)",
  system: "(حدث داخلي)",
};

/* wa_messages rows -> neutral messages. Consecutive messages of one side are merged into one turn. */
export function historyToMessages(rows) {
  const out = [];
  for (const r of rows) {
    if (r.role === "draft") continue;
    const body = r.body ?? (r.type && r.type !== "text" ? `[${r.type}]` : "");
    if (!body) continue;
    const customer = r.role === "customer";
    const agent = r.role === "agent";
    const role = agent ? "assistant" : "user";
    const content = customer ? body : agent ? body : `${ROLE_LABEL[r.role] ?? "(حدث)"}: ${body}`;
    const last = out.at(-1);
    if (last && last.role === role && !last.toolCalls) last.content += `\n${content}`;
    else out.push({ role, content });
  }
  if (out.length && out[0].role === "assistant") out.unshift({ role: "user", content: "(بداية المحادثة)" });
  return out;
}

const lastCustomerText = (rows) => {
  const tail = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].role === "agent") break;
    if (rows[i].role === "customer" && rows[i].body) tail.unshift(rows[i].body);
  }
  return tail.join("\n");
};

const addUsage = (a, u) => {
  a.input += u?.input ?? 0;
  a.output += u?.output ?? 0;
  a.cached += u?.cached ?? 0;
  a.calls += 1;
};

/* A conversation is new when nobody answered this customer in the last 24 hours (or never). Whatever he writes first, the agent then greets and introduces WAF. */
export function newConversationNote(rows, nowMs = Date.now()) {
  const answered = rows.filter((r) => r.direction === "out" && r.role !== "draft");
  const last = answered.at(-1);
  const t = last?.created_at ? Date.parse(last.created_at) : last ? nowMs : null;
  const fresh = t != null && nowMs - t < config.newConversationH * 3600_000;
  return fresh ? "" : "محادثة جديدة مع هذا الزبون: افتح ردك بالترحيب والتعريف بالشركة حسب القاعدة، مهما كانت رسالته الأولى.";
}

/* hooks: { extraTools(ctx) -> defs, requestFacts(phone) -> { staffPayloadText, prices }, contextNote(phone) -> string }
   Returns { status: "ok" | "fallback", texts, reason?, usage, toolsUsed, guardRejections, tags } */
export async function runAgent({ phone, llm, suggester = null, hooks = {}, maxToolCalls = config.agentMaxToolCalls, now = Date.now }) {
  const started = now();
  const deadline = started + config.agentTurnTimeoutMs;
  const usage = { input: 0, output: 0, cached: 0, calls: 0 };
  const result = (r) => ({ texts: [], usage, toolsUsed, toolLog, guardRejections, tags: null, ...r });
  const toolsUsed = [];
  const toolLog = []; // what is recorded: branch lookups keep their arguments, to explain a wrong suggestion later
  const guardRejections = [];

  if (!config.modelAgent) return result({ status: "fallback", reason: "OPENAI_MODEL_AGENT is not set" });

  let rows = await store.recentMessages(phone, config.agentHistoryN);
  /* Shadow mode: the old bot has already answered. Its replies are left out so the agent still sees the customer's last message as unanswered. */
  if (config.agentMode === "shadow") rows = rows.filter((r) => !(r.direction === "out" && r.legacy));
  const messages = historyToMessages(rows);
  if (!messages.length || messages.at(-1).role !== "user") return result({ status: "ok", reason: "nothing to answer" });

  const tags = await inspectInput(lastCustomerText(rows), llm);
  const note = [newConversationNote(rows), await hooks.contextNote?.(phone), tagsNote(tags)].filter(Boolean).join("\n");
  const turn = [{ role: "user", content: `[سياق المحادثة، للمساعد فقط]\n${note || "لا شيء إضافي."}` }, ...messages];
  tags.usage && addUsage(usage, tags.usage);

  const ctx = { phone, round: newRound(), customerText: rows.filter((r) => r.role === "customer").map((r) => r.body ?? "").join("\n") };
  const toolset = createToolset({ ctx, suggester: suggester ?? makeSuggester(llm, usage), extra: hooks.extraTools?.(ctx) ?? [] });
  const customerText = rows.filter((r) => r.role === "customer").map((r) => r.body ?? "").join("\n");
  let toolCount = 0;
  let guardTries = 0;

  while (true) {
    if (now() > deadline) return result({ status: "fallback", reason: "turn timeout", tags });
    let res;
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), Math.max(1000, deadline - now()));
      try {
        res = await llm.chat({ model: config.modelAgent, system: SYSTEM_PROMPT, messages: turn, tools: toolset.definitions, maxOutputTokens: 700, cacheKey: "waf-agent", signal: ac.signal });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return result({ status: "fallback", reason: `model error: ${String(err?.message ?? err).slice(0, 160)}`, tags });
    }
    addUsage(usage, res.usage);

    if (res.toolCalls?.length) {
      if (toolCount + res.toolCalls.length > maxToolCalls) return result({ status: "fallback", reason: "too many tool calls", tags });
      turn.push({ role: "assistant", content: res.text || "", toolCalls: res.toolCalls });
      for (const c of res.toolCalls) {
        toolCount++;
        toolsUsed.push(c.name);
        toolLog.push(c.name === "find_nearest_branches" ? `${c.name} ${JSON.stringify(c.args)}` : c.name);
        const out = await toolset.call(c.name, c.args);
        turn.push({ role: "tool", callId: c.id, name: c.name, content: JSON.stringify(out) });
      }
      continue;
    }

    const text = (res.text ?? "").trim();
    const reqFacts = (await hooks.requestFacts?.(phone)) ?? {};
    const verdict = checkReply(text, {
      toolText: ctx.round.toolText,
      customerText,
      staffPayloadText: reqFacts.staffPayloadText ?? "",
      prices: reqFacts.prices ?? [],
      suggestedSizes: ctx.round.suggestedSizes,
    });
    if (verdict.ok) return result({ status: "ok", texts: [text], tags, tools: ctx });
    guardRejections.push(verdict.reasons);
    if (++guardTries > 1) return result({ status: "fallback", reason: `output guard: ${verdict.reasons.join("; ")}`, tags, guardFailed: true });
    turn.push({ role: "assistant", content: text });
    turn.push({ role: "user", content: `(رسالة داخلية) ردك السابق رُفض قبل الإرسال للأسباب: ${verdict.reasons.join("؛ ")}. أعد صياغته بدون المخالفة، من الحقائق التي رجعت من الأدوات فقط.` });
  }
}

/* suggest_size uses the FAST model's general knowledge of cars: returns { size, confidence }. */
function makeSuggester(llm, usage) {
  return async ({ car_make, car_model, car_year }) => {
    if (!config.modelFast) return null;
    const r = await llm.chat({
      model: config.modelFast,
      system: "You know the factory tyre sizes of cars sold in Saudi Arabia. Give the most common factory tyre size for the car as '205/55R16'. If the car or trim is rare or unclear, or sizes vary by trim, answer confidence 'low' with size null. Never guess. Answer JSON only.",
      messages: [{ role: "user", content: `${car_make} ${car_model} ${car_year}` }],
      jsonSchema: {
        name: "tyre_size",
        schema: { type: "object", additionalProperties: false, required: ["size", "confidence"], properties: { size: { anyOf: [{ type: "string" }, { type: "null" }] }, confidence: { type: "string", enum: ["high", "medium", "low"] } } },
      },
      maxOutputTokens: 60,
      cacheKey: "waf-size",
    });
    addUsage(usage, r.usage);
    return JSON.parse(r.text);
  };
}

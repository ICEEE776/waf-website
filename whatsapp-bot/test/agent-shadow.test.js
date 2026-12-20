import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "shadow";
process.env.AGENT_DEBOUNCE_MS = "0";
process.env.OPENAI_MODEL_AGENT = "test-agent";
process.env.STAFF_PRIMARY_NUMBER = "966511111111"; // even with staff configured, shadow must never alert them

const { processPayload } = await import("../api/webhook.js");
const store = await import("../lib/store.js");
const jobs = await import("../agent/jobs.js");
const reqs = await import("../agent/requests.js");
const runs = await import("../agent/runs.js");
const { setChannel } = await import("../agent/staffchannel.js");
const { scriptedLlm } = await import("../agent/llm.js");
const { bootAgent } = await import("../agent/boot.js");
const { runPhone } = await import("../agent/worker.js");
const { getProfile } = await import("../agent/profile.js");

const C = "966500000007";
const staffSent = [];
const wa = []; // everything sent to WhatsApp (dry run is captured by wrapping fetch-free sendMessage via console)
setChannel({ send: async () => (staffSent.push("send"), { ok: true }), text: async () => (staffSent.push("text"), { ok: true }), buttons: async () => (staffSent.push("buttons"), { ok: true }) });
const realLog = console.log;
console.log = (...a) => { if (String(a[0]).startsWith("[whatsapp:dry-run]")) wa.push(JSON.parse(a[1])); else realLog(...a); };

const msg = (body) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: {}, contacts: [{ wa_id: C, profile: { name: "T" } }], messages: [{ id: `m${Math.random()}`, from: C, type: "text", text: { body } }] } }] }] });
test.beforeEach(() => { store._resetMemory(); jobs._resetJobs(); reqs._resetRequests(); runs._resetRuns(); staffSent.length = 0; wa.length = 0; });

test("shadow: the OLD bot answers the customer; the agent only leaves a draft, and sends nothing itself", async () => {
  bootAgent({ llm: scriptedLlm([{ text: "هلا والله، كيف أخدمك؟" }]), force: true });
  const out = await processPayload(msg("السلام عليكم"));
  const oldReplies = wa.filter((m) => m.type && m.to === C);
  assert.ok(oldReplies.length >= 1, "old bot replied");
  const before = wa.length;
  for (const p of out.phones) await runPhone(p, { debounceMs: 0, sleep: async () => {} });
  assert.equal(wa.length, before, "the agent sent nothing to the customer");
  const rows = await store.recentMessages(C, 50);
  assert.ok(rows.some((r) => r.role === "draft" && /هلا والله/.test(r.body)), "draft saved");
});

test("shadow: tools change nothing and alert nobody (no request, no staff message, no profile write)", async () => {
  const call = (name, args) => ({ toolCalls: [{ id: name, name, args }] });
  bootAgent({
    llm: scriptedLlm([
      call("submit_availability_request", { category: "tires", size: "265/50R22", size_source: "customer" }),
      call("save_customer_profile", { name: "أحمد" }),
      call("handoff_to_staff", { reason: "complaint", summary: { wants: "x يبي", done: "", needed: "الرد", urgency: "high" } }),
      { text: "أتأكد لك." },
    ]),
    force: true,
  });
  const out = await processPayload(msg("ابي كفرات 265/50R22"));
  for (const p of out.phones) await runPhone(p, { debounceMs: 0, sleep: async () => {} });
  assert.equal((await reqs.listRequests({ phone: C })).length, 0);
  assert.deepEqual(staffSent, []);
  assert.equal((await getProfile(C)).name, undefined);
  assert.equal((await store.getSession(C))?.agentSilentUntil, undefined, "no silence either");
});

test("shadow: a model failure produces no safe reply, no hand-off and no alert", async () => {
  bootAgent({ llm: scriptedLlm([new Error("503")]), force: true });
  const out = await processPayload(msg("هلا"));
  const before = wa.length;
  for (const p of out.phones) await runPhone(p, { debounceMs: 0, sleep: async () => {} });
  assert.equal(wa.length, before);
  assert.deepEqual(staffSent, []);
});

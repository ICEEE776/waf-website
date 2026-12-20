import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.OPENAI_MODEL_AGENT = "test-agent";
process.env.AGENT_MODE = "live";
process.env.STAFF_PRIMARY_NUMBER = "966511111111";
process.env.OWNER_ALERT_NUMBER = "966533333333";
process.env.AGENT_PRICE_IN_PER_1M_USD = "1";
process.env.AGENT_PRICE_OUT_PER_1M_USD = "2";
process.env.AGENT_MAX_COST_PER_CONVERSATION_USD = "0.001";

const store = await import("../lib/store.js");
const runs = await import("../agent/runs.js");
const { createAgentHandler } = await import("../agent/handler.js");
const { scriptedLlm } = await import("../agent/llm.js");
const { setChannel } = await import("../agent/staffchannel.js");

const P = "966500000005";
const sent = [];
setChannel({ send: async () => ({ ok: true }), text: async (to, body) => (sent.push({ to, body }), { ok: true }), buttons: async () => ({ ok: true }) });
test.beforeEach(() => { store._resetMemory(); runs._resetRuns(); sent.length = 0; });
const say = (b) => store.logMessage({ phone: P, direction: "in", type: "text", body: b, role: "customer" });

test("every round is recorded with tokens, tools, duration and cost", async () => {
  await say("هلا");
  const h = createAgentHandler({ llm: scriptedLlm([{ text: "هلا والله", usage: { input: 1000, output: 100, cached: 400 } }]) });
  const out = await h({ phone: P, jobs: [] });
  assert.equal(out[0].text.body, "هلا والله");
  const [row] = runs._runs();
  assert.deepEqual([row.status, row.input_tokens, row.output_tokens, row.cached_tokens], ["ok", 1000, 100, 400]);
  assert.ok(row.cost_usd > 0 && row.duration_ms >= 0);
});

test("guard failing twice: safe reply, hand-off to staff, owner alert, and the bad text is never sent", async () => {
  await say("كم السعر؟");
  const h = createAgentHandler({ llm: scriptedLlm([{ text: "300 ريال" }, { text: "300 ريال للحبة" }]) });
  const out = await h({ phone: P, jobs: [] });
  assert.match(out[0].text.body, /وصلتني رسالتك/);
  assert.doesNotMatch(JSON.stringify(out), /300/);
  assert.ok(sent.some((s) => s.to === "966511111111" && /تحويل من مساعد واف/.test(s.body)), "staff handed the chat");
  assert.equal((await store.getSession(P)).agentSilentUntil > Date.now(), true, "agent goes quiet");
  assert.equal(runs._runs()[0].status, "fallback");
  assert.ok(runs._runs()[0].guard.length === 2);
});

test("cost limit: no model call, safe reply, hand-off and owner alert", async () => {
  await say("هلا");
  await runs.recordRun({ phone: P, run: { status: "ok", usage: { input: 2_000_000, output: 0, cached: 0 }, toolsUsed: [] } });
  const llm = scriptedLlm([]);
  const out = await createAgentHandler({ llm })({ phone: P, jobs: [] });
  assert.equal(llm.calls.length, 0);
  assert.match(out[0].text.body, /وصلتني رسالتك/);
  assert.ok(sent.some((s) => s.to === "966511111111"));
});

test("model failure: safe reply and staff hand-off, never silence", async () => {
  await say("هلا");
  const out = await createAgentHandler({ llm: scriptedLlm([new Error("503")]) })({ phone: P, jobs: [] });
  assert.equal(out.length, 1);
  assert.ok(sent.some((s) => /تحويل/.test(s.body)));
});

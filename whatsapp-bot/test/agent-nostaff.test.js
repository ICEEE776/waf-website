import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
process.env.AGENT_DEBOUNCE_MS = "0";
process.env.OPENAI_MODEL_AGENT = "test-agent";
// no STAFF_* and no OWNER_ALERT_* numbers at all

const store = await import("../lib/store.js");
const reqs = await import("../agent/requests.js");
const runs = await import("../agent/runs.js");
const { createAgentHandler } = await import("../agent/handler.js");
const { scriptedLlm } = await import("../agent/llm.js");

const P = "966500000008";
test.beforeEach(() => { store._resetMemory(); reqs._resetRequests(); runs._resetRuns(); });
const say = (b) => store.logMessage({ phone: P, direction: "in", type: "text", body: b, role: "customer" });

test("no staff number: a request is still saved, staff_notified is false, the customer is told honestly, nothing crashes", async () => {
  await say("ابي كفرات 265/50R22");
  const h = createAgentHandler({ llm: scriptedLlm([
    { toolCalls: [{ id: "s", name: "submit_availability_request", args: { category: "tires", size: "265/50R22", size_source: "customer" } }] },
    (r) => (assert.equal(JSON.parse(r.messages.at(-1).content).staff_notified, false), { text: "سجلت طلبك، وبراجع التوفر وأرجع لك." }),
  ]) });
  const out = await h({ phone: P, jobs: [] });
  assert.match(out[0].text.body, /سجلت/);
  assert.equal((await reqs.listRequests({ phone: P })).length, 1);
});

test("no staff number: a hand-off is only logged (wa_requests), the agent does NOT go silent, the owner alert is skipped safely", async () => {
  await say("خدمتكم زفت");
  const h = createAgentHandler({ llm: scriptedLlm([
    { toolCalls: [{ id: "h", name: "handoff_to_staff", args: { reason: "complaint", summary: { wants: "يشتكي", done: "", needed: "اتصال", urgency: "high" } } }] },
    (r) => (assert.equal(JSON.parse(r.messages.at(-1).content).staff_notified, false), { text: "آسف على اللي صار، رفعت طلبك للموظف المختص وبيتواصل معك." }),
  ]) });
  const out = await h({ phone: P, jobs: [] });
  assert.doesNotMatch(out[0].text.body, /0548900905/);
  assert.match(out[0].text.body, /بيتواصل معك/);
  assert.equal((await store.getSession(P))?.agentSilentUntil, undefined);
});

test("no staff number and a model failure: safe reply, no crash", async () => {
  await say("هلا");
  const out = await createAgentHandler({ llm: scriptedLlm([new Error("down")]) })({ phone: P, jobs: [] });
  assert.equal(out.length, 1);
});

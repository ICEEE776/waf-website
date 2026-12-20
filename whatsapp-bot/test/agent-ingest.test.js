import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
const { processPayload } = await import("../api/webhook.js");
const jobs = await import("../agent/jobs.js");
const worker = await import("../agent/worker.js");
const store = await import("../lib/store.js");
const { GET: cron } = await import("../api/cron.js");

const payload = (id, text, from = "966500000001") => ({
  object: "whatsapp_business_account",
  entry: [{ changes: [{ field: "messages", value: { metadata: {}, contacts: [{ wa_id: from, profile: { name: "T" } }], messages: [{ id, from, type: "text", text: { body: text } }] } }] }],
});
const echo = (to) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "smb_message_echoes", value: { message_echoes: [{ id: "e1", to, type: "text", text: { body: "هلا" } }] } }] }] });

test.beforeEach(() => { jobs._resetJobs(); store._resetMemory(); worker.setAgentHandler(null); });

test("webhook only enqueues: no reply is produced before the worker runs", async () => {
  const out = await processPayload(payload("m1", "كفرات"));
  assert.deepEqual(out.phones, ["966500000001"]);
  assert.equal(jobs._memJobs().length, 1);
  assert.equal(jobs._memJobs()[0].status, "pending");
});

test("a duplicate delivery creates one job", async () => {
  await processPayload(payload("dup", "a"));
  await processPayload(payload("dup", "a"));
  assert.equal(jobs._memJobs().length, 1);
});

test("debounce: messages in a burst are handled in ONE round", async () => {
  const seen = [];
  worker.setAgentHandler(async ({ jobs: js }) => (seen.push(js.length), [{ type: "text", text: { body: "ok" } }]));
  await processPayload(payload("b1", "ابي"));
  await processPayload(payload("b2", "كفرات"));
  await processPayload(payload("b3", "265/50R22"));
  await worker.runPhone("966500000001", { debounceMs: 30, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
  assert.deepEqual(seen, [3]);
  assert.ok(jobs._memJobs().every((j) => j.status === "done"));
});

test("idempotency: the same outgoing key is never claimed twice", async () => {
  assert.equal(await jobs.claimSend("k1"), true);
  assert.equal(await jobs.claimSend("k1"), false);
  await jobs.releaseSend("k1");
  assert.equal(await jobs.claimSend("k1"), true);
});

test("a failing agent retries once, then dead letter gives the customer a safe reply", async () => {
  worker.setAgentHandler(async () => { throw new Error("boom"); });
  await processPayload(payload("f1", "x"));
  const opts = { debounceMs: 0, sleep: async () => {} };
  await worker.runPhone("966500000001", opts);
  assert.equal(jobs._memJobs()[0].status, "dead"); // retried once (2 attempts), then dead letter (safe reply via DRY_RUN)
  assert.equal(jobs._memJobs()[0].attempts, 2);
});

test("human takeover: echo silences the agent, customer messages are kept without a reply", async () => {
  let called = 0;
  worker.setAgentHandler(async () => (called++, [{ type: "text", text: { body: "x" } }]));
  await processPayload(echo("966500000001"));
  assert.equal(await worker.isSilenced("966500000001"), true);
  await processPayload(payload("s1", "مرحبا"));
  await worker.runPhone("966500000001", { debounceMs: 0, sleep: async () => {} });
  assert.equal(called, 0);
  assert.equal(jobs._memJobs()[0].status, "done");
});

test("after the silence period the agent answers again", async () => {
  const s = (await store.getSession("966500000001")) ?? {};
  s.agentSilentUntil = Date.now() - 1000;
  await store.saveSession("966500000001", s);
  assert.equal(await worker.isSilenced("966500000001"), false);
});

test("cron endpoint refuses calls without the secret", async () => {
  const res = await cron(new Request("http://x/api/cron"));
  assert.equal(res.status, 403);
});

test("stuck processing jobs are recovered by the cron logic", async () => {
  await processPayload(payload("r1", "x"));
  const j = jobs._memJobs()[0];
  Object.assign(j, { status: "processing", locked_at: new Date(Date.now() - 200_000).toISOString(), created_at: new Date(Date.now() - 300_000).toISOString() });
  assert.deepEqual(await jobs.recoverStuck(), ["966500000001"]);
});

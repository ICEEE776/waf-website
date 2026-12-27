import test from "node:test";
import assert from "node:assert/strict";

process.env.STAFF_PRIMARY_NUMBER = "966511111111";
const store = await import("../lib/store.js");
const { handoff } = await import("../agent/reqtools.js");
const { setChannel } = await import("../agent/staffchannel.js");

const P = "966500000077";
const sent = [];
setChannel({ text: async (to, body) => (sent.push({ to, body }), { ok: true }), buttons: async () => ({ ok: true }), send: async () => ({ ok: true }) });

test("a hand-off never silences the agent, and is not repeated to staff within the hour", async () => {
  store._resetMemory();
  const summary = { wants: "سعر", done: "", needed: "اتصال" };
  assert.equal((await handoff({ phone: P, reason: "other", summary })).staff_notified, true);
  const second = await handoff({ phone: P, reason: "other", summary });
  assert.equal(second.already_sent, true);
  assert.equal(sent.length, 1);
  assert.equal((await store.getSession(P)).agentSilentUntil, undefined);
});

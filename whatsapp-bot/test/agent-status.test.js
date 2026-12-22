import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
process.env.STAFF_PRIMARY_NUMBER = "966511111111";
process.env.STAFF_ALERT_TEMPLATE = "staff_handoff";

const { processPayload } = await import("../api/webhook.js");
const reqs = await import("../agent/requests.js");
const { retryFailedStatus } = await import("../agent/staffchannel.js");

const STAFF = "966511111111";
const failed = (id, to, code = 131047) => ({ id, status: "failed", recipient_id: to, errors: [{ code, title: "Re-engagement message" }] });

async function openRequest(alertId) {
  const r = await reqs.createRequest({ phone: "966500000009", category: "oils", payload: { product_description: "زيت 5W-30" } });
  await reqs.updateRequest(r.code, { alert_wa_message_ids: [alertId] });
  return r;
}

test("failed staff alert (closed window) is resent as template and its new id is stored", async () => {
  const r = await openRequest("wamid.A1");
  const out = await retryFailedStatus(failed("wamid.A1", STAFF));
  assert.deepEqual(out, { retried: true, code: r.code });
  assert.equal((await reqs.getRequest(r.code)).alert_wa_message_ids.length, 2);
});

test("other errors, non-staff phones and unknown messages are not retried", async () => {
  await openRequest("wamid.A2");
  assert.equal((await retryFailedStatus(failed("wamid.A2", STAFF, 131000))).retried, false);
  assert.equal((await retryFailedStatus(failed("wamid.A2", "966599999999"))).retried, false);
  assert.equal((await retryFailedStatus(failed("wamid.unknown", STAFF))).retried, false);
});

test("a closed request is not resent", async () => {
  const r = await openRequest("wamid.A3");
  await reqs.updateRequest(r.code, { status: "cancelled" });
  assert.equal((await retryFailedStatus(failed("wamid.A3", STAFF))).retried, false);
});

test("webhook handles a failed status once, even if Meta redelivers it", async () => {
  const r = await openRequest("wamid.A4");
  const body = { object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: {}, statuses: [failed("wamid.A4", STAFF)] } }] }] };
  await processPayload(body);
  await processPayload(body);
  assert.equal((await reqs.getRequest(r.code)).alert_wa_message_ids.length, 2);
});

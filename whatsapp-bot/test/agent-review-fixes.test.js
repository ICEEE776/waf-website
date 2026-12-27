import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.STAFF_PRIMARY_NUMBER = "966511111111";
process.env.STAFF_ALERT_TEMPLATE = "staff_handoff";
process.env.CRON_SECRET = "test-secret";

const store = await import("../lib/store.js");
const reqs = await import("../agent/requests.js");
const { handoff } = await import("../agent/reqtools.js");
const { matchRequest, readByRules } = await import("../agent/staffreply.js");
const { setChannel, whatsappStaffChannel, retryFailedStatus } = await import("../agent/staffchannel.js");
const { GET } = await import("../api/cron.js");

const STAFF = "966511111111";
const A = "966500000001";
const B = "966500000002";
const reset = () => (store._resetMemory(), reqs._resetRequests(), setChannel(null));
const open = () => reqs.createRequest({ phone: B, category: "oils", payload: { product_description: "زيت" } });
const match = (text, quoted) => matchRequest(quoted ? { context: { id: quoted } } : {}, { kind: "text", text }, { staffPhone: STAFF });
const note = (wants) => ({ wants, done: "", needed: "اتصال", urgency: "normal" });

test("an answer about a handed-off customer is never applied to another customer's request", async () => {
  reset();
  const r = await open();
  assert.equal((await match("متوفر")).via, "single-open");
  assert.match((await match("متوفر", "wamid.not-an-alert")).ask, new RegExp(`اكتب رقمه`));
  await handoff({ phone: A, reason: "complaint", summary: note("شكوى على الفاتورة") });
  assert.ok((await match("متوفر")).ask);
  assert.equal((await match(`${r.code} متوفر`)).request.code, r.code);
});

test("harmless phrases are not read as unavailable; yes and no together is not guessed", () => {
  for (const t of ["ما فيه مشكلة متوفر", "متوفر، ما في تأخير", "مافي مشكله موجود", "ما عندنا مشكلة، متوفر"]) assert.equal(readByRules(t, "1").status, "available", t);
  for (const t of ["غير متوفر", "مو متوفر", "ما فيه", "ما عندنا", "خلص"]) assert.equal(readByRules(t, "1").status, "unavailable", t);
  assert.equal(readByRules("متوفر النرجس وما فيه بالعليا", "1").status, null);
  assert.equal(readByRules("غير متوفر بس عندنا بديل", "1").status, "unavailable");
});

test("a different matter within the hour still reaches staff, up to a ceiling", async () => {
  reset();
  const send = (reason, wants) => handoff({ phone: A, reason, summary: note(wants) });
  assert.equal((await send("beyond_tools", "سعر ميزان رافور")).already_sent, undefined);
  assert.equal((await send("beyond_tools", "سعر ميزان رافور 2022")).already_sent, true);
  assert.equal((await send("complaint", "شكوى على الفاتورة")).already_sent, undefined);
  await send("other", "أ");
  await send("after_sales", "ب");
  assert.equal((await send("customer_asked", "ج")).already_sent, true);
});

test("a hand-off Meta refuses later is sent again as the template", async () => {
  reset();
  const out = await whatsappStaffChannel.text(STAFF, "🔔 تحويل");
  const failed = { id: out.waMessageId, status: "failed", recipient_id: STAFF, errors: [{ code: 131047 }] };
  assert.equal((await retryFailedStatus(failed)).retried, true);
  assert.equal((await retryFailedStatus({ ...failed, id: "wamid.unknown" })).retried, false);
});

test("cron refuses a wrong token", async () => {
  const call = (auth) => GET(new Request("http://x/api/cron", { headers: auth ? { authorization: auth } : {} }));
  assert.equal((await call()).status, 403);
  assert.equal((await call("Bearer wrong")).status, 403);
  assert.equal((await call("Bearer test-secret")).status, 200);
});

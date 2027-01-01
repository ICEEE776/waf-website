import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
process.env.STAFF_PRIMARY_NUMBER = "966511111111";
process.env.STAFF_BACKUP_NUMBER = "966522222222";
process.env.STAFF_REMINDER_MIN = "10";

const store = await import("../lib/store.js");
const reqs = await import("../agent/requests.js");
const { handoff, REQUEST_TOOLS, requestsNote } = await import("../agent/reqtools.js");
const { setChannel } = await import("../agent/staffchannel.js");
const { handleStaffMessage } = await import("../agent/staffpath.js");
const { activeHandoff, getHandoff, parseHandoffCommand } = await import("../agent/handoffs.js");
const { tickRequests } = await import("../agent/timers.js");

const STAFF = "966511111111";
const BACKUP = "966522222222";
const C = "966500000088";
const sent = [];
setChannel({ text: async (to, body) => (sent.push({ to, body }), { ok: true }), buttons: async (to, body) => (sent.push({ to, body }), { ok: true }), send: async () => ({ ok: true }) });
test.beforeEach(() => { store._resetMemory(); reqs._resetRequests(); sent.length = 0; });

const note = (wants, urgency = "normal") => ({ wants, done: "", needed: "اتصال", urgency });
const staffSays = (text) => handleStaffMessage({ message: { from: STAFF, id: `wamid.${Math.random()}`, type: "text", text: { body: text } }, staffPhone: STAFF, deps: { run: async () => {} } });
const closeTool = REQUEST_TOOLS.find((t) => t.name === "close_customer_requests");

test("a hand-off gets a number, and a new matter while it is open becomes an update on that number", async () => {
  const first = await handoff({ phone: C, reason: "beyond_tools", summary: note("توفر 3 كفرات") });
  assert.ok(first.handoff_id);
  assert.match(sent[0].body, new RegExp(`رقم التحويل: ت${first.handoff_id}`));
  assert.match(sent[0].body, new RegExp(`اغلاق ت${first.handoff_id}`));

  const second = await handoff({ phone: C, reason: "other", summary: note("الكفر انسلخ بالطريق", "high") });
  assert.equal(second.handoff_id, first.handoff_id, "no second record");
  assert.equal(second.appended, true);
  assert.equal(sent.length, 2);
  assert.match(sent[1].body, new RegExp(`تحديث مستعجل على التحويل ت${first.handoff_id}`));
  assert.doesNotMatch(sent[1].body, /رقم التحويل/, "a short update, not a second full alert");
  assert.match((await getHandoff(first.handoff_id)).message, /الكفر انسلخ/);
});

test("staff close, mark contacted and reopen a hand-off by text, and the customer hears nothing", async () => {
  const { handoff_id: id } = await handoff({ phone: C, reason: "complaint", summary: note("شكوى") });
  sent.length = 0;
  await staffSays(`تم ت${id}`);
  assert.equal((await getHandoff(id)).status, "contacted");
  await staffSays(`إغلاق ت${id} اتصلت وخلص`);
  const closed = await getHandoff(id);
  assert.equal(closed.status, "closed");
  assert.equal(closed.closed_by, STAFF);
  assert.equal(closed.close_note, "اتصلت وخلص");
  assert.equal(await activeHandoff(C), null);
  await staffSays(`فتح ت${id}`);
  assert.equal((await getHandoff(id)).status, "open");
  await staffSays("اغلاق ت999");
  assert.ok(sent.every((s) => s.to === STAFF), "only the staff member got replies");
  assert.match(sent.at(-1).body, /ما لقيت تحويل رقم ت999/);
});

test("after a hand-off is closed, the next matter opens a new one with a full alert", async () => {
  const a = await handoff({ phone: C, reason: "complaint", summary: note("شكوى") });
  await staffSays(`اغلاق ت${a.handoff_id}`);
  sent.length = 0;
  const b = await handoff({ phone: C, reason: "after_sales", summary: note("ضمان البطارية") });
  assert.notEqual(b.handoff_id, a.handoff_id);
  assert.match(sent[0].body, /تحويل من مساعد واف/);
});

test("the customer saying his need is done closes his hand-off, cancels his open requests and tells staff once", async () => {
  const { handoff_id: id } = await handoff({ phone: C, reason: "beyond_tools", summary: note("توفر كفرات") });
  const r = await reqs.createRequest({ phone: C, category: "tires", payload: { size: "215/60R16" } });
  assert.match(await requestsNote(C), /تحويل مفتوح/);
  sent.length = 0;
  const out = await closeTool.run({ why: "لقى المقاس في الفرع" }, { phone: C });
  assert.equal(out.closed_handoffs, 1);
  assert.equal(out.cancelled_requests, 1);
  assert.equal((await getHandoff(id)).status, "closed");
  assert.equal((await getHandoff(id)).closed_by, "customer");
  assert.equal((await reqs.getRequest(r.code)).status, "cancelled");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, STAFF);
  assert.match(sent[0].body, new RegExp(`ت${id}`));
  assert.doesNotMatch(await requestsNote(C), /تحويل مفتوح/);
  sent.length = 0;
  assert.equal((await closeTool.run({ why: "شكراً" }, { phone: C })).closed_handoffs, 0);
  assert.equal(sent.length, 0, "nothing open: staff are not told again");
});

test("hand-off commands need the ت mark, so availability answers are never read as commands", () => {
  assert.deepEqual(parseHandoffCommand("اغلاق ت12"), { status: "closed", id: 12, note: null });
  assert.deepEqual(parseHandoffCommand("أغلق ت ١٢ العميل اشترى"), { status: "closed", id: 12, note: "العميل اشترى" });
  assert.equal(parseHandoffCommand("تم التواصل ت7").status, "contacted");
  assert.equal(parseHandoffCommand("فتح ت7").status, "open");
  for (const t of ["14 متوفر النرجس 450 للحبة", "اغلاق 12", "تم", "متوفر", "ت12"]) assert.equal(parseHandoffCommand(t), null, t);
});

const age = (id, min) => Object.assign(store.memoryHandoffs().find((h) => h.id === id), { created_at: new Date(Date.now() - min * 60000).toISOString() });
const tick = () => tickRequests({ run: async () => {} });

test("a hand-off nobody marks within 10 minutes goes to the backup with the same alert, once", async () => {
  const { handoff_id: id } = await handoff({ phone: C, reason: "beyond_tools", summary: note("4 كفرات") });
  const alert = sent[0].body;
  sent.length = 0;
  age(id, 9);
  assert.equal((await tick()).escalated, 0, "not before 10 minutes");
  age(id, 11);
  assert.equal((await tick()).escalated, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, BACKUP);
  assert.match(sent[0].body, /ما رد على هذا التحويل خلال 10 دقائق/);
  assert.ok(sent[0].body.endsWith(alert), "the same alert the primary got");
  assert.equal((await tick()).escalated, 0, "only once");
  assert.equal(sent.length, 1);
});

test("a hand-off marked contacted or closed in time never reaches the backup", async () => {
  const a = await handoff({ phone: C, reason: "complaint", summary: note("شكوى") });
  const b = await handoff({ phone: "966500000099", reason: "after_sales", summary: note("ضمان") });
  await staffSays(`تم ت${a.handoff_id}`);
  await staffSays(`اغلاق ت${b.handoff_id}`);
  age(a.handoff_id, 30);
  age(b.handoff_id, 30);
  sent.length = 0;
  assert.equal((await tick()).escalated, 0);
  assert.equal(sent.filter((s) => s.to === BACKUP).length, 0);
});

test("once it reached the backup, updates and the customer's close reach the backup too", async () => {
  const { handoff_id: id } = await handoff({ phone: C, reason: "beyond_tools", summary: note("توفر كفرات") });
  age(id, 11);
  await tick();
  sent.length = 0;
  await handoff({ phone: C, reason: "other", summary: note("الكفر انسلخ", "high") });
  assert.deepEqual(sent.map((s) => s.to).sort(), [STAFF, BACKUP].sort());
  sent.length = 0;
  await closeTool.run({ why: "خلص من الفرع" }, { phone: C });
  assert.deepEqual(sent.map((s) => s.to).sort(), [STAFF, BACKUP].sort());
  assert.ok(sent.every((s) => /قال إن طلبه انتهى/.test(s.body)));
});

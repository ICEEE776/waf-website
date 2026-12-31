import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
process.env.AGENT_DEBOUNCE_MS = "0";
process.env.OPENAI_MODEL_AGENT = "test-agent";
process.env.STAFF_PRIMARY_NUMBER = "966511111111";
process.env.STAFF_BACKUP_NUMBER = "966522222222";
process.env.CUSTOMER_HONEST_MSG_MIN = "30";

const { processPayload } = await import("../api/webhook.js");
const store = await import("../lib/store.js");
const jobs = await import("../agent/jobs.js");
const reqs = await import("../agent/requests.js");
const { setChannel } = await import("../agent/staffchannel.js");
const { handleStaffMessage } = await import("../agent/staffpath.js");
const { scriptedLlm } = await import("../agent/llm.js");
const { bootAgent } = await import("../agent/boot.js");
const { runPhone, setAgentHandler } = await import("../agent/worker.js");
const { tickRequests } = await import("../agent/timers.js");

const CUSTOMER = "966500000001";
const STAFF = "966511111111";
const sent = []; // what the staff channel was asked to send
let alertSeq = 0;
const channel = {
  send: async (to, m) => (sent.push({ to, m }), { ok: true }),
  text: async (to, body) => (sent.push({ to, body }), { ok: true }),
  buttons: async (to, body, buttons) => (sent.push({ to, body, buttons }), { ok: true, waMessageId: `wamid.alert${++alertSeq}` }),
};
const customerMsgs = []; // what the agent wrote to customers (captured at the handler)

const inbound = (from, id, extra) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: {}, contacts: [{ wa_id: from, profile: { name: "T" } }], messages: [{ id, from, ...extra }] } }] }] });
const text = (from, id, body, context) => inbound(from, id, { type: "text", text: { body }, ...(context ? { context } : {}) });
const button = (from, id, bid) => inbound(from, id, { type: "interactive", interactive: { type: "button_reply", button_reply: { id: bid, title: bid } } });

async function customerSays(body, llmSteps, id = `c${Math.random()}`) {
  const llm = scriptedLlm(llmSteps);
  bootAgent({ llm, force: true, onRun: ({ run }) => run.texts.forEach((t) => customerMsgs.push(t)) });
  const out = await processPayload(text(CUSTOMER, id, body));
  for (const p of out.phones) await runPhone(p, { debounceMs: 0, sleep: async () => {} });
  return llm;
}
async function staffSends(payload, llmSteps = []) {
  const llm = scriptedLlm(llmSteps);
  bootAgent({ llm, force: true, onRun: ({ run }) => run.texts.forEach((t) => customerMsgs.push(t)) });
  const out = await processPayload(payload);
  assert.deepEqual(out.phones, [], "staff messages must not become customer jobs");
  for (const m of out.staff) await handleStaffMessage({ message: m, staffPhone: m.from, deps: { llm, run: (p) => runPhone(p, { debounceMs: 0, sleep: async () => {} }) } });
  return llm;
}

test.beforeEach(() => { store._resetMemory(); jobs._resetJobs(); reqs._resetRequests(); sent.length = 0; customerMsgs.length = 0; setChannel(channel); });

const submit = (args) => ({ toolCalls: [{ id: "s", name: "submit_availability_request", args }] });

test("FULL SCENARIO: customer asks a size → staff alerted → button answer → agent writes branch, number, map", async () => {
  await customerSays("ابي كفرات دنلوب 265/50R22 وانا في النرجس", [
    submit({ category: "tires", size: "265/50R22", size_source: "customer", brand: "Dunlop", district: "النرجس" }),
    { text: "أبشر، أتأكد لك من التوفر وأرجع لك." },
  ]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  assert.equal(req.status, "open");
  const alert = sent.find((s) => s.buttons);
  assert.equal(alert.to, STAFF);
  assert.match(alert.body, new RegExp(`طلب رقم ${req.code}`));
  assert.match(alert.body, /265\/50R22/);
  assert.deepEqual(alert.buttons.map((b) => b.id), [`av:${req.code}:yes`, `av:${req.code}:no`, `av:${req.code}:me`]);
  assert.equal(customerMsgs.at(-1), "أبشر، أتأكد لك من التوفر وأرجع لك.");

  /* staff taps "متوفر" */
  await staffSends(button(STAFF, "sb1", `av:${req.code}:yes`), [
    { toolCalls: [{ id: "n", name: "find_nearest_branches", args: { district: "النرجس" } }] },
    (r) => {
      const b = JSON.parse(r.messages.at(-1).content).branches[0];
      assert.match(r.messages.find((m) => m.content?.includes("وصل رد الموظف"))?.content ?? "", /متوفر/);
      return { text: `أبشر، الكفرات متوفرة. أقرب فرع لك ${b.name}، العنوان ${b.address}. والخريطة ${b.maps_url}` };
    },
  ]);
  assert.equal((await reqs.getRequest(req.code)).status, "answered");
  const last = customerMsgs.at(-1);
  assert.match(last, /النرجس/);
  assert.doesNotMatch(last, /0548900905/);
  assert.match(last, /maps\.app\.goo\.gl|google\.com\/maps\//);
  assert.ok(sent.some((s) => /سجلت رد الطلب/.test(s.body ?? "")), "staff got a confirmation");
});

test("staff text with price and unit: the agent may repeat the price with its unit; a wrong price is blocked", async () => {
  await customerSays("ابي كفرات 265/50R22 النرجس", [submit({ category: "tires", size: "265/50R22", size_source: "customer", district: "النرجس" }), { text: "أتأكد لك." }]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  const llm = await staffSends(text(STAFF, "sx", `${req.code} متوفر النرجس 450 للحبة`), [
    { text: "متوفر في فرع النرجس بسعر 999 ريال للحبة" }, // wrong price: guard rejects
    { text: "متوفر في حي النرجس، والسعر اللي ذكره الموظف 450 ريال للحبة." },
  ]);
  const saved = await reqs.getRequest(req.code);
  assert.deepEqual(saved.reply.price, { amount: 450, unit: "piece" });
  // Al-Narjis has two listed branches (14 and 15): the district name matches both.
  assert.deepEqual(saved.reply.branches, [{ slug: "al-narjis-14" }, { slug: "al-narjis-15" }]);
  assert.equal(customerMsgs.at(-1), "متوفر في حي النرجس، والسعر اللي ذكره الموظف 450 ريال للحبة.");
  assert.equal(llm.calls.length, 2);
});

test("quoted reply is matched through the alert message id", async () => {
  await customerSays("ابي كفرات 265/50R22", [submit({ category: "tires", size: "265/50R22", size_source: "customer" }), { text: "أتأكد." }]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  const alertId = (await reqs.getRequest(req.code)).alert_wa_message_ids[0];
  assert.ok(alertId);
  await staffSends(text(STAFF, "sq", "غير متوفر", { id: alertId }), [{ text: "للأسف غير متوفر. تبغى أحوّلك لموظف؟" }]);
  assert.equal((await reqs.getRequest(req.code)).reply.status, "unavailable");
  assert.equal((await reqs.getRequest(req.code)).reply.source, "quote");
});

test("price without a unit is NOT passed on until the staff picks the unit", async () => {
  await customerSays("ابي كفرات 265/50R22", [submit({ category: "tires", size: "265/50R22", size_source: "customer" }), { text: "أتأكد." }]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  await staffSends(text(STAFF, "sp", `${req.code} متوفر النرجس 450`));
  assert.equal((await reqs.getRequest(req.code)).status, "open", "still open");
  const ask = sent.at(-1);
  assert.match(ask.body, /للحبة أو للطقم/);
  assert.deepEqual(ask.buttons.map((b) => b.id), [`un:${req.code}:piece`, `un:${req.code}:set`]);
  await staffSends(button(STAFF, "sp2", `un:${req.code}:set`), [{ text: "متوفر في حي النرجس، السعر 450 ريال للطقم." }]);
  assert.deepEqual((await reqs.getRequest(req.code)).reply.price, { amount: 450, unit: "set" });
});

test("two branches, partial and alternative answers", async () => {
  await customerSays("بطارية كامري 2020", [submit({ category: "batteries", car_make: "Toyota", car_model: "Camry", car_year: 2020 }), { text: "أتأكد." }]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  await staffSends(text(STAFF, "s2", `${req.code} متوفر في النرجس والعارض`), [{ text: "متوفرة في فرعين، النرجس والعارض." }]);
  assert.deepEqual((await reqs.getRequest(req.code)).reply.branches.map((b) => b.slug).sort(), ["al-arid", "al-narjis-14", "al-narjis-15"]);
  const r2 = await reqs.createRequest({ phone: CUSTOMER, category: "oils", payload: { product_description: "5W-30" } });
  await staffSends(text(STAFF, "s3", `${r2.code} عندنا بديل بماركة ثانية`), [{ text: "يوجد بديل بماركة ثانية، تبغى أحوّلك لموظف؟" }]);
  assert.equal((await reqs.getRequest(r2.code)).reply.status, "alternative");
});

test("voice answer from staff needs a written confirmation before reaching the customer", async () => {
  await customerSays("ابي كفرات 265/50R22", [submit({ category: "tires", size: "265/50R22", size_source: "customer" }), { text: "أتأكد." }]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  const llm = scriptedLlm([]);
  const msg = { id: "v1", from: STAFF, type: "audio", audio: { id: "a1" } };
  await handleStaffMessage({ message: msg, staffPhone: STAFF, deps: { llm, transcribe: async () => `${req.code} متوفر النرجس 450 للحبة`, run: (p) => runPhone(p, { debounceMs: 0, sleep: async () => {} }) } });
  assert.equal((await reqs.getRequest(req.code)).status, "open", "not answered yet");
  const confirm = sent.at(-1);
  assert.deepEqual(confirm.buttons.map((b) => b.id), [`cf:${req.code}:yes`, `cf:${req.code}:no`]);
  await staffSends(button(STAFF, "cf", `cf:${req.code}:yes`), [{ text: "متوفر في حي النرجس بسعر 450 ريال للحبة." }]);
  assert.equal((await reqs.getRequest(req.code)).status, "answered");
  assert.equal((await reqs.getRequest(req.code)).reply.source, "voice");
});

test("staff never get a customer-style reply and never become a customer job", async () => {
  const out = await processPayload(text(STAFF, "x1", "هلا"));
  assert.deepEqual(out.phones, []);
  assert.equal(jobs._memJobs().length, 0);
});

test("incomplete submit is refused with a readable error; invented sizes are refused", async () => {
  const llm = await customerSays("ابي كفرات", [
    submit({ category: "tires" }),
    (r) => (assert.match(JSON.parse(r.messages.at(-1).content).error, /size, or car_make/), submit({ category: "tires", size: "205/55R16", size_source: "customer" })),
    (r) => (assert.match(JSON.parse(r.messages.at(-1).content).error, /not written by the customer/), { text: "وش مقاس كفراتك؟" }),
  ]);
  assert.equal((await reqs.listRequests({ phone: CUSTOMER })).length, 0);
  assert.equal(llm.calls.length, 3);
});

test("a duplicate submit does not alert staff twice", async () => {
  const a = { category: "oils", product_description: "زيت 5W-30" };
  await customerSays("ابي زيت 5W-30", [submit(a), submit(a), { text: "أتأكد." }]);
  assert.equal((await reqs.listRequests({ phone: CUSTOMER })).length, 1);
  assert.equal(sent.filter((s) => s.buttons).length, 1);
});

test("timers: backup reminded, customer told honestly, request expires", async () => {
  await customerSays("ابي زيت 5W-30", [submit({ category: "oils", product_description: "زيت 5W-30" }), { text: "أتأكد." }]);
  const [req] = await reqs.listRequests({ phone: CUSTOMER });
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  Object.assign(req, { created_at: ago(11) });
  sent.length = 0;
  let r = await tickRequests({ run: async () => {} });
  assert.equal(r.reminded, 1);
  assert.equal(sent.at(-1).to, "966522222222");
  Object.assign(req, { created_at: ago(31) });
  r = await tickRequests({ run: async () => {} });
  assert.equal(r.honest, 1);
  Object.assign(req, { created_at: ago(241) });
  r = await tickRequests({ run: async () => {} });
  assert.equal(r.expired, 1);
  assert.equal((await reqs.getRequest(req.code)).status, "expired");
  assert.match(sent.at(-1).body, /انتهت مدته/);
});

test("customer window closed: reply is not lost silently, staff is told", async () => {
  await customerSays("هلا", [{ text: "هلا والله" }]);
  const { windowClosedHook } = await import("../agent/ownerhooks.js");
  await windowClosedHook(CUSTOMER, { text: { body: "الرد" } });
  assert.match(sent.at(-1).body, /نافذة الـ24/);
});

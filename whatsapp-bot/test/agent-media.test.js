import test from "node:test";
import assert from "node:assert/strict";

process.env.DRY_RUN = "1";
process.env.AGENT_MODE = "live";
process.env.AGENT_DEBOUNCE_MS = "0";
process.env.OPENAI_MODEL_AGENT = "test-agent";
process.env.STAFF_PRIMARY_NUMBER = "966511111111";

const { processPayload } = await import("../api/webhook.js");
const store = await import("../lib/store.js");
const jobs = await import("../agent/jobs.js");
const reqs = await import("../agent/requests.js");
const { setMediaBackend } = await import("../agent/media.js");
const { scriptedLlm } = await import("../agent/llm.js");
const { bootAgent } = await import("../agent/boot.js");
const { runPhone } = await import("../agent/worker.js");
const { setChannel } = await import("../agent/staffchannel.js");

const C = "966500000002";
const out = [];
setChannel({ send: async () => ({ ok: true }), text: async () => ({ ok: true }), buttons: async () => ({ ok: true, waMessageId: "w1" }) });
const msg = (extra) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: {}, contacts: [{ wa_id: C, profile: { name: "T" } }], messages: [{ id: `m${Math.random()}`, from: C, ...extra }] } }] }] });

async function send(extra, steps) {
  const llm = scriptedLlm(steps);
  bootAgent({ llm, force: true, onRun: ({ run }) => run.texts.forEach((t) => out.push(t)) });
  const r = await processPayload(msg(extra));
  for (const p of r.phones) await runPhone(p, { debounceMs: 0, sleep: async () => {} });
  return { llm, r };
}
const lastUser = (llm) => llm.calls[0].messages.filter((m) => m.role === "user").at(-1).content;

test.beforeEach(() => { store._resetMemory(); jobs._resetJobs(); reqs._resetRequests(); out.length = 0; setMediaBackend({ download: async () => ({ buffer: Buffer.alloc(2000), mime: "audio/ogg" }) }); });

test("voice note: transcript is stored with the voice label and confirmed before sending", async () => {
  setMediaBackend({ transcribe: async () => "ابي كفرات ٢٦٥/٥٠ آر ٢٢ دنلوب" });
  const { llm } = await send({ type: "audio", audio: { id: "a1" } }, [{ text: "265/50R22 دنلوب صح؟ وش حيّك؟" }]);
  assert.match(lastUser(llm), /من رسالة صوتية/);
  assert.match(lastUser(llm), /ابي كفرات/);
  assert.equal(out.at(-1), "265/50R22 دنلوب صح؟ وش حيّك؟");
  assert.equal((await reqs.listRequests({ phone: C })).length, 0, "no request before confirmation");
});

test("voice note: empty transcript and too-long audio ask the customer to write", async () => {
  setMediaBackend({ transcribe: async () => "" });
  let { llm } = await send({ type: "audio", audio: { id: "a2" } }, [{ text: "ما وضح لي الصوت، تقدر تكتب طلبك؟" }]);
  assert.match(lastUser(llm), /غير مفهومة/);
  store._resetMemory(); jobs._resetJobs();
  setMediaBackend({ download: async () => ({ buffer: Buffer.alloc(1_000_000), mime: "audio/ogg" }), transcribe: async () => "نص" });
  ({ llm } = await send({ type: "audio", audio: { id: "a3" } }, [{ text: "الرسالة طويلة، تقدر تكتب لي طلبك؟" }]));
  assert.match(lastUser(llm), /طويلة جداً/);
});

test("photo: the size read from the photo is shown to the agent as machine-read and to be confirmed", async () => {
  setMediaBackend({ readImage: async () => ({ kind: "tire_sidewall", size: "255/55 R19", brand: "Michelin", battery_spec: null, confidence: "high", summary: "" }) });
  const { llm } = await send({ type: "image", image: { id: "i1" } }, [{ text: "المقاس اللي بالصورة 255/55R19 ميشلان، صح؟" }]);
  assert.match(lastUser(llm), /قراءة آلية: المقاس 255\/55R19/);
  assert.match(lastUser(llm), /أكّد المقاس/);
  assert.match(out.at(-1), /255\/55R19/); // allowed: the size comes from the customer's photo
});

test("photo: unreadable, unrelated and complaint photos", async () => {
  setMediaBackend({ readImage: async () => ({ kind: "tire_sidewall", size: null, brand: null, battery_spec: null, confidence: "low", summary: "" }) });
  let r = await send({ type: "image", image: { id: "i2" } }, [{ text: "الصورة مو واضحة، ممكن تصور جنب الكفر؟" }]);
  assert.match(lastUser(r.llm), /صورة أوضح/);
  store._resetMemory(); jobs._resetJobs();
  setMediaBackend({ readImage: async () => ({ kind: "unrelated", size: null, brand: null, battery_spec: null, confidence: "high", summary: "" }) });
  r = await send({ type: "image", image: { id: "i3" } }, [{ text: "ما أقدر أخدمك بهالصورة، كيف أساعدك بالسيارة؟" }]);
  assert.match(lastUser(r.llm), /لا علاقة/);
  store._resetMemory(); jobs._resetJobs();
  setMediaBackend({ readImage: async () => ({ kind: "visual_complaint", size: null, brand: null, battery_spec: null, confidence: "high", summary: "كفر متآكل" }) });
  r = await send({ type: "image", image: { id: "i4" } }, [{ text: "آسف، أحوّلك لموظف." }]);
  assert.match(lastUser(r.llm), /شكوى بصرية/);
});

test("media failures never throw: the customer is asked to write", async () => {
  setMediaBackend({ download: async () => { throw new Error("graph down"); } });
  const { llm } = await send({ type: "audio", audio: { id: "a9" } }, [{ text: "تقدر تكتب لي؟" }]);
  assert.match(lastUser(llm), /تعذّرت/);
});

test("location goes to the nearest-branch tool", async () => {
  const { llm } = await send({ type: "location", location: { latitude: 24.85, longitude: 46.62 } }, [
    { toolCalls: [{ id: "l", name: "find_nearest_branches", args: { lat: 24.85, lng: 46.62 } }] },
    { text: "هذا أقرب فرع لك." },
  ]);
  assert.match(lastUser(llm), /lat=24\.85/);
  assert.equal(out.at(-1), "هذا أقرب فرع لك.");
});

test("file, sticker, video, contact: short polite ask, no content processing; reactions are ignored", async () => {
  for (const type of ["document", "video", "sticker", "contacts"]) {
    store._resetMemory(); jobs._resetJobs();
    const { llm } = await send({ type, [type]: {} }, [{ text: "ما أقدر أفتح هذا، اكتب لي طلبك أو أرسل صورة؟" }]);
    assert.match(lastUser(llm), /لا أعالج المحتوى/);
  }
  const r = await send({ type: "reaction", reaction: { emoji: "👍" } }, []);
  assert.deepEqual(r.r.phones, []);
});

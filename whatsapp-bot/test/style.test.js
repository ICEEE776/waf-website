/* The approved reply style (2026-12-17): dialect, no buttons in normal replies, the agent button
   only when needed, map link per branch, lists for more than 3 choices, one question per reply,
   nothing invented. Run: npm test (no network, no keys). */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.SUPABASE_URL;
process.env.DRY_RUN = "1";
process.env.STAFF_ALERT_NUMBER = "966500000000";

const logs = [];
console.log = (...a) => logs.push(a.join(" "));

const { handleIncoming } = await import("../lib/bot.js");
const { site } = await import("../lib/catalog.js");
const { config } = await import("../lib/config.js");
const { _resetMemory } = await import("../lib/store.js");
const { readTireSize } = await import("../lib/nlu.js");

beforeEach(() => {
  _resetMemory();
  logs.length = 0;
});

let n = 0;
const phone = () => `9665000${String(++n).padStart(5, "0")}`;
const say = (p, body) => handleIncoming({ phone: p, message: { id: crypto.randomUUID(), type: "text", text: { body } } });
const press = (p, id) =>
  handleIncoming({ phone: p, message: { id: crypto.randomUUID(), type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: id } } } });
const send = (p, type, extra = {}) => handleIncoming({ phone: p, message: { id: crypto.randomUUID(), type, [type]: extra } });

const bodies = (r) => r.map((m) => m.text?.body ?? m.interactive?.body?.text ?? "").join("\n");
const buttonIds = (r) => r.flatMap((m) => m.interactive?.action?.buttons?.map((b) => b.reply.id) ?? []);
const hasHuman = (r) => buttonIds(r).includes("menu_human");
const noInteractive = (r) => r.every((m) => m.type === "text");
const questions = (r) => (bodies(r).match(/[؟?]/g) ?? []).length;

test("greetings: salam answered in full, other greetings warm, no buttons, 24 hours, never حي السلام", async () => {
  for (const g of ["السلام عليكم", "سلام عليكم ورحمة الله", "السلام عليكم ورحمة الله وبركاته"]) {
    const r = await say(phone(), g);
    assert.ok(noInteractive(r), g);
    assert.match(bodies(r), /^وعليكم السلام ورحمة الله وبركاته، ارحب حياك، كيف ممكن أخدمك؟ أمر/, g);
    assert.match(bodies(r), /إطارات.*بطاريات.*24 ساعة/s, g);
    assert.doesNotMatch(bodies(r), /حي السلام/, g);
  }
  for (const g of ["هلا", "مرحبا", "هلا والله", "hello", "hi"]) {
    const r = await say(phone(), g);
    assert.ok(noInteractive(r), g);
    assert.equal(questions(r), 1, g);
  }
});

test("salam with a request: answers the salam, then the request", async () => {
  const r = await say(phone(), "السلام عليكم ابغى كفرات");
  assert.match(bodies(r), /^وعليكم السلام ورحمة الله وبركاته، ارحب حياك\.\nأبشر، الإطارات عندنا/);
});

test("tyres and batteries in dialect: confirms, asks car and model, no buttons", async () => {
  for (const [msg, name] of [
    ["ابغى كفرات", "الإطارات"],
    ["ابي تواير", "الإطارات"],
    ["ودي اغير الكفرات", "الإطارات"],
    ["عندكم اطارات؟", "الإطارات"],
    ["ابي بطاريه", "البطاريات"],
    ["بغيت بطريه", "البطاريات"],
  ]) {
    const r = await say(phone(), msg);
    assert.ok(noInteractive(r), msg);
    assert.match(bodies(r), new RegExp(`أبشر، ${name} عندنا.*وش نوع سيارتك وموديلها؟`), msg);
    assert.equal(questions(r), 1, msg);
  }
  const en = await say(phone(), "I need a battery");
  assert.match(bodies(en), /Sure, we do batteries.*What's your car's make and model\?/);
});

test("after the car: what exactly (a list, more than 3 choices), and the car question is not asked again", async () => {
  const p = phone();
  await say(p, "ابغى كفرات");
  const r = await say(p, "كامري 2020");
  assert.equal(r[0].interactive.type, "list");
  assert.ok(r[0].interactive.action.sections[0].rows.length > 3 && r[0].interactive.action.sections[0].rows.length <= 10);
  assert.doesNotMatch(bodies(r), /نوع سيارتك/);
  const r2 = await press(p, "svc:tire-sales");
  assert.doesNotMatch(bodies(r2), /نوع سيارتك|وش تحتاج/);
  assert.match(bodies(r2), /وش الحي اللي أنت فيه؟/);
  const r3 = await say(p, "ما ادري");
  assert.doesNotMatch(bodies(r3), /وش الحي اللي أنت فيه؟/);
});

test("partial tyre size: explains the format with no numbers, branch checks it, agent button", async () => {
  for (const msg of ["مقاسها 17", "كفرات مقاس ١٧", "205/55", "ابي كفر R17", "17 انش"]) {
    const p = phone();
    await say(p, "ابغى كفرات");
    const r = await say(p, msg);
    const b = bodies(r);
    assert.match(b, /العرض\/الارتفاع ثم القطر/, msg);
    assert.match(b, /الفرع يتأكد من المقاس قبل التركيب/, msg);
    assert.doesNotMatch(b, /\d/, `${msg}: no suggested numbers`);
    assert.ok(hasHuman(r), msg);
  }
  assert.equal(readTireSize("205/55R16").complete, true);
  assert.equal(readTireSize("مقاسها 17").complete, false);
  assert.equal(readTireSize("ابي كفرات"), null);
});

test("full tyre size: repeats only what the customer wrote, no availability promise", async () => {
  const p = phone();
  const r = await say(p, "عندكم كفرات 265/65R17");
  assert.match(bodies(r), /\(265\/65R17\)/);
  assert.match(bodies(r), /التوفر يأكده لك الموظف/);
  assert.ok(hasHuman(r));
});

test("district with a branch: «فرع n – حي X», 24 hours, its services, map link, agent button; no address or distance", async () => {
  const r = await say(phone(), "انا في القيروان");
  const cards = r.filter((m) => m.interactive?.type === "cta_url");
  assert.equal(cards.length, 2, "Al-Qayrawan has branch 2 within 5 km");
  const first = cards[0].interactive.body.text;
  assert.match(first, /فرع 1 – حي القيروان/);
  assert.match(first, /شغال 24 ساعة/);
  assert.match(first, /الخدمات: إطارات، بطاريات، زيوت، ميزان وترصيص/);
  assert.doesNotMatch(bodies(r), /كم\b|km|طريق الملك فهد|13531/);
  for (const c of cards) {
    assert.equal(c.interactive.action.parameters.display_text, "الموقع على الخريطة");
    assert.match(c.interactive.action.parameters.url, /^https:\/\//);
  }
  assert.ok(hasHuman(r));
  assert.match(cards[1].interactive.body.text, /وفيه فرع قريب ثاني:\n📍 \*فرع 2 – حي العارض\*/);
});

test("second branch only when close: Al-Narjis has no other branch within 5 km", async () => {
  const r = await say(phone(), "حي النرجس");
  assert.equal(r.filter((m) => m.interactive?.type === "cta_url").length, 1);
  assert.match(bodies(r), /فرع 3 – حي النرجس/);
});

test("district without a branch: no guessed branch, asks for the location 📍", async () => {
  for (const msg of ["انا في الملقا", "ابي بطارية وانا بالملقا", "حي الياسمين"]) {
    const r = await say(phone(), msg);
    assert.equal(r.filter((m) => m.interactive?.type === "cta_url").length, 0, msg);
    assert.match(bodies(r), /ما عندنا فرع في حي .*أرسل موقعك 📍/, msg);
    assert.ok(hasHuman(r), msg);
  }
});

test("out of scope (tea, coffee): kind answer, no confirmed info, agent button", async () => {
  for (const msg of ["عندكم شاهي؟", "فيه قهوة بالفرع؟", "do you serve tea?"]) {
    const r = await say(phone(), msg);
    assert.match(bodies(r), /خارج اللي أقدر أساعدك فيه|outside what I can help with/, msg);
    assert.doesNotMatch(bodies(r), /ضيافة|نقدم (الشاي|القهوة)/, msg);
    assert.ok(hasHuman(r), msg);
  }
});

test("unclear or unrelated messages: services listed from the site data, no invented answer, agent button", async () => {
  for (const msg of ["ؤؤ", "عندي مشكلة", "xyz"]) {
    const r = await say(phone(), msg);
    assert.match(bodies(r), /ما فهمت عليك|didn't quite get/, msg);
    assert.match(bodies(r), /إطارات|tires/i, msg);
    assert.doesNotMatch(bodies(r), /\.\./, msg);
    assert.ok(hasHuman(r), msg);
  }
});

test("roadside help in dialect: the five services and the van number (call + WhatsApp) from site.json", async () => {
  for (const msg of ["سيارتي طفت بالطريق", "بنشرت على الطريق", "البطارية ماتت وابي احد يجيني", "my car broke down"]) {
    const r = await say(phone(), msg);
    const b = bodies(r);
    assert.ok(b.includes(site.contact.roadside.display), msg);
    assert.match(b, /اتصال وواتساب|Call or WhatsApp/, msg);
    assert.ok(noInteractive(r), msg);
  }
});

test("towing, fuel, unlocking: not offered, and never named in the reply", async () => {
  for (const msg of ["ابي سطحة", "خلص البنزين", "تقدرون تسحبون سيارتي؟", "نسيت المفتاح داخل السيارة", "I need a tow"]) {
    const b = bodies(await say(phone(), msg));
    assert.match(b, /ما نقدمها|not a service we offer/, msg);
    assert.doesNotMatch(b, /سطح|ونش|سحب|بنزين|وقود|مفتاح|فتح|tow|fuel|unlock/i, msg);
    assert.ok(b.includes(site.contact.roadside.display), msg);
  }
});

test("price, stock, size, appointments, offers: no answer invented, agent button", async () => {
  for (const msg of ["بكم الكفر؟", "متوفر عندكم؟", "وش المقاس المناسب لسيارتي؟", "ابي احجز موعد", "فيه عروض؟", "how much is a battery?"]) {
    const r = await say(phone(), msg);
    assert.match(bodies(r), /ما عندي معلومة مؤكدة|don't have confirmed information/, msg);
    assert.doesNotMatch(bodies(r), /ريال|SAR|\d/, msg);
    assert.ok(hasHuman(r), msg);
  }
});

test("hours: 24 hours from branches.json, no buttons", async () => {
  for (const msg of ["متى تفتحون؟", "دوامكم كم؟", "فاتحين الحين؟"]) {
    const r = await say(phone(), msg);
    assert.match(bodies(r), /24 ساعة/, msg);
    assert.ok(noInteractive(r), msg);
  }
});

test("brands: only from brands.json, stock confirmed by staff, never 'authorised dealer'", async () => {
  const r = await say(phone(), "عندكم ميشلان؟");
  assert.match(bodies(r), /ميشلان من الماركات اللي نتعامل معها/);
  assert.ok(hasHuman(r));
  const r2 = await say(phone(), "عندكم كفرات ماكسس؟");
  assert.doesNotMatch(bodies(r2), /من الماركات اللي نتعامل معها/);
});

test("voice note or photo: polite hand-off to staff, then the bot stays quiet", async () => {
  for (const type of ["audio", "image"]) {
    const p = phone();
    const r = await send(p, type, { id: "media-1" });
    assert.match(bodies(r), type === "audio" ? /رسالتك الصوتية/ : /الصورة/);
    assert.match(bodies(r), /حوّلتك لموظف/);
    assert.ok(bodies(r).includes(site.contact.customerService.display));
    assert.deepEqual(await say(p, "هلا"), []);
  }
});

test("no staff alert configured: the bot does not go quiet and gives the customer-service number", async () => {
  const saved = config.staffAlertNumber;
  config.staffAlertNumber = "";
  try {
    const p = phone();
    const r = await say(p, "ابي اكلم موظف");
    assert.ok(bodies(r).includes(site.contact.customerService.display));
    assert.doesNotMatch(bodies(r), /حوّلت/);
    assert.notDeepEqual(await say(p, "هلا"), []);
  } finally {
    config.staffAlertNumber = saved;
  }
});

test("staff alert: summary has only what the customer said (service, car, size, district)", async () => {
  const p = phone();
  await say(p, "ابغى كفرات");
  await say(p, "كامري 2020");
  logs.length = 0;
  const r = await press(p, "menu_human");
  assert.match(bodies(r), /حوّلت محادثتك لموظف/);
  const alert = logs.find((l) => l.includes("[whatsapp:dry-run]") && l.includes('"to":"966500000000"'));
  assert.ok(alert, "alert sent to the staff number");
  assert.match(alert, /الخدمة: الإطارات/);
  assert.match(alert, /السيارة: كامري 2020/);
  assert.doesNotMatch(alert, /المقاس|الحي/);
});

test("typed القائمة still works: a list of the nine areas + talk to an agent", async () => {
  const r = await say(phone(), "القائمة");
  const rows = r[0].interactive.action.sections.flatMap((s) => s.rows);
  assert.equal(r[0].interactive.type, "list");
  assert.ok(rows.length <= 10);
  assert.ok(rows.some((row) => row.id === "menu_human"));
});

test("whole conversations: nothing invented, numbers from site.json, buttons only agent or map, WhatsApp limits", async () => {
  const p = phone();
  const all = [];
  for (const msg of ["السلام عليكم", "ابي بطارية", "هايلكس 2018", "عندكم شاهي؟", "انا في اليرموك", "بكم؟", "متى تفتحون", "my car broke down"]) {
    all.push(...(await say(p, msg)));
  }
  const b = bodies(all);
  assert.doesNotMatch(b, /ريال|SAR|وكيل معتمد|authori[sz]ed dealer|ضيافة/);
  for (const num of b.match(/05\d{8}/g) ?? []) {
    assert.ok([site.contact.customerService.display, site.contact.roadside.display].includes(num), num);
  }
  for (const id of buttonIds(all)) assert.equal(id, "menu_human");
  for (const m of all) {
    for (const btn of m.interactive?.action?.buttons ?? []) assert.ok(btn.reply.title.length <= 20);
    const label = m.interactive?.action?.parameters?.display_text;
    if (label) assert.ok(label.length <= 20, label);
    for (const s of m.interactive?.action?.sections ?? []) for (const row of s.rows) assert.ok(row.title.length <= 24);
  }
});

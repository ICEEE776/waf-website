/* Run: npm test   (no network, no keys: uses keyword rules and in-memory state) */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

delete process.env.OPENAI_API_KEY;
delete process.env.SUPABASE_URL;
process.env.DRY_RUN = "1";
process.env.STAFF_ALERT_NUMBER = "966500000000"; // staff alerts go to the dry-run log
console.log = () => {}; // keep the dry-run and request logs out of the test output

const { findDistrict, findDistrictInText, nearestBranches } = await import("../lib/geo.js");
const { branches, domains } = await import("../lib/catalog.js");
const { isValidSignature } = await import("../lib/whatsapp.js");
const { handleIncoming, staffReplied } = await import("../lib/bot.js");
const { understandWithRules } = await import("../lib/nlu.js");
const { _resetMemory } = await import("../lib/store.js");
const { detectLang } = await import("../lib/text.js");

beforeEach(() => _resetMemory());

const say = (phone, body) => handleIncoming({ phone, message: { id: crypto.randomUUID(), type: "text", text: { body } } });
const press = (phone, id) =>
  handleIncoming({ phone, message: { id: crypto.randomUUID(), type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: id } } } });
const allText = (replies) => JSON.stringify(replies);

test("district names: spelling, prefix, typos, English", () => {
  for (const name of ["الملقا", "حي الملقا", "ملقا", "الملقى", "Al Malqa", "malqa"]) {
    assert.equal(findDistrict(name)?.ar, "الملقا", name);
  }
  assert.equal(findDistrict("النرجس")?.ar, "النرجس");
  assert.equal(findDistrict("narjis")?.ar, "النرجس");
  assert.equal(findDistrict("زززز"), null);
  assert.equal(findDistrictInText("ابي اغير بطاريه وانا في الملقا")?.ar, "الملقا");
  assert.equal(findDistrictInText("ابي اغير بطاريه"), null);
});

test("nearest branch is the closest by coordinates", () => {
  const [b] = nearestBranches({ lat: 24.8826, lng: 46.6331 }, branches);
  const manual = branches
    .map((x) => ({ x, d: (x.lat - 24.8826) ** 2 + (x.lng - 46.6331) ** 2 }))
    .sort((p, q) => p.d - q.d)[0].x;
  assert.equal(b.slug, manual.slug);
});

test("Meta signature check", () => {
  const body = '{"a":1}';
  const sig = "sha256=" + crypto.createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(isValidSignature(body, sig, "s3cret"), true);
  assert.equal(isValidSignature(body + " ", sig, "s3cret"), false);
  assert.equal(isValidSignature(body, sig, "other"), false);
  assert.equal(isValidSignature(body, undefined, "s3cret"), false);
  assert.equal(isValidSignature(body, sig, ""), false);
});

/* Changed with the approved reply style (2026-12-17): the welcome is plain text, no buttons. */
test("first hello gets the welcome, as text with no buttons", async () => {
  const r = await say("1", "السلام عليكم");
  assert.equal(r.length, 1);
  assert.equal(r[0].type, "text");
  assert.match(r[0].text.body, /^وعليكم السلام ورحمة الله وبركاته، ارحب حياك، كيف ممكن أخدمك؟ أمر/);
  assert.match(r[0].text.body, /24 ساعة/);
});

test("English customer gets English replies", async () => {
  assert.equal(detectLang("hello"), "en");
  const r = await say("2", "hello");
  assert.match(r[0].text.body, /welcome!.*How can I help you/i);
});

/* Changed (2026-12-17): a district is matched by name with our branches only, so the example
   uses a district that has a branch (Al-Malqa has none: the bot asks for the location 📍). */
test("service + district in one sentence → branch card", async () => {
  const r = await say("3", "ابي اغير بطارية وانا في القيروان");
  const card = r.find((m) => m.interactive?.type === "cta_url");
  assert.ok(card, "has a map button");
  assert.match(card.interactive.body.text, /فرعنا في حيّك/);
  assert.match(card.interactive.body.text, /استبدال البطارية/);
  // The branch's own Google Maps link (mapsUrl) when it has one, else a search by coordinates.
  assert.match(card.interactive.action.parameters.url, /^https:\/\/(www\.google\.com\/maps|maps\.app\.goo\.gl)\//);
});

test("nearest-branch button, then a district name", async () => {
  await say("4", "السلام عليكم");
  const ask = await press("4", "menu_branch");
  assert.match(allText(ask), /اسم الحي/);
  const r = await say("4", "النرجس");
  assert.ok(r.some((m) => m.interactive?.type === "cta_url"));
});

test("shared location → nearest branch", async () => {
  await say("5", "هلا");
  const r = await handleIncoming({ phone: "5", message: { id: "x5", type: "location", location: { latitude: 24.88, longitude: 46.63 } } });
  assert.ok(r.some((m) => m.interactive?.type === "cta_url"));
});

test("unknown district → asks for location, no guess", async () => {
  await say("6", "هلا");
  await press("6", "menu_branch");
  const r = await say("6", "زززز");
  assert.match(allText(r), /ما قدرت أحدد الحي/);
});

test("prices are never invented: offer a person", async () => {
  await say("7", "هلا");
  const r = await say("7", "بكم تغيير الزيت؟");
  assert.match(allText(r), /ما عندي معلومة مؤكدة/);
  assert.doesNotMatch(allText(r), /ريال|SAR/);
});

test("services button lists every visible area from the site data", async () => {
  await say("8", "هلا");
  const r = await press("8", "menu_services");
  const rows = r[0].interactive.action.sections[0].rows;
  assert.equal(rows.length, Math.min(domains.length, 10));
  for (const row of rows) assert.ok(row.title.length <= 24 && (row.description ?? "").length <= 72);
});

test("hand-off: bot goes quiet until the customer types القائمة", async () => {
  await say("9", "هلا");
  const h = await press("9", "menu_human");
  assert.match(allText(h), /حوّلت محادثتك لموظف/);
  assert.deepEqual(await say("9", "متى تفتحون؟"), []);
  const back = await say("9", "القائمة");
  assert.equal(back[0].interactive.type, "list"); // changed (2026-12-17): the menu is a list now
});

test("staff reply from the Business app (echo) silences the bot", async () => {
  await say("10", "هلا");
  await staffReplied("10");
  assert.deepEqual(await say("10", "ابي بطارية"), []);
});

test("rules understand dialect intents", () => {
  assert.equal(understandWithRules("ابي اكلم موظف").intent, "human");
  assert.equal(understandWithRules("وين اقرب فرع").intent, "find_branch");
  // Tinting now lives on the car-accessories page (one page per service area).
  assert.equal(understandWithRules("عندكم تظليل؟").domain, "car-accessories");
  assert.equal(understandWithRules("عندكم تظليل؟").service, "window-tinting");
});

test("the bot knows only the site's nine pages, and nothing about towing, fuel delivery or unlocking", async () => {
  const pages = (await import("../../src/data/service-pages.json", { with: { type: "json" } })).default.pages;
  assert.deepEqual(domains.map((d) => d.slug).sort(), pages.map((p) => p.slug).sort());
  const fs = await import("node:fs");
  const words = fs.readFileSync(new URL("../lib/catalog.js", import.meta.url), "utf8") + JSON.stringify(domains);
  for (const re of [/سطح[هة]/, /ونش/, /\btow/i, /سحب\s*(ال)?(مركب|سيار)/, /توصيل\s*(ال)?وقود/, /fuel\s+delivery/i, /lock[\s-]?out/i]) {
    assert.doesNotMatch(words, re);
  }
});

test("all button titles fit WhatsApp's 20-character limit", async () => {
  const replies = [...(await say("11", "هلا")), ...(await say("12", "hello")), ...(await say("11", "ابي بطارية في النرجس"))];
  for (const m of replies) {
    for (const b of m.interactive?.action?.buttons ?? []) assert.ok(b.reply.title.length <= 20, b.reply.title);
    const label = m.interactive?.action?.parameters?.display_text;
    if (label) assert.ok(label.length <= 20, label);
  }
});

/* "Which branch offers X?": one check per service group, from branches.json + service-groups.json.
   The expected branch numbers are the owner's list, written here on purpose so a data
   mistake shows up as a failing test. */
const { branchesFor } = await import("../lib/catalog.js");
const numbers = (list) => list.map((b) => b.number).sort((a, b) => a - b);

for (const [group, service, expected] of [
  ["tires", "tire-sales", [1, 2, 3, 10, 12, 13, 15, 17, 21]],
  ["tires (puncture repair)", "plug-patch-repair", [1, 2, 3, 10, 12, 13, 15, 17, 21]],
  ["batteries", "battery-replacement", [1, 2, 3, 10, 12, 13, 15, 17, 21]],
  ["oils", "engine-oil", [1, 2, 3, 10, 12, 13, 17, 21]],
  ["balance (balancing)", "wheel-balancing", [1, 2, 3, 12, 17, 21]],
  ["balance (alignment)", "electronic-wheel-alignment", [1, 2, 3, 12, 17, 21]],
  ["accessories", "window-tinting", [1, 6, 10, 21]],
]) {
  test(`which branch offers ${group}?`, () => {
    const { list, confirmed } = branchesFor(service);
    assert.equal(confirmed, true);
    assert.deepEqual(numbers(list), expected);
  });
}

test("roadside assistance and wheels are not per branch: every branch, not confirmed", () => {
  for (const service of ["roadside-tire-change", "wheel-sales"]) {
    const { list, confirmed } = branchesFor(service);
    assert.equal(confirmed, false);
    assert.equal(list.length, branches.length);
  }
});

test("tinting near Al-Narjis → a branch that offers accessories, marked available, open 24 hours", async () => {
  const r = await say("21", "ابي تظليل وانا في النرجس");
  const card = r.find((m) => m.interactive?.type === "cta_url");
  assert.ok(card, "has a map button");
  const body = card.interactive.body.text;
  assert.match(body, /فرع (1|21) – حي (العارض|المهدية)/);
  assert.match(body, /متوفرة في هذا الفرع/);
  assert.match(body, /24 ساعة/);
  assert.doesNotMatch(body, /تواصل مع الفرع للتأكد/);
});

test("rate limit: the 9th message in a minute from one number gets no reply; other numbers are not affected", async () => {
  const { isOverLimit } = await import("../lib/store.js");
  const results = [];
  for (let i = 0; i < 10; i++) results.push(await isOverLimit("966511111111"));
  assert.deepEqual(results, [false, false, false, false, false, false, false, false, true, true]);
  assert.equal(await isOverLimit("966522222222"), false);
});

test("blue ticks: no read receipt while a person handles the chat, unless the bot answers", async () => {
  const { processPayload } = await import("../api/webhook.js");
  const sent = [];
  const orig = console.log;
  console.log = (...a) => sent.push(a.join(" "));
  const payload = (id, body) => ({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "" }, contacts: [], messages: [{ id, from: "966533333333", type: "text", text: { body } }] } }] }],
  });
  try {
    await staffReplied("966533333333"); // a person took over
    await processPayload(payload("wamid.quiet", "ابي كفرات"));
    assert.ok(!sent.some((l) => l.includes('"status":"read"')), "no read receipt while quiet");
    await processPayload(payload("wamid.menu", "القائمة")); // bot answers again
    assert.ok(sent.some((l) => l.includes('"status":"read"')), "read receipt once the bot answers");
  } finally {
    console.log = orig;
  }
});

test("two quick messages from one customer are handled one after the other, not at the same time", async () => {
  const { withLock } = await import("../lib/store.js");
  const order = [];
  const job = (name, ms) => () => withLock("966544444444", async () => {
    order.push(`${name}:start`);
    await new Promise((r) => setTimeout(r, ms));
    order.push(`${name}:end`);
  });
  await Promise.all([job("a", 30)(), job("b", 1)()]);
  assert.deepEqual(order, ["a:start", "a:end", "b:start", "b:end"]);
});

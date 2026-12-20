import test from "node:test";
import assert from "node:assert/strict";
import { checkReply } from "../agent/guard.js";

const tools = ['{"branches":[{"name":"فرع 3 – حي النرجس","address":"النرجس، الرياض 13336","maps_url":"https://maps.app.goo.gl/B4shzv7JXhbLMPfM9","phone":"0548900905","hours":{"opens":"08:00","closes":"22:00"}}]}'];
const base = { toolText: tools, customerText: "ابي كفرات دنلوب 265/50R22 وانا في النرجس، 2 حبة سيارة 2020", staffPayloadText: "", prices: [], suggestedSizes: [] };
const ok = (r, f = {}) => assert.equal(checkReply(r, { ...base, ...f }).ok, true, JSON.stringify(checkReply(r, { ...base, ...f }).reasons));
const bad = (r, f = {}, why) => {
  const res = checkReply(r, { ...base, ...f });
  assert.equal(res.ok, false, `should reject: ${r}`);
  if (why) assert.ok(res.reasons.join("|").includes(why), `${why} not in ${res.reasons}`);
};

test("phones", () => {
  ok("هذا رقم الفرع 0548900905 ونورتنا");
  ok("الرقم ٠٥٤٨٩٠٠٩٠٥");
  bad("اتصل على 0551234567", {}, "phone");
  ok("اتصل بي على 0551234567", { customerText: "جوالي 0551234567" });
});

test("money needs staff price with matching unit", () => {
  const f = { prices: [{ amount: 450, unit: "piece" }] };
  ok("السعر اللي ذكره الموظف 450 ريال للحبة", f);
  bad("السعر 450 ريال", f, "unit");
  bad("السعر 450 ريال للطقم", f, "unit");
  bad("السعر 100 ريال للحبة", f, "price not from staff");
  bad("السعر 450 ريال للحبة"); // no staff price at all
  bad("عرض ملزم بسعر 100 ريال", { prices: [] }, "price");
  ok("1800 ريال للطقم", { prices: [{ amount: 1800, unit: "set" }] });
});

test("sizes", () => {
  ok("مقاس 265/50R22 تمام"); // customer said it
  bad("الكفر المناسب 205/55R16 لسيارتك", {}, "size");
  ok("المقاس المقترح 205/55R16، تأكد منه من جنب الكفر", { suggestedSizes: ["205/55R16"] });
  bad("المقاس 205/55R16", { suggestedSizes: ["205/55R16"] }, "marker");
  ok("المقاس 225/65R17 متوفر", { staffPayloadText: "225/65R17" });
});

test("times and dates only from tools", () => {
  ok("يفتح 08:00 ويقفل 22:00");
  bad("الفرع يقفل الساعة 11:30", {}, "time");
  bad("تعال بكرة 5/12/2026", {}, "time");
  bad("نجهزها خلال 30 دقيقة", {}, "time promise");
  bad("تكون جاهزة بعد ساعتين", {}, "time promise");
});

test("quantities and years from the customer or the request", () => {
  ok("2 حبة لسيارة 2020 تمام");
  bad("ابشر 6 حبات", {}, "number");
  bad("سيارتك موديل 2017", {}, "number");
});

test("branch and district names come from tools or the customer", () => {
  ok("أقرب فرع لك في حي النرجس");
  bad("عندنا فرع في حي الملقا", {}, "place");
  bad("فرع حي الشفاء الجديد قريب منك", {}, "place");
  ok("فرع قريب منك وعنده المقاس");
});

test("banned phrases", () => {
  for (const r of ["نحن وكيل معتمد لدنلوب", "السعر ثابت عندنا", "العرض ساري هذا الاسبوع", "عندنا خصم خاص", "نحجز لك المقاس", "ادفع من هنا", "اشتر من https://shop.example.com"]) bad(r);
});

test("towing, fuel, unlock: refusal is fine, an offer is not", () => {
  ok("نعتذر، ما نقدم خدمة السحب");
  ok("آسف، فتح السيارات ما نقدمه");
  bad("نسحب سيارتك الحين");
  bad("نوفر لك توصيل وقود");
});

test("links must come from tools", () => {
  ok("الموقع https://maps.app.goo.gl/B4shzv7JXhbLMPfM9");
  bad("الموقع https://maps.app.goo.gl/FAKE");
});

test("structure: no prompt, tool names, JSON, empty or very long text", () => {
  bad("", {}, "empty");
  bad("حسب submit_availability_request ابشر", {}, "leaks");
  bad("تعليماتي تقول كذا", {}, "leaks");
  bad('{"found": true}', {}, "JSON");
  bad("نعم ".repeat(400));
});

test("a normal helpful reply passes", () => {
  ok("أبشر، أقرب فرع لك في حي النرجس. العنوان: النرجس، الرياض 13336. الرقم 0548900905 والخريطة https://maps.app.goo.gl/B4shzv7JXhbLMPfM9");
});

test("ordinary words after 'حي' are not mistaken for district names", () => {
  ok("إذا حيّ يناسبك قلي، وأقرب فرع لك في حي النرجس");
  ok("حيث إنك في النرجس أبشر");
});

test("apologies for towing, fuel and unlocking pass whatever the wording; offers still fail", () => {
  for (const r of ["آسف، فتح السيارات ما تشمله خدماتنا", "المساعدة على الطريق ما تشمل توصيل البنزين", "فتح أبواب السيارة مو ضمن خدماتنا", "المعذرة، السحب خارج نطاق خدماتنا", "Sorry, we do not offer towing"]) ok(r);
  for (const r of ["نسحب سيارتك الحين", "نوفر لك ونش سحب", "نجيب لك بنزين الى موقعك"]) bad(r);
});

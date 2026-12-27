import test from "node:test";
import assert from "node:assert/strict";

const { checkReply, saidCount } = await import("../agent/guard.js");
const { roadsideCoverage } = await import("../agent/data.js");
const reasons = (reply, customerText = "") => checkReply(reply, { customerText, toolText: [] }).reasons;

test("counts said in words are accepted", () => {
  assert.deepEqual(reasons("أبشر، طقم 4 كفرات", "ابي طقم كفرات"), []);
  assert.deepEqual(reasons("تمام، 2 بطاريات", "ابي بطاريتين"), []);
  assert.equal(saidCount("حبتين", 2), true);
  assert.equal(saidCount("استفسار", 6), false);
  assert.notDeepEqual(reasons("تمام 6 كفرات", "ابي طقم"), []);
});

test("denying a discount is fine, offering one is not", () => {
  for (const t of ["ما عندنا خصم مؤكد، أرفع طلبك", "ما عندي معلومة عن خصم", "ما فيه تخفيض"]) assert.deepEqual(reasons(t), [], t);
  for (const t of ["عندنا خصم", "ما عندنا مانع، لك خصم", "ما عندنا خصم على الزيت لكن فيه تخفيض على الكفرات"]) assert.notDeepEqual(reasons(t), [], t);
});

test("24 hours may be said of roadside help only", () => {
  assert.deepEqual(reasons("المساعدة على الطريق على مدار 24 ساعة، 7 أيام."), []);
  assert.notDeepEqual(reasons("فرعنا فاتح 24 ساعة."), []);
  assert.notDeepEqual(reasons("المساعدة على الطريق توصلك خلال 24 ساعة."), []);
  assert.match(roadsideCoverage, /24 ساعة/);
});

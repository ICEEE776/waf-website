import test from "node:test";
import assert from "node:assert/strict";

const { sizesIn, checkReply } = await import("../agent/guard.js");
const { requiredFieldsError } = await import("../agent/reqtools.js");
const { readByRules } = await import("../agent/staffreply.js");

test("a size written with a slash before the rim is read, in Western and Arabic digits", () => {
  for (const t of ["215/60/16", "٢١٥/٦٠/١٦", "215 / 60 / 16", "كفرات 215/60/16 لو سمحت", "۲۱۵/۶۰/۱۶"]) assert.deepEqual(sizesIn(t), ["215/60R16"], t);
});

test("the forms read before are still read the same way", () => {
  for (const t of ["215/60R16", "215/60 r16", "215/60ZR16", "215/60-16", "٢١٥/٦٠ R١٦", "215 على 60 آر 16"]) assert.deepEqual(sizesIn(t), ["215/60R16"], t);
  assert.deepEqual(sizesIn("215/65 R16 / 215/60 R17 / 215/55 R18"), ["215/65R16", "215/60R17", "215/55R18"]);
});

test("years, phone numbers, counts and dates are not read as sizes", () => {
  for (const t of ["كامري 2021", "٢١", "0566240110", "966505854032", "4 حبات", "12/05/2026", "1/1/2027", "2026", "السعر 450"]) assert.deepEqual(sizesIn(t), [], t);
});

test("an availability request takes the size the customer wrote with slashes", () => {
  const a = { category: "tires", size: "215/60R16", size_source: "customer", qty: 4 };
  assert.equal(requiredFieldsError(a, { customerText: "٢١٥/٦٠/١٦\n٤حبات انشي", round: { suggestedSizes: [] } }), null);
  assert.equal(a.size, "215/60R16");
});

test("the reply guard accepts the size the customer wrote with slashes", () => {
  const reply = "تمام، أتأكد لك من توفر 215/60R16.";
  assert.equal(checkReply(reply, { customerText: "٢١٥/٦٠/١٦" }).ok, true);
  assert.equal(checkReply(reply, { customerText: "215/60/16" }).ok, true);
  assert.ok(checkReply(reply, { customerText: "سوناتا" }).reasons.some((r) => /size not from/.test(r)), "a size nobody wrote is still refused");
});

test("a size with slashes in a staff answer is not taken for a price", () => {
  const r = readByRules("متوفر 215/60/16 بـ 350 للحبة", "14");
  assert.equal(r.status, "available");
  assert.deepEqual(r.price, { amount: 350, unit: "piece" });
});

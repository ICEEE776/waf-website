import test from "node:test";
import assert from "node:assert/strict";

const { checkReply, saidYear } = await import("../agent/guard.js");
const { requiredFieldsError } = await import("../agent/reqtools.js");

const said = "اطارات\nاالنتراء\n٢١";

test("a two-digit model year from the customer is that year", () => {
  assert.equal(saidYear(said, 2021), true);
  assert.equal(saidYear("موديل 21", 2021), true);
  assert.equal(saidYear("5W/30 و 265/50R21", 2021), false);
  assert.equal(saidYear(said, 2022), false);
  assert.deepEqual(checkReply("تمام، إلنترا 2021. كم كفر تحتاج؟", { customerText: said }).reasons, []);
  assert.ok(checkReply("إلنترا 2023، تمام", { customerText: said }).reasons.length);
});

test("the request keeps the year the customer wrote as two digits", () => {
  const a = { category: "tires", car_make: "هيونداي", car_model: "النترا", car_year: 2021 };
  assert.equal(requiredFieldsError(a, { customerText: said, round: { suggestedSizes: [] } }), null);
  assert.equal(a.car_year, 2021);
});

import test from "node:test";
import assert from "node:assert/strict";

const { requiredFieldsError } = await import("../agent/reqtools.js");

test("car_year the customer never wrote is dropped (not invented into the staff alert)", () => {
  const a = { category: "oils", product_description: "زيت 0W-20", car_year: 2000 };
  assert.equal(requiredFieldsError(a, { customerText: "أبغى زيت 0W-20" }), null);
  assert.equal(a.car_year, undefined);
});

test("car_year is dropped without make + model, kept with them when the customer wrote it", () => {
  const lone = { category: "oils", product_description: "زيت", car_year: 2020 };
  requiredFieldsError(lone, { customerText: "سيارتي 2020" });
  assert.equal(lone.car_year, undefined);
  const ok = { category: "batteries", car_make: "تويوتا", car_model: "كامري", car_year: 2020 };
  assert.equal(requiredFieldsError(ok, { customerText: "تويوتا كامري ٢٠٢٠" }), null);
  assert.equal(ok.car_year, 2020);
  const bad = { category: "batteries", car_make: "تويوتا", car_model: "كامري", car_year: 2015 };
  assert.match(requiredFieldsError(bad, { customerText: "تويوتا كامري" }), /batteries need/);
});

import test from "node:test";
import assert from "node:assert/strict";

process.env.OPENAI_MODEL_AGENT = "test-agent";
const { alertText, templateBody } = await import("../agent/staffchannel.js");
const { REQUEST_TOOLS } = await import("../agent/reqtools.js");

const req = { code: 7, category: "tires", phone: "966500000001", payload: { size: "265/50R22", size_source: "customer", brand: "جودير", qty: 4, district: "النرجس", car_make: "مرسيدس", service: "roadside", notes: "مصنوع خلال آخر 12 شهراً" } };

test("alert carries district, quantity, service and the customer's own notes", () => {
  const t = alertText(req);
  for (const part of ["عميل في حي النرجس يبغى إطارات", "مقاس 265/50R22", "ماركة جودير", "العدد 4", "لسيارة مرسيدس", "ويفضّل مساعدة على الطريق", "ملاحظات العميل: مصنوع خلال آخر 12 شهراً", "wa.me/966500000001"]) assert.ok(t.includes(part), part);
});

test("template text drops the buttons footer, keeps the details", () => {
  const b = templateBody(alertText(req));
  assert.ok(!b.includes("رد بالأزرار"));
  assert.ok(b.includes("wa.me/966500000001") && b.includes("في حي النرجس"));
});

test("submit tool takes service (branch, roadside, staff) and notes", () => {
  const props = REQUEST_TOOLS.find((t) => t.name === "submit_availability_request").parameters.properties;
  assert.deepEqual(props.service.enum, ["branch", "roadside", "staff"]);
  assert.ok(props.notes);
});

test("quantity and tyre size the customer did not write are dropped", async () => {
  const { requiredFieldsError } = await import("../agent/reqtools.js");
  const a = { category: "oils", product_description: "زيت 5W-30", qty: 1, size: "5W/30", size_source: "customer" };
  assert.equal(requiredFieldsError(a, { customerText: "سيارة كامري 2026 5W/30 وعندي سيارة وحده", round: { suggestedSizes: [] } }), null);
  assert.equal(a.qty, undefined);
  assert.equal(a.size, undefined);
  const b = { category: "oils", product_description: "زيت", qty: 4 };
  requiredFieldsError(b, { customerText: "ابغى 4 لتر", round: { suggestedSizes: [] } });
  assert.equal(b.qty, 4);
  const c = { category: "tires", size: "265/50R22", size_source: "customer", qty: 4 };
  requiredFieldsError(c, { customerText: "ابغى طقم 265/50R22", round: { suggestedSizes: [] } });
  assert.equal(c.qty, 4);
});

test("alert does not repeat the word حي, the quantity, or ماركة", () => {
  const t = alertText({ code: 10, category: "oils", phone: "966500000001", payload: { district: "حي الوادي", product_description: "زيت مكينة 5W-30، 4 لتر، تغيير مع الفلتر", brand: "أي ماركة", qty: 4 } });
  assert.ok(t.includes("في حي الوادي") && !t.includes("حي حي"));
  assert.ok(!t.includes("الكمية 4"));
  assert.ok(t.includes("أي ماركة") && !t.includes("ماركة أي"));
  assert.ok(alertText({ code: 11, category: "oils", phone: "9665", payload: { product_description: "زيت 5W-30", qty: 5 } }).includes("الكمية 5"));
});

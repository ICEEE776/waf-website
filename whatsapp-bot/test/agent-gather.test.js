import test from "node:test";
import assert from "node:assert/strict";

process.env.OPENAI_MODEL_AGENT = "test-agent";
const { alertText, templateBody } = await import("../agent/staffchannel.js");
const { REQUEST_TOOLS } = await import("../agent/reqtools.js");

const req = { code: 7, category: "tires", phone: "966500000001", payload: { size: "265/50R22", size_source: "customer", brand: "جودير", qty: 4, district: "النرجس", car_make: "مرسيدس", service: "roadside", notes: "مصنوع خلال آخر 12 شهراً" } };

test("alert carries district, quantity, service and the customer's own notes", () => {
  const t = alertText(req);
  for (const part of ["الحي: النرجس", "الكمية: 4", "الماركة: جودير", "الخدمة: مساعدة على الطريق", "تفاصيل: مصنوع خلال آخر 12 شهراً", "wa.me/966500000001"]) assert.ok(t.includes(part), part);
});

test("template text drops the buttons footer, keeps the details", () => {
  const b = templateBody(alertText(req));
  assert.ok(!b.includes("رد بالأزرار"));
  assert.ok(b.includes("wa.me/966500000001") && b.includes("الحي: النرجس"));
});

test("submit tool takes service (branch, roadside, staff) and notes", () => {
  const props = REQUEST_TOOLS.find((t) => t.name === "submit_availability_request").parameters.properties;
  assert.deepEqual(props.service.enum, ["branch", "roadside", "staff"]);
  assert.ok(props.notes);
});

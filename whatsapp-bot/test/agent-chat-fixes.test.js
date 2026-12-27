import test from "node:test";
import assert from "node:assert/strict";

const { createToolset, newRound } = await import("../agent/tools.js");
const { imageToText, setMediaBackend } = await import("../agent/media.js");

const find = (customerText, args) => createToolset({ ctx: { round: newRound(), customerText } }).call("find_nearest_branches", args);
const slugs = (r) => r.branches.map((b) => b.slug);

test("coordinates the customer did not share are ignored", async () => {
  const made = { lat: 24.91, lng: 46.62 };
  assert.ok((await find("انا في حي النسيم", made)).error);
  assert.deepEqual(slugs(await find("انا في حي النسيم", { ...made, district: "النسيم" })), slugs(await find("انا في حي النسيم", { district: "النسيم" })));
  const real = await find("[موقع مشارك من العميل: lat=24.91 lng=46.62. مرّره لأداة الأقرب مباشرة]", made);
  assert.equal(slugs(real)[0], "abu-bakr-road-17");
});

test("a screenshot is read as outside text, without links or phone numbers", async () => {
  setMediaBackend({ download: async () => ({ buffer: Buffer.from("x"), mime: "image/jpeg" }), readImage: async () => ({ kind: "screenshot", size: null, brand: null, battery_spec: null, confidence: "high", summary: "", visible_text: "مقاس هايلوكس 55D23L https://x.example اتصل 0500000000" }) });
  const { body } = await imageToText("m1", "هاذا المقاس");
  assert.match(body, /لقطة شاشة.*55D23L/);
  assert.doesNotMatch(body, /https|0500000000/);
  setMediaBackend(null);
});

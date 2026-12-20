import { test } from "node:test";
import assert from "node:assert/strict";
import { toMessages } from "../agent/handler.js";

const L1 = "https://maps.app.goo.gl/uG1haPzDVst4kxNS7";
const L2 = "https://maps.app.goo.gl/TCUmmXYUjjc13df66";

test("no map link: one plain text message", () => {
  const m = toMessages("يا هلا فيك، كيف أخدمك؟");
  assert.equal(m.length, 1);
  assert.equal(m[0].type, "text");
});

test("each branch link becomes its own directions button, tail stays text", () => {
  const body = `من فروعنا القريبة:\nفرع 1: اليرموك — طريق الدمام\n${L1}\nفرع 2: العارض — طريق الملك فهد\n${L2}\n\nللمساعدة على الطريق: 0566240110`;
  const m = toMessages(body);
  assert.equal(m.length, 3);
  assert.equal(m[0].interactive.type, "cta_url");
  assert.equal(m[0].interactive.action.parameters.url, L1);
  assert.equal(m[0].interactive.action.parameters.display_text, "الاتجاهات");
  assert.match(m[0].interactive.body.text, /فرع 1/);
  assert.doesNotMatch(m[0].interactive.body.text, /maps\.app/);
  assert.equal(m[1].interactive.action.parameters.url, L2);
  assert.match(m[1].interactive.body.text, /فرع 2/);
  assert.equal(m[2].type, "text");
  assert.match(m[2].text.body, /0566240110/);
});

test("trailing punctuation is not part of the URL; a link with no text before it stays a plain message", () => {
  assert.equal(toMessages(`الخريطة: ${L1}.`)[0].interactive.action.parameters.url, L1);
  assert.equal(toMessages(L1)[0].type, "text");
});

test("display text fits WhatsApp's 20 character limit", () => {
  assert.ok(toMessages(`فرع\n${L1}`)[0].interactive.action.parameters.display_text.length <= 20);
});

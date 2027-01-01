/* Understanding what staff write back. Order: button press (carries the request number), quoted reply
   (message.context.id matches the alert we sent), free text containing the number.
   Free text is read with rules first, then the FAST model; the model's answer is checked against the staff's own words
   (a price must literally appear in their text; branches must exist in the branch data). */

import { config } from "../lib/config.js";
import { branchDistrictInText } from "../lib/catalog.js";
import { normalizeAr } from "../lib/text.js";
import { branches } from "./data.js";
import { listRequests, findByAlertId, getRequest } from "./requests.js";
import { handoffCustomers } from "./outbox.js";

const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const UNAVAILABLE = /(غير\s*متوفر|مو\s*متوفر|ما\s*(هو\s*)?(متوفر|موجود|عندنا|يوجد)|خلص(ت|ان)?|منتهي|نفد|مافي|ما\s*في|unavailable|not\s+available|out\s+of\s+stock|\bno\b)/i;
/* "ما فيه مشكلة متوفر" is not a "no". */
const HARMLESS = /(ما|لا)\s*(في(ه)?|عندنا|يوجد)\s*(أي\s*|اي\s*)?(مشكل[ةه]|مشاكل|تأخير|تاخير|خلاف|باس|بأس|داعي)/g;
const STOCKED = /(متوفر|موجود|available|in\s+stock)/i;
const ALTERNATIVE = /(بديل|بدائل|alternative|بدله|بدلها|عندنا\s+مقاس|عندنا\s+ماركه|عندنا\s+ماركة)/i;
const PARTIAL = /(جزئي|partial|بس\s*\d+\s*(حبه|حبة|حبات)|متوفر\s*\d+\s*(حبه|حبة|حبات)|الكميه\s*ناقصه)/i;
const AVAILABLE = /(متوفر|موجود|عندنا|يوجد|available|in\s+stock|\byes\b|ابشر)/i;
const UNIT_PIECE = /(للحبه|للحبة|حبه|حبة|للكفر|للواحد|للواحده|للواحدة|per\s*(piece|tyre|tire)|each|للبطاريه|للبطارية|للقطعه|للقطعة)/i;
const UNIT_SET = /(للطقم|طقم|set|للاربع|للأربع|ل4)/i;

const SIZE_RE = /\d{3}\s*\/\s*\d{2}\s*(?:Z?R|-|\/)?\s*\d{2}/gi;

/* The request this message is about: { request, via } | { ask: "..." } */
export async function matchRequest(message, input, { staffPhone }) {
  const open = await listRequests({ status: "open" });
  if (input.kind === "button") {
    const m = /^(?:av|cf|un):(\d+):/.exec(input.id ?? "");
    if (m) {
      const r = await getRequest(m[1]);
      return r ? { request: r, via: "button" } : { ask: `الطلب ${m[1]} غير موجود.` };
    }
  }
  const quoted = message.context?.id;
  if (quoted) {
    const r = await findByAlertId(quoted);
    if (r) return { request: r, via: "quote" };
  }
  const text = latin(input.text ?? "");
  const nums = [...text.replace(SIZE_RE, " ").matchAll(/(?<![\d/.])(\d{3,7})(?![\d/])/g)].map((m) => m[1]);
  for (const n of nums) {
    const r = await getRequest(n);
    if (r) return { request: r, via: "text" };
  }
  if (!open.length) return { ask: "ما فيه طلبات مفتوحة حالياً." };
  /* No request number: take the only open request just when the message cannot be about someone else. */
  if (open.length === 1) {
    const { code, phone } = open[0];
    const elsewhere = quoted || (await handoffCustomers(staffPhone)).some((c) => c !== phone);
    if (!elsewhere) return { request: open[0], via: "single-open" };
    return { ask: `ما قدرت أعرف ردك على أي زبون، وما أرسلت شي للعميل. لو تقصد الطلب ${code} اكتب رقمه مع ردك، مثل: ${code} متوفر` };
  }
  return { ask: `عندي أكثر من طلب مفتوح (${open.map((r) => r.code).join("، ")}). اكتب رقم الطلب مع ردك، أو رد على رسالة الطلب نفسها.` };
}

const branchSlugsFromText = (text) => {
  const found = branchDistrictInText(text);
  const out = [];
  for (const b of found) if (!out.includes(b.slug) && branches.some((x) => x.slug === b.slug)) out.push(b.slug);
  // other branch names mentioned later in the same text
  for (const b of branches) {
    const key = normalizeAr(b.district?.ar ?? "").replace(/^ال/, "");
    if (key.length >= 3 && normalizeAr(text).includes(key) && !out.includes(b.slug)) out.push(b.slug);
  }
  return out;
};

const MODEL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["status", "branches", "price_amount", "price_unit", "qty", "note"],
  properties: {
    status: { type: "string", enum: ["available", "unavailable", "partial", "alternative", "unclear"] },
    branches: { type: "array", items: { type: "string", enum: branches.map((b) => b.slug) } },
    price_amount: { anyOf: [{ type: "number" }, { type: "null" }] },
    price_unit: { anyOf: [{ type: "string", enum: ["piece", "set"] }, { type: "null" }] },
    qty: { anyOf: [{ type: "integer" }, { type: "null" }] },
    note: { type: "string" },
  },
};

/* Rules: { status|null, branches, price|null, priceNoUnit, note } */
export function readByRules(textRaw, code) {
  const text = latin(textRaw);
  const clean = text.replace(SIZE_RE, " ").replace(new RegExp(`(?<![\\d/.])${code}(?![\\d/])`), " ");
  let status = null;
  const answer = clean.replace(HARMLESS, " ");
  const no = UNAVAILABLE.test(answer);
  /* A "no" and a "yes" in one message: do not guess (the model reads it, or the staff is asked). */
  const both = no && STOCKED.test(answer.replace(new RegExp(UNAVAILABLE.source, "gi"), " "));
  if (both) status = ALTERNATIVE.test(answer) ? "alternative" : null;
  else if (no) status = "unavailable";
  else if (ALTERNATIVE.test(answer)) status = "alternative";
  else if (PARTIAL.test(answer)) status = "partial";
  else if (AVAILABLE.test(answer)) status = "available";
  const slugs = branchSlugsFromText(clean);
  let price = null;
  let priceNoUnit = null;
  const m = /(?<![\d/.])(\d{2,5}(?:[.,]\d{1,2})?)\s*(?:ريال|ر\.?\s?س|sar|sr)?\s*((?:ل)?(?:ل?لحبه|ل?لحبة|حبه|حبة|للكفر|للواحد|للواحده|للواحدة|للطقم|طقم|للبطاريه|للبطارية|للقطعه|للقطعة|per\s*\w+|each|set))?/i.exec(clean);
  const priceWord = /(سعر|ريال|ر\.?س|بـ|ب\s*\d|sar|sr|للحبه|للحبة|للطقم|حبه|حبة|طقم)/i.test(clean);
  const bare = !priceWord && status === "available" ? /(?<![\d/.])(\d{2,5})(?![\d/.])(?!\s*(?:حبات|حبه|حبة|قطع|كفرات))/.exec(clean) : null;
  if (bare && Number(bare[1]) >= 30) priceNoUnit = Number(bare[1]);
  if (m && priceWord) {
    const amount = Number(m[1].replace(",", "."));
    const around = clean.slice(Math.max(0, m.index - 2), m.index + m[0].length + 14);
    const unit = UNIT_SET.test(around) ? "set" : UNIT_PIECE.test(around) ? "piece" : null;
    if (unit) price = { amount, unit };
    else priceNoUnit = amount;
  }
  return { status, branches: slugs, price, priceNoUnit, note: clean.trim().slice(0, 200) };
}

async function readByModel(text, llm) {
  const r = await llm.chat({
    model: config.modelFast,
    system: "A staff member of a tyre/battery shop in Riyadh replied about a stock request. Extract the answer as JSON. status: available, unavailable, partial (only some), alternative (offers another size/brand), or unclear. branches: slugs from the allowed list only. price: only a number the staff literally wrote; unit 'piece' for per tyre/battery, 'set' for per set; null if the unit is not written. Never invent anything.",
    messages: [{ role: "user", content: `Branches: ${branches.map((b) => `${b.slug}=${b.district?.ar}`).join(", ")}\nStaff message: ${text.slice(0, 500)}` }],
    jsonSchema: { name: "staff_reply", schema: MODEL_SCHEMA },
    maxOutputTokens: 200,
    cacheKey: "waf-staff",
  });
  return JSON.parse(r.text);
}

/* -> { reply, needsUnit, amountNoUnit } ; reply = the unified structure (status may be null = unclear) */
export async function readStaffText(text, code, { llm = null, source = "text" } = {}) {
  const rules = readByRules(text, code);
  let { status, branches: slugs, price, priceNoUnit, note } = rules;
  const simple = status && (status === "unavailable" || !priceNoUnit);
  if (!simple && llm && config.modelFast) {
    try {
      const j = await readByModel(text, llm);
      const literal = (n) => n != null && latin(text).replace(/,/g, "").includes(String(n));
      if (j.status !== "unclear") status ??= j.status;
      for (const s of j.branches ?? []) if (!slugs.includes(s) && branches.some((b) => b.slug === s)) slugs.push(s);
      if (!price && j.price_amount != null && j.price_unit && literal(j.price_amount)) price = { amount: j.price_amount, unit: j.price_unit, ...(j.qty ? { qty: j.qty } : {}) };
      if (!price && j.price_amount != null && !j.price_unit && literal(j.price_amount)) priceNoUnit = j.price_amount;
    } catch {
      /* rules only */
    }
  }
  if (price && priceNoUnit) priceNoUnit = null;
  return {
    reply: { status, branches: slugs.map((slug) => ({ slug })), price: price ?? null, note, source },
    needsUnit: !price && priceNoUnit != null,
    amountNoUnit: priceNoUnit,
  };
}

export const eventText = (req) => {
  const r = req.reply ?? {};
  const p = req.payload ?? {};
  const what = [req.category === "tires" ? "إطارات" : req.category === "batteries" ? "بطاريات" : req.category === "oils" ? "زيوت" : "زينة", p.size, p.product_description, p.brand].filter(Boolean).join(" ");
  const st = { available: "متوفر", unavailable: "غير متوفر", partial: "متوفر جزئياً", alternative: "يوجد بديل" }[r.status] ?? r.status;
  const bs = (r.branches ?? []).map((b) => b.slug + (b.note ? ` (${b.note})` : "")).join("، ");
  const price = r.price ? `${r.price.amount} ${r.price.unit === "set" ? "للطقم" : "للحبة"}` : null;
  return [`وصل رد الموظف على طلب ${req.code} (${what}).`, `الحالة: ${st}.`, bs ? `الفروع (slugs): ${bs}.` : "الفرع غير محدد: لا تؤكد توفره في فرع بعينه. قل إنه متوفر، وأعطه أقرب فرع من الأداة، وإن الموظف يأكد له الفرع. لا تقل للزبون «حسب رد الموظف» ولا «ما حدد الفرع». لا تحوّل لموظف.", price ? `السعر كما كتبه الموظف: ${price}.` : "لا يوجد سعر: لا تذكر سعراً.", r.note && r.source !== "button" ? `ملاحظة الموظف: ${r.note}` : null, "اكتب للعميل بأسلوبك، وجب بيانات الفرع من الأدوات."].filter(Boolean).join(" ");
};

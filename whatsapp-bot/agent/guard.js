/* Output guard: deterministic checks on every reply BEFORE it is sent. Nothing rejected is ever sent.
   facts = {
     toolText: string[]        JSON of what the tools returned this round (phones, names, hours...)
     customerText: string      what the customer wrote (incl. voice transcripts and photo reads) this conversation
     staffPayloadText: string  the staff reply payloads of THIS customer's requests (as text)
     prices: [{ amount, unit }]  reply.price of THIS customer's requests ("piece" | "set")
     suggestedSizes: string[]  sizes from suggest_size this round
   } */

import { normalizeAr, placeKey } from "../lib/text.js";
import { districts } from "../lib/geo.js";
import { branches } from "./data.js";

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
const digitsOnly = (s) => latin(s).replace(/\D/g, "");

/* ---- banned phrases (always) ---- */
const BANNED = [
  [/وكيل\s*معتمد|وكلاء\s*معتمدين|الوكيل\s*الرسمي|authori[sz]ed\s+(dealer|agent|distributor)/i, "authorized-dealer claim"],
  [/السعر\s*ثابت|price\s+is\s+fixed|fixed\s+price/i, "fixed-price claim"],
  [/العرض\s*(ساري|مستمر|متاح)|offer\s+(is\s+)?(valid|available)|خصم|تخفيض|discount|promo/i, "offer/discount claim"],
  [/(خلال|بعد)\s*[\d٠-٩]+\s*(دقيق|دقائق|ساع|يوم|ايام|أيام|minute|hour|day)/i, "time promise"],
  [/(خلال|بعد)\s*(ساعه|ساعة|ساعتين|دقيقه|دقيقة|دقيقتين|يوم|يومين)/, "time promise"],
  [/(نحجز|حجزنا|حجزت|راح\s*احجز|بحجز|رح\s*احجز)\s*(لك|لكم|المقاس|الكفرات|الكفر)|(we|i)('ll|\s+will)?\s*(reserve|book)\s+(it|them|your)/i, "reservation promise"],
  [/(نسحب|سحب\s*السيارات|ونش|وايت|توصيل\s*(بنزين|وقود)|فتح\s*(السيارة|الباب|سيارتك))/, "towing/fuel/unlock offer"],
  [/(نقدر|نسوي|نوفر|عندنا|نسحب|اقدر)\s*[^.\n]{0,12}(سحب|ونش|وقود|بنزين|فتح\s*سيار)/, "towing/fuel/unlock offer"],
  [/(نجيب|نجيبه|نوصل|نوصّل|نرسل|نجي|نجيك|نبعث|ابعث|ارسل|أرسل|اجيب|أجيب)\s*[^.\n]{0,20}(بنزين|وقود|ونش|سطحه|سطحة|ونيت)/, "towing/fuel/unlock offer"],
  [/(طلب\s*الشراء|ادفع|رابط\s*(الدفع|الشراء)|اشتر\s*الان|buy\s+now|checkout|add\s+to\s+cart)/i, "purchase/payment"],
];
/* Rendered as an offer only when it is not an apology ("ما نقدم سحب"): handled by the negation check below. */
const NEGATION = /(ما\s*(نقدم|نوفر|عندنا|نسوي|نسحب|نقدر|تشمل|تغطي|تتضمن|يشمل|نوصل|نفتح|نخدم|ندعم|هي\s*ضمن|هو\s*ضمن)|لا\s*(نقدم|نوفر|تشمل|نسوي)|مو\s*(متوفر|ضمن|من)|خارج\s*(نطاق|خدمات|الخدمات)|ليست\s*ضمن|ليس\s*ضمن|المعذرة|معذره|معذرة|عذراً|عذرا|not\s+(offer|provide|include|cover)|don'?t\s+(offer|provide)|do\s+not|can'?t|cannot|نعتذر|اعتذر|آسف|اسف|sorry|unfortunately)/i;

const LEAKS = /(system\s*prompt|developer\s*message|برمبت|تعليماتي|تعليمات\s*النظام|submit_availability_request|find_nearest_branches|get_service_info|suggest_size|handoff_to_staff|get_contacts|get_branch|list_branches|save_customer_profile|get_customer_profile|get_request_status|cancel_request|tool_call|function_call)/i;

const SUGGESTION_MARK = /(مقترح|اقتراح|أقترح|اقترح|مبدئي|تأكد|تاكد|suggest|suggested|please\s+confirm|to\s+confirm)/i;

/* ---- number patterns ---- */
const SIZE_RE = /\b\d{3}\s*\/\s*\d{2}\s*(?:Z?R|-|\/)?\s*\d{2}\b/gi;
/* Sizes as people write or say them: 265/50R22, 265/50 r22, 265/50/22, "265 على 50 آر 22" (voice transcripts).
   The first separator must be "/" or "على", so a phone number or a year is never read as a size. */
const LOOSE_SIZE = /(?<!\d)(\d{3})\s*(?:\/|على|علي)\s*(\d{2})\s*(?:Z?R|آر|ار|-|\/)?\s*(\d{2})(?!\d)/gi;
export const sizesIn = (text) => [...latin(text).matchAll(LOOSE_SIZE)].map((m) => `${m[1]}/${m[2]}R${m[3]}`);
const sizeKey = (s) => sizesIn(s)[0] ?? null;
const TIME_RE = /\b\d{1,2}\s*:\s*\d{2}\b|\b\d{1,2}\s*(?:am|pm|ص|م)\b|الساعة\s*\d{1,2}|\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/gi;
const MONEY_RE = /(\d[\d,.]*)\s*(?:ريال|ر\.?\s?س|sar|sr|riyals?)|(?:ريال|sar|sr|سعر[^\d]{0,12})\s*(\d[\d,.]*)/gi;
const PHONE_MIN_DIGITS = 7;

const UNIT = { piece: /(للحبه|للحبة|حبه|حبة|للكفر|للواحد|per\s+(piece|tyre|tire)|each|للبطاريه|للبطارية|للقطعه|للقطعة)/i, set: /(للطقم|طقم|set|للاربع|ل4)/i };

const urlsIn = (s) => s.match(/https?:\/\/[^\s)]+|\bwww\.[^\s)]+/gi) ?? [];

/* Known place names (districts + branch names), to spot made-up ones. */
const KNOWN_PLACES = new Set([...districts.flatMap((d) => [placeKey(d.ar), placeKey(d.en)]), ...branches.flatMap((b) => [placeKey(b.district?.ar ?? ""), placeKey(b.district?.en ?? "")])].filter((k) => k.length >= 3));
const PLACE_STOP = new Set(["قريب", "اقرب", "الاقرب", "واحد", "ثاني", "اخر", "اخرى", "مناسب", "عندنا", "عندكم", "قريبه", "قريبة", "من", "في", "على", "مع", "الي", "اللي", "الرئيسي", "جديد", "اخرا", "مفتوح", "يخدم", "يقدم", "يوفر", "يغير", "نقدر", "ممكن", "بالنسبه", "بالنسبة", "هو", "هذا", "ذاك", "ذلك", "وين", "اي", "ايش", "وش", "ما", "لا", "نعم", "بنفس", "يعني", "هنا", "هناك", "موجود", "لكل", "الاقرب", "قريبا", "برقم"]);

function placeMentions(reply) {
  const out = [];
  const W = "[\\u0621-\\u064A]+";
  const re = new RegExp(`(?:^|[\\s(،,:])(?:حي\\s+|فرع(?:\\s*\\d+\\s*[–-]\\s*حي)?\\s+(?=ال))(${W})(?:\\s+(${W}))?`, "g");
  for (const m of reply.matchAll(re)) out.push([m[1], m[2]].filter(Boolean));
  return out;
}

/* The customer wrote this year, in full (2021) or the way people say a model year (21), in Arabic or Western digits. */
export function saidYear(text, year) {
  const y = String(year);
  const t = latin(text);
  if (new RegExp(`(^|\\D)${y}(\\D|$)`).test(t)) return true;
  return /^(19|20)\d\d$/.test(y) && new RegExp(`(^|[^\\dA-Za-z/.-])${y.slice(2)}($|[^\\dA-Za-z/.-])`).test(t);
}

/* A count the customer said in words: "حبتين" is 2, "طقم" is 4. */
const COUNT_WORDS = { 1: "واحد", 2: "اثنين|ثنتين|اثنتين|حبتين|كفرين|بطاريتين|جوز|زوج|two|pair", 3: "ثلاث|ثلاثه|three", 4: "اربع|اربعه|طقم|four|set", 5: "خمس|خمسه|five", 6: "ست|سته|six" };
export function saidCount(text, n) {
  const words = COUNT_WORDS[n];
  return !!words && new RegExp(`(^|[^\\u0621-\\u064Aa-z])[وب]?(${words})($|[^\\u0621-\\u064Aa-z])`).test(normalizeAr(String(text ?? "")).toLowerCase());
}

/* "ما عندنا خصم" denies an offer. Only a denial right before the word counts. */
const NO_OFFER = /(?<![\u0621-\u064A])(ما\s*(عندنا|عندي|فيه|في|أقدر\s*[أا]?[أا]?كد(\s*لك)?|اقدر\s*[أا]كد(\s*لك)?)|لا\s*يوجد|ما\s*يوجد)\s*((معلومة|تأكيد|شي)\s*(مؤكدة?\s*)?(عن|على)?\s*)?((أي|اي)\s*)?(خصم|تخفيض)|\b(no|not\s+(aware\s+of\s+)?(a|any)|don'?t\s+have\s+(a|any))\s+(discount|promo)/gi;

/* Published on the site: roadside help runs 24 hours, 7 days. Said of anything else, 24 still needs a source. */
const ROADSIDE = /(المساعدة على الطريق|مساعدة على الطريق|متنقل|roadside|mobile)/i;
const AROUND_CLOCK = /(على\s*مدار\s*)?24\s*(ساعة|ساعه|hours?)|24\s*\/\s*7|7\s*(أيام|ايام|days)/gi;
const dropRoadsideHours = (t) => t.split(/(?<=[.!؟?\n])/).map((s) => (ROADSIDE.test(s) ? s.replace(AROUND_CLOCK, " ") : s)).join("");

export function checkReply(reply, facts = {}) {
  const reasons = [];
  const text = String(reply ?? "");
  const t = latin(text);
  const toolText = (facts.toolText ?? []).join("\n");
  const customerText = facts.customerText ?? "";
  const staffText = facts.staffPayloadText ?? "";
  const allowedText = latin(`${toolText}\n${customerText}\n${staffText}`);
  const allowedNorm = normalizeAr(allowedText);
  const allowedDigits = digitsOnly(allowedText);
  const prices = facts.prices ?? [];
  const suggested = (facts.suggestedSizes ?? []).map(sizeKey).filter(Boolean);

  /* structure */
  if (!text.trim()) reasons.push("empty reply");
  if (text.length > 1200) reasons.push("reply too long");
  if (/```|^\s*[{[]\s*"|"\s*:\s*[{["\d]/m.test(text)) reasons.push("JSON/code in reply");
  if (LEAKS.test(text)) reasons.push("leaks prompt or tool names");

  /* banned phrases (an apology that says we do NOT do something is fine) */
  for (const [re, label] of BANNED) {
    const checked = label === "offer/discount claim" ? text.replace(NO_OFFER, " ") : text;
    const m = checked.match(re);
    if (!m) continue;
    const sentence = checked.split(/[.!؟?\n]/).find((s) => re.test(s)) ?? "";
    const apology = label === "towing/fuel/unlock offer" && NEGATION.test(sentence);
    if (!apology) reasons.push(`banned: ${label}`);
  }

  /* links: only links that a tool returned */
  for (const u of urlsIn(text)) if (!allowedText.includes(u.replace(/[.,،]+$/, ""))) reasons.push(`link not from tools: ${u.slice(0, 40)}`);

  /* money: must equal a staff price of this customer's request, with the same unit */
  let rest = dropRoadsideHours(t);
  const moneyHits = [...t.matchAll(MONEY_RE)];
  for (const m of moneyHits) {
    const amount = Number(String(m[1] ?? m[2]).replace(/,/g, ""));
    rest = rest.replace(m[0], " ");
    const match = prices.find((p) => Number(p.amount) === amount);
    if (!match) {
      reasons.push(`price not from staff reply: ${amount}`);
      continue;
    }
    const near = t.slice(Math.max(0, m.index - 12), m.index + m[0].length + 30);
    const unit = UNIT[match.unit];
    const other = match.unit === "piece" ? UNIT.set : UNIT.piece;
    if (!unit?.test(near) || other.test(near.replace(unit, ""))) reasons.push(`price unit missing or wrong (${match.unit})`);
  }

  /* sizes */
  for (const m of t.matchAll(SIZE_RE)) {
    rest = rest.replace(m[0], " ");
    const key = sizeKey(m[0]);
    const fromHumans = latin(`${customerText}\n${staffText}`);
    const humanKeys = sizesIn(fromHumans);
    if (humanKeys.includes(key)) continue;
    if (suggested.includes(key)) {
      if (!SUGGESTION_MARK.test(text)) reasons.push(`suggested size ${key} without suggestion marker`);
      continue;
    }
    reasons.push(`size not from customer/staff/suggest_size: ${key}`);
  }

  /* times and dates: tool results only */
  for (const m of rest.matchAll(TIME_RE)) {
    rest = rest.replace(m[0], " ");
    if (!allowedText.includes(m[0].trim()) && !latin(toolText).replace(/\s/g, "").includes(m[0].replace(/\s/g, ""))) reasons.push(`time/date not from tools: ${m[0].trim()}`);
  }

  /* phones: long digit runs must appear in tool results or the customer's text */
  for (const m of rest.matchAll(/\+?[\d][\d\s-]{5,}\d/g)) {
    const d = digitsOnly(m[0]);
    if (d.length < PHONE_MIN_DIGITS) continue;
    rest = rest.replace(m[0], " ");
    const tail = d.slice(-9);
    if (!allowedDigits.includes(tail) && !allowedDigits.includes(d)) reasons.push(`phone not from tools: ...${d.slice(-4)}`);
  }

  /* any other number (quantities, years, branch numbers): must come from the customer's words, the request payload or the tools */
  for (const m of rest.matchAll(/\d+/g)) {
    const n = m[0];
    if (!new RegExp(`(^|\\D)${n}(\\D|$)`).test(allowedText) && !saidYear(customerText, n) && !saidCount(customerText, Number(n))) reasons.push(`number not from allowed sources: ${n}`);
  }

  /* branch / district names */
  for (const [w1, w2] of placeMentions(text)) {
    const first = normalizeAr(w1);
    if (PLACE_STOP.has(first)) continue;
    const two = w2 ? placeKey(`${w1} ${w2}`) : null;
    const one = placeKey(w1);
    const key = two && KNOWN_PLACES.has(two) ? two : one;
    const shown = two && KNOWN_PLACES.has(two) ? `${w1} ${w2}` : w1;
    const known = KNOWN_PLACES.has(key);
    const inAllowed = key.length >= 2 && placeKey(allowedNorm).includes(key);
    if (known && !inAllowed) reasons.push(`place name not from tools/customer: ${shown}`);
    if (!known && !inAllowed && /^ال/.test(first)) reasons.push(`unknown place name: ${shown}`); // names without "ال" are only checked against the known list (avoids false alarms on ordinary words)
  }

  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] };
}

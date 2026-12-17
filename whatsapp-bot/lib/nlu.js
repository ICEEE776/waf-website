/* Understanding a customer's message.
   The AI model (OpenAI or Claude, whichever key is set) only *reads* the message and fills a fixed JSON form (intent, service,
   district). It never writes the reply: every answer the customer sees is built
   from the site's data in replies.js, so prices or facts cannot be made up. */

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { config } from "./config.js";
import { domains, services, guessService } from "./catalog.js";
import { districts, findDistrict, findDistrictInText } from "./geo.js";
import { detectLang, normalizeAr } from "./text.js";

export const INTENTS = ["greeting", "services_list", "service_info", "find_branch", "human", "thanks", "menu", "other"];

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "language", "domain", "service", "district_name", "asks_unknown_fact"],
  properties: {
    intent: { type: "string", enum: INTENTS },
    language: { type: "string", enum: ["ar", "en"] },
    domain: { anyOf: [{ type: "string", enum: domains.map((d) => d.slug) }, { type: "null" }] },
    service: { anyOf: [{ type: "string", enum: services.map((s) => s.slug) }, { type: "null" }] },
    district_name: { anyOf: [{ type: "string" }, { type: "null" }] },
    asks_unknown_fact: { type: "boolean" },
  },
};

/* Stable, cacheable system prompt: rules + the catalogue + the district list. */
const SYSTEM = `You read WhatsApp messages sent to WAF (شركة واف الحديث), a car-service company with branches in Riyadh (tires, batteries, oils, accessories, tinting, paint protection, roadside help). Customers write in Saudi/Gulf dialect, Modern Standard Arabic, English, or a mix, often with typos. Fill the JSON form; do not answer the customer.

intent:
- greeting: hello / first contact with no request (السلام عليكم، هلا، مرحبا، hi)
- services_list: wants to know what services WAF offers in general
- service_info: asks about a specific service or area but gives no location and does not ask for a branch
- find_branch: wants a branch / the nearest branch / mentions where they are, or wants a service AND gives a location ("ابي اغير بطارية وانا في الملقا" = find_branch)
- human: wants a person, an employee, a call back, to complain, or to book an appointment
- thanks: thanks / bye / ok
- menu: wants the main menu / start over
- other: anything else

domain / service: the catalogue slug that best fits what the customer needs, or null. Pick a service only when the message clearly points to one; otherwise only the domain. "بطارية خربانة/ميتة وأنا في الطريق" = roadside-assistance. "كفر بنشر" = tire-repair. WAF does not offer towing, fuel delivery or unlocking cars: for those, domain and service are null.

district_name: the Riyadh district (حي) the customer says they are in or near, copied as the matching name from the district list below if you can tell which one it is (fix typos and dialect: "الملقى" -> "الملقا", "narjes" -> "النرجس"); otherwise copy what they wrote; null if they gave no place.

asks_unknown_fact: true if they ask about something the catalogue cannot answer: prices, offers, discounts, stock of a specific product or brand, appointment times, warranty terms, opening hours of a specific day, etc.

language: "en" if the customer wrote in English, otherwise "ar".

Catalogue (domain > service slug: Arabic name / English name):
${domains
  .map((d) => `${d.slug}: ${d.name.ar} / ${d.name.en}\n${d.subServices.map((s) => `  - ${s.slug}: ${s.name.ar} / ${s.name.en}`).join("\n")}`)
  .join("\n")}

Riyadh districts:
${districts.map((d) => d.ar).join("، ")}`;

let client = null;
const getClient = () => (client ??= new Anthropic({ apiKey: config.anthropicKey, timeout: 15_000, maxRetries: 1 }));
let openai = null;
const getOpenAI = () => (openai ??= new OpenAI({ apiKey: config.openaiKey, timeout: 15_000, maxRetries: 1 }));

/* Which AI reads the messages: AI_PROVIDER if set, otherwise whichever key exists (OpenAI first). */
export function aiProvider() {
  const wanted = config.aiProvider;
  if (wanted === "openai" && config.openaiKey) return "openai";
  if (wanted === "anthropic" && config.anthropicKey) return "anthropic";
  if (config.openaiKey) return "openai";
  if (config.anthropicKey) return "anthropic";
  return null;
}

const contextNote = (context) =>
  context?.pendingService || context?.stage ? `\n\n(Conversation state: ${JSON.stringify(context)})` : "";

/* OpenAI reads the message; null if the answer is unusable (the caller then uses the rules). */
async function askOpenAI(text, context) {
  const res = await getOpenAI().responses.create({
    model: config.openaiModel,
    instructions: SYSTEM,
    input: `Customer message:\n${text}${contextNote(context)}`,
    text: { format: { type: "json_schema", name: "waf_message", schema: SCHEMA, strict: true } },
  });
  return res.output_text ? JSON.parse(res.output_text) : null;
}

/* Claude reads the message; null if the call fails (the caller then uses the rules below). */
async function askClaude(text, context) {
  const note = contextNote(context);
  const res = await getClient().beta.messages.create({
    model: config.claudeModel,
    max_tokens: 1024,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Customer message:\n${text}${note}` }],
  });
  if (res.stop_reason !== "end_turn") return null;
  const block = res.content.findLast((b) => b.type === "text");
  return block ? JSON.parse(block.text) : null;
}

/* Keyword rules: used when there is no API key (local test) or Claude fails. */
export function understandWithRules(text) {
  const t = ` ${normalizeAr(text)} `;
  const has = (...words) => words.some((w) => t.includes(` ${normalizeAr(w)}`));
  const lang = detectLang(text) ?? "ar";
  const guess = guessService(text);
  const district = findDistrictInText(text);
  let intent = "other";
  if (has("موظف", "انسان", "شخص", "خدمه العملاء", "اكلم", "تواصل", "agent", "human", "employee", "person")) intent = "human";
  else if (has("القائمه", "قائمه", "menu", "start")) intent = "menu";
  else if (district || has("فرع", "اقرب", "وين", "مكان", "موقع", "branch", "nearest", "where", "location")) intent = "find_branch";
  else if (has("سعر", "اسعار", "بكم", "كم سعر", "عرض", "خصم", "price", "cost", "how much", "offer")) intent = "other";
  else if (guess) intent = "service_info";
  else if (has("خدمات", "خدماتكم", "services", "service")) intent = "services_list";
  else if (has("شكرا", "مشكور", "يعطيك", "thanks", "thank", "bye")) intent = "thanks";
  else if (has("السلام", "سلام", "مرحبا", "هلا", "اهلا", "صباح", "مساء", "hi", "hello", "hey")) intent = "greeting";
  return {
    intent,
    language: lang,
    domain: guess?.domain ?? null,
    service: guess?.service ?? null,
    district: district,
    asks_unknown_fact: has("سعر", "اسعار", "بكم", "عرض", "خصم", "price", "cost", "how much", "offer"),
    via: "rules",
  };
}

/* Main entry: { intent, language, domain, service, district, asks_unknown_fact, via }. */
export async function understand(text, context = {}) {
  const provider = aiProvider();
  if (provider) {
    try {
      const r = provider === "openai" ? await askOpenAI(text, context) : await askClaude(text, context);
      if (r && INTENTS.includes(r.intent)) {
        const district = findDistrict(r.district_name) ?? findDistrictInText(text);
        return {
          intent: r.intent,
          language: detectLang(text) ?? r.language,
          domain: r.domain,
          service: r.service,
          district,
          districtText: district ? null : r.district_name,
          asks_unknown_fact: r.asks_unknown_fact,
          via: provider === "openai" ? "openai" : "claude",
        };
      }
    } catch (err) {
      console.error(`[nlu] ${provider} call failed, using rules:`, err?.status ?? "", err?.message ?? err);
    }
  }
  return understandWithRules(text);
}

/* Tools of the availability flow + hand-off. Added to the toolset by the handler. */

import { config } from "../lib/config.js";
import * as store from "../lib/store.js";
import { sizesIn, saidYear, saidCount } from "./guard.js";
import { createRequest, listRequests, getRequest, updateRequest, setFlag } from "./requests.js";
import { PROFILE_TOOLS, profileNote, profileFactsText } from "./profile.js";
import { alertStaff, staffByRole, getChannel, categoryAr } from "./staffchannel.js";
import { rememberHandoff } from "./outbox.js";
import { createHandoff, activeHandoff, appendToHandoff, closeActiveHandoffs, saveAlertText } from "./handoffs.js";
import { normalizeAr } from "../lib/text.js";

const shadow = () => config.agentMode === "shadow"; // shadow: tools validate but change nothing and alert nobody
const SIZE = /^\d{3}\/\d{2}R\d{2}$/;
const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const sizeKey = (s) => sizesIn(s)[0] ?? null;

const str = (max = 120, min = 0) => ({ type: "string", maxLength: max, ...(min ? { minLength: min } : {}) });

/* Required fields per category (section 6 of the brief). Returns an error string or null. */
const westernDigits = (t) => String(t ?? "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

/* The customer wrote the quantity: as a standalone number or as a word. */
const saidQty = (text, n) => new RegExp(`(^|[^\\d])${n}([^\\d]|$)`).test(westernDigits(text)) || saidCount(text, n);

export function requiredFieldsError(a, ctx) {
  /* Same for the quantity, and the size field belongs to tyres only. */
  if (a.qty && !saidQty(ctx.customerText, a.qty)) a.qty = undefined;
  if (a.category !== "tires" && (a.size || a.size_source)) { a.size = undefined; a.size_source = undefined; }
  /* The model sometimes fills car_year with a number of its own. Keep it only with make + model, and only when the customer wrote that year. */
  if (a.car_year && !(a.car_make && a.car_model && saidYear(ctx.customerText, a.car_year))) a.car_year = undefined;
  const car = a.car_make && a.car_model && a.car_year;
  if (a.category === "tires") {
    if (!a.size && !car) return "tires need a size, or car_make + car_model + car_year. Ask the customer for what is missing in one message.";
    if (a.size) {
      if (!a.size_source) return "size_source is required with size (customer, photo or suggested)";
      const k = sizeKey(a.size);
      if (!k) return "size must look like 265/50R22";
      a.size = k;
      if (a.size_source === "suggested" && !ctx.round.suggestedSizes.includes(k)) return "a suggested size must come from suggest_size in this same turn";
      if (a.size_source !== "suggested") {
        const said = sizesIn(ctx.customerText ?? "");
        if (!said.includes(k)) return "that size was not written by the customer: do not invent it; use suggest_size or ask";
      }
    } else a.size_source = undefined;
  }
  if (a.category === "batteries" && !car && !a.battery_spec) return "batteries need the car (make + model + year) or the battery spec written on it";
  if ((a.category === "oils" || a.category === "accessories") && !a.product_description?.trim()) return "product_description is required";
  return null;
}

export const REQUEST_TOOLS = [
  ...PROFILE_TOOLS,
  {
    name: "submit_availability_request",
    description: "Raise a customer request to the staff. Create it when the request is ready: the product is clear and you asked for the useful details (district, brand, quantity, tyre manufacture age, oil type, how he wants the service). Put anything else the customer said in notes, in his own words. Never fill a field he did not say. After it succeeds tell the customer the request was raised to the specialist staff member who will contact them, with no time and no number.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["category"],
      properties: {
        category: { type: "string", enum: ["tires", "batteries", "oils", "accessories"] },
        size: str(20),
        size_source: { type: "string", enum: ["customer", "photo", "suggested"] },
        car_make: str(40),
        car_model: str(40),
        car_year: { type: "integer", minimum: 1980, maximum: new Date().getFullYear() + 1 },
        brand: str(40),
        qty: { type: "integer", minimum: 1, maximum: 50 },
        district: str(60),
        product_description: str(200),
        battery_spec: str(80),
        service: { type: "string", enum: ["branch", "roadside", "staff"], description: "How the customer wants it: visit a branch, roadside help, or the staff arranges it with him. Only what he said." },
        notes: str(300),
      },
    },
    async run(a, ctx) {
      const err = requiredFieldsError(a, ctx);
      if (err) return { error: err };
      if (shadow()) return { code: "draft", status: "open", category_ar: categoryAr(a.category), staff_notified: true, note: "shadow mode: nothing was sent" };
      const open = await listRequests({ phone: ctx.phone, status: "open" });
      const clean = Object.fromEntries(Object.entries(a).filter(([k, v]) => k !== "category" && v !== undefined && v !== null && v !== ""));
      const same = open.find((r) => r.category === a.category && JSON.stringify(Object.entries(r.payload).filter(([k]) => !k.startsWith("_")).sort()) === JSON.stringify(Object.entries(clean).sort()));
      if (same) return { code: same.code, status: "already_open", note: "the same request is already open: do not send it again" };
      const req = await createRequest({ phone: ctx.phone, category: a.category, payload: clean });
      const primary = (await staffByRole("primary"))[0];
      let notified = false;
      const ids = [];
      if (primary) {
        const r = await alertStaff(primary.phone, req).catch(() => ({ ok: false }));
        notified = !!r.ok;
        if (r.waMessageId) ids.push(r.waMessageId);
        if (!r.ok) console.error(`[requests] alert for ${req.code} failed${r.noTemplate ? " (24h window closed and STAFF_ALERT_TEMPLATE is not set)" : ""}`);
      } else console.error("[requests] no primary staff number configured");
      await updateRequest(req.code, { alert_wa_message_ids: ids });
      await setFlag({ ...req, payload: req.payload }, notified ? "alerted" : "alert_failed");
      const branchNote = a.service === "branch" && a.district ? " The customer wants to visit a branch: call find_nearest_branches for his district and include the nearest branch with its map link." : "";
      return { code: req.code, status: "open", category_ar: categoryAr(a.category), staff_notified: notified, note: `tell the customer you raised the request to the specialist staff member who will contact them, no time promise. Do not give any staff or customer-service number, and do not say whether an alert was delivered.${branchNote}` };
    },
  },
  {
    name: "get_request_status",
    description: "Status and staff answer of an availability request (the open one if no code).",
    parameters: { type: "object", additionalProperties: false, properties: { code: str(10) } },
    async run({ code }, ctx) {
      const rows = await listRequests({ phone: ctx.phone });
      const r = code ? rows.find((x) => x.code === code) : [...rows].reverse().find((x) => x.status === "open") ?? rows.at(-1);
      if (!r) return { found: false };
      return { found: true, code: r.code, status: r.status, category: r.category, request: Object.fromEntries(Object.entries(r.payload).filter(([k]) => !k.startsWith("_"))), reply: r.reply };
    },
  },
  {
    name: "cancel_request",
    description: "Cancel an open request of this customer.",
    parameters: { type: "object", additionalProperties: false, required: ["code"], properties: { code: str(10, 1) } },
    async run({ code }, ctx) {
      if (shadow()) return { ok: true, code };
      const r = await getRequest(code);
      if (!r || r.phone !== ctx.phone) return { error: "no such request for this customer" };
      if (r.status !== "open") return { error: `request is ${r.status}` };
      await updateRequest(code, { status: "cancelled" });
      const primary = (await staffByRole("primary"))[0];
      if (primary) await getChannel().text(primary.phone, `الطلب ${code} أُلغي من العميل.`).catch(() => {});
      return { ok: true, code };
    },
  },
  {
    name: "close_customer_requests",
    description: "The customer says his need is finished or he no longer wants it (he bought it, found it elsewhere, the problem is solved). Closes his open hand-offs and cancels his open availability requests, and tells the staff so nobody calls him for nothing. Not for a plain thank-you while he is still waiting.",
    parameters: { type: "object", additionalProperties: false, required: ["why"], properties: { why: str(200, 2) } },
    async run({ why }, ctx) {
      if (shadow()) return { ok: true, note: "shadow mode: nothing was changed" };
      const closed = await closeActiveHandoffs(ctx.phone, { by: "customer", note: why });
      const open = await listRequests({ phone: ctx.phone, status: "open" });
      for (const r of open) await updateRequest(r.code, { status: "cancelled" });
      const codes = open.map((r) => r.code);
      if (closed.length || codes.length) {
        const what = [closed.length && `التحويل ${closed.map((h) => `ت${h.id}`).join("، ")}`, codes.length && `الطلب ${codes.join("، ")}`].filter(Boolean).join(" و");
        const body = `✅ العميل wa.me/${ctx.phone} قال إن طلبه انتهى (${why}). أغلقت ${what}، فلا حاجة للتواصل معه.\nلو كان الإغلاق خطأ اكتب: فتح ت<رقم التحويل>`;
        /* The primary always; the backup too when one of these hand-offs had gone on to him. */
        const to = [...(await staffByRole("primary")).slice(0, 1), ...(closed.some((h) => h.escalated) ? await staffByRole("backup") : [])];
        for (const s of to) await getChannel().text(s.phone, body).catch(() => {});
      }
      return { ok: true, closed_handoffs: closed.length, cancelled_requests: codes.length, note: "thank the customer briefly. Do not mention staff alerts, request numbers or hand-off numbers." };
    },
  },
  {
    name: "handoff_to_staff",
    description: "Full hand-off to a person (complaint, anger, after-sales, request the tools cannot serve). Write the summary for the staff member. You keep answering the customer afterwards.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["reason", "summary"],
      properties: {
        reason: { type: "string", enum: ["customer_asked", "complaint", "after_sales", "beyond_tools", "data_incomplete", "other"] },
        summary: {
          type: "object",
          additionalProperties: false,
          required: ["wants", "done", "needed", "urgency"],
          properties: { wants: str(300, 2), done: str(300), needed: str(300, 2), urgency: { type: "string", enum: ["low", "normal", "high"] } },
        },
      },
    },
    async run(a, ctx) {
      if (shadow()) return { ok: true, staff_notified: true, note: "shadow mode: nothing was sent" };
      const out = await handoff({ phone: ctx.phone, reason: a.reason, summary: a.summary });
      return out.staff_notified
        ? { ok: true, staff_notified: true, note: out.already_sent ? "already passed to staff: reassure the customer briefly, no time promise, and keep helping" : "tell the customer a colleague will follow up, no time promise, and keep helping with anything else" }
        : { ok: true, staff_notified: false, note: "tell the customer the request was raised and a colleague will contact them. Do not give any staff or customer-service number." };
    },
  },
];

const URG = { low: "عادي", normal: "عادي", high: "🔴 مستعجل" };
export const handoffText = (phone, reason, s, id = null) =>
  [
    "🔔 تحويل من مساعد واف",
    id && `رقم التحويل: ت${id}`,
    `العميل: wa.me/${phone}`,
    `السبب: ${reason}`,
    `يريد: ${s.wants}`,
    s.done && `تم: ${s.done}`,
    `المطلوب: ${s.needed}`,
    `الأهمية: ${URG[s.urgency] ?? "عادي"}`,
    id && `\nبعد ما تتواصل معه اكتب: تم ت${id}، وللإغلاق: اغلاق ت${id}`,
  ].filter(Boolean).join("\n");
/* A new matter on a hand-off that is still open: a short update on the same number, not a second full alert. */
export const handoffUpdateText = (id, phone, reason, s) =>
  [`${s.urgency === "high" ? "🔴 تحديث مستعجل" : "🔔 تحديث"} على التحويل ت${id}`, `العميل: wa.me/${phone}`, `السبب: ${reason}`, `يريد: ${s.wants}`, `المطلوب: ${s.needed}`].join("\n");

/* The bot number has no phone app: staff answer from their own WhatsApp. So a hand-off never silences the agent.
   Within an hour only a repeat of the same matter is held back (a complaint after a price question still goes),
   with a ceiling so one customer cannot flood the staff. */
const HANDOFF_REPEAT_MS = 60 * 60_000;
const HANDOFF_MAX_PER_HOUR = 4;

const words = (s) => new Set(normalizeAr(String(s ?? "")).split(/\s+/).filter(Boolean));
const sameMatter = (a, b) => {
  const [x, y] = [words(a), words(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared || 1) >= 0.5;
};

export async function handoff({ phone, reason, summary }) {
  const session = (await store.getSession(phone)) ?? {};
  const sent = (session.handoffs ?? []).filter((h) => Date.now() - h.at < HANDOFF_REPEAT_MS);
  if (sent.length >= HANDOFF_MAX_PER_HOUR || sent.some((h) => h.reason === reason && sameMatter(h.wants, summary.wants))) return { staff_notified: true, already_sent: true };
  const primary = (await staffByRole("primary"))[0];

  /* One open hand-off per customer: a new matter is added to it and reaches staff as a short update on that
     number, not as a second full alert with a second record. */
  const open = await activeHandoff(phone).catch((e) => (console.error("[handoff] lookup failed:", e?.message ?? e), null));
  if (open) {
    await appendToHandoff(open.id, `تحديث: ${reason}: ${summary.wants}`).catch((e) => console.error("[handoff] append failed:", e?.message ?? e));
    let sentUpdate = false;
    const update = handoffUpdateText(open.id, phone, reason, summary);
    if (primary) sentUpdate = !!(await getChannel().text(primary.phone, update).catch(() => ({ ok: false }))).ok;
    if (open.escalated_at) for (const s of await staffByRole("backup")) await getChannel().text(s.phone, update).catch(() => {});
    if (sentUpdate) await store.saveSession(phone, { ...((await store.getSession(phone)) ?? {}), handoffs: [...sent, { reason, wants: summary.wants, at: Date.now() }] });
    return { staff_notified: sentUpdate, handoff_id: open.id, appended: true };
  }

  const row = await createHandoff({ phone, reason, wants: summary.wants }).catch((e) => (console.error("[handoff] record failed:", e?.message ?? e), null));
  const alert = handoffText(phone, reason, summary, row?.id ?? null);
  if (row) await saveAlertText(row.id, alert).catch((e) => console.error("[handoff] save alert failed:", e?.message ?? e)); // resent to the backup if nobody answers
  let ok = false;
  if (primary) ok = !!(await getChannel().text(primary.phone, alert).catch(() => ({ ok: false }))).ok;
  if (ok) {
    await store.saveSession(phone, { ...((await store.getSession(phone)) ?? {}), handoffs: [...sent, { reason, wants: summary.wants, at: Date.now() }] });
    await rememberHandoff(primary.phone, phone);
  }
  return { staff_notified: ok, handoff_id: row?.id ?? null };
}

/* What the agent knows about this customer's requests: staff text and prices the guard may allow. */
export async function requestFacts(phone) {
  const rows = await listRequests({ phone, sinceMs: Date.now() - 7 * 86400_000 });
  const prices = [];
  const parts = [];
  for (const r of rows) {
    const payload = Object.fromEntries(Object.entries(r.payload ?? {}).filter(([k]) => !k.startsWith("_")));
    parts.push(JSON.stringify(payload));
    if (r.reply) {
      parts.push(JSON.stringify(r.reply));
      if (r.status === "answered" && r.reply.price?.amount != null && r.reply.price.unit) prices.push({ amount: Number(r.reply.price.amount), unit: r.reply.price.unit });
    }
  }
  parts.push(await profileFactsText(phone));
  return { staffPayloadText: parts.join("\n"), prices };
}

export async function requestsNote(phone) {
  const open = await listRequests({ phone, status: "open" });
  const profile = await profileNote(phone);
  const h = await activeHandoff(phone).catch(() => null);
  const handoffLine = h && `الزبون عنده تحويل مفتوح عند الموظف منذ ${Math.max(1, Math.round((Date.now() - Date.parse(h.created_at)) / 60000))} دقيقة: لا تحوّل من جديد إلا لأمر جديد، ولو قال إن حاجته انتهت أغلقه بـ close_customer_requests.`;
  return [profile, handoffLine, ...open.map((r) => `طلب توفر مفتوح رقم ${r.code} (${categoryAr(r.category)}${r.payload?.size ? " " + r.payload.size : ""}) منذ ${Math.max(1, Math.round((Date.now() - Date.parse(r.created_at)) / 60000))} دقيقة: لا تكرره.`)].filter(Boolean).join("\n");
}

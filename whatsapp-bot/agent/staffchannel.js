/* StaffChannel: how the agent talks to the staff who answer availability requests.
   First implementation: WhatsApp. The interface is small so another channel can replace it:
     channel.send(to, message) -> { ok, waMessageId?, windowClosed? }
   Inside the 24h window the alert carries quick-reply buttons. Outside it WhatsApp only accepts an approved
   template: HOOK = STAFF_ALERT_TEMPLATE (same variable as the old bot). Without it the failure is logged and reported. */

import { config } from "../lib/config.js";
import { getDb } from "../lib/store.js";
import { sendMessage } from "../lib/whatsapp.js";
import { site } from "../lib/catalog.js";
import { findByAlertId, updateRequest } from "./requests.js";

const digits = (s) => String(s ?? "").replace(/\D/g, "");
let dry = 0;

export async function getStaff() {
  const list = [];
  const add = (phone, role, name = null) => { const p = digits(phone); if (p && !list.some((s) => s.phone === p)) list.push({ phone: p, role, name }); };
  const db = getDb();
  if (db) {
    const { data } = await db.from("wa_staff").select("phone,name,role,active").eq("active", true);
    for (const s of data ?? []) add(s.phone, s.role, s.name);
  }
  add(config.staffPrimary, "primary");
  for (const n of String(config.staffBackup).split(",")) add(n, "backup");
  return list;
}

export const isStaffPhone = async (phone) => (await getStaff()).some((s) => s.phone === digits(phone));
export const staffByRole = async (role) => (await getStaff()).filter((s) => s.role === role);

/* The template has no buttons, so the "reply with buttons" footer is dropped from its text. */
export const templateBody = (s) => String(s).replace(/\n\nتواصل مع العميل مباشرة[\s\S]*$/, "");
const oneLine = (s) => s.replace(/\s*\n\s*/g, " | ").replace(/\s{2,}/g, " ").slice(0, 1000);

async function post(to, message, { template = true } = {}) {
  let res = await sendMessage(to, message);
  if (res?.dryRun) return { ok: true, waMessageId: `dry.${++dry}` };
  if (res?.ok) {
    const j = await res.json().catch(() => null);
    return { ok: true, waMessageId: j?.messages?.[0]?.id ?? null };
  }
  const closed = /131047|131026|re-engagement|24 hour/i.test(res?.errorText ?? "");
  if (closed && template && config.staffAlertTemplate) {
    const t = await sendTemplate(to, message.interactive?.body?.text ?? message.text?.body ?? "");
    if (t.ok) return t;
  }
  return { ok: false, windowClosed: closed, noTemplate: closed && !config.staffAlertTemplate };
}

async function sendTemplate(to, body) {
  const res = await sendMessage(to, {
    type: "template",
    template: { name: config.staffAlertTemplate, language: { code: config.staffAlertTemplateLang || "ar" }, components: [{ type: "body", parameters: [{ type: "text", text: oneLine(templateBody(body)) }] }] },
  });
  if (res?.dryRun) return { ok: true, viaTemplate: true, waMessageId: `dry.${++dry}` };
  if (!res?.ok) return { ok: false };
  return { ok: true, viaTemplate: true, waMessageId: (await res.json().catch(() => null))?.messages?.[0]?.id ?? null };
}

/* Meta accepts a free-form message to a closed 24h window (HTTP 200) and only reports the refusal later, as a
   webhook status "failed" with code 131047. For a staff alert, send it again as the approved template. */
export async function retryFailedStatus(status) {
  const code = status?.errors?.[0]?.code;
  console.log(`[webhook] status failed to ...${String(status?.recipient_id ?? "").slice(-4)} code=${code ?? "?"} ${status?.errors?.[0]?.title ?? ""}`);
  if (Number(code) !== 131047 || !config.staffAlertTemplate) return { retried: false };
  if (!(await isStaffPhone(status.recipient_id))) return { retried: false };
  const req = await findByAlertId(status.id);
  if (!req || req.status !== "open") return { retried: false };
  const t = await sendTemplate(status.recipient_id, alertText(req));
  if (t.ok && t.waMessageId) await updateRequest(req.code, { alert_wa_message_ids: [...(req.alert_wa_message_ids ?? []), t.waMessageId] });
  console.log(`[webhook] alert ${req.code} resent as template: ${t.ok}`);
  return { retried: t.ok, code: req.code };
}

export const whatsappStaffChannel = {
  send: (to, message) => post(to, message),
  text: (to, body) => post(to, { type: "text", text: { body, preview_url: false } }),
  buttons: (to, body, buttons) =>
    post(to, { type: "interactive", interactive: { type: "button", body: { text: body.slice(0, 1000) }, action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) } } }),
};

let channel = whatsappStaffChannel;
export const getChannel = () => channel;
export const setChannel = (c) => void (channel = c ?? whatsappStaffChannel);

/* ---- message texts (staff-facing, compact) ---- */
const CATEGORY_AR = { tires: "إطارات", batteries: "بطاريات", oils: "زيوت", accessories: "زينة" };
export const categoryAr = (c) => CATEGORY_AR[c] ?? c;

const SERVICE_AR = { branch: "زيارة الفرع", roadside: "مساعدة على الطريق", staff: "يرتب معه الموظف" };

export function alertText(req) {
  const p = req.payload ?? {};
  const car = [p.car_make, p.car_model, p.car_year].filter(Boolean).join(" ");
  const sizeLine = p.size ? `${p.size}${p.size_source === "suggested" ? " ⚠️ مقترح من المساعد، غير مؤكد" : p.size_source === "photo" ? " (من صورة العميل)" : ""}` : null;
  return [
    `🔔 طلب توفر رقم ${req.code}`,
    `الفئة: ${categoryAr(req.category)}`,
    sizeLine && `المقاس: ${sizeLine}`,
    p.product_description && `المنتج: ${p.product_description}`,
    p.battery_spec && `مواصفة البطارية: ${p.battery_spec}`,
    p.brand && `الماركة: ${p.brand}`,
    p.qty && `الكمية: ${p.qty}`,
    car && `السيارة: ${car}`,
    p.district && `الحي: ${p.district}`,
    p.service && `الخدمة: ${SERVICE_AR[p.service] ?? p.service}`,
    p.notes && `تفاصيل: ${p.notes}`,
    `العميل: wa.me/${req.phone}`,
    "",
    `تواصل مع العميل مباشرة عبر الرابط أعلاه، أو رد بالأزرار، أو اكتب: ${req.code} متوفر النرجس 450 للحبة`,
  ].filter((x) => x !== null && x !== undefined && x !== false).join("\n");
}

export const alertButtons = (code) => [
  { id: `av:${code}:yes`, title: "متوفر" },
  { id: `av:${code}:no`, title: "غير متوفر" },
  { id: `av:${code}:me`, title: "أتواصل أنا" },
];

/* Alert one staff member about a request. Returns { ok, waMessageId, ... }. */
export const alertStaff = (to, req, { reminder = false } = {}) =>
  getChannel().buttons(to, `${reminder ? "⏰ تذكير\n" : ""}${alertText(req)}`, alertButtons(req.code));

export const customerServiceNumber = () => site.contact.customerService.display;

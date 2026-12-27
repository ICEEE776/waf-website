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
import { rememberSent, findSent } from "./outbox.js";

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
  const res = await sendMessage(to, message);
  if (res?.ok || res?.dryRun) {
    const waMessageId = res.dryRun ? `dry.${++dry}` : ((await res.json().catch(() => null))?.messages?.[0]?.id ?? null);
    /* Meta may still refuse it later (closed window): keep it so it can go again as a template. */
    if (template) await rememberSent(to, waMessageId, message.interactive?.body?.text ?? message.text?.body, config.staffAlertTemplate);
    return { ok: true, waMessageId };
  }
  const closed = /131047|131026|re-engagement|24 hour/i.test(res?.errorText ?? "");
  if (closed && template && config.staffAlertTemplate) {
    const t = await sendTemplate(to, message.interactive?.body?.text ?? message.text?.body ?? "");
    if (t.ok) return t;
  }
  return { ok: false, windowClosed: closed, noTemplate: closed && !config.staffAlertTemplate };
}

async function sendTemplate(to, body, name = config.staffAlertTemplate) {
  const res = await sendMessage(to, {
    type: "template",
    template: { name, language: { code: config.staffAlertTemplateLang || "ar" }, components: [{ type: "body", parameters: [{ type: "text", text: oneLine(templateBody(body)) }] }] },
  });
  if (res?.dryRun) return { ok: true, viaTemplate: true, waMessageId: `dry.${++dry}` };
  if (!res?.ok) return { ok: false };
  return { ok: true, viaTemplate: true, waMessageId: (await res.json().catch(() => null))?.messages?.[0]?.id ?? null };
}

/* Meta accepts a free-form message to a closed 24h window (HTTP 200) and only reports the refusal later, as a
   webhook status "failed" with code 131047. For staff and owner messages, send it again as the approved template. */
export async function retryFailedStatus(status) {
  const code = status?.errors?.[0]?.code;
  console.log(`[webhook] status failed to ...${String(status?.recipient_id ?? "").slice(-4)} code=${code ?? "?"} ${status?.errors?.[0]?.title ?? ""}`);
  if (Number(code) !== 131047) return { retried: false };
  const to = status.recipient_id;
  const req = config.staffAlertTemplate && (await isStaffPhone(to)) ? await findByAlertId(status.id) : null;
  if (req) {
    if (req.status !== "open") return { retried: false };
    const t = await sendTemplate(to, alertText(req));
    if (t.ok && t.waMessageId) await updateRequest(req.code, { alert_wa_message_ids: [...(req.alert_wa_message_ids ?? []), t.waMessageId] });
    console.log(`[webhook] alert ${req.code} resent as template: ${t.ok}`);
    return { retried: t.ok, code: req.code };
  }
  /* Hand-offs, notices and owner alerts. */
  const sent = await findSent(to, status.id);
  if (!sent) return { retried: false };
  const t = await sendTemplate(to, sent.body, sent.template);
  console.log(`[webhook] message resent as template: ${t.ok}`);
  return { retried: t.ok };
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

const SERVICE_PHRASE = { branch: "ويفضّل زيارة أقرب فرع", roadside: "ويفضّل مساعدة على الطريق", staff: "ويبغى الموظف يرتب معه" };

/* One readable sentence for the staff member, then the customer's link. */
export function alertText(req) {
  const p = req.payload ?? {};
  const car = [p.car_make, p.car_model, p.car_year].filter(Boolean).join(" ");
  const flag = p.size_source === "suggested" ? " (مقاس مقترح من المساعد، غير مؤكد)" : p.size_source === "photo" ? " (من صورة العميل)" : "";
  const description = String(p.product_description ?? "");
  const brandName = p.brand && !description.includes(p.brand) ? p.brand : null;
  const brand = brandName && (/^(أي|اي) ماركة$/.test(brandName) ? brandName : `ماركة ${brandName}`);
  /* The description often says the quantity already ("4 لتر"). */
  const qty = p.qty && !new RegExp(`(^|\\s)${p.qty}(\\s|،|$)`).test(description.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))) ? p.qty : null;
  const district = String(p.district ?? "").replace(/^\s*(حي\s+)+/, "").trim();
  const what = {
    tires: ["إطارات", p.size && `مقاس ${p.size}${flag}`, brand, qty && `العدد ${qty}`],
    batteries: ["بطارية", p.battery_spec, brand, qty && `العدد ${qty}`],
    oils: [p.product_description || "زيت", brand, qty && `الكمية ${qty}`],
    accessories: [p.product_description || "زينة", brand, qty && `العدد ${qty}`],
  }[req.category] ?? [categoryAr(req.category), p.product_description];
  const parts = [what.filter(Boolean).join("، ")];
  if (req.category === "tires" && p.product_description) parts.push(p.product_description);
  const sentence = [
    `عميل${district ? ` في حي ${district}` : ""} يبغى ${parts.filter(Boolean).join("، ")}`,
    car && `، لسيارة ${car}`,
    p.service && SERVICE_PHRASE[p.service],
  ].filter(Boolean).join(" ").replace(" ،", "،");
  return [
    `🔔 طلب رقم ${req.code}: ${sentence}.`,
    p.notes && `ملاحظات العميل: ${p.notes}`,
    `رقم العميل للتواصل المباشر: wa.me/${req.phone}`,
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

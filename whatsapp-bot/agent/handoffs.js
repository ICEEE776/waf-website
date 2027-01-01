/* Hand-off records: rows of wa_requests with intent "human" (supabase/handoff-status.sql adds the status columns).
   A hand-off is open until a staff member marks it contacted or closed, or the customer says his need is done.
   Staff can reopen one by mistake closed. Without Supabase the rows live in memory (tests, local runs). */

import { getDb, memoryHandoffs } from "../lib/store.js";

export const ACTIVE = ["open", "contacted"];
export const STATUS_AR = { open: "مفتوح", contacted: "تم التواصل", closed: "مغلق" };
const COLS = "id,phone,message,status,created_at,closed_at,closed_by,close_note,escalated_at,alert_text";

const mem = () => memoryHandoffs();

export async function createHandoff({ phone, reason, wants }) {
  const row = { phone, intent: "human", source: "agent", message: `${reason}: ${wants}`, status: "open" };
  const db = getDb();
  if (!db) {
    const r = { id: mem().reduce((m, x) => Math.max(m, x.id), 0) + 1, ...row, created_at: new Date().toISOString(), closed_at: null, closed_by: null, close_note: null, escalated_at: null, alert_text: null };
    mem().push(r);
    return { ...r };
  }
  const { data, error } = await db.from("wa_requests").insert(row).select(COLS).single();
  if (error) throw error;
  return data;
}

export async function getHandoff(id) {
  const db = getDb();
  if (!db) {
    const r = mem().find((x) => x.id === Number(id));
    return r ? { ...r } : null;
  }
  const { data, error } = await db.from("wa_requests").select(COLS).eq("id", Number(id)).eq("intent", "human").maybeSingle();
  if (error) throw error;
  return data;
}

/* The newest hand-off of this customer that is still open or contacted. */
export async function activeHandoff(phone) {
  const db = getDb();
  if (!db) {
    const r = [...mem()].reverse().find((x) => x.phone === phone && ACTIVE.includes(x.status));
    return r ? { ...r } : null;
  }
  const { data, error } = await db.from("wa_requests").select(COLS).eq("phone", phone).eq("intent", "human").in("status", ACTIVE).order("created_at", { ascending: false }).limit(1);
  if (error) throw error;
  return data?.[0] ?? null;
}

/* open | contacted | closed. Closing stamps who and when; reopening clears it. */
export async function setHandoffStatus(id, status, { by = null, note = null } = {}) {
  if (!STATUS_AR[status]) throw new Error(`unknown hand-off status: ${status}`);
  const patch = status === "closed"
    ? { status, closed_at: new Date().toISOString(), closed_by: by, close_note: note }
    : { status, closed_at: null, closed_by: status === "contacted" ? by : null, close_note: note };
  const db = getDb();
  if (!db) {
    const r = mem().find((x) => x.id === Number(id));
    if (!r) return null;
    Object.assign(r, patch);
    return { ...r };
  }
  const { data, error } = await db.from("wa_requests").update(patch).eq("id", Number(id)).eq("intent", "human").select(COLS).maybeSingle();
  if (error) throw error;
  return data;
}

/* A later matter of the same customer goes on his open hand-off instead of a new alert. */
export async function appendToHandoff(id, text) {
  const h = await getHandoff(id);
  if (!h) return null;
  const message = `${h.message ?? ""}\n${text}`.slice(-2000);
  const db = getDb();
  if (!db) {
    Object.assign(mem().find((x) => x.id === Number(id)), { message });
    return { ...h, message };
  }
  const { error } = await db.from("wa_requests").update({ message }).eq("id", Number(id));
  if (error) throw error;
  return { ...h, message };
}

/* Closes every open or contacted hand-off of this customer. Returns what it closed: [{ id, escalated }]. */
export async function closeActiveHandoffs(phone, { by, note } = {}) {
  const out = [];
  for (let h = await activeHandoff(phone); h; h = await activeHandoff(phone)) {
    await setHandoffStatus(h.id, "closed", { by, note });
    out.push({ id: h.id, escalated: !!h.escalated_at });
    if (out.length > 50) break; // safety net
  }
  return out;
}

/* Fields written once the alert is out: the text the staff got, or when it went on to the backup. */
async function patchHandoff(id, patch) {
  const db = getDb();
  if (!db) {
    const r = mem().find((x) => x.id === Number(id));
    if (r) Object.assign(r, patch);
    return;
  }
  const { error } = await db.from("wa_requests").update(patch).eq("id", Number(id));
  if (error) throw error;
}
export const saveAlertText = (id, text) => patchHandoff(id, { alert_text: text });
export const markEscalated = (id) => patchHandoff(id, { escalated_at: new Date().toISOString() });

/* Hand-offs still "open" (nobody wrote تم or اغلاق) longer than `min` minutes, not yet sent on to the backup. */
export async function handoffsToEscalate(min, now = Date.now()) {
  const before = new Date(now - min * 60_000).toISOString();
  const db = getDb();
  if (!db) return mem().filter((x) => x.status === "open" && !x.escalated_at && x.created_at <= before).map((x) => ({ ...x }));
  const { data, error } = await db.from("wa_requests").select(COLS).eq("intent", "human").eq("status", "open").is("escalated_at", null).lte("created_at", before).order("created_at").limit(20);
  if (error) throw error;
  return data ?? [];
}

/* The same alert the primary got, with a first line saying why it reaches the backup. */
export function escalationText(h, min) {
  const body = h.alert_text || ["🔔 تحويل من مساعد واف", `رقم التحويل: ت${h.id}`, `العميل: wa.me/${h.phone}`, `يريد: ${h.message ?? ""}`, `\nبعد ما تتواصل معه اكتب: تم ت${h.id}، وللإغلاق: اغلاق ت${h.id}`].join("\n");
  return `⏰ الموظف الأساسي ما رد على هذا التحويل خلال ${min} دقائق، نرسله لك لتتصرف:\n\n${body}`;
}

/* Staff commands, written with the "ت" mark so they never clash with availability codes ("14 متوفر"):
   "اغلاق ت12", "تم ت12" (contacted), "فتح ت12". Anything after the number is kept as the note. */
const normalize = (s) =>
  String(s ?? "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .trim();
const COMMANDS = [
  [/^(?:اغلاق|اغلق|اقفل|قفل|سكر)$/, "closed"],
  [/^(?:تم التواصل|تواصلت|تم)$/, "contacted"],
  [/^(?:فتح|افتح|اعاده فتح)$/, "open"],
];
export function parseHandoffCommand(text) {
  const m = normalize(text).match(/^(.+?)\s*ت\s*(\d{1,9})(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  const hit = COMMANDS.find(([re]) => re.test(m[1].trim()));
  return hit ? { status: hit[1], id: Number(m[2]), note: m[3]?.trim() || null } : null;
}

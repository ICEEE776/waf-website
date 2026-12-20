/* Availability requests (table wa_availability_requests; memory in tests and local chat).
   reply = { status: available|unavailable|partial|alternative, branches: [{slug, note?}],
             price: { amount, unit: piece|set, qty? } | null, note, source: button|quote|text|voice } */

import { getDb } from "../lib/store.js";
import { config } from "../lib/config.js";

const mem = { rows: [], seq: 100 };
const iso = (ms) => new Date(ms).toISOString();
const must = (res, label) => {
  if (res.error) throw new Error(`[requests] ${label}: ${res.error.message}`);
  return res.data;
};

export async function createRequest({ phone, category, payload }) {
  const db = getDb();
  const now = Date.now();
  const expires_at = iso(now + config.requestExpireMin * 60_000);
  if (!db) {
    const row = { id: ++mem.seq, code: String(mem.seq), phone, category, payload, status: "open", created_at: iso(now), answered_at: null, reply: null, alert_wa_message_ids: [], expires_at, _flags: {} };
    mem.rows.push(row);
    return row;
  }
  const row = must(await db.from("wa_availability_requests").insert({ phone, category, payload, expires_at }).select().single(), "create");
  return must(await db.from("wa_availability_requests").update({ code: String(row.id) }).eq("id", row.id).select().single(), "code");
}

const patchMem = (code, patch) => {
  const r = mem.rows.find((x) => x.code === String(code));
  if (r) Object.assign(r, patch);
  return r ?? null;
};

export async function updateRequest(code, patch) {
  const db = getDb();
  if (!db) return patchMem(code, patch);
  return must(await db.from("wa_availability_requests").update(patch).eq("code", String(code)).select().maybeSingle(), "update");
}

export async function getRequest(code) {
  const db = getDb();
  if (!db) return mem.rows.find((x) => x.code === String(code)) ?? null;
  return must(await db.from("wa_availability_requests").select("*").eq("code", String(code)).maybeSingle(), "get");
}

export async function listRequests({ phone = null, status = null, sinceMs = null } = {}) {
  const db = getDb();
  if (!db) {
    return mem.rows.filter((r) => (!phone || r.phone === phone) && (!status || (Array.isArray(status) ? status : [status]).includes(r.status)) && (!sinceMs || Date.parse(r.created_at) >= sinceMs));
  }
  let q = db.from("wa_availability_requests").select("*").order("id");
  if (phone) q = q.eq("phone", phone);
  if (status) q = Array.isArray(status) ? q.in("status", status) : q.eq("status", status);
  if (sinceMs) q = q.gte("created_at", iso(sinceMs));
  return must(await q, "list");
}

export async function findByAlertId(waMessageId) {
  const db = getDb();
  if (!db) return mem.rows.find((r) => r.alert_wa_message_ids.includes(waMessageId)) ?? null;
  return must(await db.from("wa_availability_requests").select("*").contains("alert_wa_message_ids", [waMessageId]).maybeSingle(), "findByAlertId");
}

/* Non-persistent bookkeeping flags (reminder sent, honest message sent) live in payload._flags. */
export const flagsOf = (r) => r.payload?._flags ?? {};
export async function setFlag(r, name) {
  const payload = { ...(r.payload ?? {}), _flags: { ...flagsOf(r), [name]: Date.now() } };
  r.payload = payload;
  return updateRequest(r.code, { payload });
}

export const _resetRequests = () => { mem.rows.length = 0; mem.seq = 100; };

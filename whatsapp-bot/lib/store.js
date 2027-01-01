/* Conversation state and logs.
   With SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY set, everything is saved in Supabase
   (tables in supabase/schema.sql). Without them, state lives in memory and logs go
   to the console: fine for local tests, not for production (serverless memory resets). */

import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";

const memory = { sessions: new Map(), seen: new Set(), hits: new Map(), locks: new Map(), messages: [], handoffs: [] };

/* Hand-off rows in memory mode (agent/handoffs.js). */
export const memoryHandoffs = () => memory.handoffs;

let db = null;
if (config.supabaseUrl && config.supabaseKey) {
  db = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
}

/* The Supabase client (null in memory mode), for agent/ stores. */
export const getDb = () => db;

export const storeKind = () => (db ? "supabase" : "memory");

async function safe(label, fn) {
  try {
    return await fn();
  } catch (err) {
    console.error(`[store] ${label} failed:`, err?.message ?? err);
    return null;
  }
}

/* Meta can deliver the same message twice; true means "first time we see it". */
export async function claimMessage(waMessageId) {
  if (!waMessageId) return true;
  if (!db) {
    if (memory.seen.has(waMessageId)) return false;
    memory.seen.add(waMessageId);
    return true;
  }
  const { error } = await db.from("wa_processed").insert({ wa_message_id: waMessageId });
  if (error?.code === "23505") return false; // unique violation = already handled
  if (error) console.error("[store] claimMessage:", error.message);
  return true;
}

/* Session = { lang, stage, pendingService, handoffUntil, lastSeen }. */
export async function getSession(phone) {
  if (!db) return memory.sessions.get(phone) ?? null;
  const row = await safe("getSession", async () => {
    const { data, error } = await db.from("wa_sessions").select("state").eq("phone", phone).maybeSingle();
    if (error) throw error;
    return data;
  });
  return row?.state ?? null;
}

export async function saveSession(phone, state, profileName) {
  if (!db) return void memory.sessions.set(phone, state);
  await safe("saveSession", async () => {
    const { error } = await db
      .from("wa_sessions")
      .upsert({ phone, state, profile_name: profileName ?? null, updated_at: new Date().toISOString() });
    if (error) throw error;
  });
}

/* Every message in and out. */
export async function logMessage({ phone, direction, waMessageId = null, type, body = null, payload = null, role = null }) {
  if (!db) {
    memory.messages.push({ phone, direction, waMessageId, wa_message_id: waMessageId, type, body, payload, role, created_at: new Date().toISOString() });
    if (memory.messages.length > 5000) memory.messages.splice(0, 1000);
    return;
  }
  await safe("logMessage", async () => {
    const { error } = await db.from("wa_messages").insert({
      phone,
      direction,
      wa_message_id: waMessageId,
      type,
      body,
      payload,
      ...(role ? { role } : {}), // column added by supabase/agent-schema.sql; sent only when used
    });
    if (error) throw error;
  });
}

/* One row per customer request: what they wanted, where, and which branch we gave. */
export async function logRequest(req) {
  const row = {
    phone: req.phone,
    intent: req.intent,
    domain: req.domain ?? null,
    service: req.service ?? null,
    district: req.district ?? null,
    lat: req.lat ?? null,
    lng: req.lng ?? null,
    branch: req.branch ?? null,
    distance_km: req.distanceKm != null ? Number(req.distanceKm.toFixed(2)) : null,
    source: req.source ?? null,
    message: req.message ?? null,
  };
  if (!db) return void console.log("[request]", JSON.stringify(row));
  await safe("logRequest", async () => {
    const { error } = await db.from("wa_requests").insert(row);
    if (error) throw error;
  });
}

/* Rate limit: true when this phone already sent `max` messages in the last `windowMs`.
   Counts the message being handled too. Supabase counts logged incoming messages (wa_messages);
   without it the count is kept in memory. If the count fails, the message is allowed. */
export async function isOverLimit(phone, max = 8, windowMs = 60_000) {
  const since = Date.now() - windowMs;
  if (!db) {
    const hits = (memory.hits.get(phone) ?? []).filter((t) => t > since);
    hits.push(Date.now());
    memory.hits.set(phone, hits);
    return hits.length > max;
  }
  const count = await safe("isOverLimit", async () => {
    const { count, error } = await db
      .from("wa_messages")
      .select("id", { count: "exact", head: true })
      .eq("phone", phone)
      .eq("direction", "in")
      .gte("created_at", new Date(since).toISOString());
    if (error) throw error;
    return count;
  });
  return (count ?? 0) >= max;
}

/* One message at a time per customer: two quick messages would otherwise read the same session
   and the second save would overwrite the first. Supabase: a row in wa_locks (expires after 25 s,
   so a crashed call cannot block the customer). Memory: a queue per phone. If the lock cannot be
   had within 10 s, or the lock table is missing, the message is handled anyway. */
export async function withLock(phone, fn) {
  if (!db) {
    const prev = memory.locks.get(phone) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    memory.locks.set(phone, tail);
    tail.then(() => memory.locks.get(phone) === tail && memory.locks.delete(phone));
    return run;
  }
  const deadline = Date.now() + 10_000;
  let held = false;
  while (!held) {
    const { error } = await db.from("wa_locks").insert({ phone, locked_until: new Date(Date.now() + 25_000).toISOString() });
    if (!error) held = true;
    else if (error.code !== "23505") {
      console.error("[store] lock:", error.message); // table missing or db down: go on without a lock
      break;
    } else {
      await db.from("wa_locks").delete().eq("phone", phone).lt("locked_until", new Date().toISOString()); // expired lock
      if (Date.now() > deadline) break;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  try {
    return await fn();
  } finally {
    if (held) await db.from("wa_locks").delete().eq("phone", phone).then(() => {}, () => {});
  }
}

/* The stored row of one message (payload = the raw Meta message), and a way to replace its text after media was read. */
export async function getMessageByWaId(waMessageId) {
  if (!waMessageId) return null;
  if (!db) return memory.messages.find((m) => m.wa_message_id === waMessageId) ?? null;
  return safe("getMessageByWaId", async () => {
    const { data, error } = await db.from("wa_messages").select("id,type,body,payload").eq("wa_message_id", waMessageId).eq("direction", "in").maybeSingle();
    if (error) throw error;
    return data;
  });
}

export async function setMessageBody(waMessageId, body) {
  if (!waMessageId) return;
  if (!db) {
    const m = memory.messages.find((x) => x.wa_message_id === waMessageId);
    if (m) m.body = body;
    return;
  }
  await safe("setMessageBody", async () => {
    const { error } = await db.from("wa_messages").update({ body }).eq("wa_message_id", waMessageId).eq("direction", "in");
    if (error) throw error;
  });
}

/* Last n saved messages of a customer, oldest first: [{ role, direction, type, body, created_at }].
   role: customer | agent | staff_human | system | draft (old rows without role: customer for "in", agent for "out"). */
export async function recentMessages(phone, n = 30) {
  const norm = (r) => ({ ...r, legacy: !r.role, role: r.role ?? (r.direction === "in" ? "customer" : "agent") }); // legacy = written by the old bot (no role)
  if (!db) return memory.messages.filter((m) => m.phone === phone).slice(-n).map(norm);
  const rows = await safe("recentMessages", async () => {
    let res = await db.from("wa_messages").select("direction,type,body,role,created_at").eq("phone", phone).order("id", { ascending: false }).limit(n);
    if (res.error) res = await db.from("wa_messages").select("direction,type,body,created_at").eq("phone", phone).order("id", { ascending: false }).limit(n);
    if (res.error) throw res.error;
    return res.data;
  });
  return (rows ?? []).reverse().map(norm);
}

/* Tests only. */
export function _resetMemory() {
  memory.sessions.clear();
  memory.seen.clear();
  memory.hits.clear();
  memory.locks.clear();
  memory.messages.length = 0;
  memory.handoffs.length = 0;
}

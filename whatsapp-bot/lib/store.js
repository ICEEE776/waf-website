/* Conversation state and logs.
   With SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY set, everything is saved in Supabase
   (tables in supabase/schema.sql). Without them, state lives in memory and logs go
   to the console: fine for local tests, not for production (serverless memory resets). */

import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";

const memory = { sessions: new Map(), seen: new Set() };

let db = null;
if (config.supabaseUrl && config.supabaseKey) {
  db = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
}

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
export async function logMessage({ phone, direction, waMessageId = null, type, body = null, payload = null }) {
  if (!db) return;
  await safe("logMessage", async () => {
    const { error } = await db.from("wa_messages").insert({
      phone,
      direction,
      wa_message_id: waMessageId,
      type,
      body,
      payload,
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

/* Tests only. */
export function _resetMemory() {
  memory.sessions.clear();
  memory.seen.clear();
}

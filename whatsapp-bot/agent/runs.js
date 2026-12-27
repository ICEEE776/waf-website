/* Phase 7: one row per agent round (table agent_runs), cost limits, owner alerts.
   Cost = tokens × the prices the owner sets (AGENT_PRICE_*). Without prices the cost is unknown and the
   cost limits cannot be enforced: a warning is logged once and the limits are skipped. */

import { config } from "../lib/config.js";
import { getDb } from "../lib/store.js";
import { sendMessage } from "../lib/whatsapp.js";
import { rememberSent } from "./outbox.js";

const mem = [];
const mask = (p) => `...${String(p).slice(-4)}`;
let warnedNoPrice = false;

export function costOf(usage) {
  if (config.priceInPerM == null || config.priceOutPerM == null) return null;
  const fresh = Math.max(0, (usage.input ?? 0) - (usage.cached ?? 0));
  const cachedRate = config.priceCachedInPerM ?? config.priceInPerM; // unset = the full input price (conservative)
  return (fresh * config.priceInPerM + (usage.cached ?? 0) * cachedRate + (usage.output ?? 0) * config.priceOutPerM) / 1e6;
}

export async function recordRun({ phone, run, durationMs }) {
  const row = {
    phone,
    model: config.modelAgent || null,
    status: run.status,
    reason: run.reason ?? null,
    tools: run.toolLog ?? run.toolsUsed ?? [],
    guard: run.guardRejections?.length ? run.guardRejections : null,
    input_tokens: run.usage?.input ?? 0,
    output_tokens: run.usage?.output ?? 0,
    cached_tokens: run.usage?.cached ?? 0,
    cost_usd: costOf(run.usage ?? {}),
    duration_ms: durationMs ?? null,
    created_at: new Date().toISOString(),
  };
  const db = getDb();
  if (!db) {
    mem.push(row);
    return row;
  }
  const { error } = await db.from("agent_runs").insert(row);
  if (error) console.error("[runs] insert failed:", error.message);
  return row;
}

async function sumSince(sinceIso, phone = null) {
  const db = getDb();
  if (!db) return mem.filter((r) => r.created_at >= sinceIso && (!phone || r.phone === phone)).reduce((s, r) => s + (r.cost_usd ?? 0), 0);
  let q = db.from("agent_runs").select("cost_usd").gte("created_at", sinceIso);
  if (phone) q = q.eq("phone", phone);
  const { data } = await q.limit(20000);
  return (data ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
}

/* -> { ok, reason? }. Limits come from the owner's environment; an unset limit is not enforced. */
export async function budgetCheck(phone, now = new Date()) {
  const limits = [["daily", config.budgetDaily, new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(), null], ["monthly", config.budgetMonthly, new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), null], ["conversation", config.budgetPerConversation, new Date(now.getTime() - 24 * 3600_000).toISOString(), phone]];
  const active = limits.filter(([, v]) => v != null);
  if (!active.length) return { ok: true };
  if (config.priceInPerM == null || config.priceOutPerM == null) {
    if (!warnedNoPrice) console.warn("[runs] cost limits are set but AGENT_PRICE_IN_PER_1M_USD / AGENT_PRICE_OUT_PER_1M_USD are not: limits are NOT enforced");
    warnedNoPrice = true;
    return { ok: true };
  }
  for (const [name, limit, since, who] of active) {
    const spent = await sumSince(since, who);
    if (spent >= limit) return { ok: false, reason: `${name} cost limit reached (${spent.toFixed(2)} of ${limit} USD)` };
  }
  return { ok: true };
}

/* Alert the owner: text (inside the 24h window) or the approved template (OWNER_ALERT_TEMPLATE). Never throws. */
let lastAlert = new Map();
export async function alertOwner(kind, message) {
  const to = String(config.ownerAlertNumber).replace(/\D/g, "");
  const key = kind;
  if (Date.now() - (lastAlert.get(key) ?? 0) < 10 * 60_000) return false; // at most one alert per kind per 10 minutes
  lastAlert.set(key, Date.now());
  console.error(`[OWNER ALERT] ${kind}: ${message}`);
  if (!to) return false;
  const body = `⚠️ مساعد واف: ${message}`.slice(0, 900);
  try {
    let res = await sendMessage(to, { type: "text", text: { body, preview_url: false } });
    if (res?.ok && config.ownerAlertTemplate) await rememberSent(to, (await res.json().catch(() => null))?.messages?.[0]?.id, body, config.ownerAlertTemplate);
    if (!res?.ok && config.ownerAlertTemplate) {
      res = await sendMessage(to, { type: "template", template: { name: config.ownerAlertTemplate, language: { code: "ar" }, components: [{ type: "body", parameters: [{ type: "text", text: body.replace(/\s*\n\s*/g, " | ") }] }] } });
    }
    return !!res?.ok;
  } catch (err) {
    console.error("[runs] owner alert failed:", err?.message ?? err);
    return false;
  }
}

export const _runs = () => mem;
export const _resetRuns = () => { mem.length = 0; lastAlert = new Map(); warnedNoPrice = false; };

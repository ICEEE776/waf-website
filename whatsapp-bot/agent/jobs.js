/* Job queue for the agent: one row per incoming customer message (table agent_jobs).
   The webhook only enqueues; a worker picks the jobs up after the 200 reply.
   Debounce: a customer's pending jobs are claimed together once nothing new arrived for `quietMs`.
   Memory mode (no Supabase) behaves the same, for tests and local chat. */

import { getDb } from "../lib/store.js";

const mem = { jobs: [], seq: 0, keys: new Set() };
const iso = (ms) => new Date(ms).toISOString();

async function must(res, label) {
  if (res.error) throw new Error(`[jobs] ${label}: ${res.error.message}`);
  return res.data;
}

export async function enqueueJob({ phone, waMessageId = null, profileName = null }) {
  const db = getDb();
  const now = Date.now();
  if (!db) {
    const job = { id: ++mem.seq, phone, wa_message_id: waMessageId, profile_name: profileName, status: "pending", attempts: 0, last_error: null, locked_at: null, created_at: iso(now), updated_at: iso(now) };
    mem.jobs.push(job);
    return job;
  }
  const row = await must(
    await db.from("agent_jobs").insert({ phone, wa_message_id: waMessageId, profile_name: profileName }).select().single(),
    "enqueue",
  );
  return row;
}

/* -> { state: "none" } | { state: "wait", waitMs } | { state: "ready", jobs } */
export async function claimPhoneJobs(phone, quietMs, now = Date.now()) {
  const db = getDb();
  let pending;
  if (!db) pending = mem.jobs.filter((j) => j.phone === phone && j.status === "pending");
  else pending = await must(await db.from("agent_jobs").select("*").eq("phone", phone).eq("status", "pending").order("id"), "list pending");
  if (!pending.length) return { state: "none" };
  const newest = Math.max(...pending.map((j) => Date.parse(j.created_at)));
  const waitMs = newest + quietMs - now;
  if (waitMs > 0) return { state: "wait", waitMs };
  if (!db) {
    for (const j of pending) Object.assign(j, { status: "processing", locked_at: iso(now), updated_at: iso(now) });
    return { state: "ready", jobs: pending.map((j) => ({ ...j })) };
  }
  /* The update re-checks status=pending, so two workers cannot both claim the same row. */
  const claimed = await must(
    await db
      .from("agent_jobs")
      .update({ status: "processing", locked_at: iso(now), updated_at: iso(now) })
      .in("id", pending.map((j) => j.id))
      .eq("status", "pending")
      .select()
      .order("id"),
    "claim",
  );
  return claimed.length ? { state: "ready", jobs: claimed } : { state: "none" };
}

export async function completeJobs(ids) {
  const db = getDb();
  if (!db) return void mem.jobs.filter((j) => ids.includes(j.id)).forEach((j) => (j.status = "done"));
  await must(await db.from("agent_jobs").update({ status: "done", updated_at: iso(Date.now()) }).in("id", ids), "complete");
}

/* Back to pending (retry) until maxAttempts, then "dead". Returns the jobs that died. */
export async function failJobs(jobs, error, maxAttempts) {
  const dead = [];
  const msg = String(error?.message ?? error).slice(0, 500);
  for (const job of jobs) {
    const attempts = (job.attempts ?? 0) + 1;
    const status = attempts >= maxAttempts ? "dead" : "pending";
    if (status === "dead") dead.push(job);
    const db = getDb();
    if (!db) {
      const j = mem.jobs.find((x) => x.id === job.id);
      if (j) Object.assign(j, { status, attempts, last_error: msg, locked_at: null });
    } else {
      await must(await db.from("agent_jobs").update({ status, attempts, last_error: msg, locked_at: null, updated_at: iso(Date.now()) }).eq("id", job.id), "fail");
    }
  }
  return dead;
}

/* Safety net for the cron: jobs stuck in "processing" (worker died) go back to pending;
   returns the phones that have pending jobs older than `olderThanMs`. */
export async function recoverStuck({ processingMs = 90_000, pendingMs = 20_000, now = Date.now() } = {}) {
  const db = getDb();
  const stuckBefore = iso(now - processingMs);
  const pendingBefore = iso(now - pendingMs);
  if (!db) {
    for (const j of mem.jobs) if (j.status === "processing" && j.locked_at < stuckBefore) Object.assign(j, { status: "pending", locked_at: null });
    return [...new Set(mem.jobs.filter((j) => j.status === "pending" && j.created_at < pendingBefore).map((j) => j.phone))];
  }
  await must(await db.from("agent_jobs").update({ status: "pending", locked_at: null }).eq("status", "processing").lt("locked_at", stuckBefore), "recover");
  const rows = await must(await db.from("agent_jobs").select("phone").eq("status", "pending").lt("created_at", pendingBefore), "stale pending");
  return [...new Set(rows.map((r) => r.phone))];
}

/* Outgoing idempotency: true the first time a key is seen, false after. Recorded BEFORE sending. */
export async function claimSend(key) {
  const db = getDb();
  if (!db) {
    if (mem.keys.has(key)) return false;
    mem.keys.add(key);
    return true;
  }
  const { error } = await db.from("wa_outbound_keys").insert({ key });
  if (error?.code === "23505") return false;
  if (error) console.error("[jobs] claimSend:", error.message); // table missing: send rather than stay silent
  return true;
}

/* The send was refused by WhatsApp: free the key so the retry can send. */
export async function releaseSend(key) {
  const db = getDb();
  if (!db) return void mem.keys.delete(key);
  await db.from("wa_outbound_keys").delete().eq("key", key).then(() => {}, () => {});
}

export function _resetJobs() {
  mem.jobs.length = 0;
  mem.seq = 0;
  mem.keys.clear();
}
export const _memJobs = () => mem.jobs;

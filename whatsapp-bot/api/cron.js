/* Safety net and request timers for the agent.
   Called every minute by pg_cron in Supabase (supabase/agent-timers.sql), with a token that the database
   generates and keeps. Vercel's own daily cron (vercel.json) sends "Authorization: Bearer $CRON_SECRET". */

import { config } from "../lib/config.js";
import { getDb } from "../lib/store.js";
import { recoverStuck } from "../agent/jobs.js";
import { runPhone } from "../agent/worker.js";
import { bootAgent } from "../agent/boot.js";
import { tickRequests } from "../agent/timers.js";

async function allowed(header) {
  if (config.cronSecret && header === `Bearer ${config.cronSecret}`) return true;
  const db = getDb();
  if (!db || !header?.startsWith("Bearer ")) return false;
  const { data } = await db.from("wa_cron_token").select("token").eq("id", 1).maybeSingle();
  return !!data?.token && header === `Bearer ${data.token}`;
}

export async function GET(request) {
  if (!(await allowed(request.headers.get("authorization")))) {
    return new Response("Forbidden", { status: 403 });
  }
  if (config.agentMode === "off") return Response.json({ ok: true, mode: "off" });
  bootAgent();
  const timers = await tickRequests().catch((e) => (console.error("[cron] timers failed:", e?.message ?? e), null));
  const phones = await recoverStuck();
  await Promise.all(phones.map((p) => runPhone(p).catch((e) => console.error("[cron] run failed:", e?.message ?? e))));
  return Response.json({ ok: true, recovered: phones.length, timers });
}

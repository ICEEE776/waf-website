/* Safety net for the agent: runs every minute (vercel.json "crons").
   Puts stuck jobs back in the queue and runs the customers whose jobs nobody picked up.
   Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set. */

import { config } from "../lib/config.js";
import { recoverStuck } from "../agent/jobs.js";
import { runPhone } from "../agent/worker.js";
import { bootAgent } from "../agent/boot.js";
import { tickRequests } from "../agent/timers.js";

export async function GET(request) {
  if (!config.cronSecret || request.headers.get("authorization") !== `Bearer ${config.cronSecret}`) {
    return new Response("Forbidden", { status: 403 });
  }
  if (config.agentMode === "off") return Response.json({ ok: true, mode: "off" });
  bootAgent();
  const timers = await tickRequests().catch((e) => (console.error("[cron] timers failed:", e?.message ?? e), null));
  const phones = await recoverStuck();
  await Promise.all(phones.map((p) => runPhone(p).catch((e) => console.error("[cron] run failed:", e?.message ?? e))));
  return Response.json({ ok: true, recovered: phones.length, timers });
}

/* Vercel function: https://<project>.vercel.app/api/webhook
   GET  = Meta's one-time verification when you save the webhook URL.
   POST = every message / status / echo Meta sends. */

import { config } from "../lib/config.js";
import { handleIncoming, staffReplied } from "../lib/bot.js";
import { claimMessage, getSession, isOverLimit, logMessage, withLock } from "../lib/store.js";
import { isValidSignature, sendMessage, markRead } from "../lib/whatsapp.js";
import { waitUntil } from "@vercel/functions";
import { ingestCustomerMessage, ingestStaffEcho } from "../agent/ingest.js";
import { enqueueJob } from "../agent/jobs.js";
import { isSilenced, runPhone } from "../agent/worker.js";
import { bootAgent } from "../agent/boot.js";
import { isStaffPhone, retryFailedStatus } from "../agent/staffchannel.js";
import { handleStaffMessage } from "../agent/staffpath.js";
import { defaultLlm } from "../agent/llm.js";
import { transcribeMessage } from "../agent/media.js";

export async function GET(request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && config.verifyToken && token === config.verifyToken) {
    console.log("[webhook] GET verify: ok");
    return new Response(challenge ?? "", { status: 200 });
  }
  console.warn(`[webhook] GET verify: rejected (mode=${mode}, token ${token ? "wrong" : "missing"})`);
  return new Response("Forbidden", { status: 403 });
}

export async function POST(request) {
  const raw = await request.text();
  const sig = request.headers.get("x-hub-signature-256");
  console.log(`[webhook] POST ${raw.length} bytes, signature ${sig ? "present" : "missing"}, app secret ${config.appSecret ? "set" : "NOT SET"}`);
  if (!isValidSignature(raw, sig)) {
    console.warn("[webhook] rejected: bad or missing signature (check WHATSAPP_APP_SECRET)");
    return new Response("Invalid signature", { status: 401 });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  try {
    const out = await processPayload(body);
    /* Agent mode: the answer to Meta goes out now; the agent works after it (same invocation,
       kept alive by waitUntil; agent_jobs + the cron are the safety net if it dies). */
    if (out?.phones.length || out?.staff.length) {
      bootAgent();
      waitUntil(
        Promise.all([
          ...out.phones.map((p) => runPhone(p).catch((e) => console.error("[agent] run failed:", e?.message ?? e))),
          ...out.staff.map((m) => handleStaffMessage({ message: m, staffPhone: m.from, deps: { llm: defaultLlm, transcribe: transcribeMessage } }).catch((e) => console.error("[staff] failed:", e?.message ?? e))),
        ]),
      );
    }
  } catch (err) {
    /* Still answer 200: a non-200 makes Meta resend the same batch again and again. */
    console.error("[webhook] processing error:", err);
  }
  return new Response("OK", { status: 200 });
}

/* Agent mode: { phones: customers with jobs to run, staff: messages from staff phones }. "off" mode: undefined. */
export async function processPayload(body) {
  if (body.object !== "whatsapp_business_account") return;
  const agentMode = config.agentMode === "live";
  const shadow = config.agentMode === "shadow";
  const phonesToRun = new Set();
  const staffMessages = [];
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const ourNumber = value.metadata?.phone_number_id;
      console.log(`[webhook] field=${change.field} number=${ourNumber} messages=${value.messages?.length ?? 0} statuses=${value.statuses?.length ?? 0}`);
      if (config.phoneNumberId && ourNumber && ourNumber !== config.phoneNumberId) {
        console.warn(`[webhook] ignored: phone_number_id ${ourNumber} is not WHATSAPP_PHONE_NUMBER_ID`);
        continue;
      }

      /* Coexistence: a staff member answered from the WhatsApp Business app. */
      if (change.field === "smb_message_echoes") {
        for (const echo of value.message_echoes ?? []) {
          if (!echo.to) continue;
          if (agentMode) await withLock(echo.to, () => ingestStaffEcho(echo));
          else await withLock(echo.to, () => staffReplied(echo.to));
        }
        continue;
      }
      if (change.field !== "messages") continue;

      const names = Object.fromEntries((value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));
      for (const message of value.messages ?? []) {
        if (!(await claimMessage(message.id))) continue; // duplicate delivery
        /* Staff phones: their messages are answers to requests, never customer chats. */
        if (agentMode && (await isStaffPhone(message.from))) {
          staffMessages.push(message);
          continue;
        }
        /* Too many messages from one number in a minute: no reply, no AI call. */
        if (await isOverLimit(message.from)) {
          console.warn(`[webhook] rate limit: ...${message.from.slice(-4)}`);
          await logMessage({ phone: message.from, direction: "in", waMessageId: message.id, type: message.type, body: "[rate-limited]" });
          continue;
        }
        if (agentMode) {
          /* Save, queue, reply 200. The agent runs after the response. */
          if (!(await isSilenced(message.from))) markRead(message.id).catch(() => {});
          if (await ingestCustomerMessage({ message, profileName: names[message.from] })) phonesToRun.add(message.from);
          continue;
        }
        await withLock(message.from, async () => {
          /* While a person handles this chat the bot stays quiet, and it must not show blue ticks
             either (the customer would think someone read the message). Read only if the bot answers. */
          const quiet = ((await getSession(message.from))?.handoffUntil ?? 0) > Date.now();
          if (!quiet) markRead(message.id).catch(() => {});
          const replies = await handleIncoming({ phone: message.from, profileName: names[message.from], message });
          if (quiet && replies.length) markRead(message.id).catch(() => {});
          console.log(`[webhook] ${message.type} from ...${message.from.slice(-4)} -> ${replies.length} replies`);
          for (const reply of replies) await sendMessage(message.from, reply);
        });
        /* Shadow mode: the old bot answered above; the agent only writes a draft (never sent) next to it. */
        if (shadow) {
          await enqueueJob({ phone: message.from, waMessageId: message.id, profileName: names[message.from] });
          phonesToRun.add(message.from);
        }
      }
      /* Statuses: sent/delivered/read are ignored. A failed staff alert (closed 24h window) is resent as a template. */
      if (agentMode) {
        for (const st of value.statuses ?? []) {
          if (st.status !== "failed" || !(await claimMessage(`${st.id}:failed`))) continue;
          await retryFailedStatus(st).catch((err) => console.error("[webhook] status retry failed:", err));
        }
      }
    }
  }
  return agentMode || shadow ? { phones: [...phonesToRun], staff: staffMessages } : undefined;
}

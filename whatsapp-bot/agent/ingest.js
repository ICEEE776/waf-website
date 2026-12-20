/* What the webhook does in agent mode: save the message and queue a job. Nothing slow happens here
   (voice and photos are read later, in the worker). */

import { config } from "../lib/config.js";
import { readMessage } from "../lib/bot.js";
import * as store from "../lib/store.js";
import { enqueueJob } from "./jobs.js";
import { voiceToText, imageToText } from "./media.js";

const OTHER_LABEL = { document: "ملف", video: "فيديو", sticker: "ملصق", contacts: "جهة اتصال", unsupported: "نوع غير مدعوم" };

/* The text the agent will read for a message (media bodies are filled in later). */
export function initialBody(message) {
  const input = readMessage(message);
  if (input.kind === "button") return `[${input.id}] ${input.text}`;
  if (input.kind === "location") {
    const { latitude, longitude, name } = message.location ?? {};
    return `[موقع مشارك من العميل${name ? ` (${name})` : ""}: lat=${latitude} lng=${longitude}. مرّره لأداة الأقرب مباشرة]`;
  }
  if (input.kind === "media" && /audio|voice/.test(input.media)) return "[رسالة صوتية: بانتظار التفريغ]";
  if (input.kind === "media" && input.media === "image") return `[صورة: بانتظار القراءة]${input.text ? ` تعليق العميل: ${input.text}` : ""}`;
  if (input.kind === "media" || OTHER_LABEL[message.type]) {
    return `[${OTHER_LABEL[message.type] ?? "مرفق"} من العميل: لا أعالج المحتوى. اطلب منه بلطف يكتب طلبه أو يرسل صورة]${input.text ? ` ${input.text}` : ""}`;
  }
  return input.text || null;
}

export async function ingestCustomerMessage({ message, profileName = null }) {
  const input = readMessage(message);
  if (input.kind === "silent" && message.type !== "sticker") return null; // reactions, system messages: nothing to answer (a sticker gets a polite ask)
  await store.logMessage({ phone: message.from, direction: "in", waMessageId: message.id, type: message.type, body: initialBody(message), payload: message, role: "customer" });
  return enqueueJob({ phone: message.from, waMessageId: message.id, profileName });
}

/* In the worker, before the agent runs: read voice notes and photos waiting in these jobs and store only the text. */
export async function enrichJobs(jobs) {
  let handoffHint = null;
  for (const job of jobs) {
    const row = await store.getMessageByWaId(job.wa_message_id);
    const m = row?.payload;
    if (!m) continue;
    if (m.type === "audio" || m.type === "voice") {
      const r = await voiceToText((m.audio ?? m.voice)?.id);
      await store.setMessageBody(job.wa_message_id, r.body);
    } else if (m.type === "image" && /بانتظار/.test(row.body ?? "")) {
      const r = await imageToText(m.image?.id, m.image?.caption ?? "");
      await store.setMessageBody(job.wa_message_id, r.body);
      if (r.handoff) handoffHint = true;
    }
  }
  return { handoffHint };
}

/* A person answered from the WhatsApp Business app (Coexistence echo): save it with role staff_human
   and keep the agent silent for this customer for HUMAN_TAKEOVER_SILENCE_H hours. */
export async function ingestStaffEcho(echo) {
  const phone = echo.to;
  if (!phone) return;
  const body = echo.text?.body ?? (echo.type && echo.type !== "text" ? `[${echo.type}]` : null);
  await store.logMessage({ phone, direction: "out", waMessageId: echo.id ?? null, type: echo.type ?? "text", body, payload: echo, role: "staff_human" });
  const session = (await store.getSession(phone)) ?? {};
  session.agentSilentUntil = Date.now() + config.humanTakeoverSilenceH * 60 * 60 * 1000;
  await store.saveSession(phone, session);
}

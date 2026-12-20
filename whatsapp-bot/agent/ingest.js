/* What the webhook does in agent mode: save the message and queue a job. Nothing slow happens here. */

import { config } from "../lib/config.js";
import { readMessage } from "../lib/bot.js";
import * as store from "../lib/store.js";
import { enqueueJob } from "./jobs.js";

export async function ingestCustomerMessage({ message, profileName = null }) {
  const input = readMessage(message);
  await store.logMessage({
    phone: message.from,
    direction: "in",
    waMessageId: message.id,
    type: message.type,
    body: input.kind === "button" ? `[${input.id}] ${input.text}` : input.text || null,
    payload: message,
    role: "customer",
  });
  return enqueueJob({ phone: message.from, waMessageId: message.id, profileName });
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

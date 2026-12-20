/* Talking to Meta: checking that a webhook call really comes from Meta, and sending messages. */

import crypto from "node:crypto";
import { config } from "./config.js";

/* Meta signs each webhook body with the App Secret: header X-Hub-Signature-256: sha256=<hex>. */
export function isValidSignature(rawBody, header, secret = config.appSecret) {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let given;
  try {
    given = Buffer.from(header.slice(7), "hex");
  } catch {
    return false;
  }
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

const endpoint = () => `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`;

async function post(body) {
  if (config.dryRun) {
    console.log("[whatsapp:dry-run]", JSON.stringify(body));
    return { ok: true, dryRun: true };
  }
  const res = await fetch(endpoint(), {
    method: "POST",
    headers: { Authorization: `Bearer ${config.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    console.error(`[whatsapp] send failed ${res.status}:`, err.slice(0, 500));
    res.errorText = err; // lets callers see Meta's error code (e.g. 131047: the 24h window is closed)
  } else if (body.to) {
    console.log(`[whatsapp] sent ${body.type} to ...${body.to.slice(-4)}`);
  }
  return res;
}

/* message = one reply from replies.js (type + its payload). */
export const sendMessage = (to, message) =>
  post({ messaging_product: "whatsapp", recipient_type: "individual", to, ...message });

/* Blue ticks, so the customer sees we read the message. */
export const markRead = (messageId) => post({ messaging_product: "whatsapp", status: "read", message_id: messageId });

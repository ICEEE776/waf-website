/* Runs after the webhook has answered 200: debounce → lock → agent → send → save.
   The agent itself (agent/loop.js, phase 3) plugs in through setAgentHandler; until then the
   default handler gives a safe reply, so a message is never left unanswered.

   Failure policy (principle 6): every failure ends in a safe reply or a hand-off, never silence. */

import { config } from "../lib/config.js";
import * as store from "../lib/store.js";
import { sendMessage } from "../lib/whatsapp.js";
import { claimPhoneJobs, completeJobs, failJobs, claimSend, releaseSend } from "./jobs.js";

export const SAFE_REPLY = "وصلتني رسالتك، وبراجعها مع الفريق ويرجعون لك بأقرب فرصة 🙏";
const safeText = (body) => ({ type: "text", text: { body, preview_url: false } });

/* handler({ phone, jobs, profileName }) -> array of WhatsApp messages to send. */
async function safeHandler() {
  return [safeText(SAFE_REPLY)];
}
let handler = safeHandler;
export const setAgentHandler = (fn) => void (handler = fn ?? safeHandler);

let windowHook = null;
export const setWindowHook = (fn) => void (windowHook = fn);

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/* The agent stays silent for a customer while a person handles the chat (hand-off or a reply from the Business app). */
export async function isSilenced(phone, now = Date.now()) {
  const s = await store.getSession(phone);
  return Math.max(s?.handoffUntil ?? 0, s?.agentSilentUntil ?? 0) > now;
}

/* What goes into the history the agent reads back: the text, plus the link behind a button. */
const bodyOf = (m) => {
  if (m.text) return m.text.body ?? null;
  const i = m.interactive;
  if (!i) return null;
  const url = i.action?.parameters?.url;
  return [i.body?.text, url].filter(Boolean).join("\n") || null;
};

async function deliver(phone, messages, keyBase) {
  for (let i = 0; i < messages.length; i++) {
    const key = `${keyBase}:${i}`;
    if (!(await claimSend(key))) continue; // already sent by an earlier attempt
    const res = await sendMessage(phone, messages[i]);
    if (res && res.ok === false && /131047|re-engagement/i.test(res.errorText ?? "")) {
      /* The customer's 24h window is closed: retrying cannot help. Record it and tell the staff. */
      await windowHook?.(phone, messages[i]);
      return;
    }
    if (res && res.ok === false) {
      await releaseSend(key);
      throw new Error(`send refused (${res.status ?? "?"})`);
    }
    await store.logMessage({
      phone,
      direction: "out",
      type: messages[i].type,
      body: bodyOf(messages[i]),
      payload: messages[i],
      role: "agent",
    });
  }
}

async function processJobs(phone, jobs) {
  const ids = jobs.map((j) => j.id);
  const keyBase = `${ids[0]}-${ids[ids.length - 1]}`;
  try {
    if (await isSilenced(phone)) return void (await completeJobs(ids)); // messages are already saved; no reply
    const messages = await handler({ phone, jobs, profileName: jobs.at(-1)?.profile_name ?? null });
    if (config.agentMode === "shadow") {
      for (const m of messages) await store.logMessage({ phone, direction: "out", type: m.type, body: bodyOf(m), payload: m, role: "draft" });
    } else {
      await deliver(phone, messages, keyBase);
    }
    await completeJobs(ids);
  } catch (err) {
    console.error(`[agent] job ${keyBase} failed:`, err?.message ?? err);
    const dead = await failJobs(jobs, err, config.agentMaxAttempts);
    if (dead.length && config.agentMode !== "shadow") {
      /* Dead letter: the customer still gets an answer. */
      await deliver(phone, [safeText(SAFE_REPLY)], `dead:${keyBase}`).catch((e) => console.error("[agent] dead-letter reply failed:", e?.message ?? e));
    }
  }
}

/* Handle everything waiting for one customer. Safe to call from several places at once. */
export async function runPhone(phone, { budgetMs = 50_000, sleep = nap, debounceMs = config.agentDebounceMs } = {}) {
  const stop = Date.now() + budgetMs;
  while (Date.now() < stop) {
    const c = await claimPhoneJobs(phone, debounceMs);
    if (c.state === "none") return;
    if (c.state === "wait") {
      await sleep(Math.min(c.waitMs + 20, Math.max(0, stop - Date.now())));
      continue;
    }
    await store.withLock(phone, () => processJobs(phone, c.jobs));
  }
}

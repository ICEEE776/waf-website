/* Messages FROM staff phones. They never enter the customer path and never get a customer-style reply.
   A staff answer updates the request, then becomes an internal event in the customer's conversation:
   the agent (not the staff text) writes to the customer. */

import { readMessage } from "../lib/bot.js";
import * as store from "../lib/store.js";
import { getChannel } from "./staffchannel.js";
import { matchRequest, readStaffText, eventText } from "./staffreply.js";
import { updateRequest, getRequest, setFlag, flagsOf } from "./requests.js";
import { enqueueJob } from "./jobs.js";
import { runPhone } from "./worker.js";
import { parseHandoffCommand, getHandoff, setHandoffStatus, STATUS_AR as HANDOFF_AR } from "./handoffs.js";

const say = (to, text) => getChannel().text(to, text);
const UNIT_BUTTONS = (code) => [{ id: `un:${code}:piece`, title: "للحبة" }, { id: `un:${code}:set`, title: "للطقم" }];
const CONFIRM_BUTTONS = (code) => [{ id: `cf:${code}:yes`, title: "نعم، أبلغه" }, { id: `cf:${code}:no`, title: "لا، سأعدّل" }];

export const STATUS_AR = { available: "متوفر", unavailable: "غير متوفر", partial: "متوفر جزئياً", alternative: "يوجد بديل" };

export function describeReply(r) {
  const bs = (r.branches ?? []).map((b) => b.slug).join("، ");
  const price = r.price ? `${r.price.amount} ${r.price.unit === "set" ? "للطقم" : "للحبة"}` : null;
  return [STATUS_AR[r.status] ?? "؟", bs && `في ${bs}`, price && `بـ${price}`].filter(Boolean).join(" ");
}

/* Put the answer on the request and tell the customer's agent. deps.runAgentFor(phone) lets tests replace the run. */
export async function applyAnswer(req, reply, { staffPhone, run = runPhone } = {}) {
  const fresh = await getRequest(req.code);
  if (fresh?.status === "cancelled") return say(staffPhone, `الطلب ${req.code} أُلغي من العميل.`);
  const wasExpired = fresh?.status === "expired";
  const done = await updateRequest(req.code, { status: "answered", reply, answered_at: new Date().toISOString() });
  await say(staffPhone, `تمام ✅ سجلت رد الطلب ${req.code}: ${describeReply(reply)}${wasExpired ? " (الطلب كان منتهي، وبأبلغ العميل)" : ""}`);
  await customerEvent(done ?? { ...req, reply, status: "answered" }, run);
}

/* Internal event in the customer's chat + a job, so the agent writes to the customer. */
export async function customerEvent(req, run = runPhone, text = null) {
  await store.logMessage({ phone: req.phone, direction: "in", type: "system", body: text ?? eventText(req), role: "system" });
  await enqueueJob({ phone: req.phone, waMessageId: null });
  await run(req.phone);
}

const without = (r) => ({ ...r, payload: Object.fromEntries(Object.entries(r.payload ?? {}).filter(([k]) => !k.startsWith("_"))) });

async function storePending(req, reply) {
  req.payload = { ...(req.payload ?? {}), _pending_reply: reply };
  await updateRequest(req.code, { payload: req.payload });
}

/* deps: { llm, transcribe(message) -> text|null, run } */
export async function handleStaffMessage({ message, staffPhone, deps = {} }) {
  const input = readMessage(message);
  const run = deps.run ?? runPhone;
  let text = input.text ?? "";
  let source = input.kind === "button" ? "button" : message.context?.id ? "quote" : "text";

  if (input.kind === "media" && /audio|voice/.test(input.media)) {
    const t = deps.transcribe ? await deps.transcribe(message).catch(() => null) : null;
    if (!t) return say(staffPhone, "ما قدرت أفهم الرسالة الصوتية. اكتب لي الرد نصاً مع رقم الطلب 🙏");
    text = t;
    source = "voice";
  } else if (input.kind !== "text" && input.kind !== "button") {
    return say(staffPhone, "أرسل الرد نصاً أو بالأزرار مع رقم الطلب.");
  }

  /* Hand-off commands ("اغلاق ت12", "تم ت12", "فتح ت12"): change the record only, the customer hears nothing. */
  const cmd = input.kind === "text" ? parseHandoffCommand(text) : null;
  if (cmd) return handoffCommand(cmd, staffPhone);

  const hit = await matchRequest(message, { ...input, text }, { staffPhone });
  if (hit.ask) return say(staffPhone, hit.ask);
  let req = hit.request;
  const code = req.code;

  /* ---- buttons ---- */
  if (input.kind === "button") {
    const [kind, , act] = (input.id ?? "").split(":");
    if (kind === "av" && act === "me") {
      await setFlag(req, "staff_takeover");
      return say(staffPhone, `تمام، الطلب ${code} عليك. العميل: wa.me/${req.phone}`);
    }
    if (req.status === "cancelled") return say(staffPhone, `الطلب ${code} أُلغي من العميل.`);
    if (kind === "av") {
      const reply = { status: act === "yes" ? "available" : "unavailable", branches: [], price: null, note: "", source: "button" };
      if (act === "yes") await say(staffPhone, `تمام. لو تبغى تحدد الفرع والسعر اكتب: ${code} النرجس 450 للحبة`);
      return applyAnswer(req, reply, { staffPhone, run });
    }
    if (kind === "un") {
      const pending = req.payload?._pending_reply;
      if (!pending?.price_amount_no_unit) return say(staffPhone, `ما عندي سعر معلّق للطلب ${code}.`);
      const reply = { ...pending, price: { amount: pending.price_amount_no_unit, unit: act }, };
      delete reply.price_amount_no_unit;
      return finishOrConfirm(req, reply, { staffPhone, run });
    }
    if (kind === "cf") {
      const pending = req.payload?._pending_reply;
      if (act === "no" || !pending) return say(staffPhone, `تمام، أرسل لي الرد الصحيح للطلب ${code}.`);
      return applyAnswer(req, pending, { staffPhone, run });
    }
    return say(staffPhone, "ما فهمت الزر.");
  }

  /* ---- free text / quote / voice ---- */
  const parsed = await readStaffText(text, code, { llm: deps.llm ?? null, source });
  if (!parsed.reply.status) return say(staffPhone, `الطلب ${code}: متوفر أو غير متوفر؟ اكتب مثل: ${code} متوفر النرجس 450 للحبة`);
  if (parsed.needsUnit) {
    await storePending(req, { ...parsed.reply, price_amount_no_unit: parsed.amountNoUnit });
    return getChannel().buttons(staffPhone, `الطلب ${code}: السعر ${parsed.amountNoUnit} للحبة أو للطقم؟ ما أنقله للعميل قبل ما تحدد.`, UNIT_BUTTONS(code));
  }
  return finishOrConfirm(req, parsed.reply, { staffPhone, run });
}

/* Voice answers: the branch and price reach the customer only after a written confirmation from the staff. */
async function finishOrConfirm(req, reply, { staffPhone, run }) {
  if (reply.source === "voice") {
    await storePending(req, reply);
    return getChannel().buttons(staffPhone, `${req.code}: ${describeReply(reply)}؟ أأبلّغ العميل؟`, CONFIRM_BUTTONS(req.code));
  }
  return applyAnswer(req, reply, { staffPhone, run });
}

async function handoffCommand({ id, status, note }, staffPhone) {
  const h = await getHandoff(id).catch(() => null);
  if (!h) return say(staffPhone, `ما لقيت تحويل رقم ت${id}.`);
  if (h.status === status) return say(staffPhone, `التحويل ت${id} ${HANDOFF_AR[status]} من قبل.`);
  await setHandoffStatus(id, status, { by: staffPhone, note });
  const hint = status === "closed" ? ` لو كان خطأ اكتب: فتح ت${id}` : status === "contacted" ? ` وللإغلاق: اغلاق ت${id}` : "";
  return say(staffPhone, `تمام ✅ التحويل ت${id} (العميل wa.me/${h.phone}) صار: ${HANDOFF_AR[status]}.${hint}`);
}

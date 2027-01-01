/* Time limits for availability requests, run by the cron once a minute.
   STAFF_REMINDER_MIN: the backup staff is alerted. CUSTOMER_HONEST_MSG_MIN: the agent tells the customer honestly
   (no promised time). REQUEST_EXPIRE_MIN: the request closes as expired and the staff is told. */

import { config } from "../lib/config.js";
import { listRequests, updateRequest, setFlag, flagsOf } from "./requests.js";
import { alertStaff, staffByRole, getChannel } from "./staffchannel.js";
import { customerEvent } from "./staffpath.js";
import { handoffsToEscalate, markEscalated, escalationText } from "./handoffs.js";

export async function tickRequests({ now = Date.now(), run } = {}) {
  const done = { reminded: 0, honest: 0, expired: 0, escalated: 0 };
  for (const r of await listRequests({ status: "open" })) {
    const f = flagsOf(r);
    if (f.staff_takeover) continue; // a person said "I'll contact them"
    const ageMin = (now - Date.parse(r.created_at)) / 60000;
    if (ageMin >= config.requestExpireMin) {
      await updateRequest(r.code, { status: "expired" });
      const primary = (await staffByRole("primary"))[0];
      if (primary) await getChannel().text(primary.phone, `⌛ الطلب ${r.code} انتهت مدته بلا رد، وأبلغت العميل. العميل: wa.me/${r.phone}`).catch(() => {});
      await customerEvent(r, run, `انتهت مدة طلب التوفر ${r.code} بلا رد من الموظفين. اعتذر للعميل بصدق، بلا وعد بوقت، وحوّله لموظف بـ handoff_to_staff.`);
      done.expired++;
      continue;
    }
    if (ageMin >= config.customerHonestMsgMin && !f.honest_sent) {
      await setFlag(r, "honest_sent");
      await customerEvent(r, run, `مضى وقت على طلب التوفر ${r.code} ولم يصل رد بعد. اكتب للعميل رسالة صادقة قصيرة: ما زلنا نتأكد، وأنك تبلّغه بمجرد الرد. بلا وعد بوقت ولا تكرر الطلب.`);
      done.honest++;
    }
    if (ageMin >= config.staffReminderMin && !f.reminded) {
      await setFlag(r, "reminded");
      const backup = await staffByRole("backup");
      const ids = [];
      for (const s of backup.length ? backup : await staffByRole("primary")) {
        const sent = await alertStaff(s.phone, r, { reminder: true }).catch(() => null);
        if (sent?.waMessageId) ids.push(sent.waMessageId);
      }
      /* A quoted reply to the reminder must find the request too. */
      if (ids.length) await updateRequest(r.code, { alert_wa_message_ids: [...(r.alert_wa_message_ids ?? []), ...ids] });
      done.reminded++;
    }
  }
  /* Hand-offs nobody marked (تم / اغلاق) within STAFF_REMINDER_MIN go on to the backup staff, once. */
  const backup = await staffByRole("backup");
  if (backup.length) {
    for (const h of await handoffsToEscalate(config.staffReminderMin, now).catch((e) => (console.error("[timers] hand-off lookup failed:", e?.message ?? e), []))) {
      await markEscalated(h.id); // first, so an overlapping cron run does not send it twice
      for (const s of backup) await getChannel().text(s.phone, escalationText(h, config.staffReminderMin)).catch(() => {});
      done.escalated++;
    }
  }
  return done;
}

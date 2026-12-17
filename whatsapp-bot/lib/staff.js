/* Telling staff that a customer asked for a person.
   The bot only goes quiet on a customer after this alert was accepted by WhatsApp (see bot.js).

   STAFF_ALERT_NUMBER: the staff WhatsApp number(s) that get the alert, comma-separated (9665XXXXXXXX).
   STAFF_ALERT_TEMPLATE: name of an approved Meta message template with one body variable {{1}}.
     WhatsApp only lets a business send free text to a number that wrote to it in the last 24 hours;
     the template works any time. Without it, the alert is sent as plain text, which Meta refuses
     when that staff number has not messaged the bot's number in the last 24 hours. */

import { config } from "./config.js";
import { sendMessage } from "./whatsapp.js";

const numbers = () =>
  String(config.staffAlertNumber ?? "")
    .split(",")
    .map((n) => n.replace(/\D/g, ""))
    .filter(Boolean);

export const staffAlertConfigured = () => numbers().length > 0;

/* Template variables cannot hold new lines, tabs or 4+ spaces. */
const oneLine = (s) => s.replace(/\s*\n\s*/g, " | ").replace(/\s{2,}/g, " ").slice(0, 1000);

function message(summary) {
  if (config.staffAlertTemplate) {
    return {
      type: "template",
      template: {
        name: config.staffAlertTemplate,
        language: { code: config.staffAlertTemplateLang || "ar" },
        components: [{ type: "body", parameters: [{ type: "text", text: oneLine(summary) }] }],
      },
    };
  }
  return { type: "text", text: { body: summary, preview_url: false } };
}

/* true when WhatsApp accepted the alert for at least one staff number. */
export async function notifyStaff(summary) {
  let delivered = false;
  for (const to of numbers()) {
    try {
      const res = await sendMessage(to, message(summary));
      if (res?.ok) delivered = true;
      else console.error(`[staff] alert to ...${to.slice(-4)} refused`);
    } catch (err) {
      console.error(`[staff] alert to ...${to.slice(-4)} failed:`, err?.message ?? err);
    }
  }
  return delivered;
}

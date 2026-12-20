/* What happens when sending to a customer is refused because their 24h window is closed (Meta error 131047).
   HOOK: a customer-facing template (CUSTOMER_REPLY_TEMPLATE) is NOT built yet (templates are outside this work).
   For now the case is recorded and the staff is told to contact the customer by hand. */

import { getChannel, staffByRole } from "./staffchannel.js";
import { listRequests, setFlag } from "./requests.js";

export async function windowClosedHook(phone, message) {
  console.warn(`[agent] customer window closed for ...${phone.slice(-4)}: reply not delivered`);
  for (const r of await listRequests({ phone, status: ["open", "answered"] })) await setFlag(r, "customer_window_closed");
  const primary = (await staffByRole("primary"))[0];
  const body = message?.text?.body ?? "";
  if (primary) await getChannel().text(primary.phone, `⚠️ ما قدرت أرد على wa.me/${phone}: انتهت نافذة الـ24 ساعة. تواصل معه يدوياً.\nالرد المجهّز: ${body.slice(0, 400)}`).catch(() => {});
}

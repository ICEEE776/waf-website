/* Sends a fake, correctly signed Meta webhook through the real Vercel handler,
   with DRY_RUN on, so outgoing WhatsApp calls are printed instead of sent.
   Tests the whole path: signature check → parsing → bot → send.

     npm run simulate -- "ابي اغير بطارية وانا في الملقا"
     npm run simulate -- --loc 24.80 46.60 */

import crypto from "node:crypto";

process.env.DRY_RUN = "1";
process.env.WHATSAPP_APP_SECRET ||= "local-test-secret";
process.env.WHATSAPP_VERIFY_TOKEN ||= "local-verify-token";
process.env.WHATSAPP_PHONE_NUMBER_ID ||= "123456789";

const { GET, POST } = await import("../api/webhook.js");

const args = process.argv.slice(2);
const message =
  args[0] === "--loc"
    ? { type: "location", location: { latitude: Number(args[1]), longitude: Number(args[2]) } }
    : { type: "text", text: { body: args.join(" ") || "السلام عليكم" } };

const payload = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "WABA_ID",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "966556240110", phone_number_id: process.env.WHATSAPP_PHONE_NUMBER_ID },
            contacts: [{ wa_id: "966500000002", profile: { name: "Test Customer" } }],
            messages: [{ from: "966500000002", id: `wamid.sim.${Date.now()}`, timestamp: `${Math.floor(Date.now() / 1000)}`, ...message }],
          },
        },
      ],
    },
  ],
};

const raw = JSON.stringify(payload);
const sig = "sha256=" + crypto.createHmac("sha256", process.env.WHATSAPP_APP_SECRET).update(raw).digest("hex");

const verify = await GET(
  new Request(`http://localhost/api/webhook?hub.mode=subscribe&hub.verify_token=${process.env.WHATSAPP_VERIFY_TOKEN}&hub.challenge=12345`),
);
console.log(`GET verify → ${verify.status} ${await verify.text()}`);

const bad = await POST(new Request("http://localhost/api/webhook", { method: "POST", body: raw, headers: { "x-hub-signature-256": "sha256=00" } }));
console.log(`POST with a wrong signature → ${bad.status}`);

const res = await POST(new Request("http://localhost/api/webhook", { method: "POST", body: raw, headers: { "x-hub-signature-256": sig } }));
console.log(`POST signed → ${res.status}`);

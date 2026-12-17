/* All settings come from environment variables (Vercel → Settings → Environment Variables).
   Nothing secret is ever written in the code. See .env.example. */

const env = process.env;

export const config = {
  /* Meta / WhatsApp Cloud API */
  verifyToken: env.WHATSAPP_VERIFY_TOKEN ?? "",
  appSecret: env.WHATSAPP_APP_SECRET ?? "",
  accessToken: env.WHATSAPP_ACCESS_TOKEN ?? "",
  phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? "",
  graphVersion: env.WHATSAPP_GRAPH_VERSION || "v25.0",

  /* AI that reads messages: OpenAI or Claude, whichever key is set (OpenAI first).
     AI_PROVIDER=openai|anthropic forces one. Without any key: keyword rules. */
  aiProvider: env.AI_PROVIDER ?? "",
  openaiKey: env.OPENAI_API_KEY ?? "",
  openaiModel: env.OPENAI_MODEL || "gpt-6-luna",
  anthropicKey: env.ANTHROPIC_API_KEY ?? "",
  claudeModel: env.CLAUDE_MODEL || "claude-opus-5-5",

  /* Supabase logging. Optional: without it, logs go to the console only. */
  supabaseUrl: env.SUPABASE_URL ?? "",
  supabaseKey: env.SUPABASE_SERVICE_ROLE_KEY ?? "",

  /* How long the bot stays quiet after a hand-off to staff (hours). */
  handoffHours: Number(env.HANDOFF_HOURS || 12),

  /* Staff alert when a customer asks for a person (lib/staff.js). Without a number the bot
     does not go quiet: it gives the customer the customer-service number instead. */
  staffAlertNumber: env.STAFF_ALERT_NUMBER ?? "",
  staffAlertTemplate: env.STAFF_ALERT_TEMPLATE ?? "",
  staffAlertTemplateLang: env.STAFF_ALERT_TEMPLATE_LANG || "ar",

  /* DRY_RUN=1: print outgoing WhatsApp messages instead of sending them (local tests). */
  dryRun: env.DRY_RUN === "1",
};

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

  /* Claude (Anthropic API). Without a key the bot falls back to keyword rules. */
  anthropicKey: env.ANTHROPIC_API_KEY ?? "",
  claudeModel: env.CLAUDE_MODEL || "claude-opus-5-5",

  /* Supabase logging. Optional: without it, logs go to the console only. */
  supabaseUrl: env.SUPABASE_URL ?? "",
  supabaseKey: env.SUPABASE_SERVICE_ROLE_KEY ?? "",

  /* How long the bot stays quiet after a hand-off to staff (hours). */
  handoffHours: Number(env.HANDOFF_HOURS || 12),

  /* DRY_RUN=1: print outgoing WhatsApp messages instead of sending them (local tests). */
  dryRun: env.DRY_RUN === "1",
};

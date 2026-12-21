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

  /* AI that reads messages: OpenAI. Without a key: keyword rules. */
  openaiKey: env.OPENAI_API_KEY ?? "",
  openaiModel: env.OPENAI_MODEL || "gpt-6-luna",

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

  /* ---- Agent mode (agent/): "off" = the old decision-tree bot answers exactly as before,
     "live" = the agent answers, "shadow" = drafts only, nothing is sent to the customer.
     Unset means "off" until the agent loop ships; .env.example sets live. ---- */
  agentMode: ["live", "shadow"].includes(env.AGENT_MODE) ? env.AGENT_MODE : "off",
  agentDebounceMs: Number(env.AGENT_DEBOUNCE_MS || 5000),
  agentMaxAttempts: Number(env.AGENT_MAX_ATTEMPTS || 2),
  agentMaxToolCalls: Number(env.AGENT_MAX_TOOL_CALLS || 6),
  newConversationH: Number(env.AGENT_NEW_CONVERSATION_H) || 24,
  agentHistoryN: Number(env.AGENT_HISTORY_N || 30),
  humanTakeoverSilenceH: Number(env.HUMAN_TAKEOVER_SILENCE_H || 8),
  cronSecret: env.CRON_SECRET ?? "",
  agentTurnTimeoutMs: Number(env.AGENT_TURN_TIMEOUT_MS || 45000),

  /* Staff who receive availability requests (also readable from the wa_staff table). */
  staffPrimary: env.STAFF_PRIMARY_NUMBER ?? "",
  staffBackup: env.STAFF_BACKUP_NUMBER ?? "",
  staffReminderMin: Number(env.STAFF_REMINDER_MIN || 10),
  customerHonestMsgMin: Number(env.CUSTOMER_HONEST_MSG_MIN || 30),
  requestExpireMin: Number(env.REQUEST_EXPIRE_MIN || 240),
  /* Owner alerts (cost limit hit, output guard failed twice...). Number of the owner, or an approved template. */
  ownerAlertNumber: env.OWNER_ALERT_NUMBER ?? "",
  ownerAlertTemplate: env.OWNER_ALERT_TEMPLATE ?? "",

  /* Model ids: always from the environment, never guessed in code. */
  modelAgent: env.OPENAI_MODEL_AGENT ?? "",
  modelFast: env.OPENAI_MODEL_FAST ?? "",
  modelVision: env.OPENAI_MODEL_VISION ?? "",
  modelTranscribe: env.OPENAI_MODEL_TRANSCRIBE ?? "",
  voiceMaxSec: Number(env.VOICE_MAX_SEC || 120),

  /* Cost limits (USD), set by the owner. Empty = no limit enforced. Prices per 1M tokens, also from the owner. */
  budgetDaily: env.AGENT_DAILY_BUDGET_USD ? Number(env.AGENT_DAILY_BUDGET_USD) : null,
  budgetMonthly: env.AGENT_MONTHLY_BUDGET_USD ? Number(env.AGENT_MONTHLY_BUDGET_USD) : null,
  budgetPerConversation: env.AGENT_MAX_COST_PER_CONVERSATION_USD ? Number(env.AGENT_MAX_COST_PER_CONVERSATION_USD) : null,
  priceInPerM: env.AGENT_PRICE_IN_PER_1M_USD ? Number(env.AGENT_PRICE_IN_PER_1M_USD) : null,
  priceCachedInPerM: env.AGENT_PRICE_CACHED_IN_PER_1M_USD ? Number(env.AGENT_PRICE_CACHED_IN_PER_1M_USD) : null,
  priceOutPerM: env.AGENT_PRICE_OUT_PER_1M_USD ? Number(env.AGENT_PRICE_OUT_PER_1M_USD) : null,

  /* DRY_RUN=1: print outgoing WhatsApp messages instead of sending them (local tests). */
  dryRun: env.DRY_RUN === "1",
};

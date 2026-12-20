# متغيرات Vercel (Project → Settings → Environment Variables)

Root Directory للمشروع = `whatsapp-bot`. أضفها في Production (و Preview إن أردت).

## أسرار (أنت تكتب قيمها بيدك، ولا تُكتب في المستودع)
| المتغير | من أين |
|---|---|
| `OPENAI_API_KEY` | مفتاح جديد من platform.openai.com (الذي ظهر في المحادثة يُلغى) |
| `WHATSAPP_ACCESS_TOKEN` | توكن System User الدائم من ميتا |
| `WHATSAPP_APP_SECRET` | ميتا ← App settings ← Basic |
| `WHATSAPP_VERIFY_TOKEN` | نص عشوائي طويل تختاره أنت (نفسه في إعداد الـwebhook عند ميتا) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase ← Project Settings ← API |
| `CRON_SECRET` | نص عشوائي طويل تختاره أنت. Vercel يرسله للـcron، وبدونه يرفض `/api/cron` |

## غير سرية (انسخ القيم كما هي)
| المتغير | القيمة |
|---|---|
| `AGENT_MODE` | `live` (يوقف البوت القديم؛ للرجوع غيّرها إلى `off`) |
| `OPENAI_MODEL_AGENT` | `gpt-6.2-sol` |
| `OPENAI_MODEL_FAST` | `gpt-6-luna` |
| `OPENAI_MODEL_VISION` | `gpt-6.1-terra` |
| `OPENAI_MODEL_TRANSCRIBE` | `gpt-transcribe` |
| `AGENT_DAILY_BUDGET_USD` | `0.15` |
| `AGENT_MONTHLY_BUDGET_USD` | `4.5` |
| `AGENT_MAX_COST_PER_CONVERSATION_USD` | `0.08` |
| `AGENT_PRICE_IN_PER_1M_USD` | `2` |
| `AGENT_PRICE_CACHED_IN_PER_1M_USD` | `0.1` |
| `AGENT_PRICE_OUT_PER_1M_USD` | `10` |
| `WHATSAPP_PHONE_NUMBER_ID` | من ميتا (API Setup)، ليس سراً |
| `SUPABASE_URL` | رابط مشروع Supabase، ليس سراً |

## اتركها غير مضبوطة الآن (مؤجلة بقرارك)
`STAFF_PRIMARY_NUMBER`، `STAFF_BACKUP_NUMBER`، `OWNER_ALERT_NUMBER`، `OWNER_ALERT_TEMPLATE`، `STAFF_ALERT_TEMPLATE`.

## لا تضبطها في الإنتاج
`DRY_RUN` (يمنع الإرسال الحقيقي).

## اختيارية (لها قيم افتراضية مناسبة)
`AGENT_DEBOUNCE_MS=5000`، `AGENT_HISTORY_N=30`، `AGENT_MAX_TOOL_CALLS=6`، `AGENT_TURN_TIMEOUT_MS=45000`،
`HUMAN_TAKEOVER_SILENCE_H=8`، `VOICE_MAX_SEC=120`، `STAFF_REMINDER_MIN=10`، `CUSTOMER_HONEST_MSG_MIN=30`، `REQUEST_EXPIRE_MIN=240`.

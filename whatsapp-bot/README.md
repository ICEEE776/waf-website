# بوت واتساب WAF

بوت واتساب لشركة واف الحديث يعمل على **WhatsApp Cloud API** (ميتا) ويُستضاف كـ Vercel Function.

- يرحّب بالعميل بأزرار: **الخدمات · أقرب فرع · التحدث مع موظف**.
- يفهم الكتابة الحرة باللهجة وبالأخطاء الإملائية ("أبي أغير بطارية وأنا في الملقا") عن طريق الذكاء الاصطناعي (OpenAI أو Claude).
- يرد بالعربي، وبالإنجليزي إذا كتب العميل بالإنجليزي.
- **يجاوب من بيانات الموقع فقط** (`src/data/services-catalog.json` و `branches.json` و `site.json`).
  Claude يقرأ الرسالة فقط ويحدد (الطلب، الخدمة، الحي)، ونص الرد يُبنى من بيانات الموقع،
  فلا يمكن أن يخترع سعرًا أو معلومة. أي سؤال عن سعر أو عرض أو موعد ← يعرض تحويله لموظف.
- أقرب فرع: من اسم الحي (189 حي في الرياض بإحداثياتها) أو من الموقع 📍 اللي يرسله العميل.
- يسجل المحادثات والطلبات (الخدمة، الحي، الفرع، الوقت) في Supabase.
- بعد "التحدث مع موظف" أو إذا رد موظف من تطبيق واتساب للأعمال، يسكت البوت 12 ساعة لنفس العميل
  (يرجع إذا كتب العميل "القائمة").

> عدّل الخدمات أو الفروع في `src/data` كالعادة، والبوت يقرأ نفس الملفات. **قبل الإطلاق** لازم تكون بيانات
> الفروع حقيقية (أسماء الأحياء، الإحداثيات، أرقام الجوال، أوقات العمل)، لأن البوت يعرض ما هو موجود فيها.
> إذا ما فيه رقم للفرع يعرض الرقم الموحد من `site.json`، وإذا ما فيه أوقات عمل يقول "تواصل مع الفرع للتأكد".

## التجربة المحلية (بدون ميتا)

```bash
cd whatsapp-bot
npm install
npm run chat        # محادثة في الطرفية. /loc 24.80 46.60 لإرسال موقع، /btn <id> لضغط زر
npm test            # الاختبارات
npm run simulate -- "ابي اغير بطارية وانا في الملقا"   # يمرر رسالة موقّعة عبر الـ webhook الحقيقي (بدون إرسال)
```

بدون `ANTHROPIC_API_KEY` يشتغل بقواعد كلمات بسيطة. لتجربة فهم Claude الحقيقي:
`ANTHROPIC_API_KEY=... npm run chat`.

## النشر على Vercel

1. Vercel ← Add New Project ← اختر مستودع `waf-website`.
2. **Root Directory = `whatsapp-bot`** (مهم). اترك خيار "Include files outside the Root Directory" مفعّل
   (البوت يقرأ `src/data` من جذر المستودع). Framework Preset = Other.
3. أضف متغيرات البيئة من `.env.example` (القيم الحقيقية في Vercel فقط، لا تحطها في الكود).
4. Deploy. رابط الـ webhook يكون: `https://<اسم-المشروع>.vercel.app/api/webhook`

الموقع نفسه يبقى على Netlify كما هو؛ Vercel للبوت فقط.

## Supabase (اختياري لكن موصى به)

أنشئ مشروع Supabase خاص بـ WAF، افتح SQL Editor وشغّل `supabase/schema.sql`،
ثم أضف `SUPABASE_URL` و `SUPABASE_SERVICE_ROLE_KEY` في Vercel.
الجداول: `wa_requests` (كل طلب: الخدمة، الحي، الفرع، الوقت)، `wa_messages` (كل رسالة داخلة وطالعة)،
`wa_sessions` (حالة كل محادثة)، `wa_processed` (يمنع الرد مرتين على نفس الرسالة).
بدون Supabase يشتغل البوت لكن حالة المحادثة تضيع بين الطلبات، فلا يُنصح به للإنتاج.

## خطوات ميتا (يسويها أحمد)

1. **حساب الأعمال**: business.facebook.com ← تأكد أن حساب WAF موثّق (Business Verification).
2. **إنشاء تطبيق**: developers.facebook.com ← My Apps ← Create App ← نوع **Business** ← اربطه بحساب أعمال WAF.
3. **إضافة واتساب**: داخل التطبيق ← Add product ← **WhatsApp** ← Set up.
4. **ربط الرقم (Coexistence)**: الرقم مسجل حاليًا في تطبيق واتساب للأعمال، فاختر خيار ربط رقم
   تطبيق واتساب للأعمال الموجود (Coexistence) بدل تسجيل رقم جديد، وامسح رمز QR من تطبيق واتساب للأعمال
   على جوال العميل (الإعدادات ← الأجهزة المرتبطة / المنصة). يلزم إصدار حديث من التطبيق.
   ⚠️ لا تحذف الرقم من التطبيق. وإذا ما ظهر خيار الربط في حسابك، جرّب أولًا برقم الاختبار المجاني
   اللي تعطيه ميتا في صفحة API Setup، وكلمني نشوف البديل.
5. **Phone Number ID**: WhatsApp ← API Setup ← انسخ **Phone number ID** ← `WHATSAPP_PHONE_NUMBER_ID`.
6. **توكن دائم**: Business Settings ← Users ← **System users** ← Add (Admin) ← Add assets: التطبيق
   وحساب واتساب ← **Generate token** مع صلاحيات `whatsapp_business_messaging` و `whatsapp_business_management`
   ← `WHATSAPP_ACCESS_TOKEN`. (توكن صفحة API Setup ينتهي بعد 24 ساعة، لا تستخدمه للإنتاج.)
7. **App Secret**: App settings ← Basic ← App secret ← Show ← `WHATSAPP_APP_SECRET`
   (به يتأكد البوت أن كل رسالة جاية فعلًا من ميتا).
8. **Verify token**: اختر أي نص طويل عشوائي ← `WHATSAPP_VERIFY_TOKEN` في Vercel.
9. انشر على Vercel (الخطوات فوق) بعد إضافة المتغيرات.
10. **Webhook**: WhatsApp ← Configuration ← Webhook ← Edit:
    - Callback URL: `https://<اسم-المشروع>.vercel.app/api/webhook`
    - Verify token: نفس النص في الخطوة 8 ← Verify and save.
    - Webhook fields ← Subscribe: **messages**، و **smb_message_echoes** (عشان البوت يعرف إذا رد موظف من التطبيق).
11. **وضع Live**: من أعلى صفحة التطبيق حوّله من Development إلى **Live** (يحتاج رابط سياسة خصوصية).
    في وضع Development ما توصل رسائل العملاء الحقيقيين.
12. **تجربة**: أرسل "السلام عليكم" للرقم من جوال ثاني، لازم يوصلك الترحيب بالأزرار.
    إذا ما وصل: Vercel ← المشروع ← Logs.

### مفتاح الذكاء الاصطناعي (OpenAI أو Claude)

يكفي مفتاح واحد في Vercel:
- **OpenAI**: platform.openai.com ← API Keys ← Create new secret key ← `OPENAI_API_KEY`.
  الموديل الافتراضي `gpt-6-luna` (اقتصادي)، وتقدر تغيّره بـ `OPENAI_MODEL`.
- **Claude**: console.anthropic.com ← API Keys ← Create Key ← `ANTHROPIC_API_KEY`.
  الموديل الافتراضي `claude-opus-5-5` بجهد منخفض، وتقدر تغيّره بـ `CLAUDE_MODEL`.

إذا المفتاحين موجودين يُستخدم OpenAI، و`AI_PROVIDER=anthropic` يفرض Claude.
إذا تعطل الموديل أو ما فيه مفتاح، البوت يكمل بقواعد الكلمات.

## الملفات

| الملف | الوظيفة |
|---|---|
| `api/webhook.js` | الـ webhook: تحقق ميتا (GET)، التوقيع، استقبال الرسائل والإرسال (POST) |
| `lib/bot.js` | منطق المحادثة |
| `lib/nlu.js` | فهم الرسالة بـ OpenAI أو Claude (مع بديل بالكلمات) |
| `lib/replies.js` | كل نصوص الردود بالعربي والإنجليزي |
| `lib/catalog.js` | يقرأ الخدمات والفروع من `src/data` |
| `lib/geo.js` | مطابقة أسماء الأحياء وحساب أقرب فرع |
| `lib/store.js` | Supabase (أو الذاكرة محليًا) |
| `data/riyadh-districts.json` | أحياء الرياض ومراكزها، مولّد بـ `scripts/build-districts.mjs` |

مصدر أحياء الرياض: مجموعة البيانات المفتوحة
[Saudi-Arabia-Regions-Cities-and-Districts](https://github.com/homaily/Saudi-Arabia-Regions-Cities-and-Districts)
(بيانات العنوان الوطني maps.address.gov.sa، رخصة GPL-2.0).

# تقرير المرحلة 0 (قراءة فقط)

## ما قرأته
`api/webhook.js`، `lib/*` كاملة، `scripts/chat.mjs`، `supabase/*.sql`، `README`، `CLAUDE.md`، `src/data/branches.json`.
خط الأساس: `npm test` = 49 نجاح، 0 فشل. Node 22.

## نقاط إعادة الاستعمال (موجودة وتعمل)
التحقق من التوقيع، `claimMessage` (wa_processed)، `withLock` (wa_locks)، `isOverLimit`، `store.js` (Supabase أو ذاكرة)،
`catalog.js`، `geo.js`، `staff.js`، `sendMessage/markRead`.

## ما وجدته (يؤثر على التصميم)
1. **الـ webhook اليوم متزامن:** يعالج ويرد داخل نفس الطلب، و`maxDuration` = 30 ثانية. المرحلة 1 تحتاج فصل المعالجة.
2. **`staffReplied` اليوم** يضبط صمتاً 12 ساعة عند أي echo. سلوكه يبقى كما هو لوضع `off`، وللوكيل صمت جديد (8 ساعات، مع تسجيل الرسالة `staff_human`).
3. **`wa_messages.direction` يقبل `in`/`out` فقط** (check constraint). دور `staff_human` والرسائل الداخلية يحتاجان عموداً جديداً `role` بدل تعديل القيد (لا تعديل على سلوك القديم).
4. **`branches.json` فيه 6 فروع، بلا رقم هاتف لكل فرع** (الملف نفسه يقول «No phone per branch»)، فسيُعاد الرقم الموحد. وأوقاتها 24/7 لكن `hours_verified=false` حسب قرارك، فلن تُذكر.
5. **تعارض بسيط مع `CLAUDE.md`:** القاعدة 2 (لا أسعار) تُستثنى للمسار المذكور في القسم 3 فقط. أضف سطراً في `CLAUDE.md` لاحقاً إن أردت (لا أعدله دون إذنك).
6. `OPENAI_MODEL` الحالي افتراضيه `gpt-6-luna` (مُخمَّن في الكود القديم). لن ألمسه.

## نتائج الأبحاث
- **Vercel:** `waitUntil` من `@vercel/functions` يشترك في نفس مهلة الدالة (`maxDuration`) ولا يعيد المحاولة عند الفشل. مع Fluid compute الافتراضي 300 ثانية (Hobby حد أقصى 300، Pro حتى 800). لذلك التصميم: `waitUntil` + `agent_jobs` + cron شبكة أمان، كما في القسم 5.1. مصدر: [وثائق Vercel Functions](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package)، [مدة التنفيذ](https://vercel.com/docs/functions/configuring-functions/duration). ملاحظة: cron على خطة Hobby محدود بمرة يومياً؛ إن كان المشروع Hobby فشبكة الأمان ستكون بطيئة (سؤال 3 أدناه).
- **`smb_message_echoes`:** حقل webhook على مستوى رقم الهاتف، حمولته مصفوفة `message_echoes` (فيها `to` و`from` و`id` ونوع الرسالة)، ولا يفتح نافذة الـ24 ساعة. إن أرسل الموظف من جهاز مرتبط غير مدعوم فقد لا يصل echo أصلاً، فصمت التدخل البشري **غير مضمون 100%**. مصدر: [مرجع Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/smb_message_echoes). الكود الحالي يقرأ `echo.to` وهو متوافق.
- **سياسة Meta للذكاء الاصطناعي:** منذ 15 يناير 2026 تمنع الشروط بوتات «الذكاء الاصطناعي العامة» (مزودو الذكاء الاصطناعي الذين يكون المساعد هو الخدمة الأساسية). بوت خدمة عملاء لشركة (حالة واف) **مسموح**، وقالت Meta ذلك صراحة. شرطه عملياً: يبقى الوكيل ضمن مواضيع واف ويرفض الأسئلة العامة، وهذا موجود في التصميم. التحذير: النص الرسمي لم أستطع قراءته كاملاً؛ يُراجع [شروط Business Solution](https://www.whatsapp.com/legal/business-solution-terms?lang=en) قبل الإطلاق. مصدر ثانوي: [TechCrunch](https://techcrunch.com/2025/10/18/whatssapp-changes-its-terms-to-bar-general-purpose-chatbots-from-its-platform).

## ⛔ اختيار النماذج: متعذّر، أتوقف وأسأل (حسب القسم 3 البند 4)
- لا يوجد `OPENAI_API_KEY` في هذه البيئة السحابية (مفتاحك على جهازك المحلي)، ولا جهاز متصل بالجلسة.
- الشبكة هنا تحجب `api.openai.com` أصلاً.
- لذلك لم أنفّذ `GET /v1/models` ولن أخمّن المعرفات. لم أضع أي معرّف نموذج.

## أسئلة تحتاج قرارك
1. **كيف نحسم النماذج؟** (أ) أنت تشغّل أمراً واحداً محلياً وتلصق لي النتيجة (أسماء فقط)، أو (ب) تربط جهازك بالجلسة لأشغّله أنا عندك، أو (ج) أكمل البناء كله بحيث كل المعرّفات متغيرات بيئة فارغة وأقدّم اختبارات بنموذج وهمي (mock)، وتعبّئها أنت لاحقاً. الخيار (ج) يمنعني من ضبط البرمبت بمحادثات حقيقية.
2. **جدول `wa_messages`:** هل أضيف عموداً `role` جديداً (توصيتي)؟ لن يمس البوت القديم.
3. **خطة Vercel:** Hobby أم Pro؟ يحدد تواتر cron شبكة الأمان.

أمر الخيار (أ) (لا يطبع المفتاح):
```
curl -s https://api.openai.com/v1/models -H "Authorization: Bearer $OPENAI_API_KEY" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).data.map(m=>m.id).sort().join('\n')))"
```

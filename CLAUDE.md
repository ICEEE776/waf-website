# WAF website — دليل العمل

## المشروع
- موقع تعريفي لشركة واف الحديث للتجارة في الرياض: إطارات، بطاريات، زيوت، زينة سيارات، مساعدة على الطريق.
- منشور على Vercel في https://waf.sa، والأرشفة مفعّلة منذ 2026-12-29.
- التقنية: Astro + Tailwind، و GSAP للحركة، و MapLibre + PMTiles لخريطة الفروع.
- بوت واتساب مستقل في whatsapp-bot/ (له README خاص).
- الأوامر: npm run dev | npm run build | npm run preview

## البنية
- الصفحات: src/pages/[lang]/ (الرئيسية، services، services/[slug]، branches، about، privacy-policy)
- القالب العام: src/layouts/base-layout.astro (meta، canonical، hreflang)
- المكونات src/components، الأنماط src/css، السكربتات src/js
- النصوص الثابتة: src/i18n/ar.json و en.json

## مصدر واحد للبيانات (لا تكتبها داخل القوالب)
- الشركة والتواصل والسوشيال: src/data/site.json
- الخدمات: service-pages.json، المجموعات: service-groups.json، الماركات: brands.json
- الفروع: branches.json، من نحن: about.json
- الأرشفة: src/data/indexing.js + كتلة X-Robots-Tag في vercel.json
- خريطة الموقع: src/data/sitemap.xml (تُحدَّث عند إضافة صفحة)

## القواعد الثابتة
1. اعرض خطة قصيرة وانتظر الموافقة قبل أي تعديل، إلا إذا طُلب التنفيذ مباشرة.
2. لا تخترع معلومة عن الشركة (أسعار، مقاسات، ماركات، فروع، خدمات). الناقص يُكتب [يُستكمل] ولا يُنشر.
3. لا عبارة «وكيل معتمد»، ولا روابط شراء، ولا صفحات ماركات.
4. المساعدة على الطريق: إطارات، بنشر، هواء، بطارية وتشغيلها فقط. لا سحب ولا وقود ولا فتح سيارات.
5. لغتان بنفس المكونات: /ar/ (rtl) و /en/ (ltr)، مع CSS Logical Properties.
6. كل نص جديد يُضاف بالعربية والإنجليزية معاً.
7. الحل الأبسط والأخف، ولا مكتبة جديدة بدون سبب مكتوب وموافقة.
8. أسماء الملفات بالإنجليزية الصغيرة مع واصلات.
9. لكل صفحة title و description فريدان، و H1 واحد، و alt لكل صورة.
10. تجاوب كامل على 390 و 768 و 1440، مع لقطة تحقق قبل التسليم.
11. الأداء: LCP ≤ 2.5s، CLS ≤ 0.1، INP ≤ 200ms.
12. لا تُفتح الأرشفة إلا بطلب صريح بعد إكمال docs/pre-launch.md.
13. لا تقرأ ملفات المعاينات ولا تقارير Lighthouse إلا عند الطلب. المحذوف قديماً موجود في تاريخ git.

## ارجع إليها عند الحاجة فقط
- قائمة ما قبل الإطلاق: docs/pre-launch.md
- نواقص صفحات الخدمات: docs/reports/service-pages-v3-todo.md
- بنود [يُستكمل] مجمّعة: docs/reports/yustakmal-grouped.md
- تصميم الفروع: docs/reports/branches-design-report.md
- شرح ملفات البيانات: src/data/README.md
- أعمال SEO: مهارة waf-seo

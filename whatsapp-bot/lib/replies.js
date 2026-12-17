/* Every message the customer sees, in Arabic and English.
   Facts come only from the site's data (catalog.js); when a fact is missing
   (hours, a price, a confirmed service list) the reply says so and offers a person. */

import { site, domains, getDomain, getService, branchName, mapsUrl, isOpen24h } from "./catalog.js";

/* WhatsApp limits: reply button 20 chars, list row title 24, row description 72. */
const cut = (s, n) => {
  s = String(s ?? "").trim();
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1);
  const space = head.lastIndexOf(" ");
  return (space > n / 2 ? head.slice(0, space) : head) + "…";
};

const T = {
  welcome: { ar: "أهلًا بك في WAF، كيف أقدر أساعدك؟", en: "Welcome to WAF, how can I help you?" },
  welcomeHint: {
    ar: "اختر من الأزرار، أو اكتب طلبك مباشرة (مثال: أبي أغير بطارية وأنا في الملقا).",
    en: "Pick a button, or just type what you need (e.g. I need a new battery, I'm in Al Malqa).",
  },
  btnServices: { ar: "الخدمات", en: "Services" },
  btnBranch: { ar: "أقرب فرع", en: "Nearest branch" },
  btnHuman: { ar: "التحدث مع موظف", en: "Talk to an agent" },
  btnMenu: { ar: "القائمة", en: "Menu" },
  btnOther: { ar: "خدمة أخرى", en: "Another service" },
  servicesBody: { ar: "هذي أقسام خدماتنا، اختر القسم اللي يهمك:", en: "Here are our service areas, pick one:" },
  servicesButton: { ar: "عرض الأقسام", en: "View areas" },
  servicesSection: { ar: "خدمات WAF", en: "WAF services" },
  askLocation: {
    ar: "حيّاك 🙌 اكتب اسم الحي اللي أنت فيه، أو أرسل موقعك 📍 (من زر المرفقات ← الموقع) وأدلك على أقرب فرع.",
    en: "Sure 🙌 Type your district name, or share your location 📍 (attach → Location) and I'll find the nearest branch.",
  },
  districtUnknown: {
    ar: "ما قدرت أحدد الحي{name}. تقدر ترسل موقعك 📍 (زر المرفقات ← الموقع) وأحدد لك أقرب فرع بدقة.",
    en: "I couldn't find that district{name}. You can share your location 📍 (attach → Location) and I'll find the nearest branch.",
  },
  nearestTitle: { ar: "أقرب فرع لك:", en: "Your nearest branch:" },
  distance: { ar: "يبعد تقريبًا {km} كم", en: "About {km} km away" },
  fromDistrict: { ar: "(من وسط حي {d})", en: "(from the centre of {d})" },
  hours: { ar: "أوقات العمل", en: "Working hours" },
  open24h: { ar: "يعمل 24 ساعة، كل يوم", en: "Open 24 hours, every day" },
  hoursUnknown: { ar: "أوقات العمل: تواصل مع الفرع للتأكد", en: "Working hours: please call to confirm" },
  call: { ar: "للاتصال", en: "Call" },
  openMap: { ar: "افتح الموقع بالخريطة", en: "Open in Google Maps" },
  confirmService: {
    ar: "للتأكد من توفر خدمة «{s}» في هذا الفرع، اتصل على الرقم أعلاه أو اطلب موظف.",
    en: "To confirm “{s}” is available at this branch, call the number above or ask for an agent.",
  },
  serviceAvailable: { ar: "✅ خدمة «{s}» متوفرة في هذا الفرع.", en: "✅ “{s}” is available at this branch." },
  noBranchForService: {
    ar: "ما عندي فرع مؤكد يقدّم «{s}» حاليًا. أحولك لموظف يساعدك؟",
    en: "I don't have a confirmed branch for “{s}” right now. Shall I pass you to an agent?",
  },
  anythingElse: { ar: "تحتاج شي ثاني؟", en: "Anything else?" },
  serviceAreaIntro: { ar: "خدماتنا في «{d}»:", en: "Our {d} services:" },
  askWhere: {
    ar: "وين موقعك؟ اكتب اسم الحي أو أرسل موقعك 📍 وأدلك على أقرب فرع.",
    en: "Where are you? Type your district or share your location 📍 and I'll find the nearest branch.",
  },
  handoff: {
    ar: "تم ✅ حوّلت محادثتك لموظف من فريق WAF، بيرد عليك هنا بأقرب وقت.\nللرجوع للقائمة الآلية اكتب: القائمة",
    en: "Done ✅ An agent from the WAF team will reply here shortly.\nTo go back to the automatic menu, type: menu",
  },
  unknownFact: {
    ar: "ما عندي معلومة مؤكدة عن هذا (مثل الأسعار والعروض والمواعيد)، وما أبي أعطيك معلومة غلط. أحولك لموظف يفيدك؟",
    en: "I don't have confirmed information on that (like prices, offers or appointments), and I don't want to guess. Shall I pass you to an agent?",
  },
  notUnderstood: {
    ar: "ما فهمت طلبك تمامًا 🙏 اختر من الأزرار أو اكتب الخدمة اللي تحتاجها واسم الحي.",
    en: "Sorry, I didn't quite get that 🙏 Pick a button, or type the service you need and your district.",
  },
  unsupportedType: {
    ar: "أقدر أقرأ الرسائل النصية والموقع 📍 فقط. اكتب طلبك أو اختر من الأزرار:",
    en: "I can only read text messages and shared locations 📍. Type your request or pick a button:",
  },
  thanks: { ar: "العفو، في خدمتك دائمًا 🌟", en: "You're welcome, happy to help 🌟" },
};

const t = (key, lang, vars = {}) =>
  Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), T[key][lang] ?? T[key].ar);

/* ---------- WhatsApp message shapes ---------- */

export const text = (body) => ({ type: "text", text: { body, preview_url: false } });

export const buttons = (body, list) => ({
  type: "interactive",
  interactive: {
    type: "button",
    body: { text: cut(body, 1024) },
    action: { buttons: list.slice(0, 3).map(([id, title]) => ({ type: "reply", reply: { id, title: cut(title, 20) } })) },
  },
});

const cta = (body, label, url) => ({
  type: "interactive",
  interactive: {
    type: "cta_url",
    body: { text: cut(body, 1024) },
    action: { name: "cta_url", parameters: { display_text: cut(label, 20), url } },
  },
});

/* ---------- Replies ---------- */

const mainButtons = (lang) => [
  ["menu_services", t("btnServices", lang)],
  ["menu_branch", t("btnBranch", lang)],
  ["menu_human", t("btnHuman", lang)],
];

export const welcome = (lang) => [buttons(`${t("welcome", lang)}\n\n${t("welcomeHint", lang)}`, mainButtons(lang))];

export const menu = (lang, intro = "welcome") => [buttons(t(intro, lang), mainButtons(lang))];

export const servicesList = (lang) => [
  {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: t("servicesBody", lang) },
      action: {
        button: cut(t("servicesButton", lang), 20),
        sections: [
          {
            title: cut(t("servicesSection", lang), 24),
            rows: domains.slice(0, 10).map((d) => ({
              id: `domain:${d.slug}`,
              title: cut(d.name[lang], 24),
              description: cut((d.summary?.[lang] ?? "").split("\n")[0], 72),
            })),
          },
        ],
      },
    },
  },
];

/* One area: its services (names from the site), then "nearest branch / agent / menu". */
export function domainInfo(slug, lang) {
  const d = getDomain(slug);
  if (!d) return servicesList(lang);
  const lines = d.subServices.map((s) => `• ${s.name[lang]}`);
  const summary = d.summary?.[lang] ? `${d.summary[lang]}\n\n` : "";
  return [
    text(`*${d.name[lang]}*\n${summary}${t("serviceAreaIntro", lang, { d: d.name[lang] })}\n${lines.join("\n")}`),
    buttons(t("askWhere", lang), [
      ["menu_branch", t("btnBranch", lang)],
      ["menu_human", t("btnHuman", lang)],
      ["menu_main", t("btnMenu", lang)],
    ]),
  ];
}

/* A single service: its description from the site, then ask where the customer is. */
export function serviceInfo(slug, lang) {
  const s = getService(slug);
  if (!s) return servicesList(lang);
  const desc = s.description?.[lang] || s.summary?.[lang] || "";
  return [
    text(`*${s.name[lang]}*${desc ? `\n${desc}` : ""}`),
    buttons(t("askWhere", lang), [
      ["menu_branch", t("btnBranch", lang)],
      ["menu_human", t("btnHuman", lang)],
      ["menu_main", t("btnMenu", lang)],
    ]),
  ];
}

export const askLocation = (lang) => [text(t("askLocation", lang))];

export const districtUnknown = (lang, name) => [
  buttons(t("districtUnknown", lang, { name: name ? ` «${name}»` : "" }), [
    ["menu_human", t("btnHuman", lang)],
    ["menu_main", t("btnMenu", lang)],
  ]),
];

export function noBranchForService(lang, serviceSlug) {
  const s = getService(serviceSlug);
  return [
    buttons(t("noBranchForService", lang, { s: s?.name[lang] ?? "" }), [
      ["menu_human", t("btnHuman", lang)],
      ["menu_main", t("btnMenu", lang)],
    ]),
  ];
}

/* The nearest-branch card: name, area, distance, hours, phone, map button, then next steps. */
export function branchCard(branch, lang, { serviceSlug = null, serviceConfirmed = false, fromDistrict = null } = {}) {
  const name = branchName(branch, lang);
  const area = [branch.district?.[lang], lang === "ar" ? "الرياض" : "Riyadh"].filter(Boolean).join(lang === "ar" ? "، " : ", ");
  const km = branch.distanceKm != null ? branch.distanceKm.toFixed(1) : null;
  const phone = branch.phone || site.contact.customerService.intl;
  const hours = isOpen24h(branch) ? t("open24h", lang) : null;
  const s = serviceSlug ? getService(serviceSlug) : null;

  const lines = [
    t("nearestTitle", lang),
    `🏢 *${name}*`,
    `📍 ${area}`,
    km ? `🚗 ${t("distance", lang, { km })}${fromDistrict ? ` ${t("fromDistrict", lang, { d: fromDistrict[lang] })}` : ""}` : null,
    hours ? `🕒 ${t("hours", lang)}: ${hours}` : `🕒 ${t("hoursUnknown", lang)}`,
    `📞 ${t("call", lang)}: ${phone}`,
    s ? "" : null,
    s ? t(serviceConfirmed ? "serviceAvailable" : "confirmService", lang, { s: s.name[lang] }) : null,
  ].filter((l) => l !== null);

  return [
    cta(lines.join("\n"), t("openMap", lang), mapsUrl(branch)),
    buttons(t("anythingElse", lang), [
      ["menu_services", t("btnOther", lang)],
      ["menu_human", t("btnHuman", lang)],
      ["menu_main", t("btnMenu", lang)],
    ]),
  ];
}

export const handoff = (lang) => [text(t("handoff", lang))];

export const unknownFact = (lang) => [
  buttons(t("unknownFact", lang), [
    ["menu_human", t("btnHuman", lang)],
    ["menu_main", t("btnMenu", lang)],
  ]),
];

export const notUnderstood = (lang) => [buttons(t("notUnderstood", lang), mainButtons(lang))];

export const unsupportedType = (lang) => [buttons(t("unsupportedType", lang), mainButtons(lang))];

export const thanks = (lang) => [text(t("thanks", lang))];

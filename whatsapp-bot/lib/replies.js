/* Every message the customer sees, in Arabic and English (English is a translation of the Arabic).
   Style: simple, warm Saudi dialect, short sentences, few emoji, one question per reply.
   Free text always works. Buttons only when needed: "talk to an agent" (prices, stock, sizes,
   appointments, offers, or when the bot did not understand), a map link with each branch,
   and a list (up to 10 rows) when there are more than 3 choices.
   Facts come only from the site's data (catalog.js): no prices, sizes, hospitality or "authorised
   dealer" claims. What the data does not say goes to a person. */

import {
  site,
  domains,
  getDomain,
  getService,
  branchName,
  mapsUrl,
  isOpen24h,
  allOpen24h,
  branchServiceLabels,
  servicesLine,
} from "./catalog.js";

/* WhatsApp limits: reply button 20 chars, list row title 24, row description 72, list button 20, section title 24. */
const cut = (s, n) => {
  s = String(s ?? "").trim();
  if (s.length <= n) return s;
  const head = s.slice(0, n - 1);
  const space = head.lastIndexOf(" ");
  return (space > n / 2 ? head.slice(0, space) : head) + "…";
};

const T = {
  welcomeSalam: {
    ar: "وعليكم السلام ورحمة الله وبركاته، ارحب حياك، كيف ممكن أخدمك؟ أمر",
    en: "Wa alaikum assalam wa rahmatullah wa barakatuh, welcome! How can I help you? Go ahead.",
  },
  welcomeHello: { ar: "هلا والله، ارحب حياك، كيف ممكن أخدمك؟ أمر", en: "Hello and welcome! How can I help you? Go ahead." },
  salamPrefix: { ar: "وعليكم السلام ورحمة الله وبركاته، ارحب حياك.", en: "Wa alaikum assalam, welcome!" },
  servicesLine: { ar: "عندنا {list}", en: "We do {list}" },
  servicesLine24: { ar: "عندنا {list}، وفروعنا شغالة 24 ساعة.", en: "We do {list}, and our branches are open 24 hours." },

  serviceYes: { ar: "أبشر، {name} عندنا 👍", en: "Sure, we do {name} 👍" },
  ok: { ar: "تمام 👍", en: "Got it 👍" },
  askCar: { ar: "وش نوع سيارتك وموديلها؟", en: "What's your car's make and model?" },
  askNeed: { ar: "وش تحتاج بالضبط في {d}؟ اختر من القائمة أو اكتبه.", en: "What exactly do you need for {d}? Pick from the list or type it." },
  needButton: { ar: "اختر الخدمة", en: "Choose" },
  askDistrict: {
    ar: "وش الحي اللي أنت فيه؟ أو أرسل موقعك 📍 وأدلك على أقرب فرع.",
    en: "Which district are you in? Or share your location 📍 and I'll point you to the nearest branch.",
  },
  askLocation: {
    ar: "اكتب اسم الحي اللي أنت فيه، أو أرسل موقعك 📍 (من زر المرفقات ← الموقع) وأدلك على أقرب فرع.",
    en: "Type the name of your district, or share your location 📍 (attach → Location) and I'll point you to the nearest branch.",
  },
  staffConfirms: { ar: "الموظف يأكد لك التوفر والتفاصيل.", en: "Our team will confirm availability and details." },

  sizeFormat: {
    ar: "مقاس الكفر مكتوب على جنبه بثلاث خانات: العرض/الارتفاع ثم القطر. والفرع يتأكد من المقاس قبل التركيب.",
    en: "The tyre size is printed on its side in three parts: width/height, then rim diameter. The branch checks the size before fitting.",
  },
  sizeFull: {
    ar: "سجلت المقاس اللي كتبته ({s}). الفرع يتأكد منه قبل التركيب، والتوفر يأكده لك الموظف.",
    en: "Noted the size you wrote ({s}). The branch checks it before fitting, and our team will confirm availability.",
  },
  brand: {
    ar: "{b} من الماركات اللي نتعامل معها 👍 والتوفر والمقاس يأكدها لك الموظف.",
    en: "{b} is one of the brands we carry 👍 Our team will confirm availability and size.",
  },

  branchHere: { ar: "فرعنا في حيّك:", en: "Our branch in your district:" },
  nearestTitle: { ar: "أقرب فرع لك:", en: "Your nearest branch:" },
  secondTitle: { ar: "وفيه فرع قريب ثاني:", en: "Another branch nearby:" },
  notHere: { ar: "{b} ما فيه خدمة «{s}».", en: "{b} doesn't offer “{s}”." },
  open24h: { ar: "🕒 شغال 24 ساعة، كل يوم", en: "🕒 Open 24 hours, every day" },
  hoursUnknown: { ar: "🕒 الدوام: اسأل الموظف للتأكد", en: "🕒 Hours: please ask our team" },
  servicesAt: { ar: "🛠️ الخدمات: {list}", en: "🛠️ Services: {list}" },
  serviceAvailable: { ar: "✅ خدمة «{s}» متوفرة في هذا الفرع.", en: "✅ “{s}” is available at this branch." },
  mapLabel: { ar: "الموقع على الخريطة", en: "Open in Maps" },
  afterBranchAskCar: {
    ar: "عشان نجهز لك المناسب، وش نوع سيارتك وموديلها؟",
    en: "So we can get the right one ready, what's your car's make and model?",
  },
  afterBranch: { ar: "تبي تتأكد من التوفر قبل تجي؟ الموظف يفيدك.", en: "Want to check availability before you come? Our team can help." },
  noBranchInDistrict: {
    ar: "ما عندنا فرع في حي {d} 🙏 أرسل موقعك 📍 (من زر المرفقات ← الموقع) وأدلك على أقرب فرع.",
    en: "We don't have a branch in {d} 🙏 Share your location 📍 (attach → Location) and I'll point you to the nearest one.",
  },
  districtUnknown: {
    ar: "ما قدرت أحدد الحي{name} 🙏 أرسل موقعك 📍 (من زر المرفقات ← الموقع) وأدلك على أقرب فرع.",
    en: "I couldn't find that district{name} 🙏 Share your location 📍 (attach → Location) and I'll point you to the nearest branch.",
  },
  noBranchForService: {
    ar: "ما عندي فرع مؤكد يقدّم «{s}» حاليًا 🙏 الموظف يفيدك.",
    en: "I don't have a confirmed branch for “{s}” right now 🙏 Our team can help.",
  },
  branchesTitle: { ar: "فروعنا في الرياض:", en: "Our branches in Riyadh:" },

  hours24: { ar: "فروعنا شغالة 24 ساعة، كل يوم 🕒", en: "Our branches are open 24 hours, every day 🕒" },
  hoursVary: { ar: "الدوام يختلف من فرع لفرع، والموظف يفيدك.", en: "Hours differ by branch; our team can help." },

  roadside: {
    ar: "سلامتك 🙏 فريق المساعدة على الطريق يجيك وين ما كنت: {list}.\nباصنا المتنقل قريب منك، تواصل معه على {n} (اتصال وواتساب).",
    en: "Sorry to hear that 🙏 Our roadside team comes to you: {list}.\nOur mobile service bus is close by. Call or WhatsApp it on {n}.",
  },
  roadsideNotOffered: {
    ar: "هذي الخدمة ما نقدمها للأسف 🙏 اللي نقدمه على الطريق: {list}.\nللمساعدة على الطريق تواصل مع باصنا المتنقل على {n} (اتصال وواتساب).",
    en: "Sorry, that's not a service we offer 🙏 On the road we do: {list}.\nFor roadside help, call or WhatsApp our mobile service bus on {n}.",
  },

  unknownFact: {
    ar: "ما عندي معلومة مؤكدة عن هذا (السعر أو التوفر أو المقاس أو المواعيد أو العروض)، والموظف يفيدك فيه.",
    en: "I don't have confirmed information on that (price, availability, size, appointments or offers). Our team can help you.",
  },
  outOfScope: {
    ar: "هذا خارج اللي أقدر أساعدك فيه 🙏 بس إذا تحتاج شي لسيارتك أنا حاضر. {services} وش تحتاج؟",
    en: "That's outside what I can help with 🙏 but if your car needs anything, I'm here. {services} What do you need?",
  },
  notUnderstood: {
    ar: "ما فهمت عليك تمامًا 🙏 {services} اكتب اللي تحتاجه أو اسم الحي، أو كلم موظفنا.",
    en: "Sorry, I didn't quite get that 🙏 {services} Type what you need or your district, or talk to our team.",
  },

  handoff: {
    ar: "أبشر ✅ حوّلت محادثتك لموظف من فريق واف، بيرد عليك هنا بأقرب وقت.\nولو مستعجل كلم خدمة العملاء على {cs}.\nللرجوع للرد الآلي اكتب: القائمة",
    en: "Sure ✅ I've passed your chat to a member of the WAF team, who will reply here shortly.\nIf it's urgent, call customer service on {cs}.\nTo go back to the automatic replies, type: menu",
  },
  handoffNoAlert: {
    ar: "أبشر 🙏 عشان توصل لموظف بأسرع وقت، كلم خدمة العملاء على {cs} (اتصال وواتساب).",
    en: "Sure 🙏 To reach a member of our team quickly, call or WhatsApp customer service on {cs}.",
  },
  mediaVoice: { ar: "وصلتنا رسالتك الصوتية 🙏 ما أقدر أسمعها،", en: "We got your voice message 🙏 I can't listen to it," },
  mediaImage: { ar: "وصلتنا الصورة 🙏 ما أقدر أشوفها،", en: "We got your photo 🙏 I can't view it," },
  mediaOther: { ar: "وصلتنا رسالتك 🙏 ما أقدر أفتحها،", en: "We got your message 🙏 I can't open it," },
  mediaHandoff: {
    ar: "فحوّلتك لموظف من فريق واف بيرد عليك هنا بأقرب وقت. ولو مستعجل كلم خدمة العملاء على {cs}.",
    en: "so I've passed you to a member of the WAF team, who will reply here shortly. If it's urgent, call customer service on {cs}.",
  },
  mediaNoAlert: {
    ar: "اكتب طلبك هنا، أو كلم خدمة العملاء على {cs} (اتصال وواتساب).",
    en: "please type your request here, or call or WhatsApp customer service on {cs}.",
  },

  menuBody: {
    ar: "هذي خدماتنا، اختر اللي يهمك 👇 أو اكتب اسم حيك وأدلك على أقرب فرع.",
    en: "Here are our services, pick one 👇 or type your district and I'll point you to the nearest branch.",
  },
  menuButton: { ar: "عرض الخدمات", en: "View services" },
  menuSection: { ar: "خدماتنا", en: "Our services" },
  contactSection: { ar: "تواصل", en: "Contact" },
  thanks: { ar: "العفو، حياك الله أي وقت 🌟", en: "You're welcome, anytime 🌟" },
  btnHuman: { ar: "التحدث مع موظف", en: "Talk to an agent" },
};

export const t = (key, lang, vars = {}) =>
  Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), T[key][lang] ?? T[key].ar);

/* "أ، ب، وج" / "a, b and c" */
const joinList = (items, lang) => {
  if (items.length <= 1) return items.join("");
  const sep = lang === "ar" ? "، " : ", ";
  return items.slice(0, -1).join(sep) + (lang === "ar" ? "، و" : " and ") + items.at(-1);
};

const cs = () => site.contact.customerService.display;
const roadsideNumber = () => site.contact.roadside.display;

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

/* A message with the single "talk to an agent" button. */
export const withHuman = (body, lang) => buttons(body, [["menu_human", t("btnHuman", lang)]]);

const cta = (body, label, url) => ({
  type: "interactive",
  interactive: {
    type: "cta_url",
    body: { text: cut(body, 1024) },
    action: { name: "cta_url", parameters: { display_text: cut(label, 20), url } },
  },
});

const list = (body, button, sections) => ({
  type: "interactive",
  interactive: {
    type: "list",
    body: { text: cut(body, 1024) },
    action: {
      button: cut(button, 20),
      sections: sections.map((s) => ({
        title: cut(s.title, 24),
        rows: s.rows.map((r) => ({ id: r.id, title: cut(r.title, 24), ...(r.description ? { description: cut(r.description, 72) } : {}) })),
      })),
    },
  },
});

/* Puts a line before the first reply's text (used for "وعليكم السلام" when the greeting came with a request). */
export function prefixFirst(replies, line) {
  const first = replies[0];
  if (!first) return replies;
  if (first.type === "text") first.text.body = `${line}\n${first.text.body}`;
  else if (first.interactive?.body) first.interactive.body.text = cut(`${line}\n${first.interactive.body.text}`, 1024);
  return replies;
}

/* ---------- Replies ---------- */

const servicesSentence = (lang) => {
  const names = servicesLine(lang).map((n) => (lang === "en" ? n.toLowerCase() : n));
  return t(allOpen24h() ? "servicesLine24" : "servicesLine", lang, { list: joinList(names, lang) });
};

/* Welcome: plain text, no buttons. */
export const welcome = (lang, { salam = false } = {}) => [text(`${t(salam ? "welcomeSalam" : "welcomeHello", lang)}\n${servicesSentence(lang)}`)];

/* Typed "القائمة" / the old services button: a list (9 areas + talk to an agent = 10 rows). */
export const menu = (lang) => [
  list(t("menuBody", lang), t("menuButton", lang), [
    {
      title: t("menuSection", lang),
      rows: domains.slice(0, 9).map((d) => ({
        id: `domain:${d.slug}`,
        title: d.name[lang],
        description: (d.summary?.[lang] ?? "").split("\n")[0],
      })),
    },
    { title: t("contactSection", lang), rows: [{ id: "menu_human", title: t("btnHuman", lang) }] },
  ]),
];
export const servicesList = menu;

/* "أبشر، الإطارات عندنا 👍" (said once per area) + the next question, if any. */
export function serviceStep(lang, { domainSlug, serviceSlug, confirm, question }) {
  const s = serviceSlug ? getService(serviceSlug) : null;
  const d = getDomain(domainSlug ?? s?.domain);
  const name = s?.name[lang] ?? d?.name[lang] ?? "";
  const yes = confirm && name ? t("serviceYes", lang, { name: lang === "en" ? name.toLowerCase() : name }) : t("ok", lang);
  return questionReply(lang, question, yes, { domainSlug: d?.slug });
}

/* Turns the next question into a message. lead = text said before it. */
export function questionReply(lang, question, lead, { domainSlug = null } = {}) {
  const join = (q) => (lead ? `${lead} ${q}` : q);
  if (question === "car") return [text(join(t("askCar", lang)))];
  if (question === "district") return [text(join(t("askDistrict", lang)))];
  if (question === "need") {
    const d = getDomain(domainSlug);
    return [
      list(join(t("askNeed", lang, { d: lang === "en" ? d.name.en.toLowerCase() : d.name.ar })), t("needButton", lang), [
        { title: d.name[lang], rows: d.subServices.slice(0, 10).map((s) => ({ id: `svc:${s.slug}`, title: s.name[lang], description: s.name[lang].length > 24 ? s.name[lang] : "" })) },
      ]),
    ];
  }
  return [withHuman(join(t("staffConfirms", lang)), lang)];
}

export const askLocation = (lang) => [text(t("askLocation", lang))];

/* Tyre size: never guessed or completed. Explains the format (no example numbers), then the next question. */
export function sizeReply(lang, size, question) {
  const lead = size.complete ? t("sizeFull", lang, { s: size.text }) : t("sizeFormat", lang);
  const q = question === "district" ? ` ${t("askDistrict", lang)}` : question === "car" ? ` ${t("askCar", lang)}` : "";
  return [withHuman(`${lead}${q}`, lang)];
}

export const brandReply = (lang, brand, question) => {
  const name = lang === "ar" ? brand.nameAr ?? brand.name : brand.name;
  const q = question === "district" ? ` ${t("askDistrict", lang)}` : question === "car" ? ` ${t("askCar", lang)}` : "";
  return [withHuman(`${t("brand", lang, { b: name })}${q}`, lang)];
};

export const districtUnknown = (lang, name) => [withHuman(t("districtUnknown", lang, { name: name ? ` «${name}»` : "" }), lang)];

export const noBranchInDistrict = (lang, name) => [withHuman(t("noBranchInDistrict", lang, { d: name }), lang)];

export const noBranchForService = (lang, serviceName) => [withHuman(t("noBranchForService", lang, { s: serviceName ?? "" }), lang)];

/* "فروعنا في الرياض: • فرع 1 – حي القيروان ..." then (once) where are you. */
export function branchesOverview(lang, branchList, askWhere) {
  const lines = branchList.map((b) => `• ${branchName(b, lang)}`);
  return [text(`${t("branchesTitle", lang)}\n${lines.join("\n")}${askWhere ? `\n\n${t("askDistrict", lang)}` : ""}`)];
}

/* One branch: «فرع n – حي X», hours, its services (branches.json), and the map button.
   No address, no description, no distance. */
function branchCard(branch, lang, { title, intro = null }) {
  const groups = branchServiceLabels(branch, lang);
  const lines = [
    intro,
    title,
    `📍 *${branchName(branch, lang)}*`,
    isOpen24h(branch) ? t("open24h", lang) : t("hoursUnknown", lang),
    groups.length ? t("servicesAt", lang, { list: groups.join(lang === "ar" ? "، " : ", ") }) : null,
  ].filter(Boolean);
  return lines;
}

/* The branch reply: one message per branch (WhatsApp allows one link button per message,
   and no reply button next to it), then the "talk to an agent" message.
   branches = [{ branch, confirmed }], first one is the main answer. */
export function branchReplies(lang, { branches: shown, kind, serviceName = null, intro = null, nextQuestion = null }) {
  const out = shown.map(({ branch, confirmed }, i) => {
    const title = i === 0 ? t(kind === "here" ? "branchHere" : "nearestTitle", lang) : t("secondTitle", lang);
    const lines = branchCard(branch, lang, { title, intro: i === 0 ? intro : null });
    if (serviceName && confirmed) lines.push(t("serviceAvailable", lang, { s: serviceName }));
    return cta(lines.join("\n"), t("mapLabel", lang), mapsUrl(branch));
  });
  out.push(withHuman(nextQuestion === "car" ? t("afterBranchAskCar", lang) : t("afterBranch", lang), lang));
  return out;
}

export const notHereLine = (lang, branch, serviceName) => t("notHere", lang, { b: branchName(branch, lang), s: serviceName });

export const hours = (lang) => (allOpen24h() ? [text(t("hours24", lang))] : [withHuman(t("hoursVary", lang), lang)]);

const roadsideList = (lang) => joinList((getDomain("roadside-assistance")?.subServices ?? []).map((s) => s.name[lang]), lang);

export const roadside = (lang) => [text(t("roadside", lang, { list: roadsideList(lang), n: roadsideNumber() }))];

export const roadsideNotOffered = (lang) => [text(t("roadsideNotOffered", lang, { list: roadsideList(lang), n: roadsideNumber() }))];

export const unknownFact = (lang) => [withHuman(t("unknownFact", lang), lang)];

export const outOfScope = (lang) => [withHuman(t("outOfScope", lang, { services: servicesSentence(lang) }), lang)];

export const notUnderstood = (lang) => [withHuman(t("notUnderstood", lang, { services: servicesSentence(lang) }), lang)];

export const unsupportedType = notUnderstood;

/* alerted = the staff alert went out; otherwise the customer gets the customer-service number. */
export const handoff = (lang, { alerted = true } = {}) => [text(t(alerted ? "handoff" : "handoffNoAlert", lang, { cs: cs() }))];

export function mediaHandoff(lang, type, { alerted = true } = {}) {
  const lead = type === "audio" || type === "voice" ? "mediaVoice" : type === "image" ? "mediaImage" : "mediaOther";
  return [text(`${t(lead, lang)} ${t(alerted ? "mediaHandoff" : "mediaNoAlert", lang, { cs: cs() })}`)];
}

export const thanks = (lang) => [text(t("thanks", lang))];

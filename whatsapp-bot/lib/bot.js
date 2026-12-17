/* The conversation logic. Takes one incoming WhatsApp message, returns the
   replies to send. Has no idea about HTTP or Meta, so the local test mode and
   the Vercel webhook run exactly the same code.

   The session remembers only what the customer said (service, car, tyre size, district)
   and which questions were already asked, so the bot never asks the same thing twice. */

import { config } from "./config.js";
import { branches, branchOffers, getDomain, getService } from "./catalog.js";
import { nearestBranches, distanceKm } from "./geo.js";
import { understand } from "./nlu.js";
import * as R from "./replies.js";
import * as store from "./store.js";
import { notifyStaff, staffAlertConfigured } from "./staff.js";
import { detectLang, normalizeAr } from "./text.js";

const DAY = 24 * 60 * 60 * 1000;
const SECOND_BRANCH_KM = 5; // a second branch is shown only if it is at most this much farther than the first
const MENU_WORDS = new Set(["القائمه", "قائمه", "menu", "start", "بوت", "ابدا", "البدايه", "الرئيسيه"].map(normalizeAr));
const MEDIA = new Set(["audio", "voice", "image", "video", "document"]);
const SILENT = new Set(["reaction", "sticker", "system", "ephemeral"]);
const isSalam = (s) => /^(ال)?سلام/.test(normalizeAr(s));

/* Pulls what we need out of any message type Meta sends. */
export function readMessage(m) {
  switch (m.type) {
    case "text":
      return { kind: "text", text: m.text?.body ?? "" };
    case "interactive": {
      const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return { kind: "button", id: r?.id ?? "", text: r?.title ?? "" };
    }
    case "button": // quick-reply button on a template
      return { kind: "button", id: m.button?.payload ?? "", text: m.button?.text ?? "" };
    case "location":
      return { kind: "location", lat: m.location?.latitude, lng: m.location?.longitude, text: m.location?.name ?? "" };
    default:
      if (MEDIA.has(m.type)) return { kind: "media", media: m.type, text: m[m.type]?.caption ?? "" };
      if (SILENT.has(m.type)) return { kind: "silent", text: "" };
      return { kind: "other", text: "" };
  }
}

/* ---------- What to ask next (each question once) ---------- */

function nextQuestion(s) {
  const d = s.pendingDomain;
  if (d && d !== "roadside-assistance" && !s.car && !s.asked.car) return "car";
  if (d && !s.pendingService && !s.asked.need && (getDomain(d)?.subServices.length ?? 0) > 1) return "need";
  if (!s.branchShown && !s.asked.district) return "district";
  return null;
}

const STAGE = { car: "await_car", need: "await_need", district: "await_location" };

function ask(s, question) {
  if (question) {
    s.asked[question] = true;
    s.stage = STAGE[question];
  } else {
    s.stage = null;
  }
  return question;
}

const serviceName = (s, lang) =>
  (s.pendingService && getService(s.pendingService)?.name[lang]) || (s.pendingDomain && getDomain(s.pendingDomain)?.name[lang]) || null;

/* ---------- Branches ---------- */

/* place = { kind: "name", branches, said } (the customer named a district that has a branch:
   matched by name, no district coordinates) or { kind: "point", lat, lng } (shared location 📍).
   Distances are for choosing only and never appear in a reply. */
function branchReply(session, place, { phone, source, message = null, intent = "find_branch" }) {
  const lang = session.lang;
  const svc = session.pendingService;
  const dom = session.pendingDomain;
  const offers = (b) => branchOffers(b, svc, svc ? null : dom); // true, false, or null = not per branch
  const name = serviceName(session, lang);
  let anchor;
  let primary;
  let kind = "nearest";
  let intro = null;

  if (place.kind === "name") {
    const here = place.branches.find((b) => offers(b) !== false) ?? place.branches[0];
    anchor = here;
    if (offers(here) === false) {
      const pool = branches.filter((b) => offers(b) === true);
      if (!pool.length) return { replies: R.noBranchForService(lang, name), request: null };
      intro = R.notHereLine(lang, here, name);
      [primary] = nearestBranches(here, pool, 1);
    } else {
      primary = here;
      kind = "here";
    }
  } else {
    anchor = { lat: place.lat, lng: place.lng };
    const pool = branches.filter((b) => offers(b) !== false);
    if (!pool.length) return { replies: R.noBranchForService(lang, name), request: null };
    [primary] = nearestBranches(anchor, pool, 1);
  }
  if (!primary) return { replies: R.noBranchForService(lang, name), request: null };

  const firstKm = distanceKm(anchor, primary);
  const [second] = nearestBranches(
    anchor,
    branches.filter((b) => b.slug !== primary.slug && offers(b) !== false),
    1,
  ).filter((b) => b.distanceKm - firstKm <= SECOND_BRANCH_KM);

  session.branchShown = true;
  const after = session.pendingDomain && session.pendingDomain !== "roadside-assistance" && !session.car && !session.asked.car ? "car" : null;
  ask(session, after);

  const shown = [primary, second].filter(Boolean).map((b) => ({ branch: b, confirmed: offers(b) === true }));
  return {
    replies: R.branchReplies(lang, { branches: shown, kind, serviceName: name, intro, nextQuestion: after }),
    request: {
      phone,
      intent,
      domain: dom ?? null,
      service: svc ?? null,
      district: session.district ?? null,
      lat: place.kind === "point" ? place.lat : null,
      lng: place.kind === "point" ? place.lng : null,
      branch: primary.slug,
      distanceKm: place.kind === "point" ? firstKm : null,
      source,
      message,
    },
  };
}

/* ---------- Hand-off to a person ---------- */

/* Only what the customer said. */
function staffSummary(session, phone, message, media) {
  const svc = serviceName(session, "ar");
  const lines = [
    "🔔 عميل يطلب موظف (بوت واتساب)",
    `الرقم: +${phone}  wa.me/${phone}`,
    svc ? `الخدمة: ${svc}` : null,
    session.car ? `السيارة: ${session.car}` : null,
    session.size ? `المقاس: ${session.size}` : null,
    session.district ? `الحي: ${session.district}` : null,
    media ? `آخر رسالة: (${media === "image" ? "صورة" : media === "audio" || media === "voice" ? "رسالة صوتية" : "ملف"})` : message ? `آخر رسالة: ${message}` : null,
  ];
  return lines.filter(Boolean).join("\n");
}

/* The bot goes quiet on this customer only when the staff alert was accepted by WhatsApp.
   Otherwise the customer gets the customer-service number and the bot keeps answering. */
async function startHandoff(session, phone, message, { media = null } = {}) {
  const summary = staffSummary(session, phone, message, media);
  const alerted = staffAlertConfigured() && (await notifyStaff(summary));
  if (alerted) session.handoffUntil = Date.now() + config.handoffHours * 60 * 60 * 1000;
  session.stage = null;
  return {
    replies: media ? R.mediaHandoff(session.lang, media, { alerted }) : R.handoff(session.lang, { alerted }),
    request: {
      phone,
      intent: "human",
      service: session.pendingService ?? null,
      domain: session.pendingDomain ?? null,
      district: session.district ?? null,
      source: "bot",
      message: `${summary}\n(تنبيه الموظف: ${alerted ? "أُرسل" : "لم يُرسل"})`,
    },
  };
}

/* ---------- Facts from the message ---------- */

function setDomain(session, domain, service = null) {
  if (service) {
    session.pendingService = service;
    session.pendingDomain = getService(service)?.domain ?? domain;
    return;
  }
  if (domain && domain !== session.pendingDomain) {
    session.pendingDomain = domain;
    session.pendingService = null;
    session.asked.need = false;
  }
}

/* "أبشر، الإطارات عندنا" is said once per area. */
function confirmOnce(session) {
  const d = session.pendingDomain;
  if (!d || session.confirmed.includes(d)) return false;
  session.confirmed.push(d);
  return true;
}

async function decide(session, input, phone) {
  const lang = () => session.lang;

  /* Buttons and list rows (including ones from older messages still in the chat). */
  if (input.kind === "button") {
    const id = input.id;
    if (id === "menu_human") return startHandoff(session, phone, session.lastText ?? null);
    if (id === "menu_services" || id === "menu_main") return { replies: R.menu(lang()) };
    if (id === "menu_branch") {
      ask(session, "district");
      return { replies: R.askLocation(lang()) };
    }
    if (id.startsWith("domain:") || id.startsWith("svc:")) {
      const isSvc = id.startsWith("svc:");
      const slug = id.slice(isSvc ? 4 : 7);
      if (isSvc ? !getService(slug) : !getDomain(slug)) return { replies: R.menu(lang()) };
      setDomain(session, isSvc ? null : slug, isSvc ? slug : null);
      if (slug === "roadside-assistance") return { replies: R.roadside(lang()) };
      const confirm = confirmOnce(session);
      const question = ask(session, nextQuestion(session));
      return {
        replies: R.serviceStep(lang(), { domainSlug: session.pendingDomain, serviceSlug: session.pendingService, confirm, question }),
        request: { phone, intent: "service_info", domain: session.pendingDomain, service: session.pendingService, source: "button" },
      };
    }
    return { replies: R.menu(lang()) };
  }

  /* Shared location 📍 */
  if (input.kind === "location" && Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
    return branchReply(session, { kind: "point", lat: input.lat, lng: input.lng }, { phone, source: "location" });
  }

  /* Voice note, photo, video, file: a person takes over. */
  if (input.kind === "media") return startHandoff(session, phone, input.text, { media: input.media });
  if (input.kind === "silent") return { replies: [] };
  if (input.kind !== "text" || !input.text.trim()) return { replies: R.notUnderstood(lang()) };

  /* Free text */
  const raw = input.text.trim();
  session.lastText = raw.slice(0, 300);
  const n = await understand(raw, {
    stage: session.stage ?? null,
    pendingService: session.pendingService ?? null,
    pendingDomain: session.pendingDomain ?? null,
  });
  session.lang = n.language ?? session.lang;
  const base = { phone, source: n.via, message: raw };

  if (n.intent === "human") return startHandoff(session, phone, raw);
  if (n.intent === "menu") return { replies: R.menu(lang()) };
  if (n.intent === "roadside_not_offered") return { replies: R.roadsideNotOffered(lang()), request: { ...base, intent: "roadside_not_offered" } };
  if (n.intent === "roadside") {
    setDomain(session, "roadside-assistance");
    return { replies: R.roadside(lang()), request: { ...base, intent: "roadside", domain: "roadside-assistance" } };
  }

  /* Keep what the customer told us. */
  setDomain(session, n.domain, n.service);
  if (n.size) session.size = n.size.text;
  let car = n.car;
  const quiet = !n.domain && !n.service && !n.size && !n.brand && !n.district && !n.branches.length && !n.districtText;
  if (!car && session.stage === "await_car" && quiet && ["other", "service_info", "out_of_scope"].includes(n.intent) && raw.split(/\s+/).length <= 5 && !/^(ما|لا|مدري|مادري|مو|no|dont|don t|not)( |$)/.test(normalizeAr(raw))) {
    car = raw; // the answer to "وش نوع سيارتك؟", in the customer's words
  }
  if (car) session.car = car;

  if (n.intent === "hours") return { replies: R.hours(lang()) };

  /* A place */
  if (n.branches.length) {
    session.district = n.branches[0].district?.[lang()] ?? n.district?.[lang()] ?? null;
    const r = branchReply(session, { kind: "name", branches: n.branches }, { ...base, intent: n.intent === "find_branch" ? "find_branch" : n.intent });
    if (n.asks_unknown_fact && r.replies.length) r.replies[r.replies.length - 1] = R.unknownFact(lang())[0];
    return r;
  }
  if (n.district || n.districtText) {
    const said = n.district?.[lang()] ?? n.districtText;
    session.district = said;
    session.asked.district = true;
    session.stage = "await_location";
    return {
      replies: n.district ? R.noBranchInDistrict(lang(), said) : R.districtUnknown(lang(), said),
      request: { ...base, intent: "find_branch", district: said, domain: session.pendingDomain, service: session.pendingService },
    };
  }

  if (n.asks_unknown_fact) {
    return { replies: R.unknownFact(lang()), request: { ...base, intent: "unknown_fact", domain: session.pendingDomain, service: session.pendingService } };
  }

  /* Tyre size: never guessed; the branch checks it. Next question: the district, once. */
  if (n.size) {
    if (!session.pendingDomain) setDomain(session, "tires");
    const question = !session.branchShown && !session.asked.district ? ask(session, "district") : ask(session, null);
    return { replies: R.sizeReply(lang(), n.size, question), request: { ...base, intent: "tire_size", domain: session.pendingDomain } };
  }

  if (n.brand) {
    const question = !session.branchShown && !session.asked.district ? ask(session, "district") : ask(session, null);
    return { replies: R.brandReply(lang(), n.brand, question), request: { ...base, intent: "brand", domain: session.pendingDomain } };
  }

  const wasWaitingForPlace = session.stage === "await_location";
  if (n.intent === "find_branch") {
    const askWhere = !session.asked.district;
    if (askWhere) ask(session, "district");
    const svc = session.pendingService;
    const dom = session.pendingDomain;
    const list = branches.filter((b) => branchOffers(b, svc, svc ? null : dom) !== false);
    return { replies: R.branchesOverview(lang(), list, askWhere) };
  }

  if (n.service || n.domain || car) {
    const confirm = confirmOnce(session);
    const question = ask(session, nextQuestion(session));
    return {
      replies: R.serviceStep(lang(), { domainSlug: session.pendingDomain, serviceSlug: session.pendingService, confirm, question }),
      request: { ...base, intent: "service_info", domain: session.pendingDomain, service: session.pendingService },
    };
  }

  if (n.intent === "services_list") return { replies: R.menu(lang()) };
  if (n.intent === "greeting") return { replies: R.welcome(lang(), { salam: isSalam(raw) }) };
  if (n.intent === "thanks") return { replies: R.thanks(lang()) };
  if (n.intent === "out_of_scope") return { replies: R.outOfScope(lang()), request: { ...base, intent: "out_of_scope" } };

  /* A short unknown reply while we wait for a district is probably a district we can't place. */
  if (wasWaitingForPlace && raw.split(/\s+/).length <= 3) return { replies: R.districtUnknown(lang(), raw) };
  return { replies: R.notUnderstood(lang()) };
}

/* Main entry. Returns the list of messages to send back (may be empty). */
export async function handleIncoming({ phone, profileName = null, message }) {
  const now = Date.now();
  const input = readMessage(message);
  const session = (await store.getSession(phone)) ?? {};
  const isNew = !session.lastSeen || now - session.lastSeen > DAY;
  session.lang = (input.kind === "text" && detectLang(input.text)) || session.lang || "ar";
  if (isNew) {
    Object.assign(session, {
      stage: null,
      pendingService: null,
      pendingDomain: null,
      car: null,
      size: null,
      lastText: null,
      district: null,
      branchShown: false,
      asked: {},
      confirmed: [],
    });
  }
  session.asked ??= {};
  session.confirmed ??= [];

  await store.logMessage({
    phone,
    direction: "in",
    waMessageId: message.id,
    type: message.type,
    body: input.kind === "button" ? `[${input.id}] ${input.text}` : input.text || null,
    payload: message,
  });

  let replies = [];
  let request = null;

  if (session.handoffUntil && session.handoffUntil > now) {
    /* A person is handling this chat: stay quiet unless the customer asks for the menu. */
    if (input.kind === "text" && MENU_WORDS.has(normalizeAr(input.text))) {
      session.handoffUntil = null;
      replies = R.menu(session.lang);
    }
  } else {
    session.handoffUntil = null;
    ({ replies, request = null } = await decide(session, input, phone));
    /* "السلام عليكم، ابي كفرات": answer the salam, then the request. */
    if (input.kind === "text" && isSalam(input.text) && replies.length && !JSON.stringify(replies[0]).includes(R.t("welcomeSalam", session.lang).slice(0, 12))) {
      R.prefixFirst(replies, R.t("salamPrefix", session.lang));
    }
  }

  session.lastSeen = now;
  await store.saveSession(phone, session, profileName);
  if (request) await store.logRequest(request);
  for (const r of replies) {
    await store.logMessage({ phone, direction: "out", type: r.type, body: r.text?.body ?? r.interactive?.body?.text ?? null, payload: r });
  }
  return replies;
}

/* Staff replied from the WhatsApp Business app (coexistence "echo"): the bot steps aside. */
export async function staffReplied(phone) {
  const session = (await store.getSession(phone)) ?? {};
  session.handoffUntil = Date.now() + config.handoffHours * 60 * 60 * 1000;
  session.stage = null;
  await store.saveSession(phone, session);
}

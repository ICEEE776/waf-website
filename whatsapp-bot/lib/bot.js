/* The conversation logic. Takes one incoming WhatsApp message, returns the
   replies to send. Has no idea about HTTP or Meta, so the local test mode and
   the Vercel webhook run exactly the same code. */

import { config } from "./config.js";
import { branchesFor } from "./catalog.js";
import { nearestBranches } from "./geo.js";
import { understand } from "./nlu.js";
import * as R from "./replies.js";
import * as store from "./store.js";
import { detectLang, normalizeAr } from "./text.js";

const DAY = 24 * 60 * 60 * 1000;
const MENU_WORDS = new Set(["القائمه", "قائمه", "menu", "start", "بوت", "ابدا", "البدايه", "الرئيسيه"].map(normalizeAr));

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
      return { kind: "other", text: "" };
  }
}

function nearestReply(session, point, { phone, source, district = null, message = null, intent = "find_branch", domain = null }) {
  const serviceSlug = session.pendingService ?? null;
  const { list, confirmed } = branchesFor(serviceSlug);
  const [branch] = nearestBranches(point, list, 1);
  session.stage = null;
  if (!branch) {
    return { replies: R.noBranchForService(session.lang, serviceSlug), request: null };
  }
  const request = {
    phone,
    intent,
    domain: domain ?? session.pendingDomain ?? null,
    service: serviceSlug,
    district: district?.ar ?? null,
    lat: point.lat,
    lng: point.lng,
    branch: branch.slug,
    distanceKm: branch.distanceKm,
    source,
    message,
  };
  session.pendingService = null;
  session.pendingDomain = null;
  return {
    replies: R.branchCard(branch, session.lang, { serviceSlug, serviceConfirmed: confirmed, fromDistrict: district }),
    request,
  };
}

function startHandoff(session, phone, message) {
  session.handoffUntil = Date.now() + config.handoffHours * 60 * 60 * 1000;
  session.stage = null;
  return {
    replies: R.handoff(session.lang),
    request: { phone, intent: "human", service: session.pendingService ?? null, domain: session.pendingDomain ?? null, source: "bot", message },
  };
}

async function decide(session, input, phone) {
  const lang = () => session.lang;

  /* Buttons */
  if (input.kind === "button") {
    const id = input.id;
    if (id === "menu_services") return { replies: R.servicesList(lang()) };
    if (id === "menu_branch") {
      session.stage = "await_location";
      return { replies: R.askLocation(lang()) };
    }
    if (id === "menu_human") return startHandoff(session, phone, input.text);
    if (id === "menu_main") return { replies: R.menu(lang()) };
    if (id.startsWith("domain:")) {
      session.pendingDomain = id.slice(7);
      session.pendingService = null;
      session.stage = "await_location";
      return {
        replies: R.domainInfo(id.slice(7), lang()),
        request: { phone, intent: "service_info", domain: id.slice(7), source: "button" },
      };
    }
    return { replies: R.menu(lang()) };
  }

  /* Shared location 📍 */
  if (input.kind === "location" && Number.isFinite(input.lat) && Number.isFinite(input.lng)) {
    return nearestReply(session, { lat: input.lat, lng: input.lng }, { phone, source: "location" });
  }

  if (input.kind !== "text" || !input.text.trim()) return { replies: R.unsupportedType(lang()) };

  /* Free text */
  const n = await understand(input.text, {
    stage: session.stage ?? null,
    pendingService: session.pendingService ?? null,
  });
  session.lang = n.language ?? session.lang;
  if (n.service) session.pendingService = n.service;
  if (n.domain) session.pendingDomain = n.domain;
  const base = { phone, source: n.via, message: input.text, domain: n.domain };

  if (n.intent === "human") return startHandoff(session, phone, input.text);
  if (n.intent === "menu") return { replies: R.menu(lang()) };

  if (n.district) {
    const r = nearestReply(session, n.district, { ...base, district: n.district, intent: n.intent });
    if (n.asks_unknown_fact) r.replies.push(...R.unknownFact(lang()));
    return r;
  }

  if (n.asks_unknown_fact) {
    return { replies: R.unknownFact(lang()), request: { ...base, intent: "unknown_fact", service: n.service } };
  }

  const wasWaitingForPlace = session.stage === "await_location";
  if (n.intent === "find_branch" || wasWaitingForPlace) {
    session.stage = "await_location";
    /* A short unknown reply while we wait for a district is probably a district we can't place. */
    const shortGuess = wasWaitingForPlace && n.intent === "other" && input.text.trim().split(/\s+/).length <= 3;
    const triedPlace = n.districtText || (shortGuess ? input.text.trim() : null);
    if (triedPlace) return { replies: R.districtUnknown(lang(), triedPlace) };
    if (n.intent === "find_branch") return { replies: R.askLocation(lang()) };
  }

  if (n.intent === "service_info" && (n.service || n.domain)) {
    session.stage = "await_location";
    return {
      replies: n.service ? R.serviceInfo(n.service, lang()) : R.domainInfo(n.domain, lang()),
      request: { ...base, intent: "service_info", service: n.service },
    };
  }
  if (n.intent === "services_list") return { replies: R.servicesList(lang()) };
  if (n.intent === "greeting") return { replies: R.welcome(lang()) };
  if (n.intent === "thanks") return { replies: R.thanks(lang()) };
  return { replies: R.notUnderstood(lang()) };
}

/* Main entry. Returns the list of messages to send back (may be empty). */
export async function handleIncoming({ phone, profileName = null, message }) {
  const now = Date.now();
  const input = readMessage(message);
  const session = (await store.getSession(phone)) ?? {};
  const isNew = !session.lastSeen || now - session.lastSeen > DAY;
  session.lang = (input.kind === "text" && detectLang(input.text)) || session.lang || "ar";
  if (isNew) Object.assign(session, { stage: null, pendingService: null, pendingDomain: null });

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
    const isGreetingOnly = input.kind === "text" && /^(السلام|سلام|مرحبا|هلا|اهلا|hi|hello|hey)(\s|$)/.test(normalizeAr(input.text)) && input.text.length < 40;
    if (isNew && (isGreetingOnly || input.kind === "other")) {
      replies = R.welcome(session.lang);
    } else {
      ({ replies, request = null } = await decide(session, input, phone));
      const greeting = session.lang === "en" ? "Welcome to WAF" : "أهلًا بك في WAF";
      if (isNew && replies.length && !JSON.stringify(replies[0]).includes(greeting)) {
        replies.unshift(R.text(`${greeting} 👋`));
      }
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

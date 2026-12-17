/* The bot's knowledge = the website's data files (src/data). Nothing is typed twice:
   when the site's services or branches change, the bot answers with the new data. */

import site from "../../src/data/site.json" with { type: "json" };
import servicePages from "../../src/data/service-pages.json" with { type: "json" };
import branchesFile from "../../src/data/branches.json" with { type: "json" };
import groupsFile from "../../src/data/service-groups.json" with { type: "json" };
import { normalizeAr } from "./text.js";

export { site };

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const stripDot = (text) => ({ ar: text.ar.replace(/[.。]\s*$/, ""), en: text.en.replace(/\.\s*$/, "") });

/* One area per service page (same nine pages as the website, same order).
   Its services are the page's offer-list lines that carry an id; a page with
   none (puncture repair) is one service named after the page. Summaries are
   the page descriptions, so the bot says only what the site publishes. */
export const domains = [...servicePages.pages].sort(byOrder).map((page) => {
  const items = page.sections
    .flatMap((section) => section.blocks)
    .flatMap((block) => block.items ?? [])
    .filter((it) => it.id);
  const subServices = items.length
    ? items.map((it) => ({ slug: it.id, name: stripDot(it), description: page.description }))
    : [{ slug: page.slug, name: page.name, description: page.description }];
  return { slug: page.slug, order: page.order, name: page.name, summary: page.description, subServices };
});

export const services = domains.flatMap((d) => d.subServices.map((s) => ({ ...s, domain: d.slug })));

export const branches = branchesFile.branches;

export const getDomain = (slug) => domains.find((d) => d.slug === slug) ?? null;
export const getService = (slug) => services.find((s) => s.slug === slug) ?? null;
export const getBranch = (slug) => branches.find((b) => b.slug === slug) ?? null;

/* Branches that offer a service. Same rule as the site: each branch lists service
   groups (branches.json serviceGroups) and each group links to service pages
   (service-groups.json). A service belongs to its page, so the branches are those
   whose groups link to that page. Pages not offered per branch (roadside assistance,
   wheels) belong to no group: every branch stays in and the reply says to confirm. */
export const serviceGroups = groupsFile.groups;

export const groupsForPage = (pageSlug) => serviceGroups.filter((g) => g.pages.includes(pageSlug)).map((g) => g.id);

export function branchesFor(serviceSlug) {
  const s = serviceSlug ? getService(serviceSlug) : null;
  const groups = s ? groupsForPage(s.domain) : [];
  if (!groups.length) return { list: branches, confirmed: false };
  const listed = branches.filter((b) => (b.serviceGroups ?? []).some((id) => groups.includes(id)));
  return { list: listed, confirmed: true };
}

/* Open all day, every day (branches.json hours: "00:00"–"24:00" on all seven days). */
export const isOpen24h = (b) =>
  b.hours?.days?.length === 7 && b.hours.opens === "00:00" && b.hours.closes === "24:00";

export const branchName = (b, lang) => b.name?.[lang] ?? b.name?.ar ?? b.slug;

export function mapsUrl(b) {
  if (b.mapsUrl) return b.mapsUrl;
  return `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`;
}

/* Words customers use for each area, for the no-AI fallback only.
   Claude does the real understanding; this keeps the local test mode useful. */
const DOMAIN_WORDS = {
  tires: ["كفر", "كفرات", "تاير", "تواير", "اطار", "اطارات", "tire", "tires", "tyre", "tyres"],
  "tire-repair": ["بنشر", "puncture"],
  "wheel-balancing": ["ترصيص", "balancing"],
  "wheel-alignment": ["ميزان", "alignment"],
  wheels: ["جنط", "جنوط", "wheel", "wheels", "rim", "rims"],
  oils: ["زيت", "زيوت", "فلتر", "فلاتر", "oil", "filter", "coolant"],
  batteries: ["بطاريه", "بطاريات", "بطريه", "battery", "batteries"],
  "car-accessories": ["شاشه", "كاميرا", "حساس", "حساسات", "سماعات", "اكسسوار", "اكسسوارات", "زينه", "تظليل", "عازل", "عوازل", "تنت", "حمايه", "نانو", "سيراميك", "فرش", "تغليف", "screen", "camera", "sensor", "accessories", "tint", "tinting", "ppf", "ceramic", "wrap"],
  "roadside-assistance": ["طريق", "متنقل", "علقت", "خربت", "roadside"],
};

const SERVICE_WORDS = {
  "battery-replacement": ["اغير بطاريه", "تغيير بطاريه", "تبديل بطاريه", "replace battery", "battery replacement", "change battery"],
  "battery-testing": ["فحص بطاريه", "battery test", "battery check"],
  "jump-start": ["اشتراك", "شحن بطاريه", "jump start"],
  "engine-oil": ["غيار زيت", "تغيير زيت", "تغيير الزيت", "oil change"],
  "electronic-wheel-alignment": ["ميزان", "alignment"],
  "wheel-balancing": ["ترصيص", "balancing"],
  "tire-repair": ["بنشر", "puncture"],
  "window-tinting": ["تظليل", "tint"],
};

export function guessService(text) {
  const t = ` ${normalizeAr(text)} `;
  for (const [slug, words] of Object.entries(SERVICE_WORDS)) {
    if (words.some((w) => t.includes(` ${normalizeAr(w)}`)) && getService(slug)) {
      return { domain: getService(slug).domain, service: slug };
    }
  }
  for (const s of services) {
    if (t.includes(normalizeAr(s.name.ar)) || t.includes(normalizeAr(s.name.en))) return { domain: s.domain, service: s.slug };
  }
  for (const [domain, words] of Object.entries(DOMAIN_WORDS)) {
    if (words.some((w) => t.includes(` ${normalizeAr(w)}`) || t.includes(` ال${normalizeAr(w)}`)) && getDomain(domain)) {
      return { domain, service: null };
    }
  }
  return null;
}

/* The bot's knowledge = the website's data files (src/data). Nothing is typed twice:
   when the site's services or branches change, the bot answers with the new data. */

import site from "../../src/data/site.json" with { type: "json" };
import servicePages from "../../src/data/service-pages.json" with { type: "json" };
import branchesFile from "../../src/data/branches.json" with { type: "json" };
import groupsFile from "../../src/data/service-groups.json" with { type: "json" };
import brandsFile from "../../src/data/brands.json" with { type: "json" };
import { normalizeAr, placeKey } from "./text.js";

export { site };

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const stripDot = (text) => ({ ar: text.ar.replace(/[.。]\s*$/, ""), en: text.en.replace(/\.\s*$/, "") });

/* One area per service page (same nine pages as the website, same order).
   Its services are the page's offer-list lines that carry an id; a page with
   none is one service named after the page. Summaries are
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

// The bot only offers branches it can send a map link for; the rest wait for their link.
export const branches = branchesFile.branches.filter((b) => b.mapsUrl || typeof b.lat === "number");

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

/* Every branch open all day, every day: the welcome then says "24 hours". */
export const allOpen24h = () => branches.length > 0 && branches.every(isOpen24h);

/* The branch's service groups as labels ("إطارات، بطاريات"), from service-groups.json. */
export const branchServiceLabels = (b, lang) =>
  serviceGroups.filter((g) => (b.serviceGroups ?? []).includes(g.id)).map((g) => g.label[lang]);

/* Does this branch offer the service? null when the service is not per branch (roadside, wheels). */
export function branchOffers(b, serviceSlug, domainSlug = null) {
  const page = serviceSlug ? getService(serviceSlug)?.domain : domainSlug;
  if (!page) return null;
  const groups = groupsForPage(page);
  if (!groups.length) return null;
  return (b.serviceGroups ?? []).some((id) => groups.includes(id));
}

/* Branches whose district has this name (branches.json district, matched by name only:
   no district coordinates are used to place the customer). */
export function branchesInDistrict(name) {
  if (!name) return [];
  const key = placeKey(name);
  if (key.length < 2) return [];
  return branches.filter((b) => placeKey(b.district?.ar ?? "") === key || placeKey(b.district?.en ?? "") === key);
}

/* A branch district named inside a free sentence ("ابي بطارية وانا في الدار البيضاء"). */
export function branchDistrictInText(text) {
  const words = String(text).split(/\s+/).filter(Boolean);
  for (let size = 3; size >= 1; size--) {
    for (let i = 0; i + size <= words.length; i++) {
      const found = branchesInDistrict(words.slice(i, i + size).join(" "));
      if (found.length) return found;
    }
  }
  return [];
}

/* What the welcome lists: the branch service groups, then roadside assistance (not per branch). */
export function servicesLine(lang) {
  const names = serviceGroups.map((g) => g.label[lang]);
  const roadside = getDomain("roadside-assistance");
  if (roadside) names.push(roadside.name[lang]);
  return names;
}

/* Confirmed brands only (brands.json), for "عندكم ميشلان؟". */
export const brands = (brandsFile.brands ?? []).filter((b) => b.confirmed);

export function brandInText(text) {
  const t = ` ${normalizeAr(text)} `;
  return brands.find((b) => [b.name, b.nameAr, ...(b.aliases ?? [])].filter(Boolean).some((n) => t.includes(` ${normalizeAr(n)} `))) ?? null;
}

export function mapsUrl(b) {
  if (b.mapsUrl) return b.mapsUrl;
  return `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`;
}

/* Words customers use for each area, for the no-AI fallback only.
   The AI does the real understanding; this keeps the local test mode useful. */
const DOMAIN_WORDS = {
  tires: ["كفر", "كفرات", "كفراتي", "كفرين", "تاير", "تايرات", "تواير", "اطار", "اطارات", "tire", "tires", "tyre", "tyres"],
  "tire-repair": ["بنشر", "puncture"],
  "wheel-balancing": ["ترصيص", "رصاص", "وزن الكفرات", "balancing"],
  "wheel-alignment": ["ميزان", "ميزانيه", "alignment"],
  wheels: ["جنط", "جنوط", "رنق", "رنقات", "wheel", "wheels", "rim", "rims"],
  oils: ["زيت", "زيوت", "دهن", "غيار دهن", "فلتر", "فلاتر", "oil", "filter", "coolant"],
  batteries: ["بطاريه", "بطاريات", "بطريه", "بطاري", "battery", "batteries"],
  "car-accessories": ["عازل حراري", "افلام", "ستيكر", "شاشه", "كاميرا", "حساس", "حساسات", "سماعات", "اكسسوار", "اكسسوارات", "زينه", "تظليل", "عازل", "عوازل", "تنت", "حمايه", "نانو", "سيراميك", "فرش", "تغليف", "screen", "camera", "sensor", "accessories", "tint", "tinting", "ppf", "ceramic", "wrap"],
  "roadside-assistance": ["طريق", "متنقل", "علقت", "خربت", "roadside"],
};

const SERVICE_WORDS = {
  "battery-replacement": ["اغير بطاريه", "تغيير بطاريه", "تبديل بطاريه", "replace battery", "battery replacement", "change battery"],
  "battery-testing": ["فحص بطاريه", "battery test", "battery check"],
  "jump-start": ["اشتراك", "شحن بطاريه", "jump start"],
  "engine-oil": ["غيار زيت", "تغيير زيت", "تغيير الزيت", "oil change"],
  "electronic-wheel-alignment": ["ميزان", "alignment"],
  "wheel-balancing": ["ترصيص", "balancing"],
  "plug-patch-repair": ["بنشر", "puncture"],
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

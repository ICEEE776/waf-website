/* The bot's knowledge = the website's data files (src/data). Nothing is typed twice:
   when the site's services or branches change, the bot answers with the new data. */

import site from "../../src/data/site.json" with { type: "json" };
import catalog from "../../src/data/services-catalog.json" with { type: "json" };
import branchesFile from "../../src/data/branches.json" with { type: "json" };
import { normalizeAr } from "./text.js";

export { site };

const isVisible = (item) => item.status !== "hidden";
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

/* Same rule as the site (src/data/services-catalog.js): hidden entries never show. */
export const domains = catalog.domains
  .filter(isVisible)
  .sort(byOrder)
  .map((d) => ({ ...d, subServices: d.subServices.filter(isVisible).sort(byOrder) }));

export const services = domains.flatMap((d) => d.subServices.map((s) => ({ ...s, domain: d.slug })));

export const branches = branchesFile.branches;

export const getDomain = (slug) => domains.find((d) => d.slug === slug) ?? null;
export const getService = (slug) => services.find((s) => s.slug === slug) ?? null;
export const getBranch = (slug) => branches.find((b) => b.slug === slug) ?? null;

/* Branches that offer a service. Same availability rule as the site: only a
   "verified" service with a branch list narrows the choice; otherwise we do not
   know, so every branch stays in and the reply says to confirm by phone. */
export function branchesFor(serviceSlug) {
  const s = serviceSlug ? getService(serviceSlug) : null;
  if (s?.status === "verified" && s.branches?.length) {
    return { list: branches.filter((b) => s.branches.includes(b.slug)), confirmed: true };
  }
  return { list: branches, confirmed: false };
}

export const branchName = (b, lang) => b.shortName?.[lang] ?? b.shortName?.ar ?? b.slug;

export function mapsUrl(b) {
  if (b.googleMapsUrl) return b.googleMapsUrl;
  return `https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`;
}

/* Words customers use for each area, for the no-AI fallback only.
   Claude does the real understanding; this keeps the local test mode useful. */
const DOMAIN_WORDS = {
  tires: ["كفر", "كفرات", "تاير", "تواير", "اطار", "اطارات", "بنشر", "ترصيص", "ميزان", "جنط", "جنوط", "tire", "tires", "tyre", "wheel", "alignment", "puncture"],
  oils: ["زيت", "زيوت", "فلتر", "فلاتر", "oil", "filter", "coolant"],
  batteries: ["بطاريه", "بطاريات", "بطريه", "battery", "batteries"],
  accessories: ["شاشه", "كاميرا", "حساس", "حساسات", "سماعات", "اكسسوار", "اكسسوارات", "زينه", "screen", "camera", "sensor", "accessories"],
  "window-tinting": ["تظليل", "عازل", "عوازل", "تنت", "tint", "tinting"],
  "paint-protection": ["حمايه", "نانو", "سيراميك", "ppf", "ceramic"],
  roadside: ["سطحه", "سحب", "ونش", "طريق", "متنقل", "علقت", "خربت", "towing", "tow", "roadside"],
};

const SERVICE_WORDS = {
  "battery-replacement": ["اغير بطاريه", "تغيير بطاريه", "تبديل بطاريه", "replace battery", "battery replacement", "change battery"],
  "battery-testing": ["فحص بطاريه", "battery test", "battery check"],
  "jump-start": ["اشتراك", "شحن بطاريه", "jump start"],
  "engine-oil": ["غيار زيت", "تغيير زيت", "تغيير الزيت", "oil change"],
  "electronic-wheel-alignment": ["ميزان", "alignment"],
  "wheel-balancing": ["ترصيص", "balancing"],
  "tire-repair": ["بنشر", "puncture"],
  towing: ["سطحه", "ونش", "سحب", "towing", "tow truck"],
  "window-tinting": ["تظليل", "tint"],
  "ceramic-coating": ["نانو", "سيراميك", "ceramic coating"],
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

/* WAF — Service pages (single source of truth: service-pages.json).
   The services hub and the nine service pages read only through these helpers.
   Build-time checks below stop the build on a broken reference or a banned term. */

import file from "./service-pages.json";
import brandsFile from "./brands.json";

const pages = [...file.pages].sort((a, b) => a.order - b.order);
const slugs = new Set(pages.map((p) => p.slug));

/* Services WAF does not offer (towing, fuel delivery, opening locked cars).
   They must never appear on the site. Fuel filters are a normal oil-service topic,
   so only fuel *delivery* wording is banned. */
const BANNED = [
  /سحب\s*(ال)?(مركب|سيار)/, /تسحبون/, /ونش/, /سطح[هة]\b/,
  /(توصيل|إيصال|نوصل|نفاد|نفد)\s*(ال)?(وقود|بنزين|ديزل)/, /فتح\s*(ال)?(مركب|سيار|أبواب)/,
  /\btow(ing|ed|s)?\b/i, /\bfuel\s+(delivery|deliveries|drop)\b/i, /\bout\s+of\s+(fuel|gas|petrol)\b/i, /\block[\s-]?out\b/i,
];

/* Text written for the owner, or a gap, is never published (owner, 2026-12-17):
   no [ ], no [يُستكمل] / [To be completed], no "according to the owner" notes. */
const UNPUBLISHABLE = [/[\[\]]/, /يُ?ستكمل/, /to be completed/i, /صاحب الشركة/, /بحسب إفادة/, /مؤكد من الإدارة/];

const fail = (msg) => {
  throw new Error(`service-pages.json: ${msg}`);
};

/* Walk every { ar, en } text in a page (sources are links and are skipped). */
function* texts(node, path) {
  if (node && typeof node === "object" && "ar" in node && "en" in node && typeof node.ar === "string") {
    yield [node, path];
    return;
  }
  if (Array.isArray(node)) for (const [i, n] of node.entries()) yield* texts(n, `${path}[${i}]`);
  else if (node && typeof node === "object")
    for (const [k, v] of Object.entries(node)) if (k !== "sources") yield* texts(v, `${path}.${k}`);
}

if (pages.length !== 9) fail(`expected 9 pages, found ${pages.length}`);
if (slugs.size !== pages.length) fail("duplicate slug");

const itemIds = new Set();
for (const page of pages) {
  /* Offer-list ids name services for the WhatsApp bot: unique, kebab-case. */
  for (const section of page.sections) {
    for (const block of section.blocks) {
      for (const it of block.items ?? []) {
        if (!it.id) continue;
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(it.id)) fail(`"${page.slug}" has a bad item id "${it.id}"`);
        if (itemIds.has(it.id) || slugs.has(it.id) && it.id !== page.slug) fail(`item id "${it.id}" is used twice`);
        itemIds.add(it.id);
      }
    }
  }
  for (const key of ["name", "title", "h1", "description", "intro"]) {
    if (!page[key]?.ar || !page[key]?.en) fail(`"${page.slug}" is missing ${key}.ar or ${key}.en`);
  }
  for (const rel of page.related ?? []) {
    if (!slugs.has(rel)) fail(`"${page.slug}" relates to unknown page "${rel}"`);
  }
  for (const section of page.sections) {
    for (const block of section.blocks) {
      const refs = [block.page, ...(block.items ?? []).map((i) => i.page)].filter(Boolean);
      for (const ref of refs) if (!slugs.has(ref)) fail(`"${page.slug}" links to unknown page "${ref}"`);
    }
  }
  for (const [text, path] of texts(page, page.slug)) {
    if (Boolean(text.ar) !== Boolean(text.en)) fail(`${path} has only one language`);
    for (const re of BANNED) {
      if (re.test(text.ar) || re.test(text.en)) fail(`${path} mentions a service WAF does not offer (${re})`);
    }
    for (const re of UNPUBLISHABLE) {
      if (re.test(text.ar) || re.test(text.en)) fail(`${path} has text that is not for publication (${re})`);
    }
  }
}

export const getServicePages = () => pages;

export const getServicePage = (slug) => pages.find((p) => p.slug === slug);

/* Brands are shown only once brands.json marks them confirmed. */
export const getConfirmedBrands = (type) =>
  brandsFile.brands.filter((b) => b.type === type && b.confirmed === true);

/* Split text so "[يُستكمل…]" / "[To be completed…]" markers can be styled. */
export const splitTbc = (text) =>
  text.split(/(\[(?:يُستكمل|To be completed)[^\]]*\])/).filter(Boolean).map((part) => ({
    text: part,
    tbc: /^\[(?:يُستكمل|To be completed)/.test(part),
  }));

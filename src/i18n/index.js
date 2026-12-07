/* WAF — Languages (ar / en).
   One set of components and data; the language picks the text and direction. */

import ar from "./ar.json";
import en from "./en.json";

export const languages = { ar: "العربية", en: "English" };
export const defaultLang = "ar";
export const langs = Object.keys(languages);

const dictionaries = { ar, en };

export const t = (lang) => dictionaries[lang] ?? dictionaries[defaultLang];

export const dirOf = (lang) => (lang === "ar" ? "rtl" : "ltr");

/* Pick the right language from a { ar, en } field in the data files. */
export const pick = (field, lang) => field?.[lang] ?? field?.[defaultLang];

/* "/branches/" -> "/en/branches/" */
export const localizePath = (path, lang) =>
  `/${lang}${path.startsWith("/") ? path : `/${path}`}`;

/* Same page in another language: "/ar/branches/" -> "/en/branches/" */
export const switchLangPath = (pathname, lang) =>
  pathname.replace(/^\/(ar|en)(?=\/|$)/, `/${lang}`) || `/${lang}/`;

export const getLangStaticPaths = () => langs.map((lang) => ({ params: { lang } }));

/* "Available at 3 branches" with correct Arabic plural forms. */
export const branchCount = (n, lang) => {
  if (lang === "ar") {
    if (n === 1) return "متوفرة في فرع واحد";
    if (n === 2) return "متوفرة في فرعين";
    if (n <= 10) return `متوفرة في ${n} فروع`;
    return `متوفرة في ${n} فرعاً`;
  }
  return `Available at ${n} ${n === 1 ? "branch" : "branches"}`;
};

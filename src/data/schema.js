/* WAF — schema.org JSON-LD (what search engines read about the company and branches).
   Only facts already shown on the pages: no ratings, prices, CR or VAT number. */
import { site, getBranches, getGroupsForBranch, isOpen24h } from "./index.js";
import { email } from "./contact.js";
import { pick, localizePath } from "../i18n/index.js";

const abs = (path) => new URL(path, site.url).href;
const ORG_ID = abs("/#organization");

export const organization = (lang) => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": ORG_ID,
  name: pick(site.name, lang),
  legalName: site.legalName,
  alternateName: pick(site.name, lang === "ar" ? "en" : "ar"),
  url: abs(localizePath("/", lang)),
  logo: abs(site.logo),
  email,
  telephone: site.contact.customerService.intl,
  sameAs: Object.values(site.social ?? {}).filter((v) => /^https:\/\//.test(v)),
});

/* Google site name (shown above results instead of "waf.sa"). Site names are per domain,
   so both home pages carry the same WebSite block with the Arabic name first. */
export const website = () => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": abs("/#website"),
  name: site.name.ar,
  alternateName: ["واف", site.name.en, "waf.sa"],
  url: abs("/"),
  inLanguage: ["ar", "en"],
  publisher: { "@id": ORG_ID },
});

export const breadcrumbs = (crumbs, currentPath) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: crumbs.map((c, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: c.label,
    item: abs(c.href ?? currentPath),
  })),
});

export const branchList = (lang) => ({
  "@context": "https://schema.org",
  "@graph": getBranches().map((b) => ({
    "@type": getGroupsForBranch(b).some((g) => g.id === "tires") ? "TireShop" : "AutoRepair",
    "@id": abs(`${localizePath("/branches/", lang)}#${b.slug}`),
    name: `${pick(site.name, lang)} – ${pick(b.name, lang)}`,
    url: abs(`${localizePath("/branches/", lang)}#${b.slug}`),
    parentOrganization: { "@id": ORG_ID },
    telephone: site.contact.customerService.intl,
    image: abs("/images/og-image.png"),
    address: {
      "@type": "PostalAddress",
      streetAddress: pick(b.address, lang),
      addressLocality: lang === "ar" ? "الرياض" : "Riyadh",
      addressCountry: "SA",
    },
    ...(b.lat !== null && { geo: { "@type": "GeoCoordinates", latitude: b.lat, longitude: b.lng } }),
    ...(b.mapsUrl && { hasMap: b.mapsUrl }),
    ...(isOpen24h(b) && {
      openingHoursSpecification: {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
        opens: "00:00",
        closes: "23:59",
      },
    }),
  })),
});

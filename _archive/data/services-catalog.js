/* WAF — Services catalog (seven areas from services-catalog.md).
   Pages read the catalog only through these helpers, so an entry marked
   status "hidden" never reaches a page, a path or a link. */

import catalog from "./services-catalog.json";
import branchesFile from "./branches.json";

const branches = branchesFile.branches;

const isVisible = (item) => item.status !== "hidden";

const visibleDomain = (domain) => ({
  ...domain,
  subServices: domain.subServices.filter(isVisible),
});

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);

export const getDomains = () =>
  catalog.domains
    .filter(isVisible)
    .map((d) => ({ ...visibleDomain(d), subServices: visibleDomain(d).subServices.sort(byOrder) }))
    .sort(byOrder);

export const getDomain = (slug) => getDomains().find((d) => d.slug === slug);

/* Availability rule: a branch list is shown only when the entry is
   "verified" AND has branches. Anything else shows nothing at all. */
export const getAvailability = (item) => {
  if (item?.status !== "verified" || !item.branches?.length) return [];
  return item.branches.map((id) => branches.find((b) => b.slug === id)?.shortName ?? { ar: id, en: id });
};

/* Legal notes for a page: its own notes plus, on an area page, those of
   the services listed on it. Duplicates are dropped. */
export const collectLegalNotes = (...items) => {
  const seen = new Set();
  const notes = [];
  for (const item of items) {
    for (const note of item?.legalNotes ?? []) {
      if (seen.has(note.ar)) continue;
      seen.add(note.ar);
      notes.push(note);
    }
  }
  return notes;
};

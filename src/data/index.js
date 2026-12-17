/* WAF — Data access (single source of truth).
   All pages get service pages and branches from here. */

import site from "./site.json";
import categories from "./categories.json";
import branchesFile from "./branches.json";
import { getServicePages, getServicePage } from "./service-pages.js";

const branches = branchesFile.branches;

/* Build-time integrity check: fail fast on a broken reference. */
for (const category of categories) {
  if (!getServicePage(category.page)) {
    throw new Error(`categories.json: "${category.id}" points to unknown service page "${category.page}"`);
  }
}

/* branches.json: every field present, numbered 1..n in order, unique slugs,
   coordinates either both numbers inside Riyadh or both null (not read yet, never guessed). */
const inRiyadh = (lat, lng) => lat > 24.35 && lat < 25.05 && lng > 46.35 && lng < 47.1;
const seenSlugs = new Set();
branches.forEach((branch, i) => {
  const where = `branches.json: "${branch.slug ?? i}"`;
  for (const key of ["id", "slug", "number", "mapsUrl"]) {
    if (branch[key] === undefined || branch[key] === null || branch[key] === "") throw new Error(`${where} is missing ${key}`);
  }
  for (const key of ["district", "name", "address"]) {
    if (!branch[key]?.ar || !branch[key]?.en) throw new Error(`${where} needs ${key}.ar and ${key}.en`);
  }
  if (branch.number !== i + 1) throw new Error(`${where} has number ${branch.number}, expected ${i + 1}`);
  if (seenSlugs.has(branch.slug)) throw new Error(`${where} is listed twice`);
  seenSlugs.add(branch.slug);
  if (!/^https:\/\//.test(branch.mapsUrl)) throw new Error(`${where} mapsUrl must be an https link`);
  const hasLat = typeof branch.lat === "number";
  const hasLng = typeof branch.lng === "number";
  if (hasLat !== hasLng || (!hasLat && (branch.lat !== null || branch.lng !== null))) {
    throw new Error(`${where} needs lat and lng as two numbers, or both null`);
  }
  if (hasLat && !inRiyadh(branch.lat, branch.lng)) throw new Error(`${where} coordinates are outside Riyadh`);
  if (branch.isMain !== undefined && typeof branch.isMain !== "boolean") throw new Error(`${where} isMain must be true or false`);
  for (const slug of branch.services ?? []) {
    if (!getServicePage(slug)) throw new Error(`${where} lists unknown service page "${slug}"`);
  }
});

if (branches.filter((b) => b.isMain === true).length > 1) throw new Error("branches.json: only one branch can have isMain: true");

export { site };

/* Home page service cards (categories.json), each linked to one service page. */
export const getCategories = () =>
  [...categories].sort((a, b) => a.order - b.order);

export { getServicePages, getServicePage };

export const getBranches = () => branches;

/* Per-branch services are not known yet: branches.json has no services[] for now.
   When it does (service page slugs), these start returning them. */
export const getServicesForBranch = (branch) => (branch.services ?? []).map((slug) => getServicePage(slug));

export const getBranchesForService = (slug) => branches.filter((b) => (b.services ?? []).includes(slug));

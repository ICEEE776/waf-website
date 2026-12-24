/* WAF — Data access (single source of truth).
   All pages get service pages and branches from here. */

import site from "./site.json";
import categories from "./categories.json";
import branchesFile from "./branches.json";
import groupsFile from "./service-groups.json";
import { getServicePages, getServicePage } from "./service-pages.js";

const branches = branchesFile.branches;
const groups = groupsFile.groups;
const groupById = new Map(groups.map((g) => [g.id, g]));

/* service-groups.json: unique ids, ar/en labels, every page exists, and pages that are
   not offered per branch (roadside assistance, wheels) are never linked to a group. */
for (const group of groups) {
  const where = `service-groups.json: "${group.id}"`;
  if (!/^[a-z][a-z-]*$/.test(group.id || "")) throw new Error(`${where} needs a kebab-case id`);
  if (groups.filter((g) => g.id === group.id).length > 1) throw new Error(`${where} is listed twice`);
  if (!group.label?.ar || !group.label?.en) throw new Error(`${where} needs label.ar and label.en`);
  if (!Array.isArray(group.pages) || !group.pages.length) throw new Error(`${where} links to no service page`);
  for (const slug of group.pages) {
    if (!getServicePage(slug)) throw new Error(`${where} links to unknown service page "${slug}"`);
    if (groupsFile.notPerBranch.includes(slug)) throw new Error(`${where} links to "${slug}", which is not offered per branch`);
  }
}
for (const slug of groupsFile.notPerBranch) {
  if (!getServicePage(slug)) throw new Error(`service-groups.json: notPerBranch lists unknown page "${slug}"`);
}
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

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
  for (const key of ["id", "slug", "number"]) {
    if (branch[key] === undefined || branch[key] === null || branch[key] === "") throw new Error(`${where} is missing ${key}`);
  }
  for (const key of ["district", "name", "address"]) {
    if (!branch[key]?.ar || !branch[key]?.en) throw new Error(`${where} needs ${key}.ar and ${key}.en`);
  }
  if (!Number.isInteger(branch.number) || branch.number <= (branches[i - 1]?.number ?? 0)) throw new Error(`${where} numbers must be ascending`);
  if (seenSlugs.has(branch.slug)) throw new Error(`${where} is listed twice`);
  seenSlugs.add(branch.slug);
  if (branch.mapsUrl !== null && !/^https:\/\//.test(branch.mapsUrl)) throw new Error(`${where} mapsUrl must be an https link`);
  const hasLat = typeof branch.lat === "number";
  const hasLng = typeof branch.lng === "number";
  if (hasLat !== hasLng || (!hasLat && (branch.lat !== null || branch.lng !== null))) {
    throw new Error(`${where} needs lat and lng as two numbers, or both null`);
  }
  if (hasLat && !inRiyadh(branch.lat, branch.lng)) throw new Error(`${where} coordinates are outside Riyadh`);
  if (!Array.isArray(branch.serviceGroups)) throw new Error(`${where} needs serviceGroups`);
  for (const id of branch.serviceGroups) {
    if (!groupById.has(id)) throw new Error(`${where} lists unknown service group "${id}" (add it to service-groups.json)`);
  }
  if (new Set(branch.serviceGroups).size !== branch.serviceGroups.length) throw new Error(`${where} lists a service group twice`);
  if ("extraServices" in branch || "services" in branch) throw new Error(`${where}: services come from serviceGroups only`);
  const h = branch.hours;
  if (!h || !Array.isArray(h.days) || !h.days.length || h.days.some((d) => !DAYS.includes(d)) || !TIME.test(h.opens) || !TIME.test(h.closes)) {
    throw new Error(`${where} needs hours {days: Mo..Su, opens: "HH:MM", closes: "HH:MM"}`);
  }
  if (branch.landmark !== undefined && (!branch.landmark?.ar || !branch.landmark?.en)) throw new Error(`${where} landmark needs ar and en`);
  if (branch.image != null && !/^\/[\w./-]+\.(webp|jpe?g|png|avif)$/.test(branch.image)) throw new Error(`${where} image must be a path under public/, or null`);
  if (branch.isMain !== undefined && typeof branch.isMain !== "boolean") throw new Error(`${where} isMain must be true or false`);
});

if (branches.filter((b) => b.isMain === true).length > 1) throw new Error("branches.json: only one branch can have isMain: true");

export { site };

/* Home page service cards (categories.json), each linked to one service page. */
export const getCategories = () =>
  [...categories].sort((a, b) => a.order - b.order);

export { getServicePages, getServicePage };

export const getBranches = () => branches;

/* Service groups (service-groups.json) link branches to service pages. */
export const getServiceGroups = () => groups;
export const getGroupsForBranch = (branch) => branch.serviceGroups.map((id) => groupById.get(id));

/* Branches whose groups include this service page. Empty for pages not offered per branch. */
export const getBranchesForService = (slug) =>
  branches.filter((b) => b.serviceGroups.some((id) => groupById.get(id).pages.includes(slug)));

/* Whole-day opening every day ("00:00"–"24:00" on all seven days). */
export const isOpen24h = (branch) =>
  branch.hours.days.length === 7 && branch.hours.opens === "00:00" && branch.hours.closes === "24:00";

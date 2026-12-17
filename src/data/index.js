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

for (const branch of branches) {
  for (const slug of branch.services) {
    if (!getServicePage(slug)) {
      throw new Error(`branches.json: "${branch.slug}" lists unknown service page "${slug}"`);
    }
  }
}

export { site };

/* Home page service cards (categories.json), each linked to one service page. */
export const getCategories = () =>
  [...categories].sort((a, b) => a.order - b.order);

export { getServicePages, getServicePage };

export const getBranches = () => branches;

/* branches.json → services[] holds service page slugs. */
export const getServicesForBranch = (branch) => branch.services.map((slug) => getServicePage(slug));

export const getBranchesForService = (slug) => branches.filter((b) => b.services.includes(slug));

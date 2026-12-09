/* WAF — Data access (single source of truth).
   All pages get services and branches from here. */

import site from "./site.json";
import categories from "./categories.json";
import services from "./services.json";
import branchesFile from "./branches.json";

const branches = branchesFile.branches;

/* Build-time integrity check: fail fast on a broken reference. */
const categoryIds = new Set(categories.map((c) => c.id));
const serviceIds = new Set(services.map((s) => s.id));

for (const service of services) {
  if (!categoryIds.has(service.category)) {
    throw new Error(`services.json: "${service.id}" uses unknown category "${service.category}"`);
  }
}

for (const branch of branches) {
  for (const id of branch.services) {
    if (!serviceIds.has(id)) {
      throw new Error(`branches.json: "${branch.slug}" lists unknown service "${id}"`);
    }
  }
}

export { site };

export const getCategories = () =>
  [...categories].sort((a, b) => a.order - b.order);

export const getServices = () => services;

export const getServicesByCategory = (categoryId) =>
  services.filter((s) => s.category === categoryId);

export const getBranches = () => branches;

export const getServicesForBranch = (branch) =>
  branch.services.map((id) => services.find((s) => s.id === id));

export const getBranchesForService = (serviceId) =>
  branches.filter((b) => b.services.includes(serviceId));

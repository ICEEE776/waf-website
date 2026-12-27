/* Branch data for the agent. Read-only: never touches src/.
   Source: whatsapp-bot/data/branches.json (the owner fills it later), else src/data/branches.json.
   Flags: whatsapp-bot/data/meta.json (branches_complete, hours_verified; both false by default). */

import fs from "node:fs";
import servicePages from "../../src/data/service-pages.json" with { type: "json" };
import { branches as siteBranches, site } from "../lib/catalog.js";

const dataDir = new URL("../data/", import.meta.url);

function readJson(name) {
  try {
    return JSON.parse(fs.readFileSync(new URL(name, dataDir), "utf8"));
  } catch {
    return null;
  }
}

const own = readJson("branches.json");
export const branchSource = own?.branches?.length ? "data/branches.json" : "src/data/branches.json";
export const branches = own?.branches?.length ? own.branches : siteBranches;

const meta = readJson("meta.json") ?? {};
export const flags = {
  branchesComplete: meta.branches_complete === true,
  hoursVerified: meta.hours_verified === true,
};

/* Tests can flip the flags. */
export const _setFlags = (f) => Object.assign(flags, f);

/* Where and when roadside help runs, in the words of its service page. */
export const roadsideCoverage = servicePages.pages.flatMap((p) => p.sections ?? []).find((s) => s.id === "coverage")?.blocks?.[0]?.text?.ar;

/* The customer-service number is deliberately NOT exposed: customers are never sent to a staff line, staff contact them. */
export const contacts = () => ({
  roadside: site.contact.roadside.display,
});

/* Phones the agent may say: only these (plus numbers the customer wrote). */
export const branchPhone = (b) => b.phone || undefined;

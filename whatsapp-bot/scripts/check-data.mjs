/* npm run check-data: what is still missing in the branch data the agent reads. */
import { branches, branchSource, flags } from "../agent/data.js";

const EXPECTED = 24;
const need = [
  ["district.ar", (b) => b.district?.ar],
  ["name.ar", (b) => b.name?.ar],
  ["address.ar", (b) => b.address?.ar],
  ["mapsUrl", (b) => b.mapsUrl],
  ["lat/lng", (b) => Number.isFinite(b.lat) && Number.isFinite(b.lng)],
  ["serviceGroups", (b) => b.serviceGroups?.length],
  ["hours", (b) => b.hours?.opens && b.hours?.closes],
  ["phone (optional: the unified number is used if empty)", null],
];
console.log(`Source: ${branchSource}\nBranches: ${branches.length} of about ${EXPECTED}`);
console.log(`branches_complete=${flags.branchesComplete}  hours_verified=${flags.hoursVerified}  (data/meta.json)\n`);
let missing = 0;
for (const b of branches) {
  const gaps = need.filter(([, f]) => f && !f(b)).map(([n]) => n);
  if (!b.phone) gaps.push("phone (will use the unified number)");
  if (gaps.length) console.log(`- ${b.slug}: ${gaps.join(", ")}`);
  missing += gaps.filter((g) => !g.startsWith("phone")).length;
}
if (branches.length < EXPECTED) console.log(`\n! ${EXPECTED - branches.length} branches are not in the data yet.`);
if (!flags.branchesComplete) console.log("! branches_complete=false: the agent will never say a branch does not exist.");
if (!flags.hoursVerified) console.log("! hours_verified=false: the agent will not state opening hours.");
process.exit(missing ? 1 : 0);

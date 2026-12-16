/* Builds data/riyadh-districts.json (name + centre point of every Riyadh district).

   Source: the public "Saudi Arabia Regions, Cities and Districts" dataset
   (data from maps.address.gov.sa), file json/districts.json:
   https://github.com/homaily/Saudi-Arabia-Regions-Cities-and-Districts

   Usage:
     curl -L -o /tmp/districts.json \
       https://raw.githubusercontent.com/homaily/Saudi-Arabia-Regions-Cities-and-Districts/master/json/districts.json
     node scripts/build-districts.mjs /tmp/districts.json

   Only needs re-running if the district list itself changes. */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RIYADH_CITY_ID = 3;
const input = process.argv[2];
if (!input) {
  console.error("usage: node scripts/build-districts.mjs <districts.json>");
  process.exit(1);
}

/* Area-weighted centroid of the outer ring ([lat, lng] points). */
function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    const f = xj * yi - xi * yj;
    a += f;
    cx += (xj + xi) * f;
    cy += (yj + yi) * f;
  }
  if (Math.abs(a) < 1e-12) {
    const n = ring.length;
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  a *= 0.5;
  return [cy / (6 * a), cx / (6 * a)];
}

/* The biggest polygon wins when a district has several parts. */
function mainRing(boundaries) {
  const polys = Array.isArray(boundaries[0][0][0]) ? boundaries.map((p) => p[0]) : boundaries;
  return polys.sort((p, q) => q.length - p.length)[0];
}

const all = JSON.parse(fs.readFileSync(input, "utf8"));
const out = all
  .filter((d) => d.city_id === RIYADH_CITY_ID && d.boundaries)
  .map((d) => {
    const [lat, lng] = centroid(mainRing(d.boundaries));
    return {
      ar: d.name_ar.replace(/^حي\s+/, "").trim(),
      en: d.name_en.replace(/\s*Dist\.?$/i, "").trim(),
      lat: +lat.toFixed(5),
      lng: +lng.toFixed(5),
    };
  })
  .sort((a, b) => a.ar.localeCompare(b.ar, "ar"));

const here = path.dirname(fileURLToPath(import.meta.url));
const dest = path.join(here, "..", "data", "riyadh-districts.json");
fs.writeFileSync(
  dest,
  JSON.stringify(
    {
      _source:
        "Riyadh districts from github.com/homaily/Saudi-Arabia-Regions-Cities-and-Districts (data: maps.address.gov.sa). lat/lng = centre of each district. Rebuild with scripts/build-districts.mjs.",
      districts: out,
    },
    null,
    1,
  ) + "\n",
);
console.log(`wrote ${out.length} districts to ${dest}`);

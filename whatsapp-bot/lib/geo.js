/* Riyadh districts and distance maths. */

import districtsFile from "../data/riyadh-districts.json" with { type: "json" };
import { placeKey, levenshtein, typoBudget } from "./text.js";

export const districts = districtsFile.districts;

const index = districts.flatMap((d) => [
  { key: placeKey(d.ar), d },
  { key: placeKey(d.en), d },
]);

/* Finds a Riyadh district by name, forgiving spelling, "حي"/"al" and small typos.
   Returns { ar, en, lat, lng } or null. */
export function findDistrict(name, { fuzzy = true } = {}) {
  if (!name) return null;
  const key = placeKey(name);
  if (key.length < 2) return null;
  const exact = index.find((e) => e.key === key);
  if (exact) return exact.d;
  if (!fuzzy) return null;
  let best = null;
  for (const e of index) {
    const dist = levenshtein(key, e.key);
    if (dist <= typoBudget(Math.min(key.length, e.key.length)) && (!best || dist < best.dist)) {
      best = { dist, d: e.d };
    }
  }
  return best?.d ?? null;
}

/* Looks for a district name inside a free sentence ("ابي بطارية وانا في الملقا").
   Exact names only (after normalising), so ordinary words never pass for a district.
   This is the no-AI fallback; with Claude the name is extracted first, then fuzzy-matched. */
export function findDistrictInText(text) {
  const words = String(text).split(/\s+/).filter(Boolean);
  for (let size = 3; size >= 1; size--) {
    for (let i = 0; i + size <= words.length; i++) {
      const phrase = words.slice(i, i + size).join(" ");
      if (placeKey(phrase).length < 3) continue;
      const d = findDistrict(phrase, { fuzzy: false });
      if (d) return d;
    }
  }
  return null;
}

/* Great-circle distance in km. */
export function distanceKm(a, b) {
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* Branches sorted by distance from a point; each gets distanceKm. */
export function nearestBranches(point, branches, limit = 1) {
  return branches
    .filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng))
    .map((b) => ({ ...b, distanceKm: distanceKm(point, b) }))
    .sort((x, y) => x.distanceKm - y.distanceKm)
    .slice(0, limit);
}

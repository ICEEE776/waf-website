// Regenerates src/data/riyadh-map.json from OpenStreetMap (Overpass API).
// Keeps only motorway / trunk (drawn as "ring") and primary roads ("major"),
// simplifies each line, and keeps the same bounds. No dependencies (Node 18+).
//
//   node scripts/build-riyadh-map.mjs
//
// Data © OpenStreetMap contributors, ODbL. The footer already shows the credit.
import { readFile, writeFile } from "node:fs/promises";

const file = new URL("../src/data/riyadh-map.json", import.meta.url);
const map = JSON.parse(await readFile(file, "utf8"));
const { south, west, north, east } = map.bounds;

const query = `[out:json][timeout:90];
way["highway"~"^(motorway|trunk|primary)$"](${south},${west},${north},${east});
out geom;`;

const res = await fetch("https://overpass-api.de/api/interpreter", {
  method: "POST",
  body: new URLSearchParams({ data: query }),
});
if (!res.ok) throw new Error(`Overpass: HTTP ${res.status}`);
const { elements } = await res.json();

// Douglas–Peucker in degrees (~0.0006° ≈ 60 m)
const simplify = (pts, tol = 0.0006) => {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let max = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [y, x] = pts[i];
    const d = Math.abs((b[1] - a[1]) * (a[0] - y) - (a[1] - x) * (b[0] - a[0])) /
      (Math.hypot(b[1] - a[1], b[0] - a[0]) || 1);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
};

const round = (v) => Math.round(v * 1e4) / 1e4;
const roads = elements
  .filter((el) => el.type === "way" && el.geometry?.length > 1)
  .map((el) => ({
    kind: /motorway|trunk/.test(el.tags.highway) ? "ring" : "major",
    name: el.tags["name:en"] || el.tags.name || "",
    points: simplify(el.geometry.map((g) => [g.lat, g.lon])).map(([la, lo]) => [round(la), round(lo)]),
  }));

map.roads = roads;
map.placeholder = false;
map._note = "Riyadh base map: motorway, trunk and primary roads from OpenStreetMap (Overpass), simplified. © OpenStreetMap contributors (ODbL).";
await writeFile(file, JSON.stringify(map, null, 1) + "\n");
console.log(`Wrote ${roads.length} roads to src/data/riyadh-map.json`);

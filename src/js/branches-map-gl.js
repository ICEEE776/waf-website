/* ========================================
   WAF — Riyadh map for the home branches section.
   MapLibre + Protomaps basemap from public/maps/riyadh.pmtiles
   (no third-party tiles, no glyphs, no sprite: no text layers at all).
   Style starts from namedFlavor("black") and is recoloured to the
   site's desert titanium palette. Loaded on demand by branches-map.js.
   ======================================== */

import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { layers, namedFlavor } from "@protomaps/basemaps";

const RIYADH = [
  [46.35, 24.35],
  [47.1, 25.05],
];

/* Pan limit, wider than the basemap: with a tight limit a wide screen cannot
   zoom out far enough, and the northern and southern pins end up on the edges. */
const PAN_LIMIT = [
  [46.0, 24.25],
  [47.45, 25.15],
];

const BG = "#181818"; // section background
const EARTH = "#1f1f1f"; // charcoal land
const ROAD = "#C2AB95"; // desert titanium

/* Road opacity by layer: main roads + ring roads 90%, secondary 60% / 35% */
function roadOpacity(id) {
  if (/highway|major/.test(id)) return 0.9;
  if (/minor_service|other/.test(id)) return 0.35;
  if (/minor|link/.test(id)) return 0.6;
  return null;
}

/* Start from the Protomaps "black" flavour, then recolour layer by layer.
   No symbol layers: no labels, so no glyphs and no sprite. */
function buildLayers() {
  return layers("protomaps", namedFlavor("black"))
    .filter((layer) => layer.type !== "symbol")
    .filter((layer) => !/casing|boundaries|rail|pier/.test(layer.id))
    .map((layer) => {
      const paint = { ...layer.paint };
      if (layer.id === "background") paint["background-color"] = BG;
      else if (layer.id === "earth") paint["fill-color"] = EARTH;
      else if (layer.id === "water") paint["fill-color"] = BG;
      else if (layer.id.startsWith("water_")) paint["line-color"] = BG;
      else if (layer.id === "buildings") paint["fill-color"] = "#232323";
      else if (layer.id === "landuse_runway" || layer.id === "roads_runway" || layer.id === "roads_taxiway") {
        paint[layer.type === "fill" ? "fill-color" : "line-color"] = "#262626";
      } else if (layer.id.startsWith("landuse_")) paint["fill-color"] = EARTH; // no green areas
      else if (layer.type === "line" && layer["source-layer"] === "roads") {
        const opacity = roadOpacity(layer.id);
        paint["line-color"] = ROAD;
        paint["line-opacity"] = opacity ?? 0.35;
      }
      return { ...layer, paint };
    });
}

const helpText = {
  ar: {
    "CooperativeGesturesHandler.WindowsHelpText": "استخدم Ctrl مع التمرير لتكبير الخريطة",
    "CooperativeGesturesHandler.MacHelpText": "استخدم ⌘ مع التمرير لتكبير الخريطة",
    "CooperativeGesturesHandler.MobileHelpText": "استخدم إصبعين لتحريك الخريطة",
  },
  en: {
    "CooperativeGesturesHandler.WindowsHelpText": "Use Ctrl + scroll to zoom the map",
    "CooperativeGesturesHandler.MacHelpText": "Use ⌘ + scroll to zoom the map",
    "CooperativeGesturesHandler.MobileHelpText": "Use two fingers to move the map",
  },
};

let protocolAdded = false;

export async function createMap(host, { lang, strings, branches, onPick, panelSide }) {
  if (!protocolAdded) {
    maplibregl.setWorkerUrl(workerUrl);
    const protocol = new Protocol();
    maplibregl.addProtocol("pmtiles", protocol.tile);
    protocolAdded = true;
  }

  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const url = new URL("/maps/riyadh.pmtiles", location.href).href;

  const style = {
    version: 8,
    sources: {
      protomaps: { type: "vector", url: `pmtiles://${url}` },
    },
    layers: buildLayers(),
  };

  const map = new maplibregl.Map({
    container: host,
    style,
    bounds: boundsOf(branches),
    fitBoundsOptions: { padding: 60 },
    maxBounds: PAN_LIMIT,
    minZoom: 8,
    maxZoom: 16,
    attributionControl: false,
    // Every device: the wheel / one finger scrolls the page;
    // Ctrl (⌘) + wheel or two fingers move the map
    cooperativeGestures: true,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    locale: helpText[lang] || helpText.en,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();

  const padding = (wanted = 60) => {
    // Short maps (branches page on phones) get a smaller margin so all pins fit
    const edge = Math.min(wanted, Math.round(host.clientHeight * 0.12));
    const side = panelSide();
    const base = { top: edge, bottom: edge, left: edge, right: edge };
    if (!side) return { ...base, bottom: edge + 28 }; // the panel climbs 28px over the map
    const panel = host.closest(".bx")?.querySelector(".bx-panel");
    const width = (panel?.offsetWidth || 380) + 28 + edge; // panel + its inset + margin
    return side === "rtl" ? { ...base, right: width } : { ...base, left: width };
  };

  /* Branch pins: HTML markers */
  const markers = new Map();
  for (const branch of branches) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "bx-pin" + (branch.approximate ? " is-approximate" : "");
    el.setAttribute("aria-label", branch.approximate ? `${branch.name} (${strings.approximate})` : branch.name);
    el.title = branch.name;
    el.innerHTML = '<span class="bx-pin-dot"></span>';
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      onPick(branch.slug);
    });
    const marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([branch.lng, branch.lat]).addTo(map);
    markers.set(branch.slug, { marker, el });
  }

  let visitor = null;

  await new Promise((resolve) => (map.loaded() ? resolve() : map.once("load", resolve)));
  // First view: the bounds of every branch pin with a margin (clear of the
  // floating panel), never zoomed in on one district. Re-fitted when the box
  // changes size (lazy load, window resize, box shown later) until the
  // visitor moves the map or picks a branch.
  let userMoved = false;
  map.on("movestart", (event) => {
    if (event.originalEvent) userMoved = true;
  });
  const fitAll = () =>
    map.fitBounds(boundsOf(branches), { padding: padding(80), maxZoom: 12, duration: 0 });

  map.resize();
  fitAll();
  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      map.resize();
      if (!userMoved) fitAll();
    }).observe(host);
  }
  host.closest(".bx")?.classList.add("bx--map-ready");

  return {
    update({ visible, selected }) {
      markers.forEach(({ el }, slug) => {
        el.hidden = !visible.has(slug);
        el.classList.toggle("is-selected", slug === selected);
        el.setAttribute("aria-pressed", String(slug === selected));
        el.style.zIndex = slug === selected ? "2" : "";
      });
    },
    flyTo(branch) {
      userMoved = true;
      map.flyTo({
        center: [branch.lng, branch.lat],
        zoom: Math.max(map.getZoom(), 13.5),
        padding: padding(),
        speed: 1.2,
        curve: 1.4,
        essential: !reduceMotion,
        duration: reduceMotion ? 0 : undefined,
      });
    },
    fitTo(list) {
      const located = list.filter((b) => b.lat !== null);
      if (!located.length) return;
      userMoved = true;
      if (located.length === 1) return this.flyTo(located[0]);
      map.fitBounds(boundsOf(located), { padding: padding(), maxZoom: 14, duration: reduceMotion ? 0 : 900 });
    },
    showVisitor({ lat, lng }) {
      if (!visitor) {
        const el = document.createElement("span");
        el.className = "bx-visitor";
        el.setAttribute("role", "img");
        el.setAttribute("aria-label", strings.yourLocation);
        visitor = new maplibregl.Marker({ element: el, anchor: "center" });
      }
      visitor.setLngLat([lng, lat]).addTo(map);
    },
  };
}

function boundsOf(points) {
  const lngs = points.map((p) => p.lng);
  const lats = points.map((p) => p.lat);
  if (!lngs.length) return RIYADH;
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

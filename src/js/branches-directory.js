/* ========================================
   WAF — Branches page: search, filter by service group, nearest branch, and the map.
   One model for the cards and the map pins: a card is shown when it matches the
   search and the chosen group; the map shows the same branches.
   The map is the home section's (MapLibre + local PMTiles), loaded only when near
   the screen and only where WebGL works. Without it, the cards work on their own.
   The visitor's position is asked for only on "Nearest branch", kept in memory for
   this page only, and never sent anywhere.
   ======================================== */

import { normalize, hasWebGL } from "./branches-map.js";

const haversine = (a, b) => {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

export function initBranchesDirectory(root) {
  const strings = JSON.parse(root.dataset.strings || "{}");
  const list = root.querySelector("[data-list]");
  const input = root.querySelector("[data-search]");
  const chips = [...root.querySelectorAll(".bd-chip")];
  const empty = root.querySelector("[data-empty]");
  const reset = root.querySelector("[data-reset]");
  const status = root.querySelector("[data-status]");
  const nearestButton = root.querySelector("[data-nearest]");
  const mapHost = root.querySelector("[data-map]");

  const items = [...list.querySelectorAll(".bd-card")].map((el) => ({
    el,
    slug: el.dataset.slug,
    name: el.dataset.name,
    text: normalize(el.dataset.search),
    groups: (el.dataset.groups || "").split(" "),
    lat: el.dataset.lat === "" ? null : Number(el.dataset.lat),
    lng: el.dataset.lng === "" ? null : Number(el.dataset.lng),
  }));
  const bySlug = new Map(items.map((item) => [item.slug, item]));

  const state = { query: "", group: "", order: items.map((i) => i.slug), selected: null };
  let map = null;

  const matches = () => {
    const q = normalize(state.query);
    return state.order
      .map((slug) => bySlug.get(slug))
      .filter((item) => (!q || item.text.includes(q)) && (!state.group || item.groups.includes(state.group)));
  };

  function render() {
    const found = matches();
    state.order.forEach((slug) => list.appendChild(bySlug.get(slug).el));
    items.forEach((item) => {
      item.el.hidden = !found.includes(item);
      item.el.classList.toggle("is-selected", item.slug === state.selected);
    });
    empty.hidden = found.length > 0;
    chips.forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.group === state.group)));
    map?.update({ visible: new Set(found.map((i) => i.slug)), selected: state.selected });
  }

  const say = (text) => {
    status.textContent = text || "";
    status.hidden = !text;
  };

  function select(slug, { from } = {}) {
    state.selected = slug;
    render();
    const item = bySlug.get(slug);
    if (item?.lat !== null) map?.flyTo(item);
    // A pin on the map brings its card into view
    if (from === "map") item?.el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }

  input.addEventListener("input", () => {
    state.query = input.value;
    render();
    map?.fitTo(matches());
  });

  chips.forEach((chip) =>
    chip.addEventListener("click", () => {
      state.group = chip.dataset.group;
      render();
      map?.fitTo(matches());
    })
  );

  reset.addEventListener("click", () => {
    state.query = "";
    state.group = "";
    input.value = "";
    render();
    map?.fitTo(items);
  });

  // The branch name on a card shows that branch on the map
  items.forEach((item) => item.el.querySelector("[data-locate]")?.addEventListener("click", () => select(item.slug)));

  nearestButton.addEventListener("click", () => {
    if (!("geolocation" in navigator)) return say(strings.failed);
    say(strings.locating);
    nearestButton.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        nearestButton.disabled = false;
        const here = { lat: position.coords.latitude, lng: position.coords.longitude };
        const distance = new Map(items.filter((i) => i.lat !== null).map((i) => [i.slug, haversine(here, i)]));
        state.order = [...items]
          .sort((a, b) => (distance.get(a.slug) ?? Infinity) - (distance.get(b.slug) ?? Infinity))
          .map((i) => i.slug);
        say(strings.done);
        map?.showVisitor(here);
        select(state.order[0]);
      },
      () => {
        nearestButton.disabled = false;
        say(strings.failed);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });

  render();

  if (!mapHost || !hasWebGL()) {
    root.classList.add("bd--no-map");
    return;
  }

  const start = async () => {
    try {
      const { createMap } = await import("./branches-map-gl.js");
      map = await createMap(mapHost, {
        lang: root.dataset.lang,
        strings,
        branches: items.filter((i) => i.lat !== null),
        onPick: (slug) => select(slug, { from: "map" }),
        panelSide: () => null,
      });
      render();
    } catch (error) {
      console.error("[branches] map failed, list only", error);
      root.classList.add("bd--no-map");
    }
  };

  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          start();
        }
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(mapHost);
  } else {
    start();
  }
}

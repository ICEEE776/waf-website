/* ========================================
   WAF — Home branches: one model for the map and the list.
   state: query, order (data order, or nearest first), selected slug.
   The list shows 5 branches; a search looks through all of them.
   The map (MapLibre + local PMTiles) loads only when the section
   comes near the screen, and only where WebGL works. Without it,
   the list works on its own.
   The visitor's position is asked for only on "Nearest branch",
   kept in memory for this page only, and never sent anywhere.
   ======================================== */

const LIST_SIZE = 5;

/* Search: ignore case, Arabic diacritics, hamza forms, taa marbuta, alef maqsura, "al-" hyphens */
export const normalize = (text) =>
  (text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[ً-ٰٟۖ-ۭـ]/g, "")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ء/g, "")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[-_·.,()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const haversine = (a, b) => {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const inRiyadh = ({ lat, lng }) => lat > 24.35 && lat < 25.05 && lng > 46.35 && lng < 47.1;

export const hasWebGL = () => {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
};

export function initBranches(root) {
  const strings = JSON.parse(root.dataset.strings || "{}");
  const list = root.querySelector("[data-list]");
  const input = root.querySelector("[data-search]");
  const empty = root.querySelector("[data-empty]");
  const status = root.querySelector("[data-status]");
  const nearestButton = root.querySelector("[data-nearest]");
  const mapHost = root.querySelector("[data-map]");
  const panel = root.querySelector(".bx-panel");

  const items = [...list.querySelectorAll(".bx-item")].map((el) => ({
    el,
    slug: el.dataset.slug,
    name: el.querySelector(".bx-row-name").textContent.trim(),
    text: normalize(el.dataset.search),
    lat: el.dataset.lat === "" ? null : Number(el.dataset.lat),
    lng: el.dataset.lng === "" ? null : Number(el.dataset.lng),
    approximate: el.hasAttribute("data-approximate"),
    row: el.querySelector(".bx-row"),
    detail: el.querySelector(".bx-detail"),
  }));
  const bySlug = new Map(items.map((item) => [item.slug, item]));

  const state = { query: "", order: items.map((i) => i.slug), selected: null };
  let map = null; // set once the map module is ready
  let visitor = null; // this page only: never stored, never sent

  function matches() {
    const q = normalize(state.query);
    return state.order.map((slug) => bySlug.get(slug)).filter((item) => !q || item.text.includes(q));
  }

  function render() {
    const found = matches();
    let shown = state.query ? found : found.slice(0, LIST_SIZE);
    const chosen = state.selected && bySlug.get(state.selected);
    if (chosen && !shown.includes(chosen) && found.includes(chosen)) shown = [...shown, chosen];

    // DOM order follows the model order
    state.order.forEach((slug) => list.appendChild(bySlug.get(slug).el));
    items.forEach((item) => {
      const on = item.slug === state.selected;
      item.el.hidden = !shown.includes(item);
      item.el.classList.toggle("is-selected", on);
      item.row.setAttribute("aria-expanded", String(on));
      item.detail.hidden = !on;
    });
    empty.hidden = found.length > 0;

    map?.update({
      visible: new Set((state.query ? found : items).map((i) => i.slug)),
      selected: state.selected,
    });
  }

  function select(slug, { from } = {}) {
    // Tapping the open row again closes it
    state.selected = state.selected === slug && from === "list" ? null : slug;
    render();
    const item = state.selected && bySlug.get(state.selected);
    if (item && item.lat !== null) {
      // Nearest: show the visitor and the branch together (when the visitor is in Riyadh)
      if (from === "nearest" && visitor && inRiyadh(visitor)) map?.fitTo([visitor, item]);
      else map?.flyTo(item);
    }
    // Desktop: bring the opened row into view inside the floating panel.
    // Mobile: the page itself never scrolls away from the map.
    if (item && from === "map" && panel.scrollHeight > panel.clientHeight + 1) {
      const top = item.el.offsetTop - 16;
      const bottom = item.el.offsetTop + item.el.offsetHeight - panel.clientHeight + 16;
      if (panel.scrollTop > top) panel.scrollTo({ top, behavior: "smooth" });
      else if (panel.scrollTop < bottom) panel.scrollTo({ top: bottom, behavior: "smooth" });
    }
  }

  items.forEach((item) => item.row.addEventListener("click", () => select(item.slug, { from: "list" })));

  input.addEventListener("input", () => {
    state.query = input.value;
    // Drop a selection the search no longer matches
    if (state.selected && !matches().some((i) => i.slug === state.selected)) state.selected = null;
    render();
    if (!state.selected && state.query) map?.fitTo(matches());
  });

  /* Nearest branch: asks for the position only when pressed */
  const say = (text) => {
    status.textContent = text || "";
    status.hidden = !text;
  };

  nearestButton.addEventListener("click", () => {
    if (!("geolocation" in navigator)) return say(strings.failed);
    say(strings.locating);
    nearestButton.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        nearestButton.disabled = false;
        say("");
        const here = { lat: position.coords.latitude, lng: position.coords.longitude };
        const located = items.filter((i) => i.lat !== null);
        const distance = new Map(located.map((i) => [i.slug, haversine(here, i)]));
        state.order = [...items]
          .sort((a, b) => (distance.get(a.slug) ?? Infinity) - (distance.get(b.slug) ?? Infinity))
          .map((i) => i.slug);
        state.query = "";
        input.value = "";
        state.selected = null;
        visitor = here;
        map?.showVisitor(here);
        select(state.order[0], { from: "nearest" });
      },
      () => {
        nearestButton.disabled = false;
        say(strings.failed);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  });

  render();

  /* Map: only with WebGL, only when near the screen */
  if (!mapHost || !hasWebGL()) {
    root.classList.add("bx--no-map");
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
        panelSide: () => (getComputedStyle(root).getPropertyValue("--bx-panel-float").trim() === "1" ? root.dir || document.documentElement.dir : null),
      });
      render();
      if (visitor) map.showVisitor(visitor);
      const chosen = state.selected && bySlug.get(state.selected);
      if (chosen) map.flyTo(chosen);
    } catch (error) {
      console.error("[branches] map failed, list only", error);
      root.classList.add("bx--no-map");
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

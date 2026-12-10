/* ========================================
   WAF — Safari bars / page edges
   Rule: theme-color = the colour painted right under the top bar.
   - Menu (drawer) open  → the drawer colour (desert titanium).
   - Light section under the header → #f5f5f7.
   - Dark hero / dark sections / scrolled header → #181818.
   - Footer at the top → the footer colour.
   Updated on scroll between sections (IntersectionObserver on the strip
   just under the header), on menu open/close (header class), on page
   show (also after a language switch / back button), and on resize.
   Changes are applied at once (no tween) so closing the menu restores
   the section colour straight away.
   ======================================== */

const root = document.documentElement;
const header = document.querySelector(".site-header");

const css = (name, fallback) => getComputedStyle(root).getPropertyValue(name).trim() || fallback;
const DARK = () => css("--color-bg-dark", "#181818");
const LIGHT = () => css("--color-bg-light", "#f5f5f7");
const DRAWER = () => css("--color-desert-titanium", "#C2AB95");
const FOOTER = "#0e0c0b";

/* Keep exactly one theme-color meta, without media queries */
function themeMeta() {
    const all = [...document.querySelectorAll('meta[name="theme-color"]')];
    let meta = all.shift();
    all.forEach((m) => m.remove());
    if (!meta) {
        meta = document.createElement("meta");
        meta.name = "theme-color";
        document.head.appendChild(meta);
    }
    meta.removeAttribute("media");
    return meta;
}

const toHex = (value) => {
    const m = value && value.match(/[\d.]+/g);
    if (!m || (m[3] !== undefined && Number(m[3]) === 0)) return null;
    return "#" + m.slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("");
};

/* Which section sits under the header (1px strip at the header's bottom edge) */
const sections = [...document.querySelectorAll("main > section, main > div > section, .page-hero, .site-footer")];
const under = new Set();
let current = sections[0] || null;

function sectionColour(el) {
    if (!el) return DARK();
    if (el.classList.contains("site-footer")) return FOOTER;
    if (el.classList.contains("hero")) return DARK();
    if (el.dataset.edgeColor) return el.dataset.edgeColor;
    if (el.dataset.headerTheme === "light") return LIGHT();
    if (el.dataset.headerTheme === "dark") return DARK();
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
        const hex = toHex(getComputedStyle(node).backgroundColor);
        if (hex) return hex;
    }
    return DARK();
}

function targetColour() {
    if (header && header.classList.contains("menu-open")) return DRAWER();
    if (current && current.classList.contains("site-footer")) return FOOTER;
    if (header && header.classList.contains("is-light-section")) return LIGHT();
    if (header && header.classList.contains("is-scrolled")) return DARK();
    return sectionColour(current);
}

let shown = null;

function update() {
    const hex = targetColour().toLowerCase();
    const meta = themeMeta();
    root.style.setProperty("--edge-top", hex);
    root.dataset.edge = hex; /* handy for checking the state in DevTools */
    if (hex === shown && meta.content.toLowerCase() === hex) return;
    shown = hex;
    meta.setAttribute("content", hex);
}

let io = null;
function observe() {
    if (!sections.length || !("IntersectionObserver" in window)) return;
    if (io) io.disconnect();
    const h = header ? header.getBoundingClientRect().height : 0;
    const vh = window.innerHeight;
    // a 1px strip right under the header
    const bottom = Math.max(0, vh - h - 1);
    io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) under.add(entry.target);
            else under.delete(entry.target);
        });
        const hit = sections.filter((s) => under.has(s)).pop();
        if (hit) current = hit;
        update();
    }, { rootMargin: `-${Math.round(h)}px 0px -${Math.round(bottom)}px 0px`, threshold: 0 });
    under.clear();
    sections.forEach((s) => io.observe(s));
}

observe();
if (header) new MutationObserver(update).observe(header, { attributes: true, attributeFilter: ["class"] });
window.addEventListener("resize", () => { observe(); update(); });
window.addEventListener("pageshow", update);
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
update();

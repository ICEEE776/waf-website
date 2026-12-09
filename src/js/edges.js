/* ========================================
   WAF — Status bar / top edge colour
   theme-color and the top half of <html> follow what is really under
   the top of the screen: the section there (hero, branches, footer...)
   seen through the header when the header has its own tint.
   The hero's colour comes from the current slide (--hero-color,
   set by hero.js). Nothing is hard-coded to one colour.
   ======================================== */

const root = document.documentElement;
const meta = document.querySelector('meta[name="theme-color"]');
const header = document.querySelector(".site-header");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const parse = (value) => {
    if (!value) return null;
    value = value.trim();
    if (value.startsWith("#")) {
        const h = value.length === 4 ? value.replace(/\w/g, (c) => c + c).slice(1) : value.slice(1);
        return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
    }
    const m = value.match(/[\d.]+/g);
    if (!m) return null;
    const [r, g, b, a = 1] = m.map(Number);
    return [r, g, b, a];
};

const toHex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

const over = (top, base) => {
    const a = top[3];
    return [0, 1, 2].map((i) => top[i] * a + base[i] * (1 - a)).concat(1);
};

/* Which section is under the top edge (IntersectionObserver on a 1px strip) */

const sections = [...document.querySelectorAll("main > section, main > div > section, .page-hero, .site-footer")];
const atTop = new Set();
let current = sections[0] || null;
let heroColour = null;

function sectionColour(el) {
    if (!el) return parse(getComputedStyle(document.body).backgroundColor);
    if (el.classList.contains("hero")) return heroColour || parse(root.style.getPropertyValue("--hero-color")) || parse(getComputedStyle(root).getPropertyValue("--hero-color"));
    if (el.dataset.edgeColor) return parse(el.dataset.edgeColor);
    for (let node = el; node && node !== document; node = node.parentElement) {
        const c = parse(getComputedStyle(node).backgroundColor);
        if (c && c[3] > 0) return c;
    }
    return [24, 24, 24, 1];
}

/* The header's own tint, using the target state (not mid-transition) */
function headerTint() {
    if (!header) return null;
    /* apple-style header: flat colours (variables.css) */
    if (header.classList.contains("is-light-section")) return [245, 245, 247, 1];
    if (header.classList.contains("is-scrolled") || header.classList.contains("menu-open")) return [24, 24, 24, 1];
    return null;
}

let shown = null;
let frame = 0;

function update() {
    let colour = sectionColour(current);
    if (!colour) return;
    // At the footer, use its colour as is (#0e0c0b) so the bars disappear
    const tint = current && current.classList.contains("site-footer") ? null : headerTint();
    if (tint) colour = over(tint, colour);
    const hex = toHex(colour);
    if (hex === shown) return;
    shown = hex;

    root.style.setProperty("--edge-top", hex);

    if (!meta) return;
    cancelAnimationFrame(frame);
    const from = parse(meta.content) || colour;
    const start = performance.now();
    const duration = reduceMotion.matches ? 0 : 500;
    const step = (now) => {
        const p = duration ? Math.min(1, (now - start) / duration) : 1;
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        meta.content = toHex(from.map((v, i) => v + (colour[i] - v) * e));
        if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
}

if (sections.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) atTop.add(entry.target);
            else atTop.delete(entry.target);
        });
        // the last one in page order that touches the top strip
        const hit = sections.filter((s) => atTop.has(s)).pop();
        if (hit) current = hit;
        update();
    }, { rootMargin: "0px 0px -99% 0px", threshold: 0 });
    sections.forEach((s) => io.observe(s));
}

/* Header state changes with scroll, the hero colour with the slider */
if (header) new MutationObserver(update).observe(header, { attributes: true, attributeFilter: ["class"] });
window.addEventListener("waf:hero-color", (event) => {
    heroColour = parse(event.detail);
    update();
});
update();

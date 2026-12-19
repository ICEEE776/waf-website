/* ==========================================
   WAF ROADSIDE — MOBILE V10 (scroll-driven)

   The stage is pinned (CSS sticky, full screen) while the page scrolls
   through a taller track. The scroll position gives a progress from 0 to 1
   and the scene is drawn from it, so it moves forward and back with the
   scroll direction. Nothing here runs on a timer: no holds, no speed cap,
   only a very light smoothing so the drawn frame never lags behind the finger.

   One easing family: ease-in for what speeds up (the van), ease-out for what
   arrives (the car), smoothstep for fades.

   Without JS, on tablet/desktop, or with reduced motion, nothing here runs
   and the CSS shows the final frame (car, text and button).
========================================== */

/* Timeline, as parts of the scroll progress (0 → 1) */
const T = {
  van: [0, 0.56], // van comes in from the left and speeds up until it is gone on the right
  sayAIn: [0.03, 0.14], // "نجيك…" comes in with the van
  sayAOut: [0.34, 0.48], // ...and fades while the van is crossing
  cam: [0.5, 0.92], // the camera pans, the car comes in from the right and slows to a stop
  group: [0.66, 0.92], // text + button arrive with the car, as one group
};

const VAN_FROM = -90; // cqw, off screen on the left
const VAN_TO = 95; // cqw, off screen on the right
const WHEEL = 0.117; // tyre diameter, as a part of the van's width
const SMOOTH_MS = 60;
const LEAD = 0.35; // starts a little before the stage is pinned (× screen height)

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const part = (p, [a, b]) => clamp01((p - a) / (b - a));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t;
const smooth = (t) => t * t * (3 - 2 * t);

function initRoadside() {
  const scene = document.querySelector(".roadside-mobile-scene");
  const track = scene?.querySelector(".roadside-track");
  const stage = scene?.querySelector(".roadside-stage");
  const button = scene?.querySelector(".roadside-call");
  if (!scene || !track || !stage || !button || scene.dataset.initialized) return;
  scene.dataset.initialized = "true";

  const mobile = window.matchMedia("(width < 768px)");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  let active = false;
  let target = 0;
  let current = 0;
  let frame = 0;
  let last = 0;
  let vanWidth = 66;
  let isFinal = null;
  let startY = 0;
  let endY = 1;
  let lastWidth = 0;
  let observer = null;

  /* Where the story starts and ends on the page, measured once (and again
     when the page size changes), so a scroll event only does a subtraction.
     Height-only changes (Safari's bar sliding in and out) are ignored so the
     scene never jumps. */
  function measure() {
    const pinTop = parseFloat(getComputedStyle(stage).top) || 0;
    const trackTop = track.getBoundingClientRect().top + window.scrollY;
    const travel = track.offsetHeight - stage.offsetHeight;
    startY = trackTop - pinTop - window.innerHeight * LEAD;
    endY = trackTop - pinTop + travel;
    lastWidth = window.innerWidth;
  }

  const readTarget = () => clamp01((window.scrollY - startY) / (endY - startY));

  function render(p) {
    const t = part(p, T.van);
    const x = VAN_FROM + (VAN_TO - VAN_FROM) * easeIn(t);
    const sayA = smooth(part(p, T.sayAIn)) * (1 - smooth(part(p, T.sayAOut)));
    // Dust trails the van while it picks up speed and thins out as it leaves
    const dust = smooth(clamp01((t - 0.18) / 0.3)) * (1 - smooth(clamp01((t - 0.8) / 0.2)));
    const cam = easeOut(part(p, T.cam));
    const grp = smooth(part(p, T.group));
    // The wheels turn with the distance driven
    const rim = (x / (Math.PI * WHEEL * vanWidth)) * 360;

    const s = stage.style;
    s.setProperty("--van-x", x.toFixed(3));
    s.setProperty("--rim", `${rim.toFixed(1)}deg`);
    s.setProperty("--say-a", sayA.toFixed(3));
    s.setProperty("--dust", (dust * 0.85).toFixed(3));
    s.setProperty("--leave", t.toFixed(3));
    s.setProperty("--cam", cam.toFixed(4));
    s.setProperty("--grp", grp.toFixed(4));

    // The group is in: the button can be tapped and focused
    const final = grp > 0.6;
    if (final !== isFinal) {
      isFinal = final;
      scene.classList.toggle("is-final", final);
      button.tabIndex = final ? 0 : -1;
      button.toggleAttribute("aria-hidden", !final);
    }
  }

  function tick(now) {
    frame = 0;
    const dt = Math.min(64, now - (last || now));
    last = now;

    const diff = target - current;
    current = Math.abs(diff) < 0.0004 ? target : current + diff * (1 - Math.exp(-dt / SMOOTH_MS));

    render(current);
    if (current !== target) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  function onScroll() {
    target = readTarget();
    if (!frame && current !== target) frame = requestAnimationFrame(tick);
  }

  function onResize() {
    if (window.innerWidth === lastWidth) return;
    measure();
    onScroll();
  }

  function start() {
    scene.classList.add("is-scroll");
    vanWidth = parseFloat(getComputedStyle(stage).getPropertyValue("--van-w")) || 66;
    measure();
    // Opening the page mid-section: draw that frame at once, no catch-up
    target = current = readTarget();
    isFinal = null;
    render(current);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    // Content above can change height (images, fonts): measure again
    observer = new ResizeObserver(() => {
      measure();
      onScroll();
    });
    observer.observe(document.body);
    active = true;
  }

  function stop() {
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
    observer?.disconnect();
    observer = null;
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    scene.classList.remove("is-scroll", "is-final");
    stage.removeAttribute("style");
    button.tabIndex = 0;
    button.removeAttribute("aria-hidden");
    active = false;
  }

  function update() {
    const want = mobile.matches && !reduced.matches;
    if (want && !active) start();
    else if (!want && active) stop();
  }

  mobile.addEventListener("change", update);
  reduced.addEventListener("change", update);
  update();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initRoadside, { once: true });
} else {
  initRoadside();
}

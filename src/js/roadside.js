/* ==========================================
   WAF ROADSIDE — MOBILE V9 (scroll-driven)

   The stage is pinned (CSS sticky) while the page scrolls through a taller
   track. The scroll position gives a progress from 0 to 1, and the scene is
   drawn from it, so it moves forward and back with the scroll direction.

   The drawn progress follows the scroll with a little smoothing and a top
   speed, so a quick flick still shows every move at a calm pace (the van's
   exit always takes at least 0.9s). One easing family everywhere: cubic
   ease-out to arrive, cubic ease-in to leave.

   Without JS, on tablet/desktop, or with reduced motion, nothing here runs
   and the CSS shows the final frame (car, text and button).
========================================== */

/* Timeline, as parts of the scroll progress (0 → 1) */
const T = {
  vanIn: [0, 0.26], // van comes in from the left, slows to a stop
  sayAIn: [0.04, 0.2], // "نجيك…" comes in with it
  vanOut: [0.36, 0.62], // van leaves to the right, speeding up
  sayAOut: [0.36, 0.43], // "نجيك…" fades as the van starts to move
  cam: [0.59, 0.86], // small overlap: the car comes in from the right
};

const VAN_FROM = -90; // cqw, off screen on the left
const VAN_TO = 95; // cqw, off screen on the right
const WHEEL = 0.117; // tyre diameter, as a part of the van's width
const MIN_EXIT_SECONDS = 0.9;
const MAX_SPEED = (T.vanOut[1] - T.vanOut[0]) / MIN_EXIT_SECONDS; // progress per second
const SMOOTH_MS = 90;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const part = (p, [a, b]) => clamp01((p - a) / (b - a));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t ** 3;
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

  /* Scroll → progress. Starts a little before the stage is pinned
     (so the van is already arriving as it comes up) and ends when the
     pin lets go. */
  function readTarget() {
    const rect = track.getBoundingClientRect();
    const pinTop = parseFloat(getComputedStyle(stage).top) || 0;
    const travel = track.offsetHeight - stage.offsetHeight;
    const lead = window.innerHeight * 0.45;
    return clamp01((pinTop + lead - rect.top) / (travel + lead));
  }

  function render(p) {
    const vanIn = easeOut(part(p, T.vanIn));
    const leaveT = part(p, T.vanOut);
    const vanOut = easeIn(leaveT);
    const x = p < T.vanOut[0] ? VAN_FROM * (1 - vanIn) : VAN_TO * vanOut;
    const sayA = smooth(part(p, T.sayAIn)) * (1 - smooth(part(p, T.sayAOut)));
    const dust = smooth(clamp01((leaveT - 0.12) / 0.3)) * (1 - smooth(clamp01((leaveT - 0.6) / 0.4)));
    const cam = easeOut(part(p, T.cam));
    // The wheels turn with the distance driven
    const rim = (x / (Math.PI * WHEEL * vanWidth)) * 360;

    const s = stage.style;
    s.setProperty("--van-x", x.toFixed(3));
    s.setProperty("--rim", `${rim.toFixed(1)}deg`);
    s.setProperty("--say-a", sayA.toFixed(3));
    s.setProperty("--dust", (dust * 0.85).toFixed(3));
    s.setProperty("--leave", leaveT.toFixed(3));
    s.setProperty("--cam", cam.toFixed(4));

    // The car has stopped (less than half a cqw to go): text, then button
    const final = cam > 0.996;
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
    let step = diff * (1 - Math.exp(-dt / SMOOTH_MS));
    const maxStep = (MAX_SPEED * dt) / 1000;
    step = Math.max(-maxStep, Math.min(maxStep, step));
    current = Math.abs(diff) < 0.0005 ? target : current + step;

    render(current);
    if (current !== target) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  function onScroll() {
    target = readTarget();
    if (!frame && current !== target) frame = requestAnimationFrame(tick);
  }

  function start() {
    scene.classList.add("is-scroll");
    vanWidth = parseFloat(getComputedStyle(stage).getPropertyValue("--van-w")) || 66;
    // Opening the page mid-section: draw that frame at once, no catch-up
    target = current = readTarget();
    isFinal = null;
    render(current);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    active = true;
  }

  function stop() {
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onScroll);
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

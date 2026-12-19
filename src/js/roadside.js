/* ==========================================
   WAF ROADSIDE — MOBILE V11 (autoplay)

   A normal section. When it comes into view it plays once, on its own clock
   (about 5 seconds), and rests on the final frame. The page scroll has no
   part in it: the user can scroll, stop or leave and the scene carries on.

   One easing family: ease-in for what speeds up (the van), ease-out for what
   arrives (the car), smoothstep for fades.

   Without JS, on tablet/desktop, or with reduced motion, nothing here runs
   and the CSS shows the final frame (car, text and button).
========================================== */

const DURATION = 5000; // ms, the whole story

/* Timeline, as parts of the whole (0 → 1) */
const T = {
  van: [0, 0.54], // van comes in from the left and speeds up until it is gone on the right
  sayAIn: [0.03, 0.14], // "نجيك…" comes in with the van
  sayAOut: [0.34, 0.48], // ...and fades while the van is crossing
  cam: [0.46, 0.88], // the camera pans, the car comes in from the right and slows to a stop
  group: [0.64, 0.9], // text + button arrive with the car, as one group
};

const VAN_FROM = -90; // cqw, off screen on the left
const VAN_TO = 95; // cqw, off screen on the right
const WHEEL = 0.117; // tyre diameter, as a part of the van's width

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const part = (p, [a, b]) => clamp01((p - a) / (b - a));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t;
const smooth = (t) => t * t * (3 - 2 * t);

function initRoadside() {
  const scene = document.querySelector(".roadside-mobile-scene");
  const stage = scene?.querySelector(".roadside-stage");
  const button = scene?.querySelector(".roadside-call");
  if (!scene || !stage || !button || scene.dataset.initialized) return;
  scene.dataset.initialized = "true";

  const mobile = window.matchMedia("(width < 768px)");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  let prepared = false;
  let played = false;
  let frame = 0;
  let observer = null;
  let vanWidth = 66;
  let isFinal = null;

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

  function play() {
    if (played) return;
    played = true;
    observer?.disconnect();
    observer = null;
    const t0 = performance.now();

    function tick(now) {
      const p = clamp01((now - t0) / DURATION);
      render(p);
      if (p < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = 0;
        scene.classList.add("is-done");
      }
    }
    frame = requestAnimationFrame(tick);
  }

  /* First frame (empty road) is drawn at once, the story starts when at
     least half of the stage is on screen. */
  function prepare() {
    scene.classList.add("is-anim");
    vanWidth = parseFloat(getComputedStyle(stage).getPropertyValue("--van-w")) || 66;
    isFinal = null;
    render(0);
    prepared = true;
    if (played) return;
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) play();
      },
      { threshold: 0.5 },
    );
    observer.observe(stage);
  }

  function release() {
    observer?.disconnect();
    observer = null;
    cancelAnimationFrame(frame);
    frame = 0;
    scene.classList.remove("is-anim", "is-final", "is-done");
    stage.removeAttribute("style");
    button.tabIndex = 0;
    button.removeAttribute("aria-hidden");
    prepared = false;
  }

  function update() {
    const want = mobile.matches && !reduced.matches;
    if (want && !prepared && !played) prepare();
    else if (!want && prepared) release();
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

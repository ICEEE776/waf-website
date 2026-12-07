
/* ==========================================
   WAF ROADSIDE — MOBILE V7
   Auto Play | Play Once | Mobile Only
========================================== */

function initRoadsideAnimation() {

  const scene = document.querySelector(
    ".roadside-mobile-scene"
  );

  if (!scene || scene.dataset.initialized) return;

  const stage = scene.querySelector(
    ".roadside-stage"
  );

  const world = scene.querySelector(
    ".roadside-world"
  );

  const button = scene.querySelector(
    ".roadside-call"
  );

  if (!stage || !world || !button) return;

  scene.dataset.initialized = "true";


  /* ========================================
     01 — SETTINGS
  ======================================== */

  const mobile = window.matchMedia(
    "(width < 768px)"
  );

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );

  let observer = null;
  let finishTimer = null;

  let hasPlayed = false;
  let isPreparing = false;
  let generation = 0;


  /* ========================================
     02 — CLEANUP
  ======================================== */

  function cleanup() {

    if (observer) {

      observer.disconnect();

      observer = null;

    }

    if (finishTimer !== null) {

      clearTimeout(finishTimer);

      finishTimer = null;

    }

  }


  /* ========================================
     03 — BUTTON ACCESSIBILITY
  ======================================== */

  function enableButton(enabled) {

    button.tabIndex = enabled ? 0 : -1;

    button.style.pointerEvents =
      enabled ? "" : "none";

    if (enabled) {

      button.removeAttribute("aria-hidden");

    } else {

      button.setAttribute(
        "aria-hidden",
        "true"
      );

    }

  }


  /* ========================================
     04 — FINAL STATE
  ======================================== */

  function finishAnimation() {

    generation++;

    cleanup();

    isPreparing = false;
    hasPlayed = true;

    scene.classList.remove(
      "is-ready",
      "is-playing"
    );

    scene.classList.add("is-complete");

    enableButton(true);

  }


  /* ========================================
     05 — PRELOAD IMAGES
  ======================================== */

  async function preloadImages() {

    const images = [
      ...scene.querySelectorAll("img")
    ];

    /* The desert is a CSS background: load it too */
    const background = scene.querySelector(".roadside-bg");
    const backgroundUrl = background
      ? getComputedStyle(background).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1]
      : null;

    if (backgroundUrl) {
      const image = new Image();
      image.src = backgroundUrl;
      images.push(image);
    }

    let timer;

    try {

      await Promise.race([

        Promise.allSettled(

          images.map((image) =>

            Promise.resolve().then(
              () => image.decode?.()
            )

          )

        ),

        new Promise((resolve) => {

          timer = setTimeout(resolve, 3000);

        })

      ]);

    } finally {

      clearTimeout(timer);

    }

    return images.every(

      (image) =>

        image.complete &&
        image.naturalWidth > 0

    );

  }


  /* ========================================
     06 — ANIMATION DURATION
  ======================================== */

  function getAnimationDuration() {

    const value = getComputedStyle(stage)
      .getPropertyValue("--t")
      .trim();

    const duration = parseFloat(value);

    if (!Number.isFinite(duration)) {

      return 9000;

    }

    return value.endsWith("ms")

      ? duration

      : duration * 1000;

  }


  /* ========================================
     07 — START ANIMATION
  ======================================== */

  async function startAnimation() {

    if (

      !mobile.matches ||
      hasPlayed ||
      isPreparing

    ) return;

    cleanup();

    isPreparing = true;

    const currentGeneration = ++generation;

    const imagesReady = await preloadImages();

    if (

      currentGeneration !== generation ||
      !mobile.matches

    ) return;

    isPreparing = false;

    if (

      !imagesReady ||
      reducedMotion.matches

    ) {

      finishAnimation();

      return;

    }

    hasPlayed = true;

    scene.classList.remove("is-ready");

    scene.classList.add("is-playing");

    enableButton(false);

    finishTimer = setTimeout(

      finishAnimation,

      getAnimationDuration() + 200

    );

  }


  /* ========================================
     08 — WATCH VIEWPORT
  ======================================== */

  function observeScene() {

    if (!("IntersectionObserver" in window)) {

      startAnimation();

      return;

    }

    observer = new IntersectionObserver(

      (entries) => {

        const visible = entries.some(

          (entry) =>

            entry.isIntersecting &&
            entry.intersectionRatio >= 0.45

        );

        if (visible) {

          startAnimation();

        }

      },

      {
        threshold: 0.45
      }

    );

    observer.observe(stage);

  }


  /* ========================================
     09 — RESPONSIVE CONTROL
  ======================================== */

  function updateDevice() {

    generation++;

    cleanup();

    isPreparing = false;

    scene.classList.remove(

      "is-ready",
      "is-playing",
      "is-complete"

    );

    enableButton(true);


    /* Desktop and tablet */

    if (!mobile.matches) return;


    /* Already played or reduced motion */

    if (

      hasPlayed ||
      reducedMotion.matches

    ) {

      finishAnimation();

      return;

    }


    /* Prepare mobile scene */

    scene.classList.add("is-ready");

    enableButton(false);

    observeScene();

  }


  /* ========================================
     10 — ANIMATION END
  ======================================== */

  world.addEventListener(

    "animationend",

    (event) => {

      if (

        event.target === world &&

        event.animationName ===
          "waf-roadside-camera"

      ) {

        finishAnimation();

      }

    }

  );


  /* ========================================
     11 — DEVICE EVENTS
  ======================================== */

  mobile.addEventListener(

    "change",

    updateDevice

  );

  reducedMotion.addEventListener(

    "change",

    updateDevice

  );


  /* ========================================
     12 — INITIALIZE
  ======================================== */

  updateDevice();

}


/* Safe initialization */

if (document.readyState === "loading") {

  document.addEventListener(

    "DOMContentLoaded",

    initRoadsideAnimation,

    { once: true }

  );

} else {

  initRoadsideAnimation();

}

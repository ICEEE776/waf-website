
/* ========================================
   WAF — Cinematic Services Slider
   Desktop + Tablet + Mobile
   ======================================== */

const track = document.querySelector(".services-track");
const cards = document.querySelectorAll(".service-card");

const prev = document.querySelector(".services-prev");
const next = document.querySelector(".services-next");

const progress = document.querySelector(".services-progress-bar");
const progressWheel = document.querySelector(".services-progress-wheel");

if (track && cards.length) {

  const touchDevice = window.matchMedia(
    "(hover: none), (pointer: coarse)"
  );

  const autoFocus = window.matchMedia("(width < 1024px)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const isRTL = getComputedStyle(track).direction === "rtl";

  /* ========================================
     Slider Navigation
     ======================================== */

  function getScrollStep() {
    const gap = parseFloat(getComputedStyle(track).gap) || 0;
    return cards[0].offsetWidth + gap;
  }

  function scrollSlider(direction) {
    track.scrollBy({
      left: direction * getScrollStep(),
      behavior: reducedMotion.matches ? "auto" : "smooth",
    });
  }

  if (next) {
    next.addEventListener("click", () => {
      scrollSlider(isRTL ? -1 : 1);
    });
  }

  if (prev) {
    prev.addEventListener("click", () => {
      scrollSlider(isRTL ? 1 : -1);
    });
  }

  /* ========================================
     Progress Bar & Moving Tire
     ======================================== */

  function updateProgress() {
    const maxScroll = Math.max(
      0,
      track.scrollWidth - track.clientWidth
    );

    const rawScroll = isRTL
      ? -track.scrollLeft
      : track.scrollLeft;

    const currentScroll = Math.min(
      maxScroll,
      Math.max(0, rawScroll)
    );

    const ratio = maxScroll > 0
      ? currentScroll / maxScroll
      : 0;

    if (progress) {
      progress.style.width = "100%";
      progress.style.transform = "translateY(-50%)";
    }

    if (progressWheel) {
      const container = progressWheel.parentElement;

      const distance =
        container.clientWidth - progressWheel.offsetWidth;

      progressWheel.style.transform =
        `translate(${(isRTL ? -1 : 1) * ratio * distance}px, -50%)`;

      const wheelImage = progressWheel.querySelector("img");

      if (wheelImage) {
        wheelImage.style.transform =
          `rotate(${ratio * 720}deg)`;
      }
    }

    if (prev) {
      prev.disabled = currentScroll <= 2;
    }

    if (next) {
      next.disabled = currentScroll >= maxScroll - 2;
    }
  }

  track.addEventListener("scroll", updateProgress, {
    passive: true,
  });

  window.addEventListener("resize", updateProgress);

  /* ========================================
     Active Card Manager
     ======================================== */

  function activateCard(selectedCard) {
    cards.forEach((card) => {
      card.classList.toggle(
        "is-active",
        card === selectedCard
      );
    });
  }

  /* Center-card focus after native scrolling settles */
  let focusTimer;

  function focusCenteredCard() {
    if (!autoFocus.matches || !track.clientWidth) return;
    const bounds = track.getBoundingClientRect();
    const center = (bounds.left + bounds.right) / 2;
    let closest = null;
    let shortest = Infinity;
    cards.forEach(card => {
      const rect = card.getBoundingClientRect();
      const distance = Math.abs((rect.left + rect.right) / 2 - center);
      if (distance < shortest) {
        closest = card;
        shortest = distance;
      }
    });
    if (closest) activateCard(closest);
  }

  function scheduleCenterFocus() {
    clearTimeout(focusTimer);
    if (autoFocus.matches) {
      focusTimer = setTimeout(focusCenteredCard, 140);
    }
  }

  function syncFocusMode() {
    clearTimeout(focusTimer);
    track.classList.toggle("is-auto-focus", autoFocus.matches);
    if (autoFocus.matches) focusCenteredCard();
    else cards.forEach(card => card.classList.remove("is-active"));
    updateProgress();
  }

  track.addEventListener("scroll", scheduleCenterFocus, { passive: true });
  window.addEventListener("resize", scheduleCenterFocus);
  autoFocus.addEventListener("change", syncFocusMode);

  function deactivateCard(card) {
    if (!card.matches(":focus-within")) {
      card.classList.remove("is-active");
    }
  }

  /* ========================================
     Desktop — Cinematic Hover
     ======================================== */

  cards.forEach((card) => {

    card.addEventListener("pointerenter", (event) => {

      if (
        autoFocus.matches ||
        touchDevice.matches ||
        event.pointerType !== "mouse"
      ) {
        return;
      }

      activateCard(card);
    });

    card.addEventListener("pointerleave", (event) => {

      if (
        autoFocus.matches ||
        touchDevice.matches ||
        event.pointerType !== "mouse"
      ) {
        return;
      }

      deactivateCard(card);
    });

  });

  /* ========================================
     Mouse Drag
     ======================================== */

  let isDown = false;
  let isDragging = false;
  let suppressClick = false;

  let startX = 0;
  let startScroll = 0;

  track.addEventListener("pointerdown", (event) => {

    if (
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      event.target.closest("a, button")
    ) {
      return;
    }

    isDown = true;
    isDragging = false;

    startX = event.clientX;
    startScroll = track.scrollLeft;
  });

  window.addEventListener("pointermove", (event) => {

    if (!isDown) return;

    const distance = event.clientX - startX;

    if (Math.abs(distance) > 6) {

      isDragging = true;

      track.classList.add("is-dragging");

      track.style.scrollBehavior = "auto";
      track.style.scrollSnapType = "none";

      track.scrollLeft = startScroll - distance;
    }

  });

  function stopDragging() {

    if (!isDown) return;

    isDown = false;

    track.classList.remove("is-dragging");

    track.style.scrollBehavior = "";
    track.style.scrollSnapType = "";

    if (isDragging) {

      suppressClick = true;

      setTimeout(() => {
        suppressClick = false;
        isDragging = false;
      }, 150);
    }
  }

  window.addEventListener("pointerup", stopDragging);
  window.addEventListener("pointercancel", stopDragging);
  window.addEventListener("blur", stopDragging);

  track.addEventListener("dragstart", (event) => {
    event.preventDefault();
  });

  track.addEventListener("click", (event) => {

    if (suppressClick || isDragging) {
      event.preventDefault();
      event.stopPropagation();
    }

  }, true);

  /* ========================================
     Mobile — Touch Interaction
     ======================================== */

  cards.forEach((card) => {

    card.addEventListener("click", (event) => {

      if (suppressClick || isDragging) return;
      if (autoFocus.matches) {
        const link = event.target.closest("a");
        if (link && card.classList.contains("is-active")) return;
        if (link) event.preventDefault();
        const rect = card.getBoundingClientRect();
        const bounds = track.getBoundingClientRect();
        track.scrollBy({
          left: (rect.left + rect.right - bounds.left - bounds.right) / 2,
          behavior: reducedMotion.matches ? "auto" : "smooth"
        });
        scheduleCenterFocus();
        return;
      }
      if ((!touchDevice.matches && event.pointerType !== "touch") || suppressClick) {
        return;
      }

      const clickedLink = event.target.closest("a");

      // Active card: allow link navigation
      if (
        clickedLink &&
        card.classList.contains("is-active")
      ) {
        return;
      }

      // First tap: reveal details
      event.preventDefault();

      const wasActive =
        card.classList.contains("is-active");

      if (wasActive) {
        card.classList.remove("is-active");
      } else {
        activateCard(card);
      }

    });

  });

  /* ========================================
     Close Active Card
     ======================================== */

  document.addEventListener("click", (event) => {

    if (!autoFocus.matches && !event.target.closest(".service-card")) {

      cards.forEach((card) => {
        card.classList.remove("is-active");
      });

    }

  });

  /* ========================================
     Keyboard Interaction
     ======================================== */

  cards.forEach((card) => {

    card.addEventListener("keydown", (event) => {

      if (autoFocus.matches) return;
      if (
        event.key !== "Enter" &&
        event.key !== " "
      ) {
        return;
      }

      if (event.target.closest("a, button")) {
        return;
      }

      event.preventDefault();

      const wasActive =
        card.classList.contains("is-active");

      if (wasActive) {
        card.classList.remove("is-active");
      } else {
        activateCard(card);
      }

    });

  });


  /* ========================================
     Go to a card (dots + progress track)
     ======================================== */

  function goToCard(index) {
    const card = cards[Math.max(0, Math.min(cards.length - 1, index))];
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const bounds = track.getBoundingClientRect();
    track.scrollBy({
      left: (rect.left + rect.right - bounds.left - bounds.right) / 2,
      behavior: reducedMotion.matches ? "auto" : "smooth",
    });
  }

  /* Mobile dots: follow the card in view, tap to jump */

  const dots = [...document.querySelectorAll(".services-dot")];

  function setDot(index) {
    dots.forEach((dot, i) => {
      const on = i === index;
      dot.classList.toggle("is-active", on);
      if (on) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
  }

  dots.forEach((dot) => {
    dot.addEventListener("click", () => goToCard(Number(dot.dataset.index)));
  });

  if (dots.length && "IntersectionObserver" in window) {
    const seen = new Map();
    const dotObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => seen.set(entry.target, entry.intersectionRatio));
      let best = -1;
      let bestRatio = 0;
      cards.forEach((card, i) => {
        const r = seen.get(card) || 0;
        if (r > bestRatio) {
          bestRatio = r;
          best = i;
        }
      });
      if (best >= 0) setDot(best);
    }, { root: track, threshold: [0.25, 0.5, 0.75, 1] });
    cards.forEach((card) => dotObserver.observe(card));
  }

  /* Progress track (desktop): click anywhere to jump to that card */

  const progressTrack = document.querySelector(".services-progress");

  if (progressTrack) {
    progressTrack.addEventListener("click", (event) => {
      const r = progressTrack.getBoundingClientRect();
      let ratio = (event.clientX - r.left) / r.width;
      if (isRTL) ratio = 1 - ratio;
      goToCard(Math.round(Math.max(0, Math.min(1, ratio)) * (cards.length - 1)));
    });
  }

  /* ========================================
     Initialize Slider
     ======================================== */

  updateProgress();

  requestAnimationFrame(syncFocusMode);

  window.addEventListener("load", () => {
    updateProgress();
    scheduleCenterFocus();
  });

}

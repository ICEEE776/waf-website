/* Remember the language the visitor is reading, so "/" sends them back to it. */
try {
    localStorage.setItem("waf-lang", document.documentElement.lang);
} catch (error) {
    /* storage blocked: the root page falls back to the browser language */
}

/* ========================================
   WAF — Navigation System
   ======================================== */

const menuToggle = document.getElementById("menu-toggle");
const mobileMenu = document.getElementById("mobile-menu");
const scrim = document.getElementById("menu-scrim");
const header = document.getElementById("site-header");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* ========================================
   Mobile menu: half-width panel from the button side.
   Closes on the scrim, Esc, or a link. Locks page scroll while open.
   ======================================== */

if (menuToggle && mobileMenu && scrim && header) {
    let closeTimer = 0;

    const setLabel = (open) =>
        menuToggle.setAttribute(
            "aria-label",
            open ? menuToggle.dataset.labelClose || "" : menuToggle.dataset.labelOpen || ""
        );

    function openMenu() {
        clearTimeout(closeTimer);
        mobileMenu.hidden = false;
        scrim.hidden = false;
        void mobileMenu.offsetWidth; /* start the slide from the closed position */
        header.classList.add("menu-open");
        menuToggle.setAttribute("aria-expanded", "true");
        setLabel(true);
        document.documentElement.style.overflow = "hidden";
        const first = mobileMenu.querySelector("a");
        if (first) first.focus({ preventScroll: true });
    }

    function closeMenu(returnFocus = false) {
        if (menuToggle.getAttribute("aria-expanded") !== "true") return;
        header.classList.remove("menu-open");
        menuToggle.setAttribute("aria-expanded", "false");
        setLabel(false);
        document.documentElement.style.overflow = "";
        const hide = () => {
            mobileMenu.hidden = true;
            scrim.hidden = true;
        };
        if (reduceMotion.matches) hide();
        else closeTimer = setTimeout(hide, 340);
        if (returnFocus) menuToggle.focus();
    }

    menuToggle.addEventListener("click", () => {
        if (menuToggle.getAttribute("aria-expanded") === "true") closeMenu();
        else openMenu();
    });

    scrim.addEventListener("click", () => closeMenu());

    mobileMenu.querySelectorAll("a").forEach((link) =>
        link.addEventListener("click", () => closeMenu())
    );

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeMenu(true);
    });

    window.matchMedia("(max-width: 900px)").addEventListener("change", () => closeMenu());

    /* Back/forward cache (e.g. after switching language and coming back):
       never restore the page with the menu open. */
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) closeMenu();
    });
}

/* ========================================
   Desktop: indicator that slides behind the hovered link (200ms)
   and rests on the current one.
   ======================================== */

const pill = document.querySelector(".nav-pill");
const indicator = pill && pill.querySelector(".nav-indicator");

if (pill && indicator) {
    const links = [...pill.querySelectorAll(".nav-links a")];
    const rtl = document.documentElement.dir === "rtl";
    const active = () => links.find((a) => a.getAttribute("aria-current") === "page");

    function moveTo(link) {
        if (!link) {
            indicator.classList.remove("is-ready");
            return;
        }
        const p = pill.getBoundingClientRect();
        const r = link.getBoundingClientRect();
        /* distance from the inline-start edge of the pill */
        const x = rtl ? -(p.right - r.right) : r.left - p.left;
        indicator.style.setProperty("--ind-x", `${x}px`);
        indicator.style.setProperty("--ind-w", `${r.width}px`);
        indicator.classList.add("is-ready");
    }

    links.forEach((link) => {
        link.addEventListener("mouseenter", () => moveTo(link));
        link.addEventListener("focus", () => moveTo(link));
    });
    pill.addEventListener("mouseleave", () => moveTo(active()));
    pill.addEventListener("focusout", (e) => {
        if (!pill.contains(e.relatedTarget)) moveTo(active());
    });

    /* place it without animating on first paint / resize */
    const place = () => {
        indicator.style.transition = "none";
        moveTo(active());
        void indicator.offsetWidth;
        indicator.style.transition = "";
    };
    window.addEventListener("resize", place);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    place();
}


/* ========================================
   Adaptive Header
   ======================================== */

if (header) {

    let ticking = false;

    function updateHeader() {

        const headerHeight = header.offsetHeight;

        /* Scroll State */

        header.classList.toggle(
            "is-scrolled",
            window.scrollY > 30
        );

        /* Find Section Behind Header */

        const sections = document.querySelectorAll(
            ".hero, [data-header-theme]"
        );

        const probe = headerHeight + 2;

        let currentTheme = "dark";

        sections.forEach(section => {

            const rect = section.getBoundingClientRect();

            if (
                rect.top <= probe &&
                rect.bottom > probe
            ) {

                currentTheme = section.dataset.headerTheme === "light"
                    ? "light"
                    : "dark";
            }
        });

        header.classList.toggle(
            "is-light-section",
            currentTheme === "light"
        );

        ticking = false;
    }

    function requestHeaderUpdate() {

        if (!ticking) {
            requestAnimationFrame(updateHeader);
            ticking = true;
        }
    }

    window.addEventListener(
        "scroll",
        requestHeaderUpdate,
        { passive: true }
    );

    window.addEventListener(
        "resize",
        requestHeaderUpdate
    );

    window.addEventListener(
        "load",
        requestHeaderUpdate
    );

    updateHeader();
}

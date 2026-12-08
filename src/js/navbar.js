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
const menuClose = document.getElementById("menu-close");
const header = document.getElementById("site-header");

/* ========================================
   Language switch (AR | EN): keep the #hash of the page
   ======================================== */

const langLinks = document.querySelectorAll("[data-lang-link]");

function syncLangHash() {
    langLinks.forEach(link => {
        const url = new URL(link.href, location.href);
        url.hash = location.hash;
        link.href = url.pathname + url.search + url.hash;
    });
}

syncLangHash();
window.addEventListener("hashchange", syncLangHash);

/* ========================================
   Mobile menu: full-screen sheet
   ======================================== */

if (menuToggle && mobileMenu) {

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sheetQuery = window.matchMedia("(max-width: 900px)");
    const openLabel = menuToggle.getAttribute("aria-label");
    const focusable = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
    let hideTimer = null;
    let inertNodes = [];

    const isOpen = () => mobileMenu.classList.contains("is-open");

    function setInert(on) {
        if (on) {
            inertNodes = [...document.body.children].filter(el =>
                el !== mobileMenu && el.tagName !== "SCRIPT" && !el.inert
            );
            inertNodes.forEach(el => { el.inert = true; });
        } else {
            inertNodes.forEach(el => { el.inert = false; });
            inertNodes = [];
        }
    }

    function openMenu() {
        if (isOpen()) return;
        clearTimeout(hideTimer);
        mobileMenu.hidden = false;
        /* next frame, so the slide-in transition runs */
        requestAnimationFrame(() => {
            requestAnimationFrame(() => mobileMenu.classList.add("is-open"));
        });
        document.documentElement.classList.add("menu-locked");
        setInert(true);
        menuToggle.setAttribute("aria-expanded", "true");
        (menuClose || mobileMenu.querySelector(focusable))?.focus();
    }

    function closeMenu({ returnFocus = true } = {}) {
        if (!isOpen() && mobileMenu.hidden) return;
        mobileMenu.classList.remove("is-open");
        document.documentElement.classList.remove("menu-locked");
        setInert(false);
        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", openLabel);
        hideTimer = setTimeout(() => { mobileMenu.hidden = true; }, reduceMotion.matches ? 0 : 260);
        if (returnFocus) menuToggle.focus();
    }

    menuToggle.addEventListener("click", openMenu);
    menuClose?.addEventListener("click", () => closeMenu());

    mobileMenu.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", () => closeMenu({ returnFocus: false }));
    });

    document.addEventListener("keydown", event => {
        if (!isOpen()) return;

        if (event.key === "Escape") {
            event.preventDefault();
            closeMenu();
            return;
        }

        /* Focus trap */
        if (event.key === "Tab") {
            const items = [...mobileMenu.querySelectorAll(focusable)]
                .filter(el => el.offsetParent !== null);
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            } else if (!mobileMenu.contains(document.activeElement)) {
                event.preventDefault();
                first.focus();
            }
        }
    });

    /* Wider than the mobile layout: the sheet is not used */
    sheetQuery.addEventListener("change", event => {
        if (!event.matches) closeMenu({ returnFocus: false });
    });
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
            ".hero, .services, [data-header-theme]"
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

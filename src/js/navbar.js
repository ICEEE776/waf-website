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
const navLinks = document.getElementById("nav-links");
const header = document.getElementById("site-header");

/* ========================================
   Mobile Navigation
   ======================================== */

if (menuToggle && navLinks) {

    function closeMenu() {
        navLinks.classList.remove("is-open");

        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", menuToggle.dataset.labelOpen || "فتح القائمة");
    }

    menuToggle.addEventListener("click", () => {

        const isOpen = navLinks.classList.toggle("is-open");

        menuToggle.setAttribute(
            "aria-expanded",
            String(isOpen)
        );

        menuToggle.setAttribute(
            "aria-label",
            isOpen
                ? menuToggle.dataset.labelClose || "إغلاق القائمة"
                : menuToggle.dataset.labelOpen || "فتح القائمة"
        );
    });

    navLinks.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", closeMenu);
    });

    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {

            const wasOpen =
                navLinks.classList.contains("is-open");

            closeMenu();

            if (wasOpen) {
                menuToggle.focus();
            }
        }
    });

    window.matchMedia("(max-width: 900px)")
        .addEventListener("change", closeMenu);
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

/* Remember the language the visitor is reading, so "/" sends them back to it. */
try {
    localStorage.setItem("waf-lang", document.documentElement.lang);
} catch (error) {
    /* storage blocked: the root page falls back to the browser language */
}

/* ========================================
   WAF — Navigation
   ======================================== */

const header = document.getElementById("site-header");
const menu = document.getElementById("mobile-menu");
const menuToggle = document.getElementById("menu-toggle");
const menuClose = document.getElementById("menu-close");

/* ---------- AR | EN keeps the #section the visitor is on ---------- */

const langLinks = document.querySelectorAll("[data-lang-link]");

function syncLangHash() {
    langLinks.forEach((link) => {
        const url = new URL(link.href, location.href);
        url.hash = location.hash;
        link.href = url.pathname + url.search + url.hash;
    });
}

syncLangHash();
window.addEventListener("hashchange", syncLangHash);

/* ---------- Mobile / tablet menu (native <dialog>) ---------- */

if (menu && menuToggle && typeof menu.showModal === "function") {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let closeTimer = 0;

    function openMenu() {
        clearTimeout(closeTimer);
        menu.classList.remove("is-closing");
        menu.showModal();
        menuToggle.setAttribute("aria-expanded", "true");
    }

    /* Play the exit animation, then really close (focus returns to the toggle). */
    function closeMenu() {
        if (!menu.open || menu.classList.contains("is-closing")) return;
        menuToggle.setAttribute("aria-expanded", "false");
        if (reduceMotion.matches) {
            menu.close();
            return;
        }
        menu.classList.add("is-closing");
        closeTimer = setTimeout(() => {
            menu.classList.remove("is-closing");
            menu.close();
        }, 200);
    }

    menuToggle.addEventListener("click", openMenu);
    menuClose?.addEventListener("click", closeMenu);

    /* Escape: animate out instead of the instant native close */
    menu.addEventListener("cancel", (event) => {
        event.preventDefault();
        closeMenu();
    });

    /* Click on the dimmed backdrop (tablet side panel) */
    menu.addEventListener("click", (event) => {
        if (event.target === menu) closeMenu();
    });

    /* A link to a #section on this page: close first so the page can scroll */
    menu.querySelectorAll("a").forEach((link) => {
        link.addEventListener("click", () => {
            if (menu.open) menu.close();
            menuToggle.setAttribute("aria-expanded", "false");
        });
    });

    menu.addEventListener("close", () => menuToggle.setAttribute("aria-expanded", "false"));

    /* Desktop layout has the full menu: the dialog is not needed there */
    window.matchMedia("(min-width: 1100px)").addEventListener("change", (event) => {
        if (event.matches && menu.open) menu.close();
    });
}

/* ---------- Header colour follows the section under it ---------- */

if (header) {
    let ticking = false;

    function updateHeader() {
        const probe = header.offsetHeight + 2;
        let theme = "dark";

        header.classList.toggle("is-scrolled", window.scrollY > 30);

        document.querySelectorAll(".hero, .services, [data-header-theme]").forEach((section) => {
            const rect = section.getBoundingClientRect();
            if (rect.top <= probe && rect.bottom > probe) {
                theme = section.dataset.headerTheme === "light" ? "light" : "dark";
            }
        });

        header.classList.toggle("is-light-section", theme === "light");
        ticking = false;
    }

    function requestHeaderUpdate() {
        if (!ticking) {
            requestAnimationFrame(updateHeader);
            ticking = true;
        }
    }

    window.addEventListener("scroll", requestHeaderUpdate, { passive: true });
    window.addEventListener("resize", requestHeaderUpdate);
    window.addEventListener("load", requestHeaderUpdate);
    updateHeader();
}

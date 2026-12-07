/* ========================================
   WAF — Footer v2
   - fade from the colour of the section above
   - scroll reveal (fade + 16px up, 60ms stagger)
   - tilt + sheen on the glass card (mouse only)
   - back to top
   ======================================== */

const footer = document.querySelector(".site-footer");

if (footer) {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    /* Fade from the section above */

    function colourAbove() {
        let el = footer.previousElementSibling;
        while (el) {
            const last = el.lastElementChild && el.tagName === "MAIN" ? el.lastElementChild : el;
            const bg = getComputedStyle(last).backgroundColor;
            if (bg && bg !== "transparent" && !bg.endsWith(", 0)")) return bg;
            el = el.previousElementSibling;
        }
        return null;
    }

    const above = colourAbove();
    if (above) footer.style.setProperty("--footer-from", above);

    /* Scroll reveal */

    const items = footer.querySelectorAll("[data-reveal]");

    if (!reduceMotion.matches && "IntersectionObserver" in window) {
        footer.classList.add("sf-js");
        const io = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("is-visible");
                    io.unobserve(entry.target);
                }
            });
        }, { threshold: 0.15, rootMargin: "0px 0px -6% 0px" });
        items.forEach((item) => io.observe(item));
    }

    /* Tilt + sheen on the main card */

    const card = footer.querySelector("[data-tilt]");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

    if (card && finePointer.matches && !reduceMotion.matches) {
        let frame = 0;
        card.addEventListener("pointermove", (event) => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const r = card.getBoundingClientRect();
                const x = (event.clientX - r.left) / r.width;
                const y = (event.clientY - r.top) / r.height;
                card.style.setProperty("--ry", `${(x - 0.5) * 6}deg`);
                card.style.setProperty("--rx", `${(0.5 - y) * 6}deg`);
                card.style.setProperty("--mx", `${x * 100}%`);
                card.style.setProperty("--my", `${y * 100}%`);
                card.classList.add("is-tilting");
            });
        });
        card.addEventListener("pointerleave", () => {
            cancelAnimationFrame(frame);
            card.style.setProperty("--rx", "0deg");
            card.style.setProperty("--ry", "0deg");
            card.classList.remove("is-tilting");
        });
    }

    /* Back to top */

    footer.querySelectorAll(".sf-top").forEach((button) => button.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: reduceMotion.matches ? "auto" : "smooth" });
    }));
}

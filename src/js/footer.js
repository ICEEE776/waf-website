/* ========================================
   WAF — Footer v5: reveal the glass card on scroll
   (fade + 16px up). Off when reduced motion is on.
   ======================================== */

const footer = document.querySelector(".site-footer");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

if (footer && !reduceMotion.matches && "IntersectionObserver" in window) {
    footer.classList.add("ft-js");
    const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                entry.target.classList.add("is-visible");
                io.unobserve(entry.target);
            }
        });
    }, { threshold: 0.12 });
    footer.querySelectorAll("[data-reveal]").forEach((el) => io.observe(el));
}

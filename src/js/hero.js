
import gsap from 'gsap';

const hero = document.querySelector('.hero');

if (hero) {

    const slides = [...hero.querySelectorAll('.hero-slide')];
    const dots = [...hero.querySelectorAll('.hero-dot')];

    const currentLabel = document.getElementById('hero-current');
    const totalLabel = document.getElementById('hero-total');
    const pauseButton = document.getElementById('hero-pause');

    const motionPreference = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
    );

    let currentSlide = 0;
    let timer = null;
    let isPaused = motionPreference.matches;

    const slideDuration = 7000;


    // Status bar / header colour follows the current slide.
    // Each slide stores the colour at the top of its image per screen size.

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    const tabletQuery = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
    const mobileQuery = window.matchMedia('(max-width: 767px)');
    let themeFrame = 0;

    function slideColor(slide) {
        const key = mobileQuery.matches ? 'colorMobile'
            : tabletQuery.matches ? 'colorTablet'
            : 'colorDesktop';
        return slide.dataset[key];
    }

    const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const toHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

    function applyHeroColor() {
        const color = slideColor(slides[currentSlide]);
        if (!color) return;

        document.documentElement.style.setProperty('--hero-color', color);

        if (!themeMeta) return;

        // theme-color can't use CSS transitions, so ease it over 0.5s here
        cancelAnimationFrame(themeFrame);
        const from = toRgb(themeMeta.content.length === 7 ? themeMeta.content : color);
        const to = toRgb(color);
        const start = performance.now();
        const duration = motionPreference.matches ? 0 : 500;

        const step = now => {
            const p = duration ? Math.min(1, (now - start) / duration) : 1;
            const e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            themeMeta.content = toHex(from.map((v, i) => v + (to[i] - v) * e));
            if (p < 1) themeFrame = requestAnimationFrame(step);
        };
        themeFrame = requestAnimationFrame(step);
    }

    mobileQuery.addEventListener('change', applyHeroColor);
    tabletQuery.addEventListener('change', applyHeroColor);

    totalLabel.textContent = String(slides.length).padStart(2, '0');

    // Cinematic animations

    function animateSlide(index) {

        const slide = slides[index];
        const image = slide.querySelector('.hero-image');

        const elements = slide.querySelectorAll(
            '.hero-eyebrow, .hero-title, ' +
            '.hero-description, .hero-actions'
        );

        gsap.killTweensOf(image);
        gsap.killTweensOf(elements);

        if (motionPreference.matches) {
            gsap.set(image, { scale: 1 });
            gsap.set(elements, { opacity: 1, y: 0 });
            return;
        }

        // Cinematic image zoom

        gsap.fromTo(
            image,
            {
                scale: 1
            },
            {
                scale: 1.08,
                duration: 9,
                ease: 'none'
            }
        );

        // Content animation

        gsap.fromTo(
            elements,
            {
                opacity: 0,
                y: 35
            },
            {
                opacity: 1,
                y: 0,
                duration: 1.1,
                stagger: 0.15,
                ease: 'power3.out',
                delay: 0.2
            }
        );
    }

    // Change active slide

    function showSlide(index) {

        currentSlide = (index + slides.length) % slides.length;

        slides.forEach((slide, i) => {

            const active = i === currentSlide;

            slide.classList.toggle('is-active', active);
            slide.setAttribute('aria-hidden', String(!active));
            slide.inert = !active;

            if (!active) {
                gsap.killTweensOf(
                    slide.querySelector('.hero-image')
                );
            }
        });

        dots.forEach((dot, i) => {

            const active = i === currentSlide;

            dot.classList.toggle('is-active', active);
            dot.setAttribute('aria-pressed', String(active));
        });

        currentLabel.textContent =
            String(currentSlide + 1).padStart(2, '0');

        animateSlide(currentSlide);
        applyHeroColor();
    }

    // Automatic transitions

    function stopSlider() {
        clearInterval(timer);
        timer = null;
    }

    function startSlider() {

        stopSlider();

        if (
            !isPaused &&
            !document.hidden &&
            slides.length > 1 &&
            !hero.matches(':focus-within')
        ) {
            timer = setInterval(() => {
                showSlide(currentSlide + 1);
            }, slideDuration);
        }
    }

    function updatePauseButton() {

        pauseButton.textContent = isPaused ? '▶' : 'II';

        pauseButton.setAttribute(
            'aria-label',
            isPaused
                ? pauseButton.dataset.labelPlay || 'تشغيل الانتقال التلقائي'
                : pauseButton.dataset.labelPause || 'إيقاف الانتقال التلقائي'
        );
    }

    // Manual navigation

    dots.forEach(dot => {

        dot.addEventListener('click', () => {

            showSlide(Number(dot.dataset.slide));
            startSlider();
        });
    });

    pauseButton.addEventListener('click', () => {

        isPaused = !isPaused;

        updatePauseButton();

        if (isPaused) {
            stopSlider();
        } else {
            startSlider();
        }
    });

    // Pause when keyboard focus enters the slider

    hero.addEventListener('focusin', stopSlider);

    hero.addEventListener('focusout', event => {
        if (!hero.contains(event.relatedTarget)) {
            setTimeout(startSlider, 0);
        }
    });

    // Pause when browser tab is hidden

    document.addEventListener('visibilitychange', () => {

        if (document.hidden) {
            stopSlider();
        } else {
            startSlider();
        }
    });

    // Respect reduced motion preference

    motionPreference.addEventListener('change', () => {

        isPaused = motionPreference.matches;

        updatePauseButton();
        animateSlide(currentSlide);
        startSlider();
    });

    // Initialize

    updatePauseButton();
    showSlide(0);
    startSlider();
}


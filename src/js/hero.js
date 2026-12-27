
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

    const tabletQuery = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
    const mobileQuery = window.matchMedia('(max-width: 767px)');

    function slideColor(slide) {
        const key = mobileQuery.matches ? 'colorMobile'
            : tabletQuery.matches ? 'colorTablet'
            : 'colorDesktop';
        return slide.dataset[key];
    }


    function applyHeroColor() {
        const color = slideColor(slides[currentSlide]);
        if (!color) return;

        // edges.js turns this into the status bar / page-edge colour
        document.documentElement.style.setProperty('--hero-color', color);
        window.dispatchEvent(new CustomEvent('waf:hero-color', { detail: color }));
    }

    mobileQuery.addEventListener('change', applyHeroColor);
    tabletQuery.addEventListener('change', applyHeroColor);

    totalLabel.textContent = String(slides.length).padStart(2, '0');

    // Cinematic animations

    function animateSlide(index, firstPaint = false) {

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
                // The first slide is the page's largest paint: never hide it.
                opacity: firstPaint ? 1 : 0,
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

    // Pictures of the other slides wait until the page has loaded.

    function loadPicture(slide) {
        // <source> first, so the <img> never fetches the wrong size
        slide.querySelectorAll('[data-srcset]').forEach(el => {
            el.srcset = el.dataset.srcset;
            delete el.dataset.srcset;
        });
        slide.querySelectorAll('[data-src]').forEach(el => {
            el.src = el.dataset.src;
            delete el.dataset.src;
        });
    }

    const loadAllPictures = () => slides.forEach(loadPicture);

    if (document.readyState === 'complete') {
        loadAllPictures();
    } else {
        window.addEventListener('load', loadAllPictures, { once: true });
    }

    // Change active slide

    function showSlide(index, firstPaint = false) {

        currentSlide = (index + slides.length) % slides.length;
        loadPicture(slides[currentSlide]);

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

        animateSlide(currentSlide, firstPaint);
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
    showSlide(0, true);
    startSlider();
}


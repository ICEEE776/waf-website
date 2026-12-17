# _archive

Old files kept for reference during the move to Astro (step 1).
Nothing here is built or served. Delete once the new structure is approved.

- `legacy-pages/` — the original Vite `index.html` (now split into Astro components), the three empty pages, and the old `vite.config.js`.
- `vite-template/` — files left over from the default Vite starter (counter, logos, starter CSS, favicon, icons).
- `empty-stubs/` — empty JS/CSS files that were never filled in.
- `legacy-components/services-slider.js` and `legacy-components/service-card.astro` — the old services slider and card. No page imported them (moved 2026-12-17, services pages work).
- `services-catalog.md` — the original services catalog (source of `src/data/services-catalog.json`), moved 2026-12-17.

- `data/services-catalog.json`, `data/services-catalog.js` — the seven-area catalog, archived 2026-12-17 after the WhatsApp bot moved to `src/data/service-pages.json`. `legacy-components/svc-availability.astro` read it and was no longer used.

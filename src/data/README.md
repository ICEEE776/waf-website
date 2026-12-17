# Site data (single source of truth)

Every page reads service pages and branches from these files. Nothing is typed twice.

| File | What it holds |
|---|---|
| `site.json` | Company name, phone number, logo, site URL |
| `service-pages.json` | The nine service pages (`/services/<slug>/`): title, H1, meta description, intro, sections, FAQ, related pages, research sources. Read through `service-pages.js`, which stops the build on a broken link, a one-language text, or any mention of towing, fuel delivery or lockout. |
| `categories.json` | The service cards on the home page; `page` is the service page each card opens. |
| `branches.json` | The real branches (six so far, in order): `id`, `slug`, `number`, `district`, `name`, `address`, `mapsUrl`, `lat`, `lng` |

## Rules

- `slug` is lowercase English with hyphens. It becomes the link, e.g. `/ar/services/tires/`.
- Which service pages a branch offers will be written **only** in `branches.json` (`services`, a list of service page slugs). No branch has it yet, so no per-branch services, phone or hours are shown.
  The list of branches for a service is worked out from that automatically.
- Every text field has both `ar` and `en`.
- `src/data/index.js` checks the links when the site builds: an unknown service page
  slug in `categories.json` or `branches.json` stops the build with a clear error.

## Placeholder data

Entries with `"placeholder": true` are samples that only show the shape.
Replace them with the real list (50+ services, 30+ branches), then remove the flag.

## Added on the apple-style branch

| File / field | What it holds |
|---|---|
| `site.json` → `foundedYear`, `branchCountLabel` | `{ value, ar, en }` — the line under the hero and the About counters |
| `site.json` → `mapAttribution` | Map credit shown in the footer |
| `branches.json` | `{ _comment, branches: [...] }`. Each branch: `id` (`branch-N`), `slug`, `number` (1..n, the order shown), `district{ar,en}`, `name{ar,en}` ("فرع 3 – حي النرجس" / "Branch 3 – Al-Narjis"), `address{ar,en}`, `mapsUrl` (the Directions button, new tab), `lat`/`lng` (read from mapsUrl; both `null` when not read yet: no map pin, never guessed). The build checks all of this. The earlier test branches are in `_archive/data/branches-placeholder.json` |
| `public/maps/riyadh.pmtiles` | Self-hosted Riyadh basemap (Protomaps build, bbox 46.35,24.35,47.10,25.05, maxzoom 14). Map data © OpenStreetMap contributors |
| `about.json` | Placeholder About texts (`placeholder: true`) |
| `brands.json` | Brands marquee, and the brand lists on the tires and batteries pages (`confirmed: true` only, `nameAr` on Arabic pages). Text placeholder until `logo` is set to an image path |

## Old services data

The old seven-area catalog (`services-catalog.json` and `services-catalog.js`) moved to `_archive/data/` on 2026-12-17, once the WhatsApp bot switched to `service-pages.json`. Its source, `services-catalog.md`, is in `_archive/`; `services.json` is `_archive/legacy-components/services-v1.json`.

`site.json` → `contact` is the only place for phone numbers, WhatsApp and email (read through `contact.js`).

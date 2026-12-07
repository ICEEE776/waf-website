# Site data (single source of truth)

Every page reads services and branches from these files. Nothing is typed twice.

| File | What it holds |
|---|---|
| `site.json` | Company name, phone number, logo, site URL |
| `categories.json` | Service categories (the 6 cards on the home page). Real content. |
| `services.json` | Every service: `id`, `category`, `name`, `description` (ar + en) |
| `branches.json` | Every branch: `id`, `name`, `district`, `mapsUrl`, `location`, `phone`, `hours`, and `services` (list of service ids) |

## Rules

- `id` is lowercase English with hyphens. It becomes the link, e.g. `/ar/services/#tire-replacement`.
- Which services a branch offers is written **only** in `branches.json` (`services`).
  The list of branches for a service is worked out from that automatically.
- Every text field has both `ar` and `en`.
- `src/data/index.js` checks the links when the site builds: an unknown category or
  service id stops the build with a clear error.

## Placeholder data

Entries with `"placeholder": true` are samples that only show the shape.
Replace them with the real list (50+ services, 30+ branches), then remove the flag.

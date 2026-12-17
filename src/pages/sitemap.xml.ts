// sitemap.xml — full list from src/data/sitemap.xml, or an empty urlset while indexing is paused.
import { searchIndexingEnabled } from "../data/indexing.js";
import fullSitemap from "../data/sitemap.xml?raw";

const emptySitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>
`;

export function GET() {
  return new Response(searchIndexingEnabled ? fullSitemap : emptySitemap, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}

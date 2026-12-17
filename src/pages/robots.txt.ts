// robots.txt — never Disallow while paused: crawlers must reach pages to see noindex.
import { searchIndexingEnabled } from "../data/indexing.js";

export function GET() {
  const lines = ["User-agent: *", "Allow: /"];
  if (searchIndexingEnabled) lines.push("", "Sitemap: https://waf.sa/sitemap.xml");
  return new Response(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/* WAF — Search-engine indexing switch.
   false = indexing paused while the site is still being finished:
     - every page gets <meta name="robots" content="noindex, nofollow">
     - robots.txt stays crawlable (no Disallow, so Google can see the noindex)
       but drops the Sitemap line
     - /sitemap.xml is served empty
   true  = normal indexing (meta removed, Sitemap line and full sitemap back).

   To turn indexing back on: set this to true AND delete the
   "X-Robots-Tag" header block in vercel.json, then deploy. */
export const searchIndexingEnabled = false;

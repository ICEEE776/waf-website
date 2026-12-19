/* WAF — Build flags.
   "Sample data" badges show in `astro dev` and wherever
   PUBLIC_SHOW_PLACEHOLDER_BADGES=true is set at build time
   (set it only in the Vercel Preview environment). Production hides them. */
export const showPlaceholderBadges =
  import.meta.env.DEV || import.meta.env.PUBLIC_SHOW_PLACEHOLDER_BADGES === "true";

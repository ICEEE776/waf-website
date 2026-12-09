/* WAF — Build flags.
   "Sample data" badges show in `astro dev` and wherever
   PUBLIC_SHOW_PLACEHOLDER_BADGES=true is set at build time
   (netlify.toml sets it for deploy previews only). Production hides them. */
export const showPlaceholderBadges =
  import.meta.env.DEV || import.meta.env.PUBLIC_SHOW_PLACEHOLDER_BADGES === "true";

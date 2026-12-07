import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://waf.sa",

  i18n: {
    locales: ["ar", "en"],
    defaultLocale: "ar",
    routing: {
      prefixDefaultLocale: true,
      redirectToDefaultLocale: false,
    },
  },

  server: {
    host: "localhost",
    port: 5173,
  },

  vite: {
    plugins: [tailwindcss()],
  },
});

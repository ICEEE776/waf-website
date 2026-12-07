
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [tailwindcss()],

  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
  },

  build: {
    outDir: 'dist',
    sourcemap: false,

    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        branches: resolve(import.meta.dirname, 'branches.html'),
        about: resolve(import.meta.dirname, 'about.html'),
        mobileService: resolve(import.meta.dirname, 'mobile-service.html'),
      },
    },
  },
});


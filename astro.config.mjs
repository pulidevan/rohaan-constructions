// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const EXCLUDE = ['/lp/', '/thank-you', '/404'];

// Hostinger (default): site at the domain root. GitHub Pages: set SITE_URL and BASE_PATH (see .github/workflows/pages.yml).
export default defineConfig({
  site: process.env.SITE_URL || 'https://www.rohaanconstructions.com',
  base: process.env.BASE_PATH || '/',
  output: 'static',
  trailingSlash: 'always',
  compressHTML: true,
  build: {
    format: 'directory',
    inlineStylesheets: 'always',
    assets: '_astro',
  },
  integrations: [
    sitemap({ filter: (page) => !EXCLUDE.some((p) => page.includes(p)) }),
  ],
  devToolbar: { enabled: false },
  vite: {
    build: {
      rollupOptions: {
        // Silence one known warning that comes from Astro's own internals (unused imports in node_modules/astro), not from this project.
        onwarn(warning, warn) {
          if (warning.code === 'UNUSED_EXTERNAL_IMPORT' && String(warning.ids ?? warning.id ?? warning.message).includes('node_modules/astro')) return;
          warn(warning);
        },
      },
    },
  },
});

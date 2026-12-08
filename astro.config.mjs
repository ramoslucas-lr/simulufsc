import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';

const site = process.env.SITE_URL ?? 'https://ramoslucas-lr.github.io';
const base = process.env.BASE_PATH ?? '/cagrufsc';

export default defineConfig({
  site,
  base,
  output: 'static',
  integrations: [svelte()],
  build: {
    inlineStylesheets: 'auto',
  },
  vite: {
    build: {
      target: 'es2022',
    },
    worker: {
      format: 'es',
    },
  },
});

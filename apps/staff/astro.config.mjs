// @ts-check

import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

const serverRouter = '\0staff-router';

export default defineConfig({
  site: 'https://staff.blackboxrecordsathens.com',
  base: '/',
  output: 'static',
  build: { inlineStylesheets: 'always' },
  integrations: [react()],
  vite: {
    plugins: [
      // Astro inlines the CSS of every module a page can reach, dynamic imports included. The Staff router and its
      // screens run in the browser only, so the server render gets an empty router and each page keeps only its own
      // screen's CSS.
      {
        name: 'staff-client-only-router',
        enforce: 'pre',
        resolveId(source) {
          return source === './staff-router' && this.environment.config.consumer === 'server' ? serverRouter : null;
        },
        load(id) {
          return id === serverRouter ? 'export const startStaffRouter = () => () => {};' : null;
        },
      },
      tailwindcss(),
    ],
  },
});

// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import robotsTxt from 'astro-robots-txt';

/**
 * REDIRECTS ARE NOT HERE — they are in vercel.json.
 *
 * This is where you would reasonably look for them, so: the legacy URLs from
 * the WordPress site are kept so inbound links and rankings survive the move,
 * and they cannot live in Astro's `redirects` because Astro emits each one as
 * a real file in dist/. The old site used mixed case, and /about/KJ-Sinclair
 * and /about/kj-sinclair cannot both exist as files on a case-insensitive
 * filesystem, which is what this is built on. Vercel matches case-sensitively
 * and issues a real 308, so both forms work and neither becomes a file.
 *
 * They do NOT fire under `npm run preview`: the host handles them, not the
 * build. The only way to see them work is a deployment.
 *
 * Two of them are not people. The live site reaches its service content by
 * two paths — /service (and /services, which this site already answers) and
 * /machine-repair-par, the "Service" item in its top navigation. Both now
 * land on /services, which carries the machine service section and the way
 * through to /services/request. Without them, the one route a customer has
 * for reporting a broken machine 404s the day the domain is cut over.
 *
 * (This note used to be a "_comment_redirects" key inside vercel.json itself.
 * Vercel's schema sets additionalProperties:false, so that key failed the
 * deployment before the build even started. JSON has no comments; prose about
 * a config file has to live outside it. scripts/check-vercel-json.mjs now
 * catches that class of mistake locally.)
 */
export default defineConfig({
  site: 'https://www.pittmanindustrial.com',
  output: 'static',

  integrations: [sitemap(), robotsTxt()],

  fonts: [
    {
      provider: fontProviders.google(),
      name: 'Oswald',
      cssVariable: '--font-display',
      weights: ['400', '600', '700'],
      styles: ['normal'],
    },
    {
      provider: fontProviders.google(),
      name: 'Inter',
      cssVariable: '--font-body',
      weights: ['400', '500', '700'],
      styles: ['normal'],
    },
  ],

  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'viewport',
  },

  vite: {
    plugins: [tailwindcss()],
    build: {
      cssMinify: 'lightningcss',
    },
  },
});

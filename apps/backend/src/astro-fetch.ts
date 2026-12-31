// The adapter imports virtual modules that only exist in the Astro Worker build.
export { astro, FetchState } from 'astro/fetch';
export { cf, finalize } from '@astrojs/cloudflare/fetch';

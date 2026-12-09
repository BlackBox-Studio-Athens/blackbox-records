import { startEarlyRead } from '../lib/early-reads';

// The same base as getInternalStockApiBaseUrl; importing that module would make this first read wait for its chunks.
const base = (import.meta.env.PUBLIC_BACKEND_BASE_URL ?? '').trim().replace(/\/+$/, '');

/**
 * A full page load starts the screen's first read from the page script, so the read does not wait for the screen's
 * lazy code. Each URL equals the one the screen's own read builds, so the screen takes this read instead. Overview
 * reads from its eager page code already and has no budget room for this script.
 */
export function startPageRead({ pathname, search }: Location) {
  const params = new URLSearchParams(search);
  const workspace = (query: Record<string, string>) =>
    startEarlyRead(`${base}/_emdash/api/blackbox/workspace?${new URLSearchParams(query)}`, { 'X-EmDash-Request': '1' });
  const [collection, id, cursor] = [params.get('collection'), params.get('id'), params.get('cursor')];
  if (pathname === '/content/' && id && (collection === 'releases' || collection === 'distro'))
    workspace({ view: 'record', collection, id });
  else if (pathname === '/review/')
    workspace({
      view: 'changes',
      scope: params.get('scope') ?? 'all',
      q: params.get('q') ?? '',
      limit: '25',
      ...(cursor ? { cursor } : {}),
    });
  else if (pathname === '/stock/' && !params.has('variantId')) {
    // As buildInternalStockApiUrl: the inventory read's keys in order, empty values left out.
    const query = new URLSearchParams();
    for (const [key, value] of [
      ['q', params.get('q')],
      ['area', params.get('area') ?? 'all'],
      ['format', params.get('format')],
      ['cursor', cursor],
    ] as const)
      if (value) query.set(key, value);
    startEarlyRead(`${base}/api/internal/inventory${query.size ? `?${query}` : ''}`);
  }
}

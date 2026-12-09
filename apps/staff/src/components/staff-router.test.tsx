import { afterEach, expect, test, vi } from 'vitest';
import { openStaffPage } from '../lib/staff-navigation';
import { startStaffRouter } from './staff-router';

vi.mock('./stats/StatsWorkspace', () => ({ default: () => null }));
afterEach(() => vi.unstubAllGlobals());

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a screen read the browser cancels for a page load it started never reloads over that page load', async () => {
  const location = Object.assign(new URL('https://staff.example/'), { reload: vi.fn() });
  const write = (state: unknown, _title: string, url?: string | URL | null) => {
    history.state = state;
    if (url) location.href = new URL(url, location.origin).href;
  };
  const history = { state: null as unknown, pushState: write, replaceState: write };
  const events = new EventTarget();
  const storage = new Map<string, string>();
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', history);
  vi.stubGlobal('window', Object.assign(events, { confirm: () => true }));
  vi.stubGlobal('document', { activeElement: null, querySelectorAll: () => [] });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  let failRead: (error: Error) => void = () => {};
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise((_resolve, reject) => (failRead = reject))),
  );
  const stop = startStaffRouter(vi.fn());
  try {
    // Firefox cancels the document's reads as soon as a page load starts, after beforeunload.
    openStaffPage('/stats/');
    events.dispatchEvent(new Event('beforeunload'));
    failRead(new TypeError('NetworkError when attempting to fetch resource.'));
    await settle();
    expect(location.reload).not.toHaveBeenCalled();
    // A screen that fails while the page stays still loads as a page.
    openStaffPage('/stats/');
    failRead(new TypeError('NetworkError when attempting to fetch resource.'));
    await settle();
    expect(location.reload).toHaveBeenCalledTimes(1);
  } finally {
    stop();
  }
});

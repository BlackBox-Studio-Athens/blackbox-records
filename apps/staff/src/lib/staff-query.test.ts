import type * as React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The tests run without a DOM, so the hook's effect runs at once and its cleanup is kept here.
const effect = vi.hoisted(() => ({ cleanup: undefined as void | (() => void) }));
vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useRef: <T>(current: T) => ({ current }),
  useEffect: (run: () => void | (() => void)) => {
    effect.cleanup = run();
  },
}));

const { staffQueries, useStaffRead } = await import('./staff-query');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval, clearInterval }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
  effect.cleanup?.();
  staffQueries.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const returnToTab = async () => {
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(0);
};

it('reads again on return only after the return interval, once per interval', async () => {
  const read = vi.fn(async () => {});
  useStaffRead(['return-read'], read, { returnEvery: 60_000 });

  await vi.advanceTimersByTimeAsync(59_000);
  await returnToTab();
  expect(read).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1_000);
  await returnToTab();
  expect(read).toHaveBeenCalledTimes(1);
});

it('does not read on return when the read is turned off', async () => {
  const read = vi.fn(async () => {});
  useStaffRead(['return-read-off'], read, { enabled: false, returnEvery: 60_000 });

  await vi.advanceTimersByTimeAsync(61_000);
  await returnToTab();
  expect(read).not.toHaveBeenCalled();
});

import { expect, test, vi } from 'vitest';
import { cachedData, freshData, freshOnly, writeFromFresh, type ScreenData } from './staff-query';

test('a write cannot start from cached data; it starts once the new read is fresh', async () => {
  const write = vi.fn(async (stock: { revision: number }) => stock.revision);
  const shown: ScreenData<{ revision: number }> = cachedData(freshData({ revision: 4 }, 1));
  expect(freshOnly(shown)).toBeNull();
  // @ts-expect-error Cached data is not fresh data, so the write is refused by its type.
  await expect(writeFromFresh(shown, write)).rejects.toThrow('Wait for the latest read');
  expect(write).not.toHaveBeenCalled();
  const read = freshOnly<{ revision: number }>(freshData({ revision: 5 }));
  expect(read).not.toBeNull();
  await expect(writeFromFresh(read!, write)).resolves.toBe(5);
});

import { expect, it, vi } from 'vitest';
import { headingFocus } from './heading-focus';

it('focuses the record heading once the lazy record page mounts it, and only once', () => {
  const heading = { current: null as { focus(): void } | null };
  const focus = headingFocus(heading);
  focus.request();
  const node = { focus: vi.fn() };
  focus.mounted(node);
  expect(node.focus).toHaveBeenCalledTimes(1);
  focus.mounted(null);
  focus.mounted(node);
  expect(node.focus).toHaveBeenCalledTimes(1);
  focus.request();
  expect(node.focus).toHaveBeenCalledTimes(2);
});

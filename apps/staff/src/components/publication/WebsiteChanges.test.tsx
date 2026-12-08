import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import WebsiteChanges from './WebsiteChanges';

// The first render runs every state initializer, so a value read before it is declared fails here.
it('mounts Review changes before any read', () => {
  const html = renderToStaticMarkup(<WebsiteChanges base="" />);
  expect(html).toContain('Review changes');
  expect(html).toContain('0 selected');
});

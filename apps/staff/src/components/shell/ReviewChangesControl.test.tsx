import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SidebarProvider } from '../ui/sidebar';
import ReviewChangesControl, { reviewChangesState } from './ReviewChangesControl';

describe('ReviewChangesControl', () => {
  it('stays a status, not a link, until the count read answers', () => {
    const html = renderToStaticMarkup(
      <SidebarProvider>
        <ReviewChangesControl overview={false} current={false} />
      </SidebarProvider>,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('Checking changes…');
    expect(html).not.toContain('href="/review/"');
  });
});

describe('reviewChangesState', () => {
  it('shows a lower bound with a plus and keeps a zero lower bound reachable as unconfirmed', () => {
    expect(reviewChangesState({ kind: 'ready', value: { total: false, atLeast: 26 } }, false)).toEqual({
      kind: 'some',
      label: '26+',
    });
    expect(reviewChangesState({ kind: 'ready', value: { total: false, atLeast: 0 } }, false)).toEqual({
      kind: 'unconfirmed',
    });
    expect(reviewChangesState({ kind: 'ready', value: { total: true, count: 0 } }, false)).toEqual({ kind: 'none' });
    expect(reviewChangesState(undefined, true)).toEqual({ kind: 'unconfirmed' });
  });
});

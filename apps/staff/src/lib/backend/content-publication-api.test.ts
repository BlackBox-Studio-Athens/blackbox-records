import { afterEach, expect, it, vi } from 'vitest';
import {
  ContentPublicationError,
  readContentPublications,
  readPublicationReview,
  publishSavedContent,
} from './content-publication-api';

afterEach(() => vi.unstubAllGlobals());

it('retries the same publication identity after a lost response and reads server-owned status', async () => {
  const input = {
    id: 'request-one',
    records: [{ collection: 'artists', recordId: 'artist-one', expectedRevision: 'revision-one' }],
  };
  const publication = { id: input.id, status: 'pending', requestedAt: 123 };
  let first = true;
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe(
      init.method === 'POST' ? '/_emdash/api/blackbox/content-publications' : '/_emdash/api/blackbox/publications',
    );
    expect(init.credentials).toBe('same-origin');
    expect(init.cache).toBe('no-store');
    if (init.method === 'POST') {
      expect(JSON.parse(String(init.body))).toEqual(input);
      expect(init.headers).toMatchObject({ 'X-EmDash-Request': '1', 'Content-Type': 'application/json' });
      if (first) {
        first = false;
        throw new TypeError('Lost reply');
      }
      return Response.json(publication, { status: 202 });
    }
    return Response.json({ items: [publication] });
  });
  vi.stubGlobal('fetch', fetch);
  await expect(publishSavedContent('', input)).rejects.toThrow('Lost reply');
  expect(await publishSavedContent('', input)).toEqual(publication);
  expect(await readContentPublications('')).toEqual({ items: [publication] });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('preserves a publication conflict status so the form can stop retrying a stale request', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            type: '/problems/publication_conflict',
            title: 'Publication conflict.',
            status: 409,
            detail: 'The publication request conflicts with another request.',
            code: 'publication_conflict',
            error: 'REVISION_NOT_PUBLISHED',
          }),
          { status: 409, headers: { 'content-type': 'application/problem+json' } },
        ),
    ),
  );
  await expect(
    publishSavedContent('', {
      id: 'request-one',
      records: [{ collection: 'artists', recordId: 'artist-one', expectedRevision: 'old-revision' }],
    }),
  ).rejects.toMatchObject({
    status: 409,
    code: 'publication_conflict',
    message: 'The publication request conflicts with another request.',
  });
});

it.each([readPublicationReview, publishSavedContent])('keeps the typed rejection and safe detail', async (request) => {
  const detail = 'A selected draft changed. Review its latest saved version.';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        {
          type: '/problems/selected_draft_changed',
          code: 'selected_draft_changed',
          detail,
        },
        { status: 409 },
      ),
    ),
  );
  const failure = request('', {
    id: 'request-one',
    records: [{ collection: 'artists', recordId: 'artist-one', expectedRevision: 'old-revision' }],
  });
  await expect(failure).rejects.toBeInstanceOf(ContentPublicationError);
  await expect(failure).rejects.toMatchObject({ status: 409, code: 'selected_draft_changed', message: detail });
});

it('maps a legacy CMS code to safe copy during deploy skew', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ error: 'REVISION_NOT_PUBLISHED' }, { status: 409 })),
  );

  await expect(
    publishSavedContent('', {
      id: 'request-one',
      records: [{ collection: 'artists', recordId: 'artist-one', expectedRevision: 'old-revision' }],
    }),
  ).rejects.toMatchObject({
    status: 409,
    message: 'The requested revision is not published.',
  });
});

it.each([
  [400, 'invalid_publication_request', 'The publication request is invalid. Review the selection and retry.'],
  [403, 'publication_forbidden', 'Sign in again to publish.'],
  [409, 'publication_baseline_missing', 'A label administrator must set up the website before you can publish.'],
])('exposes publication rejection %s with its code and detail', async (status, code, detail) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ type: `/problems/${code}`, code, detail }, { status })),
  );
  await expect(
    publishSavedContent('', {
      id: 'request-one',
      records: [{ collection: 'artists', recordId: 'artist-one', expectedRevision: 'revision-one' }],
    }),
  ).rejects.toMatchObject({ status, code, message: detail });
});

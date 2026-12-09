import { afterEach, expect, it, vi } from 'vitest';
import {
  createEditorialDraft,
  readReleaseCatalogNumbers,
  EditorialApiError,
  editorialMediaUrl,
  editorialRequest,
  editorialSlug,
  editorialWriteData,
  readStaffEntryChanges,
  readStaffList,
  readStaffPicker,
  readStaffReviewCount,
  readStaffTodo,
  saveEditorialRecord,
  saveStaffLinkOrder,
  StaffLinkOrderError,
  staffThumbnailUrl,
  uploadArtwork,
  uploadArtworkFiles,
} from './editorial-api';

afterEach(() => vi.unstubAllGlobals());

it('reads a page and collection total with closed website states', async () => {
  const item = {
    id: 'release-1',
    slug: 'first',
    updatedAt: '2026-12-07T12:00:00Z',
    data: { title: 'Release' },
    collection: 'releases',
    acceptedRevisionId: null,
    draftRevisionId: null,
    liveRevisionId: null,
    artistTitle: null,
    priceDraft: null,
    selling: null,
    publicationState: 'checkNeeded',
    orderRevision: null,
  };
  const data = { total: 3, items: [item], nextCursor: '["First","release-1"]' };
  const fetcher = vi.fn(async () => Response.json({ success: true, data }));
  vi.stubGlobal('fetch', fetcher);
  const query = { collection: 'releases', q: 'a & b', cursor: data.nextCursor } as const;
  await expect(readStaffList('https://staff.invalid', query)).resolves.toEqual(data);
  expect(new URL(String(fetcher.mock.lastCall?.at(0))).searchParams).toEqual(new URLSearchParams(query));
  const degraded = { ...data, items: [{ ...item, publicationState: 'checkUnknown' }] };
  fetcher.mockResolvedValueOnce(Response.json({ success: true, data: degraded }));
  await expect(readStaffList('https://staff.invalid', query)).resolves.toEqual(degraded);
  for (const invalid of [
    { ...data, total: 0 },
    { ...data, counts: { draft: 1 } },
    { ...data, items: [{ ...item, publicationState: 'unknown' }] },
    { ...data, items: [{ ...item, needsCheck: true }] },
    { ...data, items: [{ ...item, orderRevision: 'opaque' }] },
  ]) {
    fetcher.mockResolvedValueOnce(Response.json({ success: true, data: invalid }));
    await expect(readStaffList('https://staff.invalid', query)).rejects.toThrow();
  }
});

it('reads bounded picker choices and rejects payloads with list classification', async () => {
  const data = {
    items: [{ id: 'release-1', slug: 'first', data: { title: 'Release' }, artistTitle: null }],
    nextCursor: 'release-1',
  };
  const fetcher = vi.fn(async () => Response.json({ success: true, data }));
  vi.stubGlobal('fetch', fetcher);
  const query = { collection: 'releases', q: 'a & b', limit: 25, cursor: 'release-0' } as const;
  await expect(readStaffPicker('https://staff.invalid', query)).resolves.toEqual(data);
  expect(new URL(String(fetcher.mock.lastCall?.at(0))).searchParams).toEqual(
    new URLSearchParams({ view: 'picker', collection: 'releases', q: 'a & b', limit: '25', cursor: 'release-0' }),
  );
  fetcher.mockResolvedValueOnce(Response.json({ success: true, data: { ...data, counts: null } }));
  await expect(readStaffPicker('https://staff.invalid', query)).rejects.toThrow('We could not read the result');
});

it('submits the entire link order once and exposes only known HTTP conflicts', async () => {
  const input = { collection: 'socials' as const, entries: [{ id: 'social-2', expectedRevision: 'opaque' }] };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ success: true, data: { changedIds: ['social-2'] } }));
  vi.stubGlobal('fetch', fetcher);
  await expect(saveStaffLinkOrder('https://staff.invalid', input)).resolves.toEqual({ changedIds: ['social-2'] });
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    'https://staff.invalid/_emdash/api/blackbox/link-order',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify(input) }),
  );
  for (const [code, detail] of [
    ['order_conflict', 'Reload the links before saving their order.'],
    ['publication_in_progress', 'The website is updating. Try again when it finishes.'],
  ]) {
    fetcher.mockResolvedValueOnce(Response.json({ code, detail, type: `/problems/${code}` }, { status: 409 }));
    const error = await saveStaffLinkOrder('https://staff.invalid', input).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(StaffLinkOrderError);
    expect(error).toMatchObject({ status: 409, code, message: detail });
  }
  fetcher.mockResolvedValueOnce(
    Response.json({ code: 'another_conflict', type: '/problems/another_conflict' }, { status: 409 }),
  );
  await expect(saveStaffLinkOrder('https://staff.invalid', input)).rejects.not.toBeInstanceOf(StaffLinkOrderError);
  fetcher.mockResolvedValueOnce(Response.json({ success: true, data: { changedIds: ['other'] } }));
  await expect(saveStaffLinkOrder('https://staff.invalid', input)).rejects.toThrow();
});

it('reads entry changes and rejects a field from another collection', async () => {
  const value = { kind: 'published', changedFields: ['title', 'artist'], priceDraft: false };
  const fetcher = vi.fn(async () => Response.json({ kind: 'ready', value }));
  vi.stubGlobal('fetch', fetcher);

  await expect(readStaffEntryChanges('https://staff.invalid', 'releases', 'release-1')).resolves.toEqual({
    kind: 'ready',
    value,
  });
  expect(fetcher).toHaveBeenLastCalledWith(
    'https://staff.invalid/_emdash/api/blackbox/workspace?view=entry-changes&collection=releases&id=release-1',
    expect.objectContaining({ method: 'GET', cache: 'no-store' }),
  );
  await expect(readStaffEntryChanges('https://staff.invalid', 'distro', 'distro-1')).rejects.toThrow(
    'We could not read the result',
  );
});

const todo = {
  changes: {
    kind: 'ready',
    value: { count: { total: false, atLeast: 0 }, firstEntries: [] },
  },
  orders: {
    kind: 'ready',
    value: {
      toShip: {
        kind: 'ready',
        count: { total: true, count: 1 },
        oldest: { kind: 'known', paidAt: '2026-11-18T12:15:00.000Z' },
      },
      waitingForStock: { total: true, count: 0 },
      needsReview: { total: false, atLeast: 2 },
    },
  },
  checks: {
    kind: 'ready',
    value: {
      kind: 'partial',
      entries: [
        {
          entryId: 'news-1',
          collection: 'news',
          title: 'Latest news',
          kind: 'website',
          status: 'failed',
          publicationId: '2d6d42da-79d9-4eb2-81af-60e93c0a682a',
        },
        {
          entryId: 'release-1',
          collection: 'releases',
          title: 'New release',
          kind: 'item',
          status: 'needs_review',
          variantId: 'variant_release_1',
          operationId: '6f1c1d3e-9a51-4c43-9a51-7d4b0c2f8e11',
          reason: 'provider_outcome_unknown',
        },
      ],
    },
  },
  recentlyDone: {
    kind: 'ready',
    value: [
      { kind: 'orders_shipped', finishedAt: '2026-12-07T13:00:00Z', orderCount: 2, shippingEmail: 'partly_delivered' },
      {
        kind: 'check_resolved',
        finishedAt: '2026-12-07T12:00:00Z',
        entry: { entryId: 'release-1', collection: 'releases', title: 'New release' },
        outcome: 'published',
      },
      {
        kind: 'check_resolved',
        finishedAt: '2026-12-07T11:30:00Z',
        entry: { entryId: 'release-1', collection: 'releases', title: 'New release' },
        outcome: 'verified',
      },
      { kind: 'website_publication', finishedAt: '2026-12-07T11:00:00Z', entryCount: 1, action: 'publish' },
    ],
  },
};

it('reads the protected To do and count views with the same lower-bound count', async () => {
  const count = { kind: 'ready', value: todo.changes.value.count };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(todo)).mockResolvedValueOnce(Response.json(count));
  const signal = new AbortController().signal;
  vi.stubGlobal('fetch', fetch);
  expect(await readStaffTodo('https://staff.invalid', signal)).toEqual(todo);
  expect(await readStaffReviewCount('https://staff.invalid', signal)).toEqual(count);
  for (const [index, view] of ['todo', 'review-count'].entries()) {
    expect(fetch).toHaveBeenNthCalledWith(
      index + 1,
      `https://staff.invalid/_emdash/api/blackbox/workspace?view=${view}`,
      {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-EmDash-Request': '1' },
        signal,
        body: null,
      },
    );
  }
});

it('rejects invalid counts, timestamps, identities and extra fields in workspace responses', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const invalidTodo = [
    { ...todo, unexpected: true },
    { ...todo, orders: { kind: 'unavailable', value: todo.orders.value } },
    ...[
      Array(6).fill(todo.recentlyDone.value[0]),
      [{ ...todo.recentlyDone.value[0], shippingEmail: 'unknown' }],
      [{ ...todo.recentlyDone.value[0], kind: 'order_reviewed' }],
    ].map((value) => ({ ...todo, recentlyDone: { kind: 'ready', value } })),
    ...[
      { ...todo.orders.value.toShip, count: { total: true, count: 0 } },
      { ...todo.orders.value.toShip, oldest: { kind: 'known', paidAt: '2026-02-31T12:15:00Z' } },
      { ...todo.orders.value.toShip, oldest: { kind: 'known', paidAt: '2026-11-18T12:15:00' } },
    ].map((toShip) => ({ ...todo, orders: { ...todo.orders, value: { ...todo.orders.value, toShip } } })),
    ...[
      { ...todo.checks.value.entries[0], entryId: '../edit' },
      { ...todo.checks.value.entries[0], status: 'needs_review' },
      { ...todo.checks.value.entries[0], publicationId: 'missing' },
      { ...todo.checks.value.entries[1], collection: 'artists' },
      { ...todo.checks.value.entries[1], variantId: 'release-1' },
    ].map((entry) => ({ ...todo, checks: { ...todo.checks, value: { ...todo.checks.value, entries: [entry] } } })),
  ];
  for (const payload of invalidTodo) {
    fetch.mockResolvedValueOnce(Response.json(payload));
    await expect(readStaffTodo('')).rejects.toThrow('We could not read the result.');
  }
  for (const value of [
    { total: true, count: 0, atLeast: 0 },
    { total: false, atLeast: -1 },
    { total: true, count: 0.5 },
    { total: true, count: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ kind: 'ready', value }));
    await expect(readStaffReviewCount('')).rejects.toThrow('We could not read the result.');
  }
});

it('reads catalog availability through the authenticated private blackbox endpoint', async () => {
  const data = {
    items: [
      {
        catalogNumber: 'BBR#002',
        releaseId: 'release',
        slug: 'disintegration',
        title: 'Disintegration',
        status: 'published',
      },
    ],
    nextFreeNumber: 'BBR#003',
  };
  const signal = new AbortController().signal;
  const fetch = vi.fn(async () => Response.json({ success: true, data }));
  vi.stubGlobal('fetch', fetch);
  expect(await readReleaseCatalogNumbers('https://staff.invalid', signal)).toEqual(data);
  expect(fetch).toHaveBeenCalledWith(
    'https://staff.invalid/_emdash/api/blackbox/release-catalog-numbers',
    expect.objectContaining({
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
      headers: { 'X-EmDash-Request': '1' },
    }),
  );
});

it('keeps the clashing catalog field and server message on a rejected save', async () => {
  const message = 'BBR#002 is already used by Disintegration.';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        {
          success: false,
          detail: message,
          error: { message: `catalog_number: ${message}` },
          fieldErrors: { catalog_number: message },
        },
        { status: 422 },
      ),
    ),
  );
  const error = await editorialRequest('', 'content/releases/new', { data: { catalog_number: 'BBR#002' } }).catch(
    (error: unknown) => error,
  );
  expect(error).toBeInstanceOf(EditorialApiError);
  expect(error).toMatchObject({ status: 422, fieldErrors: { catalog_number: message } });
  expect((error as Error).message).toContain(message);
});

it('rejects unsupported artwork before decoding or uploading it', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(uploadArtwork('', new File(['image'], 'cover.avif', { type: 'image/avif' }))).rejects.toThrow(
    'Choose a JPG, PNG or WebP',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('resolves native media detail and list responses without loading foreign or private paths', () => {
  const media = { id: 'image', filename: 'cover.png', alt: null, storageKey: 'stored.png' };
  const origin = 'http://127.0.0.1:8799';
  const expected = `${origin}/_emdash/api/media/file/stored.png`;
  expect(editorialMediaUrl(media, origin)).toBe(expected);
  expect(editorialMediaUrl({ ...media, url: '/_emdash/api/media/file/stored.png' }, origin)).toBe(expected);
  expect(editorialMediaUrl({ ...media, url: 'https://foreign.invalid/image.png' }, origin)).toBe('');
  expect(editorialMediaUrl({ ...media, url: '/_emdash/api/media/file/../backup' }, origin)).toBe('');
});

it('builds private thumbnails only from approved native media identities', () => {
  const origin = 'http://127.0.0.1:8799';
  const media = { id: 'image', filename: 'cover.png', alt: null, storageKey: 'stored.png' };
  const { storageKey: _storageKey, ...mediaWithoutKey } = media;
  expect(staffThumbnailUrl(media, origin)).toBe(`${origin}/_emdash/api/blackbox/thumbnails/stored.png`);
  expect(staffThumbnailUrl({ ...mediaWithoutKey, meta: { storageKey: 'stored-2.webp' } }, origin)).toBe(
    `${origin}/_emdash/api/blackbox/thumbnails/stored-2.webp`,
  );
  expect(staffThumbnailUrl({ ...mediaWithoutKey, url: '/_emdash/api/media/file/stored-3.jpg' }, origin)).toBe(
    `${origin}/_emdash/api/blackbox/thumbnails/stored-3.jpg`,
  );
  expect(staffThumbnailUrl({ ...media, storageKey: 'café cover%2F.png' }, origin)).toBe(
    `${origin}/_emdash/api/blackbox/thumbnails/${encodeURIComponent('café cover%2F.png')}`,
  );
  expect(staffThumbnailUrl({ ...mediaWithoutKey, url: '/_emdash/api/media/file/caf%C3%A9%20cover.png' }, origin)).toBe(
    `${origin}/_emdash/api/blackbox/thumbnails/${encodeURIComponent('café cover.png')}`,
  );
  expect(staffThumbnailUrl({ ...media, storageKey: 'private/stored.png' }, origin)).toBe('');
  expect(staffThumbnailUrl({ ...mediaWithoutKey, url: 'https://foreign.invalid/file.png' }, origin)).toBe('');
  expect(staffThumbnailUrl({ ...mediaWithoutKey, url: '/_emdash/api/media/file/stored.png?x=1' }, origin)).toBe('');
});

it('uploads a PNG thumbnail capped at 96 pixels and 40 KiB', async () => {
  const bitmap = { width: 200, height: 100, close: vi.fn() };
  const context = { drawImage: vi.fn() };
  let thumbnailRenders = 0;
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => context),
    toBlob: vi.fn((callback: BlobCallback) => {
      thumbnailRenders++;
      callback(new Blob([thumbnailRenders === 1 ? new Uint8Array(40 * 1024 + 1) : 'png'], { type: 'image/png' }));
    }),
  } as unknown as HTMLCanvasElement;
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const form = init.body as FormData;
    const thumbnail = form.get('thumbnail');
    expect(thumbnail).toBeInstanceOf(File);
    expect((thumbnail as File).type).toBe('image/png');
    expect((thumbnail as File).size).toBeLessThanOrEqual(40 * 1024);
    expect(canvas.width).toBe(76);
    expect(canvas.height).toBe(38);
    expect(await (form.get('file') as File).text()).toBe('original');
    return new Response(JSON.stringify({ success: true, data: { item: { id: 'image' } } }), { status: 201 });
  });
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => bitmap),
  );
  vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
  vi.stubGlobal('fetch', fetch);
  await uploadArtwork('', new File(['original'], 'cover.jpg', { type: 'image/jpeg' }));
  expect(thumbnailRenders).toBe(2);
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it('uploads artwork in selection order, keeps partial successes, and retries only failed files', async () => {
  const files = ['first.png', 'broken.png', 'last.png'].map((name) => new File([name], name, { type: 'image/png' }));
  const attempts: string[] = [];
  const upload = vi.fn(async (file: File) => {
    attempts.push(file.name);
    if (file.name === 'broken.png') throw new Error('Image upload failed.');
    return { id: file.name, filename: file.name, alt: null };
  });

  const firstRun = await uploadArtworkFiles(files, upload);
  expect(attempts).toEqual(['first.png', 'broken.png', 'last.png']);
  expect(firstRun.uploaded.map(({ id }) => id)).toEqual(['first.png', 'last.png']);
  expect(firstRun.failed).toEqual([{ file: files[1], message: 'Image upload failed.' }]);

  const retry = await uploadArtworkFiles(
    firstRun.failed.map(({ file }) => file),
    async (file) => ({
      id: file.name,
      filename: file.name,
      alt: null,
    }),
  );
  expect(retry.uploaded.map(({ id }) => id)).toEqual(['broken.png']);
  expect(attempts).toEqual(['first.png', 'broken.png', 'last.png']);
});

it('keeps native media identities and rich text while removing read-only image delivery metadata', () => {
  const image = { id: 'image-one', provider: 'local', width: 100, meta: { storageKey: 'private/image.png' } };
  const data = {
    title: 'Artist',
    image,
    gallery: [{ image, image_alt: 'Cover' }],
    body: [{ _type: 'block', children: [{ _type: 'span', text: 'Music' }] }],
  };
  expect(editorialWriteData(data)).toEqual({
    ...data,
    image: { id: 'image-one' },
    gallery: [{ image: { id: 'image-one' }, image_alt: 'Cover' }],
  });
  expect(data.image).toBe(image);
});

it('sends the exact saved revision and surfaces a stale save without retrying a write', async () => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ _rev: 'saved-revision', data: { title: 'Changed title' } });
    return new Response(JSON.stringify({ error: { message: 'Conflict' } }), { status: 409 });
  });
  vi.stubGlobal('fetch', fetch);
  await expect(
    editorialRequest(
      '',
      'content/artists/artist-one',
      { _rev: 'saved-revision', data: { title: 'Changed title' } },
      'PUT',
    ),
  ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('Your text is still here') });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('refuses an unawaited command instead of sending an empty save', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const command = Promise.resolve({ _rev: '1', data: { title: 'Immediate publication' } });
  await expect(editorialRequest('', 'content/artists/artists-1', command, 'PUT')).rejects.toThrow(
    'Await the request body',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('saves a record over its loaded revision', async () => {
  const fetch = vi.fn(async () => Response.json({ success: true, data: { item: {}, _rev: '2' } }));
  vi.stubGlobal('fetch', fetch);
  await saveEditorialRecord('', 'artists', { id: 'artists-1', revision: '1', data: { title: 'Changed' } });
  expect(fetch).toHaveBeenCalledWith(
    '/_emdash/api/content/artists/artists-1',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ _rev: '1', data: { title: 'Changed' } }) }),
  );
  expect(() => saveEditorialRecord('', 'artists', { id: 'artists-1', revision: '', data: {} })).toThrow(
    'Load the saved version',
  );
});

it('prefers local problem details and ignores foreign problem documents', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: '/problems/invalid_editorial_save',
          title: 'Invalid editorial save.',
          status: 422,
          detail: 'The title is required.',
          code: 'invalid_editorial_save',
          error: { message: 'The title is required.' },
        }),
        { status: 422, headers: { 'content-type': 'application/problem+json' } },
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ type: 'https://provider.example/problems/internal', detail: 'Private provider detail.' }),
        { status: 422, headers: { 'content-type': 'application/problem+json' } },
      ),
    );
  vi.stubGlobal('fetch', fetch);

  await expect(editorialRequest('', 'content/artists/artist-one', { data: {} }, 'POST')).rejects.toMatchObject({
    status: 422,
    message: 'The title is required.',
  });
  await expect(editorialRequest('', 'content/artists/artist-one', { data: {} }, 'POST')).rejects.toMatchObject({
    status: 422,
    message: 'We could not confirm this request. Check your connection and try again.',
  });
});

it('recovers a lost create reply by reading the same stable slug without another write', async () => {
  let created = false;
  let writes = 0;
  const command = { slug: editorialSlug('Áfterwise', 'stable-identity'), data: { title: 'Áfterwise' } };
  const item = { id: 'artist-one', ...command };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      expect(init.credentials).toBe('same-origin');
      if (init.method === 'POST') {
        expect(url).toBe('/_emdash/api/content/artists');
        expect(JSON.parse(String(init.body))).toEqual(command);
        expect(init.headers).toMatchObject({ 'X-EmDash-Request': '1' });
        writes++;
        created = true;
        throw new TypeError('Lost reply');
      }
      expect(url).toBe('/_emdash/api/content/artists/afterwise-stable-identity');
      return new Response(JSON.stringify({ success: created, data: { item } }), { status: created ? 200 : 404 });
    }),
  );
  await expect(createEditorialDraft('', 'artists', command)).rejects.toThrow('Lost reply');
  expect(await createEditorialDraft('', 'artists', command)).toEqual({ item });
  expect(writes).toBe(1);
  expect(editorialSlug('Ελληνικά', 'stable-identity')).toBe('item-stable-identity');
});

import { applyD1Migrations, env } from 'cloudflare:test';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createRequestScopedDb } from '@emdash-cms/cloudflare/db/d1';
import { ContentRepository, OptionsRepository, RevisionRepository, SchemaRegistry } from 'emdash';
import { runMigrations } from 'emdash/db';
import { DISTRO_GROUP_VALUES, sourceCollectionNames } from '@blackbox/content-model';
import type { EmDashRuntime } from 'emdash/middleware';
import { readStaffWorkspace, type StaffSnapshotCache } from './staff-workspace';
import { activatePublication, currentPublicationKey } from './published-storage';
import { completeSnapshot, storeSnapshotMedia } from './snapshot-storage';
import { createPrismaClient } from '../infrastructure/persistence/prisma/index';
import { readStaffPublicationChecks, readStaffRecentlyDone } from './staff-publication-checks';
import { writeStaffLinkOrder } from './staff-link-order';

beforeAll(() => applyD1Migrations(env.TEST_CMS_DB, env.TEST_CMS_MIGRATIONS));
afterEach(() => vi.restoreAllMocks());
test('the release list and band search use the selected native Artist revision', async () => {
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const deps = {
    runtime,
    db,
    commerce: env.COMMERCE_DB,
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    readOpenPreorders: async () => [],
  };
  await db.batch([
    db.prepare(`INSERT INTO revisions (id, collection, entry_id, data)
      VALUES ('release-draft', 'releases', 'release', '{"title":"Draft title","_references":{"artist":["sidus-group"]}}')`),
    db.prepare(`INSERT INTO ec_releases (id, slug, title, locale, draft_revision_id)
      VALUES ('release', 'lotus', 'List title', 'en', 'release-draft')`),
    db.prepare(`INSERT INTO ec_artists (id, slug, title, translation_group, locale)
      VALUES ('sidus', 'sidus', 'Sidus', 'sidus-group', 'en')`),
  ]);
  try {
    for (const search of ['', '&q=SIDUS']) {
      const response = await readStaffWorkspace(
        new Request(`https://staff.invalid/?collection=releases${search}`),
        deps,
      );
      expect(await response.json()).toMatchObject({
        data: { total: 1, items: [{ data: { title: 'Draft title', artist: 'sidus' }, artistTitle: 'Sidus' }] },
      });
    }
  } finally {
    await db.batch([
      db.prepare("DELETE FROM ec_releases WHERE id = 'release'"),
      db.prepare("DELETE FROM ec_artists WHERE id = 'sidus'"),
      db.prepare("DELETE FROM revisions WHERE id = 'release-draft'"),
    ]);
    await scoped.db.destroy();
  }
});

test('distro filters search and page through saved formats before selecting rows', async () => {
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const deps = {
    runtime,
    db,
    commerce: env.COMMERCE_DB,
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    readOpenPreorders: async () => [],
  };
  const group = DISTRO_GROUP_VALUES.find((value) => value !== 'Clothes')!;
  const entries = [
    { id: 'legacy', title: 'Alpha', artist: 'Zebu', group, format: null, override: null },
    { id: 'typed', title: 'Omega', artist: 'Zebu', group: 'Clothes', format: group, override: 'yes' },
    { id: 'merch', title: 'Zebu', artist: null, group: 'Clothes', format: null, override: null },
    { id: 'miss', title: 'Other', artist: null, group, format: null, override: null },
  ];
  try {
    await db.batch(
      entries.map((item) =>
        db
          .prepare(
            `INSERT INTO ec_distro (id, slug, title, artist_or_label, "group", format, format_override) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(item.id, item.id, item.title, item.artist, item.group, item.format, item.override),
      ),
    );
    const params = new URLSearchParams({
      collection: 'distro',
      q: 'ZEBU',
      sort: 'title',
      area: 'distro',
      format: group,
      limit: '1',
    });
    const read = async () => {
      const response = await readStaffWorkspace(new Request(`https://staff.invalid/?${params}`), deps);
      return (await response.json<{ data: { items: { id: string }[]; total: number; nextCursor?: string } }>()).data;
    };
    const first = await read();
    expect(first).toMatchObject({ items: [{ id: 'legacy' }], total: 4 });
    expect(first.nextCursor).toBeTruthy();
    params.set('cursor', first.nextCursor!);
    const second = await read();
    expect(second).toMatchObject({ items: [{ id: 'typed' }], total: 4 });
    expect(second.nextCursor).toBeUndefined();
  } finally {
    await db.prepare("DELETE FROM ec_distro WHERE id IN ('legacy', 'typed', 'merch', 'miss')").run();
    await scoped.db.destroy();
  }
});

test('Overview keeps bounded recent publication truth without list enrichment or commerce', async () => {
  await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
  const { scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const sections = Object.keys(sourceCollectionNames);
  const entries = Array.from({ length: 5 }, (_, i) => ({
    id: `overview-${i}`,
    slug: `overview-${i}`,
    data: i ? { title: 'Instagram' } : {},
    updatedAt: `2026-09-22T00:00:0${i}Z`,
    draftRevisionId: i ? `overview-draft-${i}` : null,
  }));
  const list = vi.fn(() => {
    throw new Error('Unused list enrichment');
  });
  const commerce = vi.spyOn(env.COMMERCE_DB, 'prepare').mockImplementation(() => {
    throw new Error('Commerce unavailable');
  });
  const deps = {
    runtime: { db: scoped.db, handleContentList: list } as unknown as EmDashRuntime,
    db,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    snapshotCache: {} as StaffSnapshotCache,
  };
  const publish = async (revisionId: string) => {
    const snapshot = await completeSnapshot(
      env.TEST_SNAPSHOTS,
      'local',
      JSON.stringify({
        schemaVersion: 1,
        environment: 'local',
        media: [],
        records: [
          {
            collection: 'socials',
            id: 'overview-1',
            slug: 'overview-1',
            revisionId,
            data: { title: 'Instagram', url: 'https://example.com', order: 1 },
          },
        ],
      }),
    );
    await env.TEST_SNAPSHOTS.put(
      currentPublicationKey('local'),
      JSON.stringify({
        id: crypto.randomUUID(),
        snapshotSha256: snapshot.sha256,
        generation: 0,
      }),
    );
  };
  const read = async () => {
    const response = await readStaffWorkspace(new Request('https://staff.invalid/?view=overview'), deps);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return (
      (await response.json()) as {
        data: { items: { id: string; collection: string; publicationState: string; updatedAt: string }[] };
      }
    ).data.items;
  };
  const removeEntries = (collections: string[]) =>
    db.batch(collections.map((section) => db.prepare(`DELETE FROM ec_${section} WHERE id LIKE 'overview-%'`)));
  const publicationId = crypto.randomUUID();
  const itemPublicationId = crypto.randomUUID();
  try {
    await db.batch(
      entries
        .filter((item) => item.draftRevisionId)
        .map((item) =>
          db
            .prepare("INSERT INTO revisions (id, collection, entry_id, data) VALUES (?, 'socials', ?, ?)")
            .bind(item.draftRevisionId, item.id, JSON.stringify(item.data)),
        ),
    );
    await db.batch(
      sections.flatMap((section) =>
        entries.map((item) =>
          db
            .prepare(
              `INSERT INTO ec_${section} (id, slug, title, updated_at, draft_revision_id) VALUES (?, ?, ?, ?, ?)`,
            )
            .bind(
              item.id,
              item.slug,
              item.data.title ?? null,
              section === 'socials' ? item.updatedAt : item.updatedAt.replace('09-22', '09-20'),
              section === 'socials' ? item.draftRevisionId : null,
            ),
        ),
      ),
    );
    await db
      .prepare(
        "INSERT INTO ec_socials (id, slug, updated_at) VALUES ('overview-sixth', 'overview-sixth', '2026-09-21T00:00:00Z')",
      )
      .run();
    const full = await read();
    expect(full).toHaveLength(20);
    expect(full.map((item) => item.updatedAt)).toEqual(
      full
        .map((item) => item.updatedAt)
        .sort()
        .reverse(),
    );
    expect(full.filter((item) => item.collection === 'socials').map((item) => item.id)).toEqual([
      'overview-4',
      'overview-3',
      'overview-2',
      'overview-1',
      'overview-0',
    ]);

    await removeEntries(sections.filter((section) => section !== 'socials'));
    await db.prepare("DELETE FROM ec_socials WHERE id = 'overview-sixth'").run();
    await publish('overview-draft-1');
    const reads = vi.spyOn(env.TEST_SNAPSHOTS, 'get');
    const accepted = await read();
    expect(accepted.map((item) => item.id)).toEqual(['overview-4', 'overview-3', 'overview-2', 'overview-0']);
    expect(accepted.at(-1)?.publicationState).toBe('draft');
    const receipt = `INSERT INTO _blackbox_publications
      (id, environment, actor_email, requested_revision, requested_at, request_json)
      VALUES (?, 'local', 'fixture@example.com', ?, 1, ?)`;
    await db.batch([
      db
        .prepare(receipt)
        .bind(publicationId, 'overview-draft-3', JSON.stringify({ collection: 'socials', recordId: 'overview-3' })),
      db.prepare(receipt).bind(itemPublicationId, 'overview-draft-4', null),
    ]);
    await publish('older');
    const changed = await read();
    expect(changed.map((item) => item.publicationState)).toEqual(['pending', 'pending', 'draft', 'changes', 'draft']);
    await read();
    expect(reads.mock.calls.filter(([key]) => key.endsWith('/current.json'))).toHaveLength(3);
    expect(reads.mock.calls.filter(([key]) => key.includes('/manifest/'))).toHaveLength(2);
    await removeEntries(['socials']);
    expect(await read()).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    expect(commerce).not.toHaveBeenCalled();
    const nativeRead = vi.spyOn(scoped.db, 'selectFrom').mockImplementationOnce(() => {
      throw new Error('Recent content unavailable');
    });
    await expect(read()).rejects.toThrow('Recent content unavailable');
    nativeRead.mockRestore();
    reads.mockRejectedValueOnce(new Error('Pointer unavailable'));
    await expect(read()).rejects.toThrow('Pointer unavailable');
  } finally {
    await removeEntries(sections);
    await db.prepare("DELETE FROM revisions WHERE id LIKE 'overview-draft-%'").run();
    await db
      .prepare('DELETE FROM _blackbox_publications WHERE id IN (?, ?)')
      .bind(publicationId, itemPublicationId)
      .run();
    await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
    await scoped.db.destroy();
  }
});

test('Overview rejects selection, filter and paging combinations before any I/O', async () => {
  for (const extra of [
    'collection=artists',
    'id=a',
    'variantId=a',
    'cursor=',
    'q=',
    'scope=all',
    'area=all',
    'format=Vinyl',
    'sort=title',
    'limit=5',
  ]) {
    const response = await readStaffWorkspace(
      new Request(`https://staff.invalid/?view=overview&${extra}`),
      {} as never,
    );
    expect(response.status).toBe(400);
  }
});

test('Overview starts native pages and pending lookup while the accepted pointer is pending', async () => {
  const rows: { sql: string; count: number }[] = [];
  trackD1Rows(env.TEST_CMS_DB, rows);
  const { scoped } = await nativeWorkspace();
  rows.length = 0;
  const pointer = Promise.withResolvers<null>();
  vi.spyOn(env.TEST_SNAPSHOTS, 'get').mockReturnValue(pointer.promise as never);
  const response = readStaffWorkspace(new Request('https://staff.invalid/?view=overview'), {
    runtime: { db: scoped.db } as EmDashRuntime,
    db: env.TEST_CMS_DB,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local',
  });
  try {
    // D1 reports completed reads, and the pending lookup can finish before the collection pages.
    await vi.waitFor(() => {
      expect(rows.some(({ sql }) => sql.includes('FROM _blackbox_publications p JOIN selected'))).toBe(true);
      for (const section of Object.keys(sourceCollectionNames)) {
        expect(rows.filter(({ sql }) => sql.includes(`select * from "ec_${section}"`))).toHaveLength(1);
      }
    });
  } finally {
    pointer.resolve(null);
    await response.finally(() => scoped.db.destroy());
  }
  expect((await response).status).toBe(200);
});
test('Review fills pages past unchanged entries and only offers a cursor for another change', async () => {
  const { scoped } = await nativeWorkspace();
  await scoped.db.destroy();
  await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
  const entries = Array.from({ length: 255 }, (_, i) => ({
    id: `social-${i}`,
    slug: `social-${i}`,
    data: { title: 'Instagram', url: 'https://example.com', order: i },
    draftRevisionId: `new-${i}`,
    liveRevisionId: `old-${i}`,
  }));
  const records = [...entries.slice(0, 250), entries[254]!].map((item) => ({
    collection: 'socials',
    id: item.id,
    slug: item.slug,
    revisionId: item.draftRevisionId,
    data: item.data,
  }));
  const snapshot = await completeSnapshot(
    env.TEST_SNAPSHOTS,
    'local',
    JSON.stringify({ schemaVersion: 1, environment: 'local', records, media: [] }),
  );
  await activatePublication(env.TEST_SNAPSHOTS, 'local', {
    id: crypto.randomUUID(),
    snapshotSha256: snapshot.sha256,
    generation: 0,
  });
  const list = vi.fn(async (_section: string, params: { cursor?: string; limit: number }) => {
    const offset = Number(params.cursor ?? 0);
    const end = offset + params.limit;
    return {
      success: true,
      data: { items: entries.slice(offset, end), nextCursor: end < entries.length ? String(end) : undefined },
    };
  });
  const runtime = {
    handleContentList: list,
    handleRevisionGet: vi.fn(async (revisionId: string) => {
      const entry = entries.find((item) => item.draftRevisionId === revisionId)!;
      return { success: true, data: { item: { collection: 'socials', entryId: entry.id, data: entry.data } } };
    }),
  } as unknown as EmDashRuntime;
  const snapshotCache: StaffSnapshotCache = {};
  const reads = vi.spyOn(env.TEST_SNAPSHOTS, 'get');
  const page = async (cursor?: string) => {
    const query = new URLSearchParams({ view: 'changes', collection: 'socials', limit: '2' });
    if (cursor) query.set('cursor', cursor);
    const response = await readStaffWorkspace(new Request(`https://staff.invalid/?${query}`), {
      runtime,
      db: env.TEST_CMS_DB,
      commerce: env.COMMERCE_DB,
      readOpenPreorders: async () => [],
      bucket: env.TEST_SNAPSHOTS,
      environment: 'local',
      snapshotCache,
    });
    expect(response.status).toBe(200);
    const { data } = (await response.json()) as { data: { items: { id: string }[]; nextCursor?: string } };
    return data;
  };
  const first = await page();
  expect(first.items.map((item) => item.id)).toEqual(['social-250', 'social-251']);
  expect(first.nextCursor).toBeTruthy();
  const last = await page(first.nextCursor);
  expect(last.items.map((item) => item.id)).toEqual(['social-252', 'social-253']);
  expect(last.nextCursor).toBeUndefined();
  expect(reads.mock.calls.filter(([key]) => key.includes('/manifest/'))).toHaveLength(1);
  expect(reads.mock.calls.filter(([key]) => key.endsWith('/current.json'))).toHaveLength(2);
});

test('Review reads selling details only for linked changes on the returned page', async () => {
  const rows = [
    { id: 'review-selling-ready', variantId: 'variant_review_selling_ready' },
    { id: 'review-selling-unavailable', variantId: 'variant_review_selling_unavailable' },
    { id: 'review-selling-unlinked', variantId: null },
    { id: 'review-selling-next', variantId: 'variant_review_selling_next' },
  ] as const;
  const [ready, unavailable, unlinked] = rows;
  const entries = rows.map(({ id }) => ({ id, slug: id, data: { title: id } }));
  const sellingDetail = { kind: 'ready' as const, value: { state: 'setup_required' } };
  const readSellingDetail = vi.fn(async (variantId: string) => {
    if (variantId === unavailable.variantId) throw new Error('Selling is unavailable.');
    return sellingDetail;
  });
  const runtime = {
    handleContentList: async (_collection: string, { limit }: { limit: number }) => ({
      success: true,
      data: { items: entries.slice(0, limit), nextCursor: limit < entries.length ? String(limit) : undefined },
    }),
    handleContentGet: async () => ({ success: true, data: { item: entries[0] } }),
  } as unknown as EmDashRuntime;
  const db = env.TEST_CMS_DB;
  const commerce = env.COMMERCE_DB;
  const prisma = createPrismaClient({ COMMERCE_DB: commerce });
  const mappings = rows.flatMap(({ id, variantId }) =>
    variantId ? [{ variantId, sourceKind: 'distro' as const, sourceId: id, cmsSourceId: id, storeItemSlug: id }] : [],
  );
  try {
    await prisma.storeItemOption.createMany({ data: mappings });
    const usage: Usage[] = [];
    trackD1Rows(db, usage);
    trackD1Rows(commerce, usage);
    const read = (query: string) =>
      readStaffWorkspace(new Request(`https://staff.invalid/?collection=distro&${query}`), {
        runtime,
        db,
        commerce,
        bucket: env.TEST_SNAPSHOTS,
        environment: 'local',
        readOpenPreorders: async () => [],
        readSellingDetail,
      });
    const response = await read('view=changes&limit=3');
    expect(response.status).toBe(200);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    const { data } = (await response.json()) as { data: { items: unknown[]; nextCursor?: string } };
    expect(data.items).toMatchObject([
      { id: ready.id, selling: { variantId: ready.variantId }, sellingDetail },
      { id: unavailable.id, selling: { variantId: unavailable.variantId }, sellingDetail: { kind: 'unavailable' } },
      { id: unlinked.id, selling: null },
    ]);
    expect(data.nextCursor).toBeTruthy();
    expect(data.items[2]).not.toHaveProperty('sellingDetail');

    const ordinary = (await (await read(`id=${ready.id}`)).json()) as { data: { items: unknown[] } };
    expect(ordinary.data.items[0]).toMatchObject({ selling: { variantId: ready.variantId } });
    expect(ordinary.data.items[0]).not.toHaveProperty('sellingDetail');
    expect(readSellingDetail.mock.calls).toEqual([[ready.variantId], [unavailable.variantId]]);
    expect(d1Usage(usage).rowsWritten).toBe(0);
  } finally {
    await prisma.storeItemOption.deleteMany({
      where: { variantId: { in: mappings.map(({ variantId }) => variantId) } },
    });
    await prisma.$disconnect();
  }
});

test('workspace reuse follows fresh pointers, isolates targets, and never hides drafts or read failures', async () => {
  const item = {
    id: 'link',
    slug: 'link',
    draftRevisionId: 'one',
    liveRevisionId: 'one',
    data: { title: 'Instagram', url: 'https://example.com', order: 1 },
  };
  const runtime = {
    handleContentList: vi.fn(async () => ({ success: true, data: { items: [item] } })),
    handleContentGet: vi.fn(async () => ({ success: true, data: { _rev: 'version', item } })),
    handleRevisionGet: vi.fn(async () => ({
      success: true,
      data: { item: { collection: 'socials', entryId: item.id, data: item.data } },
    })),
  } as unknown as EmDashRuntime;
  const snapshotCache: StaffSnapshotCache = {};
  const deps = {
    runtime,
    db: env.TEST_CMS_DB,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    snapshotCache,
  };
  const request = () => new Request('https://staff.invalid/?collection=socials&id=link');
  const state = async () => {
    const response = await readStaffWorkspace(request(), deps);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return ((await response.json()) as { data: { items: { publicationState: string }[] } }).data.items[0]
      .publicationState;
  };
  const publish = async (revisionId: string) => {
    const snapshot = await completeSnapshot(
      env.TEST_SNAPSHOTS,
      'local',
      JSON.stringify({
        schemaVersion: 1,
        environment: 'local',
        records: [{ collection: 'socials', id: item.id, slug: item.slug, revisionId, data: item.data }],
        media: [],
      }),
    );
    await env.TEST_SNAPSHOTS.put(
      currentPublicationKey('local'),
      JSON.stringify({ id: crypto.randomUUID(), snapshotSha256: snapshot.sha256, generation: 0 }),
    );
    return snapshot.sha256;
  };
  await publish('one');
  const reads = vi.spyOn(env.TEST_SNAPSHOTS, 'get');
  const comparison = await readStaffWorkspace(new Request('https://staff.invalid/?collection=socials&id=link'), deps);
  const comparisonData = (await comparison.json()) as {
    data: { items: { acceptedData: Record<string, unknown> | null }[] };
  };
  expect(comparisonData.data.items[0]?.acceptedData).toEqual({ ...item.data, slug: item.slug });
  expect(await state()).toBe('published');
  expect(await state()).toBe('published');
  expect(reads.mock.calls.filter(([key]) => key.includes('/manifest/'))).toHaveLength(1);
  item.draftRevisionId = 'two';
  expect(await state()).toBe('changes');
  const next = await publish('two');
  expect(await state()).toBe('published');
  expect(snapshotCache.current?.sha256).toBe(next);
  expect(reads.mock.calls.filter(([key]) => key.includes('/manifest/'))).toHaveLength(2);

  // A different bucket binding must read and verify even when its pointer has the same SHA.
  const otherBucket = new Proxy(env.TEST_SNAPSHOTS, {
    get: (target, key) => {
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await readStaffWorkspace(request(), { ...deps, bucket: otherBucket });
  expect(reads.mock.calls.filter(([key]) => key.includes('/manifest/'))).toHaveLength(3);
  await env.TEST_SNAPSHOTS.put(
    currentPublicationKey('uat'),
    JSON.stringify({ id: crypto.randomUUID(), snapshotSha256: next, generation: 0 }),
  );
  await expect(readStaffWorkspace(request(), { ...deps, environment: 'uat' })).rejects.toThrow('unavailable');
  reads.mockRejectedValueOnce(new Error('pointer unavailable'));
  await expect(state()).rejects.toThrow('pointer unavailable');
  await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
  expect(await state()).toBe('draft');
  expect(snapshotCache.current).toBeUndefined();
  await publish('two');
  await env.TEST_SNAPSHOTS.put(`snapshots/local/manifest/${next}`, '{}');
  await expect(state()).rejects.toThrow('unavailable');
  expect(snapshotCache.current).toBeUndefined();
});

test('review discovery compares saved revisions rather than published list values and includes incomplete entries', async () => {
  await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
  const entries = [
    {
      id: 'unchanged',
      slug: 'unchanged',
      data: { title: 'Instagram', url: 'https://example.com', order: 1 },
      draftRevisionId: 'unchanged-draft',
      liveRevisionId: 'unchanged-live',
    },
    {
      id: 'changed',
      slug: 'changed',
      data: { title: 'Facebook', url: 'https://example.com', order: 2 },
      draftRevisionId: 'changed-draft',
      liveRevisionId: 'changed-live',
    },
    {
      id: 'incomplete',
      slug: 'incomplete',
      data: {},
      draftRevisionId: 'incomplete-draft',
      liveRevisionId: null,
    },
  ];
  const snapshot = await completeSnapshot(
    env.TEST_SNAPSHOTS,
    'local',
    JSON.stringify({
      schemaVersion: 1,
      environment: 'local',
      records: [
        {
          collection: 'socials',
          id: 'unchanged',
          slug: 'unchanged',
          revisionId: 'unchanged-live',
          data: entries[0]!.data,
        },
        {
          collection: 'socials',
          id: 'changed',
          slug: 'changed',
          revisionId: 'changed-live',
          data: { title: 'Facebook', url: 'https://example.com', order: 2 },
        },
      ],
      media: [],
    }),
  );
  await activatePublication(env.TEST_SNAPSHOTS, 'local', {
    id: crypto.randomUUID(),
    snapshotSha256: snapshot.sha256,
    generation: 0,
  });
  const response = await readStaffWorkspace(new Request('https://staff.invalid/?view=changes&collection=socials'), {
    runtime: {
      handleContentList: vi.fn(async () => ({ success: true, data: { items: entries } })),
      handleRevisionGet: vi.fn(async (revisionId: string) => {
        const item = entries.find((entry) => entry.draftRevisionId === revisionId)!;
        return {
          success: true,
          data: {
            item: {
              entryId: item.id,
              collection: 'socials',
              data: {
                ...item.data,
                ...(item.id === 'changed' ? { url: 'https://new.example.com' } : {}),
                ...(item.id === 'incomplete' ? { title: 'Saved new draft' } : {}),
              },
            },
          },
        };
      }),
    } as unknown as EmDashRuntime,
    db: env.TEST_CMS_DB,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local',
  });
  expect(response.status).toBe(200);
  const { data } = (await response.json()) as {
    data: { items: { id: string; data: { title?: string; url?: string } }[] };
  };
  expect(data.items.map((item) => item.id)).toEqual(['changed', 'incomplete']);
  expect(data.items[0].data.url).toBe('https://new.example.com');
  expect(data.items[1].data.title).toBe('Saved new draft');
});

test('review discovery keeps published catalog entries whose only change is a price draft', async () => {
  await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
  const entries = ['priced', 'unchanged'].map((id) => ({
    id,
    slug: id,
    data: { title: 'Instagram', url: 'https://example.com', order: 1 },
    draftRevisionId: null,
    liveRevisionId: `${id}-live`,
  }));
  const snapshot = await completeSnapshot(
    env.TEST_SNAPSHOTS,
    'local',
    JSON.stringify({
      schemaVersion: 1,
      environment: 'local',
      records: entries.map((entry) => ({
        collection: 'socials',
        id: entry.id,
        slug: entry.slug,
        revisionId: entry.liveRevisionId,
        data: entry.data,
      })),
      media: [],
    }),
  );
  await activatePublication(env.TEST_SNAPSHOTS, 'local', {
    id: crypto.randomUUID(),
    snapshotSha256: snapshot.sha256,
    generation: 0,
  });
  const draft = {
    collection: 'socials' as never,
    recordId: 'priced',
    price: { kind: 'fixed' as const, currencyCode: 'EUR' as const, amountMinor: 1800 },
    liveAmountWhenStaged: 1500,
    attempt: null,
    updatedBy: null,
    updatedAt: '2026-09-30T12:00:00.000Z',
    revision: 'r1',
  };
  const response = await readStaffWorkspace(new Request('https://staff.invalid/?view=changes&collection=socials'), {
    runtime: {
      handleContentList: vi.fn(async () => ({ success: true, data: { items: entries } })),
    } as unknown as EmDashRuntime,
    db: env.TEST_CMS_DB,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local',
    readPriceDrafts: async () => [draft],
  });
  expect(response.status).toBe(200);
  const { data } = (await response.json()) as {
    data: { items: { id: string; publicationState: string; priceDraft: unknown }[] };
  };
  expect(data.items).toMatchObject([{ id: 'priced', publicationState: 'published', priceDraft: draft }]);
});

test('an unavailable price-draft store degrades discovery instead of failing the workspace read', async () => {
  await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
  const item = { id: 'draft-only', slug: 'draft-only', data: {}, draftRevisionId: null, liveRevisionId: null };
  const response = await readStaffWorkspace(new Request('https://staff.invalid/?view=changes&collection=socials'), {
    runtime: {
      handleContentList: vi.fn(async () => ({ success: true, data: { items: [item] } })),
    } as unknown as EmDashRuntime,
    db: env.TEST_CMS_DB,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local',
    readPriceDrafts: async () => {
      throw new Error('plugin route unavailable');
    },
  });
  expect(response.status).toBe(200);
  const { data } = (await response.json()) as {
    data: { items: Record<string, unknown>[]; priceDraftsUnavailable?: boolean };
  };
  expect(data.priceDraftsUnavailable).toBe(true);
  expect(data.items.map((entry) => entry.id)).toEqual(['draft-only']);
  expect('priceDraft' in data.items[0]!, 'Unknown drafts are omitted, not reported as none').toBe(false);
});

type Usage = { sql: string; count: number; written?: number };

function trackD1Rows(db: D1Database, rows: Usage[]) {
  const session = db.withSession('first-primary');
  const sqlByStatement = new WeakMap<D1PreparedStatement, string>();
  vi.spyOn(db, 'withSession').mockReturnValue(session);
  function trackStatement(statement: D1PreparedStatement, sql: string) {
    sqlByStatement.set(statement, sql);
    const bind = statement.bind.bind(statement);
    const all = statement.all.bind(statement);
    vi.spyOn(statement, 'bind').mockImplementation((...values: unknown[]) => trackStatement(bind(...values), sql));
    vi.spyOn(statement, 'all').mockImplementation(async () => {
      const result = await all();
      rows.push({ sql, count: result.meta.rows_read ?? 0, written: result.meta.rows_written ?? 0 });
      return result;
    });
    return statement;
  }
  for (const binding of [db, session]) {
    const prepare = binding.prepare.bind(binding);
    vi.spyOn(binding, 'prepare').mockImplementation((sql) => trackStatement(prepare(sql), sql));
    const batch = binding.batch.bind(binding);
    vi.spyOn(binding, 'batch').mockImplementation(async (statements) => {
      const results = await batch(statements);
      for (const [index, result] of results.entries())
        rows.push({
          sql: sqlByStatement.get(statements[index]!) ?? 'batch',
          count: result.meta.rows_read ?? 0,
          written: result.meta.rows_written ?? 0,
        });
      return results;
    });
  }
}

function d1Usage(rows: Usage[]) {
  return {
    rowsRead: rows.reduce((total, result) => total + result.count, 0),
    rowsWritten: rows.reduce((total, result) => total + (result.written ?? 0), 0),
  };
}

test('the picker reads the saved Release and Artist while the publication check source is down', async ({ task }) => {
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const rows: Usage[] = [];
  trackD1Rows(db, rows);
  const prepare = env.COMMERCE_DB.prepare.bind(env.COMMERCE_DB);
  const unavailable = vi.spyOn(env.COMMERCE_DB, 'prepare').mockImplementation((sql) => {
    if (sql.includes('FROM CatalogOperation')) throw new Error('Publication check source unavailable');
    return prepare(sql);
  });
  const deps = {
    runtime,
    db,
    commerce: env.COMMERCE_DB,
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    readOpenPreorders: async () => [],
  };
  await db.batch([
    db.prepare(`INSERT INTO revisions (id, collection, entry_id, data)
      VALUES ('picker-draft', 'releases', 'picker-release', '{"title":"Saved release","_references":{"artist":["picker-group"]}}')`),
    db.prepare(`INSERT INTO ec_releases (id, slug, title, locale, draft_revision_id)
      VALUES ('picker-release', 'release', 'Old release', 'en', 'picker-draft')`),
    db.prepare(`INSERT INTO ec_artists (id, slug, title, locale, translation_group)
      VALUES ('picker-artist', 'artist', 'Saved artist', 'en', 'picker-group')`),
  ]);
  try {
    const read = (query: string) => readStaffWorkspace(new Request(`https://staff.invalid/?${query}`), deps);
    rows.length = 0;
    const releases = await read('view=picker&collection=releases&q=Saved+artist');
    expect(releases.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await releases.json()).toEqual({
      success: true,
      data: {
        items: [
          {
            id: 'picker-release',
            slug: 'release',
            data: { title: 'Saved release', artist: 'picker-artist' },
            artistTitle: 'Saved artist',
          },
        ],
      },
    });
    const releaseUsage = d1Usage(rows);
    rows.length = 0;
    const artists = await read('view=picker&collection=artists');
    expect(await artists.json()).toMatchObject({ data: { items: [{ id: 'picker-artist' }] } });
    const artistUsage = d1Usage(rows);
    expect(unavailable).not.toHaveBeenCalled();
    expect(releaseUsage.rowsWritten + artistUsage.rowsWritten).toBe(0);
    expect(releaseUsage.rowsRead + artistUsage.rowsRead).toBeLessThan(12);
    Object.assign(task.meta, { staffPickerUsage: { release: releaseUsage, artist: artistUsage } });
    expect((await read('view=picker&collection=artists&status=draft')).status).toBe(400);
    const list = await read('collection=releases');
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({
      success: true,
      data: { total: 1, items: [{ id: 'picker-release', publicationState: 'checkUnknown' }] },
    });
  } finally {
    await db.batch([
      db.prepare("DELETE FROM ec_releases WHERE id = 'picker-release'"),
      db.prepare("DELETE FROM ec_artists WHERE id = 'picker-artist'"),
      db.prepare("DELETE FROM revisions WHERE id = 'picker-draft'"),
    ]);
    await scoped.db.destroy();
  }
});

test('the picker continues beyond the collection scan limit with one bounded page', async ({ task }) => {
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const rows: Usage[] = [];
  trackD1Rows(db, rows);
  const deps = {
    runtime,
    db,
    commerce: env.COMMERCE_DB,
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    readOpenPreorders: async () => [],
  };
  await db
    .prepare(
      `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 1001)
      INSERT INTO ec_artists (id, slug, title)
      SELECT printf('picker-%04d', n), printf('picker-%04d', n), 'Artist ' || n FROM seq`,
    )
    .run();
  try {
    const read = (suffix = '') =>
      readStaffWorkspace(new Request(`https://staff.invalid/?view=picker&collection=artists&limit=2${suffix}`), deps);
    rows.length = 0;
    const initial = await read();
    expect(await initial.json()).toMatchObject({
      data: { items: [{ id: 'picker-0001' }, { id: 'picker-0002' }], nextCursor: 'picker-0002' },
    });
    const first = d1Usage(rows);
    rows.length = 0;
    const empty = await read('&q=1001');
    expect(await empty.json()).toEqual({ success: true, data: { items: [], nextCursor: 'picker-0050' } });
    const search = d1Usage(rows);
    rows.length = 0;
    const continued = await read('&cursor=picker-0999&q=1001');
    expect(await continued.json()).toMatchObject({ data: { items: [{ id: 'picker-1001' }] } });
    const later = d1Usage(rows);
    expect(first.rowsRead).toBeLessThanOrEqual(4);
    expect(search.rowsRead).toBeLessThanOrEqual(51);
    expect(later.rowsRead).toBeLessThanOrEqual(4);
    expect(first.rowsWritten + search.rowsWritten + later.rowsWritten).toBe(0);
    Object.assign(task.meta, { staffPickerLargeCollectionUsage: { first, search, later } });
    const list = (suffix = '') =>
      readStaffWorkspace(new Request(`https://staff.invalid/?collection=artists&limit=2${suffix}`), deps);
    const large = await list();
    expect(large.status).toBe(200);
    const { data } = await large.json<{ data: { items: { id: string }[]; total: number; nextCursor: string } }>();
    expect(data.total).toBe(1001);
    expect(data.items).toHaveLength(2);
    expect(data.nextCursor).toBeTruthy();
    const continuation = await list(`&cursor=${encodeURIComponent(data.nextCursor)}`);
    const next = await continuation.json<{ data: typeof data }>();
    expect(next.data.total).toBe(1001);
    expect(new Set([...data.items, ...next.data.items].map(({ id }) => id)).size).toBe(4);
    expect((await list('&status=draft')).status).toBe(400);
  } finally {
    await db.prepare("DELETE FROM ec_artists WHERE id GLOB 'picker-[0-9]*'").run();
    await scoped.db.destroy();
  }
});

async function nativeWorkspace() {
  const scoped = createRequestScopedDb({
    config: { binding: 'TEST_CMS_DB', session: 'primary-first' },
    isAuthenticated: true,
    isWrite: true,
    cookies: { get: () => undefined, set: () => undefined },
    url: new URL('http://localhost'),
  });
  if (!scoped) throw new Error('Native D1 adapter unavailable');
  await runMigrations(scoped.db);
  const registry = new SchemaRegistry(scoped.db);
  for (const slug of Object.keys(sourceCollectionNames)) {
    if (await registry.getCollection(slug)) continue;
    await registry.createCollection({ slug, label: slug, routable: false, supports: ['drafts', 'revisions'] });
    await registry.createField(slug, { slug: 'title', label: 'Title', type: 'string' });
  }
  for (const [collection, fields] of [
    ['distro', ['artist_or_label', 'group', 'format', 'format_override']],
    ['navigation', ['order', 'url']],
    ['socials', ['order', 'url']],
    ['shows', ['date']],
  ] as const) {
    for (const field of fields)
      if (!(await registry.getField(collection, field)))
        await registry.createField(collection, {
          slug: field,
          label: field,
          type: field === 'order' ? 'number' : 'string',
        });
  }
  const repository = new ContentRepository(scoped.db);
  const revisions = new RevisionRepository(scoped.db);
  const runtime = {
    db: scoped.db,
    handleContentList: async (section: string, opts: { limit: number; cursor: string | undefined }) => ({
      success: true,
      data: await repository.findMany(section, {
        ...opts,
        orderBy: { field: 'createdAt', direction: 'asc' },
      }),
    }),
    handleRevisionGet: async (id: string) => {
      const item = await revisions.findById(id);
      return item ? { success: true, data: { item } } : { success: false };
    },
  } as unknown as EmDashRuntime;
  return { runtime, scoped };
}

test('opening a Release returns its saved Artist title, catalog numbers and cover metadata', async () => {
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const commerce = env.COMMERCE_DB;
  const release = {
    id: 'record-details',
    slug: 'record-details',
    data: {
      title: 'Release details',
      artist: 'record-artist',
      catalog_number: 'BBR#012',
      cover_image: { id: 'record-cover', provider: 'local' },
      gallery: [{ id: 'record-gallery', provider: 'local' }],
    },
  };
  const artist = {
    id: 'record-artist',
    slug: 'record-artist',
    liveRevisionId: 'published-artist',
    draftRevisionId: 'draft-artist',
    data: { title: 'Saved Artist title' },
    liveData: { title: 'Published Artist title' },
  };
  const media = {
    id: 'record-cover',
    filename: 'cover.webp',
    storageKey: 'fixture/cover.webp',
    alt: 'Cover artwork',
    width: 720,
    height: 720,
  };
  const handleContentGet = vi.fn(async (collection: string) => ({
    success: true,
    data: { _rev: 'record-details-revision', item: collection === 'artists' ? artist : release },
  }));
  const handleContentList = vi.fn(async () => ({ success: true, data: { items: [release] } }));
  const handleMediaGet = vi.fn(async () => ({ success: true, data: { item: media } }));
  const rows: Usage[] = [];
  try {
    await db
      .prepare(
        "INSERT INTO ec_releases (id, slug, title) VALUES ('record-details', 'record-details', 'Release details')",
      )
      .run();
    trackD1Rows(db, rows);
    trackD1Rows(commerce, rows);
    const read = () =>
      readStaffWorkspace(new Request('https://staff.invalid/?view=record&collection=releases&id=record-details'), {
        runtime: { ...runtime, handleContentGet, handleContentList, handleMediaGet } as unknown as EmDashRuntime,
        db,
        commerce,
        bucket: env.TEST_SNAPSHOTS,
        environment: 'local',
        readOpenPreorders: async () => [],
      });
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        workspace: { artistTitle: 'Published Artist title' },
        artistTitle: { kind: 'ready', value: 'Saved Artist title' },
        catalogNumbers: {
          kind: 'ready',
          value: {
            items: [
              {
                catalogNumber: 'BBR#012',
                releaseId: 'record-details',
                slug: 'record-details',
                title: 'Release details',
                status: 'draft',
              },
            ],
            nextFreeNumber: 'BBR#013',
          },
        },
        coverMedia: { kind: 'ready', value: media },
      },
    });
    expect(handleContentGet).toHaveBeenCalledTimes(2);
    expect(handleContentGet).toHaveBeenCalledWith('artists', 'record-artist', undefined, { includeDrafts: true });
    expect(handleContentList).toHaveBeenCalledExactlyOnceWith('releases', { limit: 100 });
    expect(handleMediaGet).toHaveBeenCalledExactlyOnceWith('record-cover');
    handleContentList.mockRejectedValueOnce(new Error('Catalog numbers unavailable'));
    handleMediaGet.mockRejectedValueOnce(new Error('Cover unavailable'));
    expect(await (await read()).json()).toMatchObject({
      data: {
        artistTitle: { kind: 'ready', value: 'Saved Artist title' },
        catalogNumbers: { kind: 'unavailable' },
        coverMedia: { kind: 'unavailable' },
      },
    });
    expect(d1Usage(rows).rowsWritten).toBe(0);
  } finally {
    await db.prepare("DELETE FROM ec_releases WHERE id = 'record-details'").run();
    await scoped.db.destroy();
  }
});

test('opening a record reads its workspace and selling state without writing D1 or setting a session cookie', async () => {
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const commerce = env.COMMERCE_DB;
  const prisma = createPrismaClient({ COMMERCE_DB: commerce });
  const repository = new ContentRepository(scoped.db);
  const handleContentGet = vi.fn(async (collection: string, id: string) => {
    const item = await repository.findById(collection, id);
    return item
      ? { success: true, data: { _rev: 'record-open-revision', item } }
      : { success: false, error: { code: 'NOT_FOUND' } };
  });
  const readRecordCommerce = vi.fn(async () => ({
    stock: { kind: 'ready' as const, value: { quantity: 3 } },
    selling: { kind: 'ready' as const, value: { state: 'setup_required' } },
    publication: { kind: 'unavailable' as const },
  }));
  const rows: Usage[] = [];
  const variantId = 'variant_record_open';
  const latestPublication = {
    id: crypto.randomUUID(),
    status: 'failed',
    requestedAt: 20,
    completedAt: 25,
    stage: 'failed',
    failureReason: 'The website update failed.',
  };
  const publicationAttempts = [
    [crypto.randomUUID(), 'local', 'distro', 'failed', 10, null],
    [latestPublication.id, 'local', 'distro', 'failed', latestPublication.requestedAt, null],
    [crypto.randomUUID(), 'local', 'releases', 'failed', 30, null],
    [crypto.randomUUID(), 'uat', 'distro', 'failed', 40, null],
    [crypto.randomUUID(), 'local', 'distro', 'pending', 50, 'legacy-ci'],
  ] as const;
  try {
    await db
      .prepare(
        `INSERT INTO ec_distro (id, slug, title)
      VALUES ('record-open', 'record-open', 'Record open'), ('record-unlinked', 'record-unlinked', 'Unlinked')`,
      )
      .run();
    await prisma.storeItemOption.create({
      data: {
        variantId,
        sourceKind: 'distro',
        sourceId: 'record-open',
        cmsSourceId: 'record-open',
        storeItemSlug: 'record-open',
      },
    });
    await db.batch(
      publicationAttempts.map(([id, environment, collection, status, requestedAt, ciRunId]) =>
        db
          .prepare(
            `INSERT INTO _blackbox_publications (id, environment, actor_email, requested_revision, requested_at,
              completed_at, status, stage, failure_code, request_json, ci_run_id)
            VALUES (?, ?, 'record-review@example.com', 'record-open-revision', ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            id,
            environment,
            requestedAt,
            status === 'failed' ? requestedAt + 5 : null,
            status,
            status,
            status === 'failed' ? latestPublication.failureReason : null,
            JSON.stringify({ records: [{ collection, recordId: 'record-open' }] }),
            ciRunId,
          ),
      ),
    );
    trackD1Rows(db, rows);
    trackD1Rows(commerce, rows);
    const read = (query: string) =>
      readStaffWorkspace(new Request(`https://staff.invalid/?view=record&${query}`), {
        runtime: { ...runtime, handleContentGet } as unknown as EmDashRuntime,
        db,
        commerce,
        bucket: env.TEST_SNAPSHOTS,
        environment: 'local',
        readOpenPreorders: async () => [],
        readRecordCommerce,
      });
    const response = await read('collection=distro&id=record-open');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        record: { _rev: 'record-open-revision', item: { id: 'record-open', data: { title: 'Record open' } } },
        workspace: { id: 'record-open', publicationState: 'draft', acceptedData: null, selling: { variantId } },
        entryChanges: { kind: 'ready', value: { kind: 'draft', priceDraft: false } },
        reviewCount: { kind: 'ready', value: { total: true, count: 2 } },
        publicationSummary: { kind: 'ready', value: latestPublication },
        artistTitle: { kind: 'ready', value: null },
        catalogNumbers: { kind: 'ready', value: null },
        coverMedia: { kind: 'ready', value: null },
        commerce: { variantId, ...(await readRecordCommerce.mock.results[0]!.value) },
      },
    });
    expect(handleContentGet).toHaveBeenCalledTimes(1);
    expect(await (await read('collection=distro&id=record-unlinked')).json()).toMatchObject({
      data: { commerce: null, publicationSummary: { kind: 'ready', value: null } },
    });
    expect(readRecordCommerce).toHaveBeenCalledExactlyOnceWith(variantId);
    expect((await read('collection=distro&id=record-missing')).status).toBe(404);
    expect((await read('collection=distro&id=record-open&id=record-unlinked')).status).toBe(400);
    expect(d1Usage(rows).rowsWritten).toBe(0);
  } finally {
    await db
      .prepare('DELETE FROM _blackbox_publications WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(publicationAttempts.map(([id]) => id)))
      .run();
    await db.prepare("DELETE FROM ec_distro WHERE id IN ('record-open', 'record-unlinked')").run();
    await prisma.storeItemOption.deleteMany({ where: { variantId } });
    await prisma.$disconnect();
    await scoped.db.destroy();
  }
});

test('To do and Review count share Review changes, including price-only drafts and bounded overflow', async ({
  task,
}) => {
  const rows: Usage[] = [];
  trackD1Rows(env.TEST_CMS_DB, rows);
  trackD1Rows(env.COMMERCE_DB, rows);
  const { runtime, scoped } = await nativeWorkspace();
  const db = env.TEST_CMS_DB;
  const releases = Array.from({ length: 135 }, (_, index) => {
    const id = `todo-release-${String(index).padStart(3, '0')}`;
    return {
      collection: 'releases',
      id,
      slug: id,
      revisionId: `${id}-live`,
      data: {
        catalog_number: `BBR#${String(index + 1).padStart(3, '0')}`,
        title: `Release ${index}`,
        artist: 'todo-artist',
        release_stage: 'released',
        release_date: '2026-01-01',
        cover_image: { id: 'todo-image' },
        cover_image_alt: 'Fixture cover',
      },
    };
  });
  const deps = {
    runtime,
    db,
    commerce: env.COMMERCE_DB,
    readOpenPreorders: async () => [],
    bucket: env.TEST_SNAPSHOTS,
    environment: 'local' as const,
    readOrderSummary: async () => {
      throw new Error('Orders unavailable');
    },
  };
  const draft = {
    collection: 'releases' as const,
    recordId: releases[0]!.id,
    price: { kind: 'fixed' as const, currencyCode: 'EUR' as const, amountMinor: 1800 },
    liveAmountWhenStaged: 1500,
    attempt: null,
    updatedBy: null,
    updatedAt: '2026-09-30T12:00:00.000Z',
    revision: 'r1',
  };
  const seed = async (start: number, end: number) => {
    const statements = releases.slice(start, end).flatMap((record, offset) => {
      const index = start + offset;
      const revised = index === 1 || index % 4 === 2;
      const draftRevision = revised ? `${record.id}-draft` : null;
      const entry = db
        .prepare(
          `INSERT INTO ec_releases
        (id, slug, title, created_at, live_revision_id, draft_revision_id, locale)
        VALUES (?, ?, ?, ?, ?, ?, 'en')`,
        )
        .bind(
          record.id,
          record.slug,
          record.data.title,
          new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
          record.revisionId,
          draftRevision,
        );
      const live = db
        .prepare("INSERT INTO revisions (id, collection, entry_id, data) VALUES (?, 'releases', ?, ?)")
        .bind(record.revisionId, record.id, JSON.stringify(record.data));
      return revised
        ? [
            live,
            db
              .prepare(
                `INSERT INTO revisions (id, collection, entry_id, data)
        VALUES (?, 'releases', ?, ?)`,
              )
              .bind(
                draftRevision,
                record.id,
                JSON.stringify({
                  ...record.data,
                  title: index === 1 ? record.data.title : `Changed ${index}`,
                  ...(index === 2 ? { summary: 'Saved summary' } : {}),
                  _references: { artist: ['todo-artist-group'] },
                }),
              ),
            entry,
          ]
        : [live, entry];
    });
    await db.batch(statements);
  };
  try {
    await db
      .prepare(
        `INSERT INTO revisions (id, collection, entry_id, data)
        VALUES ('todo-artist-live', 'artists', 'todo-artist', '{"title":"Fixture Band"}')`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO ec_artists (id, slug, title, translation_group, locale, live_revision_id)
      VALUES ('todo-artist', 'todo-artist', 'Fixture Band', 'todo-artist-group', 'en', 'todo-artist-live')`,
      )
      .run();
    await new OptionsRepository(scoped.db).set(
      `plugin:blackbox-editorial:price-draft:releases:${draft.recordId}`,
      draft,
    );
    await seed(0, 4);
    await env.TEST_SNAPSHOTS.delete(currentPublicationKey('local'));
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII='),
      (c) => c.charCodeAt(0),
    );
    const { sha256, size } = await storeSnapshotMedia(deps.bucket, 'local', bytes);
    const snapshot = await completeSnapshot(
      deps.bucket,
      'local',
      JSON.stringify({
        schemaVersion: 1,
        environment: 'local',
        media: [{ id: 'todo-image', sha256, size, filename: 'cover.png', mimeType: 'image/png', width: 1, height: 1 }],
        records: [
          {
            collection: 'artists',
            id: 'todo-artist',
            slug: 'todo-artist',
            revisionId: 'todo-artist-live',
            data: {
              title: 'Fixture Band',
              genre: 'Rock',
              bio: 'Fixture artist',
              image: { id: 'todo-image' },
              image_alt: 'Fixture artist',
            },
          },
          ...releases.slice(0, -1),
        ],
      }),
    );
    await activatePublication(deps.bucket, 'local', {
      id: crypto.randomUUID(),
      snapshotSha256: snapshot.sha256,
      generation: 0,
    });
    const read = (view: string) =>
      readStaffWorkspace(new Request(`https://staff.invalid/?view=${view}`), {
        ...deps,
        readPriceDrafts: async () => [draft],
      });
    const old = await read('changes&collection=releases');
    expect((await old.json<{ data: { items: { id: string }[] } }>()).data.items.map((item) => item.id)).toEqual([
      releases[0]!.id,
      releases[2]!.id,
    ]);
    const todo = await read('todo');
    expect(todo.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await todo.json()).toMatchObject({
      changes: {
        kind: 'ready',
        value: {
          count: { total: true, count: 2 },
          firstEntries: [
            { entryId: releases[0]!.id, collection: 'releases', title: 'Release 0' },
            { entryId: releases[2]!.id, collection: 'releases', title: 'Changed 2' },
          ],
        },
      },
      orders: { kind: 'unavailable' },
      recentlyDone: { kind: 'unavailable' },
    });
    expect(await (await read('review-count')).json()).toEqual({ kind: 'ready', value: { total: true, count: 2 } });
    for (const invalid of ['todo&limit=1', 'review-count&view=changes']) expect((await read(invalid)).status).toBe(400);

    await seed(4, releases.length);
    rows.length = 0;
    expect(await (await read('review-count')).json()).toEqual({ kind: 'ready', value: { total: false, atLeast: 26 } });
    const statements = [...rows];
    const plan = await db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT id, slug, draft_revision_id, live_revision_id
      FROM ec_releases WHERE deleted_at IS NULL ORDER BY created_at, id LIMIT 100`,
      )
      .all<{ detail: string }>();
    expect(plan.results.map(({ detail }) => detail).join(' ')).toContain('idx_ec_releases_deleted_created_id');
    const rowsRead = statements.reduce((total, result) => total + result.count, 0);
    Object.assign(task.meta, { staffDataContract: { read: 'savedChanges', rowsRead, statements, plan: plan.results } });
    expect(rowsRead).toBeGreaterThan(100);
    expect(rowsRead).toBeLessThan(250);

    await db.batch(
      (['pending', 'failed'] as const).map((status, index) => {
        const { id: recordId, data } = releases[index + 3]!;
        const revisionId = `${recordId}-${status}`;
        return db
          .prepare(
            `INSERT INTO _blackbox_publications
        (id, environment, actor_email, requested_revision, requested_at, status, request_json)
        VALUES (?, 'local', 'slice-three@example.com', ?, ?, ?, ?)`,
          )
          .bind(
            crypto.randomUUID(),
            revisionId,
            Date.now() + index,
            status,
            JSON.stringify({ collection: 'releases', recordId, revisionId, title: data.title }),
          );
      }),
    );
    const listUsage: Record<string, ReturnType<typeof d1Usage> & { enrichment: number; statements: Usage[] }> = {};
    const list = async (label: string, params = new URLSearchParams()) => {
      rows.length = 0;
      const response = await readStaffWorkspace(
        new Request(`https://staff.invalid/?collection=releases&limit=25&${params}`),
        deps,
      );
      expect(response.status).toBe(200);
      const { data } = (await response.json()) as {
        data: {
          items: { id: string; publicationState: string }[];
          total: number;
          nextCursor?: string;
        };
      };
      const usage = d1Usage(rows);
      const enrichment = d1Usage(
        rows.filter(
          ({ sql }) => !sql.includes(' AS positionValue FROM') && !sql.startsWith('SELECT count(*) AS total'),
        ),
      ).rowsRead;
      listUsage[label] = { ...usage, enrichment, statements: [...rows] };
      expect(enrichment).toBeLessThan(150);
      expect(
        usage.rowsRead,
        JSON.stringify(rows.map(({ sql, count }) => [sql.trim().slice(0, 100), count])),
      ).toBeLessThan(700);
      expect(usage.rowsWritten).toBe(0);
      expect(data).not.toHaveProperty('counts');
      expect(data.total).toBe(135);
      return data;
    };
    const unfiltered = await list('first');
    expect(unfiltered.items).toHaveLength(25);
    expect(unfiltered.nextCursor).toBeTruthy();
    const filters = new URLSearchParams({ q: 'Fixture Band', sort: 'title' });
    const first = await list('search', filters);
    expect(first.items).toHaveLength(25);
    expect(first.nextCursor).toBeTruthy();
    filters.set('cursor', first.nextCursor!);
    const second = await list('searchContinuation', filters);
    expect(second.items).toHaveLength(25);
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(50);
    expect(first.items).toEqual(unfiltered.items);
    const check = await list('checkNeeded', new URLSearchParams({ q: releases[4]!.slug }));
    expect(check.items).toMatchObject([{ id: releases[4]!.id, publicationState: 'checkNeeded' }]);
    expect(check.nextCursor).toBeUndefined();
    const countPlan = await db
      .prepare('EXPLAIN QUERY PLAN SELECT count(*) AS total FROM ec_releases WHERE deleted_at IS NULL')
      .all<{ detail: string }>();
    expect(countPlan.results.map(({ detail }) => detail).join(' ')).toContain('COVERING INDEX');
    Object.assign(task.meta, { staffListUsage: listUsage, staffListCountPlan: countPlan.results });

    await db
      .prepare("INSERT INTO ec_distro (id, slug, title) VALUES ('entry-changes-draft', 'entry-changes-draft', 'Draft')")
      .run();
    const entryReads = [];
    for (const [scenario, selection, status, value, maxRows] of [
      [
        'two fields',
        `releases&id=${releases[2]!.id}`,
        200,
        {
          kind: 'published',
          changedFields: ['title', 'summary'],
          priceDraft: false,
        },
        4,
      ],
      ['draft', 'distro&id=entry-changes-draft', 200, { kind: 'draft', priceDraft: false }, 2],
      [
        'price only',
        `releases&id=${releases[0]!.id}`,
        200,
        {
          kind: 'published',
          changedFields: [],
          priceDraft: true,
        },
        2,
      ],
      ['unknown ID', 'distro&id=entry-changes-missing', 404, undefined, 1],
    ] as const) {
      rows.length = 0;
      const response = await read(`entry-changes&collection=${selection}`);
      expect(response.status, scenario).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      if (value) expect(await response.json()).toEqual({ kind: 'ready', value });
      const rowsRead = rows.reduce((total, result) => total + result.count, 0);
      expect(rowsRead, scenario).toBeLessThanOrEqual(maxRows);
      entryReads.push({ scenario, rowsRead, statements: [...rows] });
    }
    Object.assign(task.meta, { staffEntryChanges: entryReads });
    for (const invalid of ['releases&id=known&id=other', 'artists&id=known', 'releases&id=known&limit=1'])
      expect((await read(`entry-changes&collection=${invalid}`)).status).toBe(400);
  } finally {
    await db.batch([
      db.prepare("DELETE FROM ec_distro WHERE id = 'entry-changes-draft'"),
      db.prepare("DELETE FROM ec_artists WHERE id = 'todo-artist'"),
      db.prepare("DELETE FROM ec_releases WHERE id LIKE 'todo-release-%'"),
      db.prepare("DELETE FROM revisions WHERE id LIKE 'todo-release-%'"),
      db.prepare("DELETE FROM revisions WHERE id = 'todo-artist-live'"),
      db.prepare("DELETE FROM _blackbox_publications WHERE actor_email = 'slice-three@example.com'"),
      db
        .prepare('DELETE FROM options WHERE name = ?')
        .bind(`plugin:blackbox-editorial:price-draft:releases:${draft.recordId}`),
    ]);
    await deps.bucket.delete(currentPublicationKey('local'));
    await scoped.db.destroy();
  }
});

test.for(['navigation', 'socials'] as const)(
  'reordering %s stages private drafts and rejects stale sets',
  async (collection, { task }) => {
    const rows: Usage[] = [];
    const db = env.TEST_CMS_DB;
    trackD1Rows(db, rows);
    const { runtime, scoped } = await nativeWorkspace();
    const deps = {
      runtime,
      db,
      commerce: env.COMMERCE_DB,
      bucket: env.TEST_SNAPSHOTS,
      environment: 'local' as const,
      readOpenPreorders: async () => [],
      email: 'member@example.com',
    };
    const records = ['first', 'second'].map((id, order) => ({
      collection,
      id,
      slug: id,
      revisionId: `${id}-live`,
      data:
        collection === 'socials'
          ? { title: order === 0 ? 'Instagram' : 'Facebook', url: 'https://example.com', visible: true, order }
          : { title: id, url: order === 0 ? '/news/' : '/artists/', show_in_header: true, show_in_footer: true, order },
    }));
    const load = (suffix = '') =>
      readStaffWorkspace(new Request(`https://staff.invalid/?collection=${collection}${suffix}`), deps);
    const accepted = await completeSnapshot(
      deps.bucket,
      'local',
      JSON.stringify({ schemaVersion: 1, environment: 'local', records, media: [] }),
    );
    await activatePublication(deps.bucket, 'local', {
      id: crypto.randomUUID(),
      snapshotSha256: accepted.sha256,
      generation: 0,
    });
    const draftUrl = collection === 'socials' ? 'https://example.com/saved' : '/shows/';
    await db.batch([
      db
        .prepare("INSERT INTO revisions (id, collection, entry_id, data) VALUES ('first-draft', ?, 'first', ?)")
        .bind(collection, JSON.stringify({ ...records[0]!.data, url: draftUrl })),
      ...records.flatMap((record) => [
        db
          .prepare('INSERT INTO revisions (id, collection, entry_id, data) VALUES (?, ?, ?, ?)')
          .bind(record.revisionId, collection, record.id, JSON.stringify(record.data)),
        db
          .prepare(
            `INSERT INTO ec_${collection} (id, slug, title, url, "order", live_revision_id, draft_revision_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            record.id,
            record.slug,
            record.data.title,
            record.data.url,
            record.data.order,
            record.revisionId,
            record.id === 'first' ? 'first-draft' : null,
          ),
      ]),
    ]);
    try {
      const list = async () =>
        (
          await (
            await load()
          ).json<{ data: { items: { id: string; orderRevision: string; data: { order: number } }[] } }>()
        ).data.items;
      const entries = (await list())
        .reverse()
        .map(({ id, orderRevision }) => ({ id, expectedRevision: orderRevision }));
      rows.length = 0;
      const saved = await writeStaffLinkOrder({ collection, entries }, deps);
      expect(saved.status).toBe(200);
      expect(saved.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await saved.json()).toEqual({ success: true, data: { changedIds: ['second', 'first'] } });
      const success = d1Usage(rows);
      expect(success.rowsWritten).toBeGreaterThanOrEqual(4);
      expect(success.rowsRead).toBeLessThan(85);

      const listed = await list();
      expect(listed.map((item) => [item.id, item.data.order])).toEqual([
        ['second', 0],
        ['first', 1],
      ]);
      const review = (await (await load('&view=changes')).json<{ data: { items: { id: string; data: object }[] } }>())
        .data.items;
      expect(review.map(({ id }) => id).sort()).toEqual(['first', 'second']);
      expect(review.find(({ id }) => id === 'first')?.data).toMatchObject({ url: draftUrl, order: 1 });
      expect(
        (await db.prepare(`SELECT id, "order", live_revision_id AS revision FROM ec_${collection} ORDER BY id`).all())
          .results,
      ).toEqual(records.map(({ id, revisionId, data }) => ({ id, order: data.order, revision: revisionId })));
      expect(await (await deps.bucket.get(currentPublicationKey('local')))?.text()).toContain(accepted.sha256);

      rows.length = 0;
      const staleResponse = await writeStaffLinkOrder({ collection, entries }, deps);
      expect(staleResponse.status).toBe(409);
      expect(await staleResponse.json()).toMatchObject({ code: 'order_conflict' });
      const stale = d1Usage(rows);
      expect(stale.rowsWritten).toBe(0);
      const last = listed[1]!;
      rows.length = 0;
      const incompleteResponse = await writeStaffLinkOrder(
        { collection, entries: [{ id: last.id, expectedRevision: last.orderRevision }] },
        deps,
      );
      expect(incompleteResponse.status).toBe(409);
      expect(await incompleteResponse.json()).toMatchObject({ code: 'order_conflict' });
      const incomplete = d1Usage(rows);
      expect(incomplete.rowsWritten).toBe(0);
      await db
        .prepare(
          `INSERT INTO _blackbox_publications
          (id, environment, actor_email, requested_revision, requested_at, request_json)
          VALUES ('link-order-pending', 'local', 'member@example.com', 'other-revision', 1, ?)`,
        )
        .bind(JSON.stringify({ records: [{ collection, recordId: last.id }] }))
        .run();
      const current = listed.map(({ id, orderRevision }) => ({ id, expectedRevision: orderRevision }));
      const blockedUsage = [];
      for (const blockedOrder of [current, [...current].reverse()]) {
        rows.length = 0;
        const blocked = await writeStaffLinkOrder({ collection, entries: blockedOrder }, deps);
        expect(blocked.status).toBe(409);
        expect(blocked.headers.get('Cache-Control')).toBe('private, no-store');
        expect(await blocked.json()).toMatchObject({
          code: 'publication_in_progress',
          detail: 'The website is updating. Try again when it finishes.',
        });
        const usage = d1Usage(rows);
        expect(usage.rowsWritten).toBe(0);
        expect(usage.rowsRead).toBeLessThan(85);
        blockedUsage.push(usage);
      }
      await db.prepare("DELETE FROM _blackbox_publications WHERE id = 'link-order-pending'").run();
      Object.assign(task.meta, { staffLinkOrderUsage: { collection, success, stale, incomplete, blockedUsage } });
      expect(await list()).toEqual(listed);
    } finally {
      await db.batch([
        db.prepare("DELETE FROM _blackbox_publications WHERE id = 'link-order-pending'"),
        db.prepare(`DELETE FROM ec_${collection} WHERE id IN ('first', 'second')`),
        db.prepare("DELETE FROM revisions WHERE collection = ? AND entry_id IN ('first', 'second')").bind(collection),
        db
          .prepare("DELETE FROM _emdash_revision_prune_queue WHERE collection = ? AND entry_id IN ('first', 'second')")
          .bind(collection),
      ]);
      await deps.bucket.delete(currentPublicationKey('local'));
      await scoped.db.destroy();
    }
  },
);

test('Recently done merges only completed activity by finish time and bounds history reads', async ({ task }) => {
  const cms = env.TEST_CMS_DB;
  const commerce = env.COMMERCE_DB;
  const at = Date.UTC(2026, 11, 7);
  const stamp = (offset: number) => new Date(at + offset).toISOString();
  const recoveredId = crypto.randomUUID();
  const releaseId = crypto.randomUUID();
  const insert = cms.prepare(`INSERT INTO _blackbox_publications
    (id, environment, actor_email, requested_revision, requested_at, completed_at, status, snapshot_sha256, attempts, request_json)
    VALUES (?, 'local', 'recent-done@example.com', 'revision', ?, ?, ?, ?, ?, ?)`);
  await cms.batch([
    insert.bind(
      recoveredId,
      at + 1,
      at + 8,
      'live',
      'a'.repeat(64),
      1,
      JSON.stringify({
        collection: 'news',
        recordId: 'news-recovered',
        revisionId: 'revision',
        title: 'Recovered story',
      }),
    ),
    insert.bind(
      releaseId,
      at + 7,
      at + 7,
      'live',
      'b'.repeat(64),
      0,
      JSON.stringify({
        records: [
          { collection: 'releases', recordId: 'release-resolved', revisionId: 'revision', title: 'Resolved release' },
          { collection: 'news', recordId: 'news-published', revisionId: 'revision', title: 'Published story' },
        ],
      }),
    ),
    insert.bind(crypto.randomUUID(), at + 50, null, 'pending', null, 0, null),
    insert.bind(crypto.randomUUID(), at + 50, at + 52, 'failed', null, 2, null),
    cms
      .prepare(
        `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 135)
      INSERT INTO _blackbox_publications
      (id, environment, actor_email, requested_revision, requested_at, completed_at, status, snapshot_sha256)
      SELECT 'recent-old-' || n, 'local', 'recent-done@example.com', 'revision', ?, ?, 'live', ? FROM seq`,
      )
      .bind(at + 6, at + 6, 'a'.repeat(64)),
  ]);
  await commerce
    .prepare(
      `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 135)
    INSERT INTO CatalogOperation (id, kind, inputFingerprint, actorEmail, variantId, expectedRevision, step, status, results, updatedAt)
    SELECT 'recent-check-' || n, CASE WHEN n = 1 THEN 'item_publish' ELSE 'price_change' END,
      'fixture', 'recent-done@example.com', 'variant_recent', 1, 'completed', 'completed', ?, ? FROM seq`,
    )
    .bind(
      JSON.stringify({ publicationId: releaseId, publishedRevisionId: 'revision', cmsSourceId: 'release-resolved' }),
      stamp(9),
    )
    .run();
  const rows: { sql: string; count: number }[] = [];
  trackD1Rows(cms, rows);
  trackD1Rows(commerce, rows);
  const shipped = {
    kind: 'orders_shipped',
    finishedAt: stamp(10),
    orderCount: 2,
    shippingEmail: 'not_delivered',
  } as const;
  const read = () =>
    readStaffRecentlyDone({
      db: cms,
      commerce,
      environment: 'local',
      readRecentlyShipped: async () => [shipped],
    });
  const resolvedRelease = {
    kind: 'check_resolved',
    finishedAt: stamp(9),
    entry: { collection: 'releases', entryId: 'release-resolved', title: 'Resolved release' },
    outcome: 'published',
  };
  try {
    await expect(read()).resolves.toEqual([
      shipped,
      resolvedRelease,
      { kind: 'website_publication', finishedAt: stamp(8), entryCount: 1, action: 'publish' },
      {
        kind: 'check_resolved',
        finishedAt: stamp(8),
        entry: { collection: 'news', entryId: 'news-recovered', title: 'Recovered story' },
        outcome: 'website_confirmed',
      },
      { kind: 'website_publication', finishedAt: stamp(7), entryCount: 2, action: 'publish' },
    ]);
    const rowsRead = rows.reduce((total, result) => total + result.count, 0);
    Object.assign(task.meta, { staffDataContract: { read: 'recentlyDoneCMS', rowsRead, statements: [...rows] } });
    expect(rowsRead).toBeLessThan(30);

    const operation = commerce.prepare(
      `INSERT INTO CatalogOperation (id, kind, inputFingerprint, actorEmail, variantId, expectedRevision, step, status, results, updatedAt)
      VALUES (?, 'item_publish', 'fixture', 'recent-done@example.com', 'variant_recent', 1, 'completed', 'completed', ?, ?)`,
    );
    const results = { publicationId: releaseId, publishedRevisionId: 'revision', cmsSourceId: 'release-resolved' };
    const supersededId = 'recent-check-superseded';
    await commerce.batch([
      operation.bind(
        supersededId,
        JSON.stringify({ ...results, outcome: 'superseded', supersededStep: 'publication_requested' }),
        stamp(11),
      ),
      operation.bind(
        'recent-check-replacement',
        JSON.stringify({ ...results, supersedesOperationId: supersededId }),
        stamp(12),
      ),
      operation.bind('recent-check-verified', JSON.stringify({ ...results, outcome: 'verified' }), stamp(13)),
    ]);
    await expect(read()).resolves.toEqual([
      { ...resolvedRelease, finishedAt: stamp(13), outcome: 'verified' },
      { ...resolvedRelease, finishedAt: stamp(12), outcome: 'published_again' },
      shipped,
      resolvedRelease,
      { kind: 'website_publication', finishedAt: stamp(8), entryCount: 1, action: 'publish' },
    ]);
  } finally {
    await cms.prepare("DELETE FROM _blackbox_publications WHERE actor_email = 'recent-done@example.com'").run();
    await commerce.prepare("DELETE FROM CatalogOperation WHERE actorEmail = 'recent-done@example.com'").run();
  }
});

test('named checks coalesce unresolved items and use newer live and accepted revisions to suppress old attempts', async ({
  task,
}) => {
  const cms = env.TEST_CMS_DB;
  const commerce = env.COMMERCE_DB;
  const rows: { sql: string; count: number }[] = [];
  trackD1Rows(cms, rows);
  trackD1Rows(commerce, rows);
  const { runtime, scoped } = await nativeWorkspace();
  const prisma = createPrismaClient(env);
  const at = Date.UTC(2026, 11, 6);
  const target = (recordId: string, revisionId: string, title?: string, collection = 'news') => ({
    recordId,
    revisionId,
    title,
    collection,
  });
  const liveItem = crypto.randomUUID();
  const parkedOperationId = crypto.randomUUID();
  const current = crypto.randomUUID();
  const legacy = crypto.randomUUID();
  const receipt = (id: string, time: number, status: string, revisionId: string, intent?: object) =>
    cms
      .prepare(
        `INSERT INTO _blackbox_publications
      (id, environment, actor_email, requested_revision, requested_at, status, snapshot_sha256, request_json)
      VALUES (?, 'local', 'todo-check@example.com', ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        revisionId,
        at + time,
        status,
        status === 'live' ? 'a'.repeat(64) : null,
        intent ? JSON.stringify(intent) : null,
      );
  const variants = ['variant_todo_check_live', 'variant_todo_check_failed', 'variant_todo_check_missing'];
  try {
    for (const variantId of variants)
      await prisma.storeItemOption.create({
        data: {
          variantId,
          sourceKind: 'release',
          sourceId: variantId,
          cmsSourceId: variantId,
          storeItemSlug: variantId,
        },
      });
    const failedItem = crypto.randomUUID();
    await cms.batch([
      receipt(
        liveItem,
        5,
        'live',
        'item-live-revision',
        target(variants[0]!, 'item-live-revision', 'Live item', 'releases'),
      ),
      receipt(
        failedItem,
        181,
        'failed',
        'item-failed-revision',
        target(variants[1]!, 'item-failed-revision', 'Failed item', 'releases'),
      ),
      receipt(current, 182, 'pending', 'current-revision', {
        records: [
          target('todo-check-accepted', 'accepted-revision', 'Accepted'),
          target('todo-check-current', 'current-revision'),
        ],
      }),
      receipt(legacy, 183, 'failed', 'legacy-check-revision'),
      receipt(crypto.randomUUID(), 184, 'pending', 'unmapped-legacy-revision'),
      ...Array.from({ length: 135 }, (_, index) =>
        receipt(
          crypto.randomUUID(),
          10 + index,
          ['pending', 'failed', 'live'][index % 3]!,
          `historical-${index}`,
          target('todo-check-old', `historical-${index}`, 'Older attempt'),
        ),
      ),
      cms.prepare(
        `INSERT INTO ec_news (id, slug, title) VALUES ('todo-check-current', 'todo-check-current', 'Current story')`,
      ),
      cms.prepare(
        `INSERT INTO ec_releases (id, slug, title) VALUES ('variant_todo_check_missing', 'variant_todo_check_missing', 'Missing receipt item')`,
      ),
      cms.prepare(`INSERT INTO revisions (id, collection, entry_id, data)
        VALUES ('legacy-check-revision', 'news', 'todo-check-legacy', '{"title":"Earlier story"}')`),
    ]);
    const operation = (
      variant: string,
      kind: string,
      status: string,
      receiptId?: string,
      revisionId?: string,
      reason?: string,
    ) =>
      commerce
        .prepare(
          `INSERT INTO CatalogOperation (id, variantId, kind, status, step, expectedRevision, inputFingerprint, actorEmail, results, safeReason)
        VALUES (?, ?, ?, ?, ?, 1, 'fixture', 'todo-check@example.com', ?, ?)`,
        )
        .bind(
          variant === variants[0] ? parkedOperationId : crypto.randomUUID(),
          variant,
          kind,
          status,
          status === 'completed' ? 'completed' : 'publication_requested',
          JSON.stringify({ publicationId: receiptId, publishedRevisionId: revisionId }),
          reason ?? null,
        );
    await commerce.batch([
      operation(variants[0]!, 'item_publish', 'needs_review', liveItem, 'item-live-revision', 'revision_conflict'),
      operation(variants[1]!, 'item_publish', 'pending', failedItem, 'item-failed-revision'),
      operation(variants[2]!, 'item_publish', 'pending', crypto.randomUUID(), 'unknown-revision'),
      ...Array.from({ length: 150 }, (_, index) =>
        operation(`variant_todo_check_z${index}`, 'price_change', index < 19 ? 'pending' : 'completed'),
      ),
    ]);
    rows.length = 0;
    const checks = await readStaffPublicationChecks({
      runtime,
      db: cms,
      commerce,
      environment: 'local',
      snapshot: {
        schemaVersion: 1,
        environment: 'local',
        media: [],
        records: [
          {
            collection: 'news',
            id: 'todo-check-accepted',
            slug: 'todo-check-accepted',
            revisionId: 'accepted-revision',
            data: { title: 'Accepted' },
          },
        ],
      },
    });
    expect(checks.kind).toBe('partial');
    expect(checks.entries).toEqual(
      expect.arrayContaining([
        {
          kind: 'website',
          status: 'pending',
          collection: 'news',
          entryId: 'todo-check-current',
          publicationId: current,
          title: 'Current story',
        },
        {
          kind: 'website',
          status: 'failed',
          collection: 'news',
          entryId: 'todo-check-legacy',
          publicationId: legacy,
          title: 'Earlier story',
        },
        {
          kind: 'item',
          status: 'needs_review',
          collection: 'releases',
          entryId: variants[0],
          variantId: variants[0],
          operationId: parkedOperationId,
          title: 'Live item',
          reason: 'revision_conflict',
        },
        {
          kind: 'item',
          status: 'failed',
          collection: 'releases',
          entryId: variants[1],
          variantId: variants[1],
          title: 'Failed item',
        },
        {
          kind: 'item',
          status: 'pending',
          collection: 'releases',
          entryId: variants[2],
          variantId: variants[2],
          title: 'Missing receipt item',
        },
      ]),
    );
    expect(checks.entries).toHaveLength(5);
    const rowsRead = rows.reduce((total, result) => total + result.count, 0);
    expect(rowsRead).toBeGreaterThan(63);
    expect(rowsRead).toBeLessThan(150);
    Object.assign(task.meta, { staffDataContract: { read: 'publicationChecks', rowsRead, statements: [...rows] } });
  } finally {
    await cms.batch([
      cms.prepare("DELETE FROM _blackbox_publications WHERE actor_email = 'todo-check@example.com'"),
      cms.prepare("DELETE FROM revisions WHERE id = 'legacy-check-revision'"),
      cms.prepare("DELETE FROM ec_news WHERE id = 'todo-check-current'"),
      cms.prepare("DELETE FROM ec_releases WHERE id = 'variant_todo_check_missing'"),
    ]);
    await commerce.prepare("DELETE FROM CatalogOperation WHERE actorEmail = 'todo-check@example.com'").run();
    await prisma.storeItemOption.deleteMany({ where: { variantId: { in: variants } } });
    await scoped.db.destroy();
  }
});

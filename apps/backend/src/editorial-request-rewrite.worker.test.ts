import { applyD1Migrations, env } from 'cloudflare:test';
import type * as CloudflareWorkers from 'cloudflare:workers';
import { createRequestScopedDb } from '@emdash-cms/cloudflare/db/d1';
import { SchemaRegistry } from 'emdash';
import { runMigrations } from 'emdash/db';
import type { EmDashRuntime } from 'emdash/middleware';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const { forward, nativeDb } = vi.hoisted(() => ({ forward: vi.fn(), nativeDb: vi.fn<() => EmDashRuntime['db']>() }));
vi.mock('cloudflare:workers', async (importOriginal) => ({
  ...(await importOriginal<typeof CloudflareWorkers>()),
  // Reuse the checkpoint constructor fixture; Request and Headers remain native workerd APIs.
  DurableObject: class {
    constructor(
      public ctx: unknown,
      public env: unknown,
    ) {}
  },
}));
vi.mock('astro/fetch', () => ({
  FetchState: class {
    constructor(public request: Request) {}
  },
  astro: vi.fn(),
}));
vi.mock('@astrojs/cloudflare/fetch', () => ({ cf: forward, finalize: vi.fn() }));
vi.mock('emdash/middleware', () => ({
  withEmDashRuntime: (callback: (runtime: Pick<EmDashRuntime, 'db'>) => unknown) => callback({ db: nativeDb() }),
}));

import { CmsRuntime } from './cms-worker';

beforeAll(async () => {
  await applyD1Migrations(env.TEST_CMS_DB, env.TEST_CMS_MIGRATIONS);
  const scoped = createRequestScopedDb({
    config: { binding: 'TEST_CMS_DB', session: 'primary-first' },
    isAuthenticated: true,
    isWrite: true,
    cookies: { get: () => undefined, set: () => undefined },
    url: new URL('http://127.0.0.1'),
  });
  if (!scoped) throw new Error('Native D1 adapter unavailable');
  nativeDb.mockReturnValue(scoped.db);
  await runMigrations(scoped.db);
  const registry = new SchemaRegistry(scoped.db);
  await registry.createCollection({ slug: 'releases', label: 'Releases', routable: false, supports: ['drafts'] });
  await registry.createField('releases', {
    slug: 'artist',
    label: 'Artist',
    type: 'reference',
    validation: { relation: 'release-artists' },
  });
});
afterAll(() => nativeDb()?.destroy());

it('requires the Staff mutation headers before reading a link order', async () => {
  const runtime = new CmsRuntime(
    {} as DurableObjectState,
    { ...env, CMS_DB: env.TEST_CMS_DB } as unknown as ConstructorParameters<typeof CmsRuntime>[1],
  );
  const request = (headers: Record<string, string>) =>
    runtime.fetch(
      new Request('http://127.0.0.1/_emdash/api/blackbox/link-order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ collection: 'settings', entries: [] }),
      }),
    );
  expect((await request({ Origin: 'http://127.0.0.1' })).status).toBe(403);
  expect((await request({ Origin: 'http://other.invalid', 'X-EmDash-Request': '1' })).status).toBe(403);
  const response = await request({ Origin: 'http://127.0.0.1', 'X-EmDash-Request': '1' });
  expect(response.status).toBe(400);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
});

it.each([null, 'batch'])('guards record edits for both pending journal row shapes (%s)', async (shape) => {
  const id = crypto.randomUUID();
  await env.TEST_CMS_DB.prepare(
    "INSERT INTO revisions (id, collection, entry_id, data) VALUES (?, 'releases', 'pending-release', '{}')",
  )
    .bind(id)
    .run();
  await env.TEST_CMS_DB.prepare(
    `INSERT INTO _blackbox_publications
      (id, environment, actor_email, requested_revision, requested_at, request_json)
      VALUES (?, 'local', 'editor@example.com', ?, ?, ?)`,
  )
    .bind(
      id,
      id,
      Date.now(),
      shape &&
        JSON.stringify({
          records: [{ collection: 'releases', recordId: 'pending-release' }],
        }),
    )
    .run();
  try {
    const runtime = new CmsRuntime(
      {} as DurableObjectState,
      { ...env, CMS_DB: env.TEST_CMS_DB } as unknown as ConstructorParameters<typeof CmsRuntime>[1],
    );
    const save = () =>
      runtime.fetch(
        new Request('http://127.0.0.1/_emdash/api/content/releases/pending-release', {
          method: 'PUT',
          headers: { Origin: 'http://127.0.0.1', 'X-EmDash-Request': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ _rev: 'version-1', data: { title: 'Edited title' } }),
        }),
      );
    const response = await save();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'publication_in_progress' });
    await env.TEST_CMS_DB.prepare('UPDATE _blackbox_publications SET ci_run_id = ? WHERE id = ?')
      .bind('legacy-ci', id)
      .run();
    forward.mockReset().mockResolvedValueOnce(Response.json({ saved: true }));
    expect((await save()).status).toBe(200);
  } finally {
    await env.TEST_CMS_DB.prepare('DELETE FROM _blackbox_publications WHERE id = ?').bind(id).run();
  }
});

it.each([
  {
    method: 'POST',
    path: '/_emdash/api/content/artists',
    payload: { slug: 'native-artist', data: { title: 'Native artist', image: null, bio: '' } },
    expected: { slug: 'native-artist', data: { title: 'Native artist', bio: '' } },
  },
  {
    method: 'PUT',
    path: '/_emdash/api/content/releases/native-release',
    payload: { _rev: 'saved-revision', data: { title: 'Native release', artist: 'artist-one' } },
    expected: { _rev: 'saved-revision', data: { title: 'Native release' }, references: { artist: ['artist-one'] } },
  },
  {
    method: 'PUT',
    path: '/_emdash/api/content/services/site',
    payload: { _rev: 'saved-revision', data: { services: { items: [{ title: 'Vinyl Mastering' }] } } },
    expected: {
      _rev: 'saved-revision',
      data: { services: { items: [{ title: 'Vinyl Mastering', id: 'vinyl-mastering' }] } },
    },
  },
])(
  'forwards native $method $path with rewritten JSON and retained request identity',
  async ({ method, path, payload, expected }) => {
    nativeDb.mockClear();
    forward.mockReset().mockImplementation(async ({ request }: { request: Request }) =>
      Response.json({
        method: request.method,
        url: request.url,
        headers: Object.fromEntries(request.headers),
        body: await request.text(),
      }),
    );
    const body = JSON.stringify(payload);
    const headers = {
      Origin: 'http://127.0.0.1',
      Authorization: 'Bearer native-rewrite-fixture',
      'Cf-Access-Jwt-Assertion': 'local-fixture-assertion',
      'X-EmDash-Request': '1',
      'X-Editorial-Test': 'retained',
      'Content-Type': 'application/json',
      'Content-Length': String(new TextEncoder().encode(body).byteLength),
    };
    const request = new Request(`http://127.0.0.1${path}`, { method, headers, body });
    const runtime = new CmsRuntime(
      {} as DurableObjectState,
      { ...env, CMS_DB: env.TEST_CMS_DB } as unknown as ConstructorParameters<typeof CmsRuntime>[1],
    );
    const response = await runtime.fetch(request);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(forward).toHaveBeenCalledOnce();
    const forwarded = await response.json();
    expect(forwarded).toEqual({
      method,
      url: request.url,
      headers: Object.fromEntries(
        Object.entries(headers)
          .filter(([name]) => name !== 'Content-Length')
          .map(([name, value]) => [name.toLowerCase(), value]),
      ),
      body: JSON.stringify(expected),
    });
    expect(request.headers.get('Content-Length')).toBe(headers['Content-Length']);
    if (path.includes('/releases/')) expect(nativeDb).toHaveBeenCalled();
    else expect(nativeDb).not.toHaveBeenCalled();
  },
);

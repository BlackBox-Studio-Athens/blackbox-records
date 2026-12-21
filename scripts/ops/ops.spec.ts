import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { createStaffClient, problemDetail, staffOrigin } from './access';
import { parseCommand, type OperatorEnvironment } from './arguments';
import { runOps } from './cli';

const uat = 'https://staff-uat.blackboxrecordsathens.com';
const prd = 'https://staff.blackboxrecordsathens.com';
const operatorEmail = 'operator@example.test';
const token = `fixture.${Buffer.from(JSON.stringify({ email: operatorEmail })).toString('base64url')}.signature`;
const variant = 'variant_resurrection_standard';
const stockArgs = ['stock', 'set', '--variant', variant, '--copies', '3'];
const setupArgs = ['distro', 'setup', '--id', 'distro_01J8', '--price', '25,50', '--copies', '4'];
const itemPath = `/api/internal/variants/${variant}`;
const cmsPath = '/_emdash/api/content/releases/release_01J8';
const itemArgs = ['--env', 'uat', '--variant', variant];
const priceArgs = ['price', 'set', ...itemArgs, '--price', '20'];
const applied = ['--apply', '--yes'];
const timestamp = '2026-12-19T13:00:00.000Z';
const uuid4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const priceDetail = {
  variantId: variant,
  expectedRevision: 2,
  price: { kind: 'fixed', currencyCode: 'EUR', amountMinor: 2200 },
  requiresLiveConfirmation: false,
};
const itemPublication = {
  expectedRevision: 2,
  cmsRevision: 'draft_rev',
  requiresLiveConfirmation: false,
  title: 'Anarchotribal',
  collection: 'releases',
  cmsSourceId: 'release_01J8',
  availability: 'published',
  pending: null,
  operationStatus: null,
  publicationStatus: null,
  startedAt: null,
};
const preorder = {
  shipEstimate: { kind: 'month', month: '2027-01', part: null },
  startedAt: timestamp,
  open: true,
};
const stockDetail = {
  variantId: variant,
  sourceId: 'anarchotribal',
  sourceKind: 'release',
  storeItemSlug: 'anarchotribal-vinyl',
  displayName: 'Anarchotribal',
  owedQuantity: 2,
  heldQuantity: 1,
  availableOnlineQuantity: 29,
  availabilityAlertCount: 0,
  stock: {
    revision: 6,
    onlineQuantity: 30,
    quantity: 30,
    zeroStockState: 'coming_soon',
    expectedMonth: '2027-01',
    showLowStock: false,
    preorder,
    updatedAt: timestamp,
  },
};
const editorial = (data: object) => Response.json({ success: true, data });

function harness(fetcher: typeof fetch) {
  const output: string[] = [];
  const cloudflaredCalls: string[][] = [];
  const cloudflared = async (args: string[]) => {
    cloudflaredCalls.push(args);
    return token;
  };
  return {
    output,
    cloudflaredCalls,
    clientFor: (env: OperatorEnvironment) => createStaffClient(env, { cloudflared, fetcher, wait: async () => {} }),
    report: (line: string) => output.push(line),
    reportError: (line: string) => output.push(line),
    interactive: true,
    prompt: async () => 'UAT',
  };
}

void test('validates the environment, command flags, prices, copies and IDs', () => {
  assert.deepEqual(parseCommand(['login', 'uat']), { action: 'login', env: 'uat' });
  assert.deepEqual(parseCommand(['whoami', '--env=prd']), { action: 'whoami', env: 'prd' });
  assert.throws(() => parseCommand(['login', 'local']), /Allowed choices are uat, prd/);
  assert.throws(() => parseCommand(['whoami', '--env', 'http://staff.example']), /Allowed choices are uat, prd/);
  assert.throws(() => parseCommand(stockArgs), /required option '--env/);
  assert.throws(() => parseCommand([...stockArgs, '--env', 'uat', '--env', 'prd']), /repeated option/);
  assert.throws(() => parseCommand([...stockArgs, '--env', 'uat', '--yes', '--yes']), /repeated option --yes/);
  assert.throws(() => parseCommand([...stockArgs, '--env', 'uat', '--publish']), /unknown option/);
  assert.throws(() => parseCommand(['whoami', '--env', 'uat', '--yes']), /unknown option/);
  assert.throws(() => parseCommand(['login', 'uat', 'prd']), /too many arguments/);
  assert.throws(
    () => parseCommand(['stock', 'set', '--env', 'uat', '--variant', '../variant_x', '--copies', '3']),
    /variant ID/,
  );
  for (const copies of ['-1', '1.5', '1e3', '2147483648']) {
    assert.throws(() => parseCommand([...stockArgs.slice(0, -2), `--copies=${copies}`, '--env', 'uat']), /--copies/);
  }
  for (const price of ['0', '25.001', '1e2', '1000000']) {
    assert.throws(
      () => parseCommand(['distro', 'setup', '--env', 'uat', '--id', 'distro_01J8', '--copies', '4', '--price', price]),
      /--price/,
    );
  }
  assert.throws(
    () => parseCommand(['distro', 'setup', '--env', 'uat', '--id', '../distro_01J8', '--copies', '4', '--price', '25']),
    /CMS record or media ID/,
  );
});

void test('item reads use GET, encode inventory text and report only operator fields', async () => {
  const query = 'Σιδους & price=22';
  const seen: string[] = [];
  const history = {
    actorEmail: operatorEmail,
    variantId: variant,
    id: 'change_record',
    type: 'change',
    reason: 'offline_sale',
    quantityDelta: -2,
    notes: 'Bazaar sale\u202e\u009b cs_live_A1000000000',
    recordedAt: timestamp,
  };
  const mock = harness(async (input, init) => {
    const url = new URL(String(input));
    seen.push(url.pathname);
    assert.equal(url.origin, uat);
    assert.equal(init?.method, 'GET');
    assert.equal(init?.body, undefined);
    assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).get('cf-access-token'), token);
    switch (url.pathname) {
      case '/api/internal/inventory':
        assert.deepEqual(
          [...url.searchParams],
          [
            ['q', query],
            ['limit', '25'],
          ],
        );
        return Response.json({
          before: timestamp,
          items: [
            {
              variantId: variant,
              displayName: 'Anarchotribal',
              itemType: 'Vinyl 12-inch',
              quantity: 30,
              onlineQuantity: 30,
              sourceId: 'anarchotribal',
              sourceKind: 'release',
              storeItemSlug: 'anarchotribal-vinyl',
              cmsSourceId: 'release_01J8',
              availabilityState: 'stocked',
              websiteListing: 'listed',
            },
          ],
        });
      case `${itemPath}/stock`:
        return Response.json(stockDetail);
      case `${itemPath}/stock/history`:
        assert.equal(url.search, '?limit=25');
        return Response.json({
          entries: [
            history,
            {
              ...history,
              id: 'sale_1',
              actorEmail: 'stripe-webhook',
              reason: 'checkout_paid',
              quantityDelta: -1,
              notes: null,
            },
          ],
          variantId: variant,
        });
      case `${itemPath}/price`:
        return Response.json(priceDetail);
      case `${itemPath}/publication`:
        return Response.json(itemPublication);
      default:
        assert.fail(url.pathname);
    }
  });
  assert.equal(await runOps(['item', 'find', '--env', 'uat', '--q', query], mock), 0, mock.output.join('\n'));
  assert.deepEqual(JSON.parse(mock.output.at(-1)!), {
    items: [
      {
        variantId: variant,
        title: 'Anarchotribal',
        format: 'Vinyl 12-inch',
        quantity: 30,
        onlineQuantity: 30,
        availability: 'stocked',
        websiteListing: 'listed',
        cmsSourceId: 'release_01J8',
      },
    ],
    more: false,
  });
  assert.equal(await runOps(['item', 'show', ...itemArgs], mock), 0, mock.output.join('\n'));
  const output = mock.output.at(-1)!;
  const result = JSON.parse(output);
  assert.deepEqual(result.stock, stockDetail.stock);
  assert.equal(result.owedQuantity, 2);
  assert.equal(result.heldQuantity, 1);
  assert.deepEqual(result.price, priceDetail.price);
  assert.equal(result.publication.availability, 'published');
  assert.deepEqual(result.stockHistory, [
    {
      actorEmail: operatorEmail,
      type: 'change',
      reason: 'offline_sale',
      quantityDelta: -2,
      recordedAt: timestamp,
      notes: 'Bazaar sale\u202e\u009b [redacted]',
    },
    {
      actorEmail: 'stripe-webhook',
      type: 'change',
      reason: 'checkout_paid',
      quantityDelta: -1,
      recordedAt: timestamp,
      notes: null,
    },
  ]);
  assert.match(output, /\\u202e\\u009b/);
  assert.ok(!output.includes(token));
  assert.equal(seen.length, 5);
});

void test('transport rejects unexpected query paths, keys, values and write queries before Access', async () => {
  const mock = harness(() => assert.fail('Refused requests must not reach Staff'));
  const client = mock.clientFor('uat');
  const inventory = '/api/internal/inventory';
  const history = `${itemPath}/stock/history`;
  for (const [path, query] of [
    [`${itemPath}/price`, 'limit=1'],
    [`${itemPath}/selling`, 'q=X'],
    [cmsPath, 'limit=1'],
    [inventory, 'q=one&q=two'],
    [inventory, 'q=one&limit=51'],
    [inventory, 'q=line%0Abreak'],
    [inventory, 'q=one&token=x'],
    [history, 'limit=0'],
    [history, 'limit=1&cursor=x'],
    ['/_emdash/api/blackbox/workspace', 'collection=releases&limit=50'],
  ]) {
    await assert.rejects(
      client.request(path, { searchParams: new URLSearchParams(query) }),
      /restricted to allowlisted/,
    );
  }
  await assert.rejects(
    client.request(inventory, { body: {}, searchParams: new URLSearchParams({ q: 'a' }) }),
    /restricted to allowlisted/,
  );
  await assert.rejects(client.request(`${history}?limit=25`), /selected HTTPS Staff API/);
  await assert.rejects(client.request('/api/internal/%2f..%2fother'), /selected HTTPS Staff API/);
  await assert.rejects(client.request(`${itemPath}/price`, { method: 'PUT' }), /selected HTTPS Staff API/);
  assert.equal(mock.cloudflaredCalls.length, 0);
});

void test('price dry run reads the current price, and PRD apply requires the live flag before Access', async () => {
  const reads: string[] = [];
  const mock = harness(async (input, init) => {
    const { pathname } = new URL(String(input));
    reads.push(pathname);
    assert.equal(init?.method, 'GET');
    return Response.json(pathname.endsWith('/selling') ? { state: 'ready', detail: priceDetail } : itemPublication);
  });
  const deps = { ...mock, prompt: () => assert.fail('No confirmation prompt') };
  assert.equal(await runOps([...priceArgs, '--yes'], deps), 0, mock.output.join('\n'));
  const plan = JSON.parse(mock.output.at(-1)!);
  assert.equal(plan.mode, 'dry run');
  assert.deepEqual(plan.previousPrice, priceDetail.price);
  assert.equal(plan.newPrice, 'EUR 20.00');
  assert.equal(plan.expectedRevision, 2);
  assert.deepEqual(reads, [`${itemPath}/selling`, `${itemPath}/publication`]);

  const prdArgs = priceArgs.map((arg) => (arg === 'uat' ? 'prd' : arg));
  assert.equal(await runOps([...prdArgs, ...applied], deps), 1);
  assert.match(mock.output.at(-1)!, /requires --confirm-live/);
  assert.equal(mock.cloudflaredCalls.length, 1);
});

void test('price set replays the price request identity and publishes against the expected next catalog revision', async () => {
  const bodies: Record<string, unknown>[] = [];
  const publications: Record<string, unknown>[] = [];
  const mock = harness(async (input, init) => {
    const { origin, pathname } = new URL(String(input));
    assert.equal(origin, prd);
    if (init?.method === 'GET') {
      if (pathname === `${itemPath}/selling`) return Response.json({ state: 'ready', detail: priceDetail });
      if (pathname === cmsPath) {
        return editorial({
          _rev: 'draft_rev',
          item: { id: 'release_01J8', liveRevisionId: 'live_01J8', draftRevisionId: null },
        });
      }
      assert.equal(pathname, `${itemPath}/publication`);
      return Response.json({ ...itemPublication, expectedRevision: bodies.length ? 3 : 2 });
    }
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('X-Blackbox-Request'), '1');
    assert.equal(headers.get('Origin'), prd);
    assert.equal(init?.method, 'POST');
    const body = JSON.parse(String(init?.body));
    assert.match(body.operationId, uuid4);
    if (pathname === `${itemPath}/price`) {
      bodies.push(body);
      assert.deepEqual(body, {
        operationId: body.operationId,
        expectedRevision: 2,
        confirmLivePriceChange: true,
        price: { kind: 'fixed', currencyCode: 'EUR', amountMinor: 2000 },
      });
      if (bodies.length === 1) return new Response(null, { status: 503 });
      return Response.json({ operationId: body.operationId, variantId: variant, status: 'completed' });
    }
    assert.equal(pathname, `${itemPath}/publication`);
    publications.push(body);
    assert.deepEqual(body, {
      operationId: body.operationId,
      expectedRevision: 3,
      cmsRevision: 'draft_rev',
      confirmLivePublication: true,
      retryPublication: false,
    });
    return Response.json({
      operationId: body.operationId,
      variantId: variant,
      status: 'completed',
      publicationStatus: 'live',
    });
  });
  const prdArgs = priceArgs.map((arg) => (arg === 'uat' ? 'prd' : arg));
  assert.equal(
    await runOps([...prdArgs, ...applied, '--confirm-live'], {
      ...mock,
      interactive: false,
      prompt: () => assert.fail('Explicit --yes must skip the prompt'),
    }),
    0,
    mock.output.join('\n'),
  );
  const [first, second] = bodies;
  assert.equal(bodies.length, 2);
  assert.equal(first?.operationId, JSON.parse(mock.output[0]!).operationId);
  assert.deepEqual(first, second);
  assert.equal(publications.length, 1);
  assert.notEqual(first?.operationId, publications[0]?.operationId);
  assert.match(mock.output.at(-1)!, /website live/);
});

void test('price conflicts stop the command before publication; withheld items stay withheld', async () => {
  for (const availability of ['published', 'withheld']) {
    const requests: string[] = [];
    const mock = harness(async (input, init) => {
      const { pathname } = new URL(String(input));
      requests.push(`${init?.method} ${pathname}`);
      switch (pathname) {
        case `${itemPath}/selling`:
          return Response.json({ state: 'ready', detail: priceDetail });
        case `${itemPath}/publication`:
          return Response.json({ ...itemPublication, availability });
        case cmsPath:
          return editorial({ _rev: 'draft_rev', item: { id: 'release_01J8', liveRevisionId: 'live_01J8' } });
        case `${itemPath}/price`:
          if (availability === 'published') return new Response(null, { status: 409 });
          return Response.json({
            operationId: JSON.parse(String(init?.body)).operationId,
            variantId: variant,
            status: 'completed',
          });
        default:
          assert.fail(pathname);
      }
    });
    assert.equal(
      await runOps([...priceArgs, '--apply'], mock),
      availability === 'withheld' ? 0 : 1,
      mock.output.join('\n'),
    );
    assert.deepEqual(requests, [
      `GET ${itemPath}/selling`,
      `GET ${itemPath}/publication`,
      ...(availability === 'published' ? [`GET ${cmsPath}`] : []),
      `POST ${itemPath}/price`,
    ]);
    if (availability === 'published') assert.match(mock.output.at(-1)!, /409/);
  }
});

void test('price set refuses to publish a different CMS revision after completing the price', async () => {
  let priceChanged = false;
  const writes: string[] = [];
  const mock = harness(async (input, init) => {
    const { pathname } = new URL(String(input));
    if (init?.method !== 'GET') writes.push(pathname);
    if (pathname === `${itemPath}/selling`) return Response.json({ state: 'ready', detail: priceDetail });
    if (pathname === cmsPath) {
      return editorial({ _rev: 'draft_rev', item: { id: 'release_01J8', liveRevisionId: 'live_01J8' } });
    }
    if (pathname === `${itemPath}/price`) {
      priceChanged = true;
      return Response.json({
        operationId: JSON.parse(String(init?.body)).operationId,
        variantId: variant,
        status: 'completed',
      });
    }
    return Response.json(
      priceChanged
        ? { ...itemPublication, expectedRevision: 3, cmsRevision: 'other_operator_revision' }
        : itemPublication,
    );
  });
  assert.equal(await runOps([...priceArgs, ...applied], mock), 1);
  assert.deepEqual(writes, [`${itemPath}/price`]);
  assert.match(mock.output.at(-1)!, /changed after the price step/);
});

void test('preorder end uses the stock revision and avoids recounting or retrying a refused stock update', async () => {
  const requests: string[] = [];
  let responseStatus = 409;
  const mock = harness(async (input, init) => {
    const { pathname } = new URL(String(input));
    requests.push(`${init?.method} ${pathname}`);
    if (init?.method === 'GET') return Response.json(stockDetail);
    assert.equal(init?.method, 'PATCH');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('X-Blackbox-Request'), '1');
    assert.equal(headers.get('Origin'), uat);
    assert.equal(headers.get('Idempotency-Key'), null);
    assert.deepEqual(JSON.parse(String(init.body)), { expectedRevision: 6, shipEstimate: null });
    return responseStatus === 200
      ? Response.json({ ...stockDetail, stock: { ...stockDetail.stock, revision: 7, preorder: null } })
      : new Response(null, { status: responseStatus });
  });
  const args = ['preorder', 'end', ...itemArgs];
  assert.equal(await runOps(args, mock), 0);
  assert.equal(mock.cloudflaredCalls.length, 0);
  for (const status of [409, 503, 200]) {
    responseStatus = status;
    assert.equal(await runOps([...args, ...applied], mock), status === 200 ? 0 : 1, mock.output.join('\n'));
    assert.deepEqual(requests.splice(0), [`GET ${itemPath}/stock`, `PATCH ${itemPath}/stock/preorder`]);
  }
  assert.match(mock.output.at(-1)!, /closed.*revision 7/);
});

void test('item publish can clear Coming Soon without changing the allocation before shop publication', async () => {
  const requests: string[] = [];
  const mock = harness(async (input, init) => {
    const { pathname } = new URL(String(input));
    requests.push(`${init?.method} ${pathname}`);
    const stock = { ...stockDetail.stock, preorder: null };
    if (init?.method === 'PATCH') {
      assert.deepEqual(JSON.parse(String(init.body)), {
        expectedRevision: 6,
        zeroStockState: 'sold_out',
        expectedMonth: null,
      });
      return Response.json({
        ...stockDetail,
        stock: { ...stock, revision: 7, zeroStockState: 'sold_out', expectedMonth: null },
      });
    }
    if (pathname === `${itemPath}/stock`) return Response.json({ ...stockDetail, stock });
    if (pathname === `${itemPath}/selling`) return Response.json({ state: 'ready', detail: priceDetail });
    if (init?.method === 'GET') return Response.json({ ...itemPublication, availability: 'withheld' });
    const body = JSON.parse(String(init?.body));
    assert.match(body.operationId, uuid4);
    assert.deepEqual(body, {
      operationId: body.operationId,
      expectedRevision: 2,
      cmsRevision: 'draft_rev',
      confirmLivePublication: true,
      retryPublication: false,
    });
    return Response.json({
      operationId: body.operationId,
      variantId: variant,
      status: 'completed',
      publicationStatus: 'live',
    });
  });
  const args = ['item', 'publish', ...itemArgs, '--clear-coming-soon'];
  assert.equal(await runOps([...args, ...applied], mock), 0, mock.output.join('\n'));
  assert.deepEqual(requests, [
    `GET ${itemPath}/selling`,
    `GET ${itemPath}/publication`,
    `GET ${itemPath}/stock`,
    `PATCH ${itemPath}/stock/zero-stock-state`,
    `POST ${itemPath}/publication`,
  ]);
});

void test('prints generated help and usage errors without starting an operation', async () => {
  const mock = harness(() => assert.fail('No requests for help or usage errors'));
  for (const args of [[], ['--help']]) {
    assert.equal(await runOps(args, mock), 0);
    assert.match(
      mock.output.pop()!,
      /Usage: pnpm ops .*\n[\s\S]*login <uat\|prd>[\s\S]*whoami[\s\S]*distro[\s\S]*stock/,
    );
  }
  assert.equal(await runOps(['distro', '--help'], mock), 0);
  assert.match(mock.output.pop()!, /Usage: pnpm ops distro .*\n[\s\S]*create[\s\S]*setup/);
  assert.equal(await runOps(['distro', 'create', '--help'], mock), 0);
  assert.match(
    mock.output.pop()!,
    /Usage: pnpm ops distro create .*\n[\s\S]*--env <uat\|prd>[\s\S]*--yes[\s\S]*--confirm-live[\s\S]*--title/,
  );
  const errors: string[] = [];
  assert.equal(await runOps(['stock', 'set', '--bad'], { ...mock, reportError: (line) => errors.push(line) }), 1);
  assert.match(errors.join('\n'), /required option|unknown option/);
  assert.deepEqual(mock.output, []);
  assert.deepEqual(mock.cloudflaredCalls, []);
});

const showInput = {
  title: 'BlackBox Showcase',
  date: '2026-12-19',
  doors: '20:30',
  venue: 'Example Club',
  prices: [1200, 1500],
  ticketUrl: 'https://tickets.example.test/show',
  facebookUrl: 'https://www.facebook.com/events/123',
  billing: 'BlackBox presents',
  posterAlt: 'BlackBox Showcase poster',
  lineup: [
    { role: 'headliner', artist: 'artist_one', release: 'release_one' },
    { role: 'opening', name: 'Opening Act' },
  ],
};

async function showFiles(context: { after: (cleanup: () => Promise<void>) => void }) {
  const dir = await mkdtemp(join(tmpdir(), 'blackbox-ops-show-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'show.json');
  const poster = join(dir, 'poster.png');
  await writeFile(file, JSON.stringify(showInput));
  await sharp({ create: { width: 10, height: 12, channels: 3, background: '#741343' } })
    .png()
    .toFile(poster);
  return { file, poster, options: ['--file', file, '--poster', poster] };
}

const releaseData = {
  title: 'LOTUS',
  artist: 'sidus',
  cover_image: { id: 'media_cover', provider: 'local', url: '/_emdash/api/media/file/cover' },
  cover_image_alt: 'Existing cover',
  gallery: [{ image: { id: 'media_existing', provider: 'local' }, image_alt: 'Existing photo' }],
  summary: 'Release notes',
};
const releaseItem = {
  id: 'release_01J8',
  slug: 'lotus',
  status: 'published',
  liveRevisionId: 'live_01J8',
  draftRevisionId: null,
  data: releaseData,
};
const galleryArgs = ['release', 'gallery', 'add', '--env', 'uat'];

void test('gallery dry run validates the image locally and PRD requires live confirmation', async (context) => {
  const { poster, file } = await showFiles(context);
  const mock = harness(() => assert.fail('No hosted calls during a draft plan or refusal'));
  const args = ['release', 'gallery', 'add', '--env', 'prd', '--id', releaseItem.id, '--alt', 'LOTUS\u2066 photo'];
  assert.equal(await runOps([...args, '--image', poster, '--yes', '--publish'], mock), 0);
  assert.match(mock.output.at(-1)!, /\\u2066/);
  assert.equal(JSON.parse(mock.output.at(-1)!).mode, 'dry run');
  assert.equal(await runOps([...args, '--image', file], mock), 1);
  assert.match(mock.output.at(-1)!, /local JPG, PNG or WebP/);
  assert.equal(await runOps([...args, '--image', poster, ...applied], mock), 1);
  assert.match(mock.output.at(-1)!, /requires --confirm-live/);
  assert.equal(mock.cloudflaredCalls.length, 0);
});

void test('gallery appends by slug, keeps the cover and other fields and publishes the exact reviewed revision', async (context) => {
  const { poster } = await showFiles(context);
  // EmDash returns native booleans as 0/1; the save sends them as true/false, like Staff's editorData.
  const storedItem = { ...releaseItem, data: { ...releaseData, show_on_home: 1 } };
  const savedData = {
    ...releaseData,
    show_on_home: true,
    cover_image: { id: 'media_cover' },
    gallery: [
      { image: { id: 'media_existing' }, image_alt: 'Existing photo' },
      { image: { id: 'media_new' }, image_alt: 'New photo' },
    ],
  };
  const baseline = 'a'.repeat(64);
  const records = [{ collection: 'releases', recordId: releaseItem.id, expectedRevision: 'release-rev-2' }];
  const requests: string[] = [];
  let publicationId: string;
  const mock = harness(async (input, init) => {
    const url = new URL(String(input));
    requests.push(`${init?.method} ${url.pathname}`);
    const headers = new Headers(init?.headers);
    assert.equal(url.origin, uat);
    assert.equal(headers.get('X-EmDash-Request'), '1');
    assert.equal(headers.get('cf-access-token'), token);
    if (init?.method !== 'GET') assert.equal(headers.get('Origin'), uat);
    switch (url.pathname) {
      case '/_emdash/api/content/releases/lotus':
        return editorial({ _rev: 'release-rev-1', item: storedItem });
      case '/_emdash/api/media': {
        assert.ok(init?.body instanceof FormData);
        assert.equal(init.body.get('deduplicate'), 'true');
        assert.equal((init.body.get('file') as File).type, 'image/png');
        assert.ok(init.body.get('thumbnail') instanceof File);
        return editorial({ item: { id: 'media_new' } });
      }
      case cmsPath:
        assert.deepEqual(JSON.parse(String(init?.body)), { _rev: 'release-rev-1', data: savedData });
        return editorial({
          _rev: 'release-rev-2',
          item: { ...storedItem, draftRevisionId: 'new_draft', data: { ...savedData, show_on_home: 1 } },
        });
      case '/_emdash/api/blackbox/publication-review':
        assert.deepEqual(JSON.parse(String(init?.body)), { records });
        return Response.json({
          baseline,
          dependencies: [],
          environment: 'uat',
          entries: [
            {
              ...records[0],
              before: storedItem.data,
              after: { ...savedData, show_on_home: 1 },
              issues: [],
              title: 'LOTUS',
              slug: 'lotus',
            },
          ],
        });
      case '/_emdash/api/blackbox/content-publications': {
        const body = JSON.parse(String(init?.body));
        publicationId = body.id;
        assert.match(publicationId, uuid4);
        assert.deepEqual(body, { id: publicationId, baseline, records });
        return Response.json({ id: publicationId, status: 'live', requestedAt: 1, completedAt: 2 });
      }
      default:
        assert.fail(url.pathname);
    }
  });
  assert.equal(
    await runOps(
      [...galleryArgs, '--slug', 'lotus', '--image', poster, '--alt', 'New photo', '--publish', ...applied],
      mock,
    ),
    0,
    mock.output.join('\n'),
  );
  assert.deepEqual(requests, [
    'GET /_emdash/api/content/releases/lotus',
    'POST /_emdash/api/media',
    `PUT ${cmsPath}`,
    'POST /_emdash/api/blackbox/publication-review',
    'POST /_emdash/api/blackbox/content-publications',
  ]);
  assert.equal(publicationId!, JSON.parse(mock.output[0]!).operationId);
  assert.match(mock.output.at(-1)!, /Release gallery publication operationId .* status live/);
});

void test('gallery stops on a private draft, a stale save or a review with other website changes', async (context) => {
  const { poster } = await showFiles(context);
  for (const blockedAt of ['lookup', 'save', 'review']) {
    const requests: string[] = [];
    const savedData = {
      ...releaseData,
      gallery: [...releaseData.gallery, { image: { id: 'media_new' }, image_alt: 'A photo' }],
    };
    const mock = harness(async (input, init) => {
      const { pathname } = new URL(String(input));
      requests.push(`${init?.method} ${pathname}`);
      if (init?.method === 'GET') {
        return editorial({
          _rev: 'release-rev-1',
          item: { ...releaseItem, draftRevisionId: blockedAt === 'lookup' ? 'other_draft' : null },
        });
      }
      if (pathname === '/_emdash/api/media') return editorial({ item: { id: 'media_new' } });
      if (pathname === cmsPath) {
        if (blockedAt === 'save') return new Response(null, { status: 409 });
        return editorial({
          _rev: 'release-rev-2',
          item: { ...releaseItem, draftRevisionId: 'new_draft', data: savedData },
        });
      }
      assert.equal(pathname, '/_emdash/api/blackbox/publication-review');
      return Response.json({
        baseline: 'a'.repeat(64),
        dependencies: [],
        entries: [
          {
            collection: 'releases',
            recordId: releaseItem.id,
            expectedRevision: 'release-rev-2',
            before: { ...releaseData, summary: 'Different website copy' },
            after: savedData,
            issues: [],
          },
        ],
      });
    });
    const args = [
      ...galleryArgs,
      '--id',
      releaseItem.id,
      '--image',
      poster,
      '--alt',
      'A photo',
      '--publish',
      ...applied,
    ];
    assert.equal(await runOps(args, mock), 1);
    assert.deepEqual(requests, [
      `GET ${cmsPath}`,
      ...(blockedAt === 'lookup' ? [] : ['POST /_emdash/api/media', `PUT ${cmsPath}`]),
      ...(blockedAt === 'review' ? ['POST /_emdash/api/blackbox/publication-review'] : []),
    ]);
    assert.match(mock.output.at(-1)!, /unpublished revision|409|differs from the planned gallery change/);
  }
});

void test('parses Show create with a positional environment and the shared write flags', () => {
  const args = ['show', 'create', 'prd', '--file', 'show.json', '--poster', 'poster.png'];
  assert.deepEqual(parseCommand([...args, '--apply', '--publish', '--yes', '--confirm-live']), {
    action: 'show create',
    env: 'prd',
    file: 'show.json',
    poster: 'poster.png',
    apply: true,
    publish: true,
    yes: true,
    confirmLive: true,
  });
  assert.throws(() => parseCommand(args.toSpliced(2, 1, 'local')), /Allowed choices are uat, prd/);
  assert.throws(() => parseCommand(args.slice(0, -2)), /required option '--poster/);
  assert.throws(() => parseCommand([...args, '--file', 'another.json']), /repeated option --file/);
});

void test('rejects invalid Show schema fields before starting Access', async (context) => {
  const { file, options } = await showFiles(context);
  await writeFile(
    file,
    JSON.stringify({
      ...showInput,
      date: '2026-02-30',
      prices: [12.5],
      ticketUrl: 'http://example.test',
      lineup: [
        { role: 'headliner', name: 'The Band', artist: 'artist_one' },
        { role: 'opening', name: 'Opener', release: 'release_one' },
      ],
    }),
  );
  const mock = harness(() => assert.fail('Invalid Shows must never reach Staff'));
  assert.equal(await runOps(['show', 'create', 'uat', ...options, '--apply', '--yes'], mock), 1);
  for (const path of ['date', 'prices.0', 'ticketUrl', 'lineup.0.artist', 'lineup.1.release']) {
    assert.ok(mock.output.join('\n').includes(`${path}: `), mock.output.join('\n'));
  }
  assert.deepEqual(mock.cloudflaredCalls, []);
});

void test('Show dry run prints validated data and PRD apply still requires live confirmation', async (context) => {
  const { options } = await showFiles(context);
  const mock = harness(() => assert.fail('Neither command should reach Staff'));
  const deps = { ...mock, interactive: false, prompt: () => assert.fail('No confirmation prompt') };
  const args = ['show', 'create', 'prd', ...options, '--yes', '--publish'];
  assert.equal(await runOps(args, deps), 0, mock.output.join('\n'));
  const plan = JSON.parse(mock.output.at(-1)!);
  assert.equal(plan.mode, 'dry run');
  assert.equal(plan.publish, true);
  assert.deepEqual(plan.show, showInput);
  assert.equal(await runOps([...args, '--apply'], deps), 1);
  assert.match(mock.output.at(-1)!, /requires --confirm-live/);
  assert.deepEqual(mock.cloudflaredCalls, []);
});

void test('uploads a Show poster, materializes a private draft, and confirms reviewed publication', async (context) => {
  const { options } = await showFiles(context);
  const requests: string[] = [];
  const id = 'show_01J8';
  const revision = 'show-draft-v2';
  const baseline = 'a'.repeat(64);
  const records = [{ collection: 'shows', recordId: id, expectedRevision: revision }];
  const storedData = {
    title: showInput.title,
    date: showInput.date,
    doors: showInput.doors,
    venue: showInput.venue,
    prices: showInput.prices,
    ticket_url: showInput.ticketUrl,
    facebook_url: showInput.facebookUrl,
    billing: showInput.billing,
    poster: { id: 'media_poster' },
    poster_alt: showInput.posterAlt,
    lineup: showInput.lineup,
  };
  let slug: string;
  let operationId: string;
  let live = false;
  const mock = harness(async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    requests.push(`${init?.method} ${url.pathname}`);
    assert.equal(url.origin, uat);
    assert.equal(headers.get('X-EmDash-Request'), '1');
    assert.equal(headers.get('cf-access-token'), token);
    if (init?.method !== 'GET') assert.equal(headers.get('Origin'), uat);
    switch (url.pathname) {
      case '/_emdash/api/blackbox/workspace':
        assert.deepEqual(Object.fromEntries(url.searchParams), { collection: 'shows', limit: '50' });
        return editorial({ items: live ? [{ id, slug, data: storedData, publicationState: 'published' }] : [] });
      case '/_emdash/api/media':
        assert.ok(init?.body instanceof FormData);
        assert.equal((init.body.get('file') as File).name, 'poster.png');
        assert.equal((init.body.get('thumbnail') as File).type, 'image/png');
        assert.equal(init.body.get('deduplicate'), 'true');
        return editorial({ item: { id: 'media_poster' } });
      case '/_emdash/api/content/shows': {
        const body = JSON.parse(String(init?.body));
        slug = body.slug;
        assert.match(slug, /^blackbox-showcase-2026-12-19-[a-f0-9]{16}$/);
        assert.deepEqual(body, { slug, data: storedData });
        return editorial({ item: { id, slug, data: storedData, draftRevisionId: null }, _rev: 'show-v1' });
      }
      case `/_emdash/api/content/shows/${id}`:
        assert.deepEqual(JSON.parse(String(init?.body)), { _rev: 'show-v1', data: storedData });
        return editorial({ item: { id, slug, data: storedData, draftRevisionId: 'draft_01J8' }, _rev: revision });
      case '/_emdash/api/blackbox/publication-review':
        assert.deepEqual(JSON.parse(String(init?.body)), { records });
        return Response.json({
          baseline,
          dependencies: [],
          entries: [{ ...records[0], title: showInput.title, slug, before: null, after: storedData, issues: [] }],
        });
      case '/_emdash/api/blackbox/content-publications': {
        const body = JSON.parse(String(init?.body));
        operationId = body.id;
        assert.match(operationId, /^[0-9a-f-]{36}$/);
        assert.deepEqual(body, { id: operationId, baseline, records });
        return Response.json({ id: operationId, status: 'pending' }, { status: 202 });
      }
      default:
        assert.equal(url.pathname, `/_emdash/api/blackbox/publications/${operationId}`);
        live = true;
        return Response.json({ id: operationId, status: 'live' });
    }
  });
  const args = ['show', 'create', 'uat', ...options, '--apply', '--publish'];
  assert.equal(await runOps(args, mock), 0, mock.output.join('\n'));
  assert.match(mock.output.at(-1)!, /status live/);
  assert.deepEqual(requests, [
    'GET /_emdash/api/blackbox/workspace',
    'POST /_emdash/api/media',
    'POST /_emdash/api/content/shows',
    `PUT /_emdash/api/content/shows/${id}`,
    'POST /_emdash/api/blackbox/publication-review',
    'POST /_emdash/api/blackbox/content-publications',
    `GET /_emdash/api/blackbox/publications/${operationId!}`,
  ]);
  requests.length = 0;
  assert.equal(await runOps(args, mock), 0, mock.output.join('\n'));
  assert.deepEqual(requests, ['GET /_emdash/api/blackbox/workspace']);
  assert.match(mock.output.at(-1)!, /Existing Show show_01J8 \(published\)/);
});

void test('finds an existing Staff Show on a later page without uploading or replacing it', async (context) => {
  const { options } = await showFiles(context);
  const cursor = 'a+b/c=';
  const requestedCursors: (string | null)[] = [];
  const mock = harness(async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/_emdash/api/blackbox/workspace');
    assert.equal(init?.method, 'GET');
    requestedCursors.push(url.searchParams.get('cursor'));
    if (requestedCursors.length === 1) return editorial({ items: [], nextCursor: cursor });
    return editorial({
      items: [{ id: 'existing_show', slug: 'staff-show-slug', data: showInput, publicationState: 'draft' }],
    });
  });
  assert.equal(await runOps(['show', 'create', 'uat', ...options, '--apply', '--publish', '--yes'], mock), 1);
  assert.deepEqual(requestedCursors, [null, cursor]);
  assert.match(mock.output.at(-1)!, /Existing Show existing_show \(draft\)/);
});

void test('rerun resumes a Show whose native create response was lost', async (context) => {
  const { options } = await showFiles(context);
  const id = 'partial_show';
  let item: { id: string; slug: string; data: object } | undefined;
  const calls: string[] = [];
  const mock = harness(async (input, init) => {
    const path = new URL(String(input)).pathname;
    calls.push(`${init?.method} ${path}`);
    if (path.endsWith('/workspace')) return editorial({ items: item ? [{ ...item, publicationState: 'draft' }] : [] });
    if (path.endsWith('/media')) return editorial({ item: { id: 'poster_media' } });
    if (path.endsWith('/shows')) {
      const { slug, data } = JSON.parse(String(init?.body));
      if (item) {
        assert.equal(slug, item.slug);
        return new Response(null, { status: 409 });
      }
      item = { id, slug, data };
      throw new Error('Create saved but response lost');
    }
    assert.equal(path, `/_emdash/api/content/shows/${id}`);
    if (init?.method === 'GET') return editorial({ item, _rev: 'v1' });
    assert.deepEqual(JSON.parse(String(init?.body)), { _rev: 'v1', data: item?.data });
    return editorial({ item: { ...item, draftRevisionId: 'draft_id' }, _rev: 'v2' });
  });
  const args = ['show', 'create', 'uat', ...options, '--apply', '--yes'];
  assert.equal(await runOps(args, mock), 1);
  assert.match(mock.output.at(-1)!, /HTTP 409/);
  calls.length = 0;
  assert.equal(await runOps(args, mock), 0, mock.output.join('\n'));
  assert.deepEqual(calls, [
    'GET /_emdash/api/blackbox/workspace',
    `GET /_emdash/api/content/shows/${id}`,
    `PUT /_emdash/api/content/shows/${id}`,
  ]);
  assert.match(mock.output.at(-1)!, /Show partial_show draft revision draft_id/);
});

void test('accepts only the selected HTTPS Staff origin and protected paths', async () => {
  assert.equal(staffOrigin('uat'), uat);
  assert.equal(staffOrigin('prd'), prd);
  const mock = harness(async () => {
    throw new Error('Unexpected remote call');
  });
  const client = mock.clientFor('uat');
  for (const path of [
    '//example.com/api/internal/stock',
    `${prd}/api/internal/stock`,
    'http://staff-uat.blackboxrecordsathens.com/api/internal/stock',
    '//staff-uat.blackboxrecordsathens.com:444/api/internal/stock',
    '//user@staff-uat.blackboxrecordsathens.com/api/internal/stock',
    '/api/internal/../../admin',
    '/api/internal/stock?token=x',
  ]) {
    await assert.rejects(client.request(path), /selected HTTPS Staff API/);
  }
  assert.deepEqual(mock.cloudflaredCalls, []);
});

void test('login captures cloudflared output and whoami proves identity with a protected commerce read', async () => {
  const mock = harness(async (input, init) => {
    assert.equal(String(input), `${prd}/api/internal/variants?limit=1`);
    assert.equal(init?.method, 'GET');
    assert.equal(new Headers(init?.headers).get('cf-access-token'), token);
    return Response.json([]);
  });
  assert.equal(await runOps(['login', 'prd'], mock), 0);
  assert.equal(await runOps(['whoami', '--env', 'prd'], mock), 0);
  assert.deepEqual(mock.cloudflaredCalls, [
    ['access', 'login', prd],
    ['access', 'token', `-app=${prd}`],
  ]);
  assert.match(mock.output.join('\n'), /PRD operator operator@example\.test/);
  assert.doesNotMatch(mock.output.join('\n'), /fixture/);
});

void test('stops at redirects and hides tokens in response and subprocess errors', async () => {
  let requests = 0;
  const redirect = harness(async (_input, init) => {
    requests++;
    assert.equal(init?.redirect, 'manual');
    assert.ok(init?.signal instanceof AbortSignal);
    return new Response(token, { status: 302, headers: { Location: `https://example.com/?token=${token}` } });
  });
  const args = ['whoami', '--env', 'uat'];
  assert.equal(await runOps(args, redirect), 1);
  assert.equal(requests, 1);
  assert.match(redirect.output.join('\n'), /pnpm ops login uat/);
  assert.doesNotMatch(redirect.output.join('\n'), /fixture|example\.com/);

  const error = harness(async () => new Response(token, { status: 403 }));
  assert.equal(await runOps(args, error), 1);
  assert.match(error.output.join('\n'), /HTTP 403/);
  assert.doesNotMatch(error.output.join('\n'), /fixture/);

  assert.equal(
    await runOps(args, {
      ...error,
      clientFor: (env) =>
        createStaffClient(env, {
          cloudflared: async () => {
            throw new Error(token);
          },
          fetcher: () => assert.fail('No request without a token'),
        }),
    }),
    1,
  );
  assert.match(error.output.join('\n'), /Access token unavailable/);
  assert.doesNotMatch(error.output.join('\n'), /fixture/);
});

void test('PRD writes need apply, live confirmation and an exact interactive answer after the plan', async () => {
  const mock = harness(async (input) => {
    assert.equal(new URL(String(input)).origin, prd);
    if (String(input).endsWith('/counts')) {
      return Response.json({ variantId: variant, entry: { type: 'count', id: 'count_prd' }, shortfall: null });
    }
    return Response.json({ variantId: variant, stock: { revision: null }, owedQuantity: 0 });
  });
  const args = [...stockArgs, '--env', 'prd'];
  assert.equal(await runOps(args, { ...mock, prompt: () => assert.fail('No prompt during dry run') }), 0);
  assert.equal(await runOps([...args, '--apply'], mock), 1);
  const apply = [...args, '--apply', '--confirm-live'];
  assert.equal(await runOps(apply, { ...mock, interactive: false }), 1);
  assert.equal(await runOps(apply, { ...mock, prompt: async () => 'prd' }), 1);
  assert.deepEqual(mock.cloudflaredCalls, []);
  assert.equal(
    await runOps(apply, {
      ...mock,
      prompt: async (question) => {
        const plan = JSON.parse(mock.output.at(-1)!);
        assert.equal(plan.mode, 'apply');
        assert.equal(plan.confirmation, 'typed');
        assert.match(question, /Type PRD/);
        return 'PRD';
      },
    }),
    0,
  );
  assert.equal(mock.cloudflaredCalls.length, 1);
});

void test('applies with --yes without a terminal or prompt and still requires explicit PRD confirmation', async () => {
  for (const env of ['uat', 'prd'] as const) {
    const mock = harness(async (input, init) => {
      assert.equal(new URL(String(input)).origin, env === 'uat' ? uat : prd);
      const plan = JSON.parse(mock.output.at(-1)!);
      assert.equal(plan.mode, 'apply');
      assert.equal(plan.confirmation, '--yes');
      assert.equal(plan.confirmLive, env === 'prd');
      return init?.method === 'POST'
        ? Response.json({ variantId: variant, entry: { type: 'count', id: 'count_yes' }, shortfall: null })
        : Response.json({ variantId: variant, stock: { revision: null }, owedQuantity: 0 });
    });
    const deps = { ...mock, interactive: false, prompt: () => assert.fail('--yes must never prompt') };
    const args = [...stockArgs, '--env', env, '--yes'];
    assert.equal(await runOps(args, deps), 0);
    const dryRun = JSON.parse(mock.output.at(-1)!);
    assert.equal(dryRun.mode, 'dry run');
    assert.equal(dryRun.confirmation, 'typed');
    assert.deepEqual(mock.cloudflaredCalls, []);
    if (env === 'prd') {
      assert.equal(await runOps([...args, '--apply'], deps), 1);
      assert.match(mock.output.at(-1)!, /requires --confirm-live/);
      assert.deepEqual(mock.cloudflaredCalls, []);
    }
    const apply = env === 'prd' ? [...args, '--apply', '--confirm-live'] : [...args, '--apply'];
    assert.equal(await runOps(apply, deps), 0, mock.output.join('\n'));
    assert.equal(mock.cloudflaredCalls.length, 1);
  }
});

void test('creates Distro with Staff fields, artwork and revision-checked publication', async (context) => {
  const dir = await mkdtemp(join(tmpdir(), 'blackbox-ops-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const image = join(dir, 'cover.webp');
  const original = await sharp({
    create: { width: 160, height: 120, channels: 3, background: '#741343' },
  })
    .webp()
    .toBuffer();
  await writeFile(image, original);
  let setupId: string | undefined;
  const publications: unknown[] = [];
  const requests: string[] = [];
  const mock = harness(async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    requests.push(url.pathname);
    assert.equal(url.origin, uat);
    assert.equal(headers.get('cf-access-token'), token);
    if (init?.method === 'POST') assert.equal(headers.get('origin'), uat);
    if (url.pathname === '/_emdash/api/media') {
      assert.equal(headers.get('X-EmDash-Request'), '1');
      assert.equal(headers.has('Content-Type'), false);
      assert.ok(init?.body instanceof FormData);
      const file = init.body.get('file');
      const preview = init.body.get('thumbnail');
      assert.ok(file instanceof File && preview instanceof File);
      assert.equal(file.name, 'cover.webp');
      assert.equal(file.type, 'image/webp');
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), original);
      assert.equal(init.body.get('deduplicate'), 'true');
      const thumbnail = await sharp(await preview.arrayBuffer()).metadata();
      assert.equal(thumbnail.format, 'png');
      assert.equal(thumbnail.width, 96);
      assert.equal(thumbnail.height, 72);
      return editorial({ item: { id: 'media_01J8' } });
    }
    if (url.pathname === '/api/internal/items/setup') {
      assert.equal(headers.get('X-Blackbox-Request'), '1');
      const body = JSON.parse(String(init?.body));
      setupId = body.operationId;
      assert.deepEqual(body, {
        operationId: setupId,
        storeItemSlug: `resurrection-vinyl-12-inch-${setupId}`,
        source: {
          mode: 'create',
          sourceKind: 'distro',
          slug: `resurrection-${setupId}`,
          data: {
            title: 'Résurrection',
            artist_or_label: 'Bruce.',
            summary: 'A physical edition.',
            image: { id: 'media_01J8' },
            image_alt: 'A cover against a dark background',
            format: 'Vinyl 12-inch',
            order: 0,
            product_condition: 'new',
          },
        },
        itemType: 'Vinyl 12-inch',
        price: { kind: 'fixed', currencyCode: 'EUR', amountMinor: 2520 },
        openingQuantity: 4,
        zeroStockState: 'sold_out',
        expectedMonth: null,
        confirmLiveSetup: true,
      });
      return Response.json({ operationId: setupId, variantId: variant, status: 'completed' });
    }
    assert.equal(url.pathname, `/api/internal/variants/${variant}/publication`);
    if (init?.method === 'GET') {
      return Response.json({ ...itemPublication, collection: 'distro', availability: 'withheld' });
    }
    assert.equal(headers.get('X-Blackbox-Request'), '1');
    const body = JSON.parse(String(init?.body));
    assert.notEqual(body.operationId, setupId);
    assert.deepEqual(body, {
      operationId: body.operationId,
      expectedRevision: 2,
      cmsRevision: 'draft_rev',
      confirmLivePublication: true,
      retryPublication: false,
    });
    publications.push(body);
    if (publications.length === 1) return new Response(null, { status: 503 });
    return Response.json({
      operationId: body.operationId,
      variantId: variant,
      status: 'completed',
      publicationStatus: 'live',
    });
  });
  const args = [
    'distro',
    'create',
    '--env',
    'uat',
    '--title',
    ' Résurrection ',
    '--artist',
    'Bruce.',
    '--format',
    'Vinyl 12-inch',
    '--price',
    '25.20',
    '--copies',
    '4',
    '--image',
    image,
    '--alt',
    'A cover against a dark background',
    '--summary',
    'A physical edition.',
    '--condition',
    'new',
    '--publish',
    '--apply',
  ];
  assert.throws(
    () => parseCommand(args.map((value) => (value === 'Vinyl 12-inch' ? 'Vinyl' : value))),
    /supported Distro format/,
  );
  assert.throws(() => parseCommand(args.map((value) => (value === 'new' ? 'mint' : value))), /--condition/);
  const altIndex = args.indexOf('--alt');
  assert.throws(() => parseCommand(args.toSpliced(altIndex + 1, 1, '--yes')), /Supply --alt/);
  assert.deepEqual(parseCommand(args.toSpliced(altIndex, 2, '--alt=--yes')), { ...parseCommand(args), alt: '--yes' });
  assert.equal(await runOps(args, mock), 0, mock.output.join('\n'));
  assert.deepEqual(requests, [
    '/_emdash/api/media',
    '/api/internal/items/setup',
    `/api/internal/variants/${variant}/publication`,
    `/api/internal/variants/${variant}/publication`,
    `/api/internal/variants/${variant}/publication`,
  ]);
  assert.equal(mock.cloudflaredCalls.length, 1);
  assert.equal(publications.length, 2);
  assert.deepEqual(publications[0], publications[1]);
  assert.match(mock.output.join('\n'), /status completed \(website live\)/);
});

void test('replays the existing-source setup body and stops if setup needs review', async () => {
  const setupBodies: string[] = [];
  const mock = harness(async (input, init) => {
    if (String(input).endsWith('/content/distro/distro_01J8')) {
      assert.equal(init?.method, 'GET');
      return editorial({ item: { id: 'distro_01J8', data: { title: 'Saved item', group: '', format: 'CDs' } } });
    }
    assert.equal(String(input), `${uat}/api/internal/items/setup`);
    setupBodies.push(String(init?.body));
    if (setupBodies.length === 1) return new Response(null, { status: 503 });
    const body = JSON.parse(setupBodies[1]!);
    assert.deepEqual(body.source, { mode: 'existing', sourceKind: 'distro', id: 'distro_01J8' });
    assert.equal(body.storeItemSlug, `saved-item-cds-${body.operationId}`);
    assert.equal(body.price.amountMinor, 2550);
    assert.equal(body.openingQuantity, 4);
    return Response.json({ operationId: body.operationId, variantId: variant, status: 'needs_review' });
  });
  assert.equal(await runOps([...setupArgs, '--env', 'uat', '--apply', '--publish'], mock), 1);
  assert.equal(setupBodies.length, 2);
  assert.equal(setupBodies[0], setupBodies[1]);
  assert.match(mock.output.join('\n'), /Distro setup operationId .* status needs_review/);
});

void test('records physical stock with the current revision and keeps retry keys private', async () => {
  const requests: { body: unknown; key: string | null }[] = [];
  const mock = harness(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === `/api/internal/variants/${variant}/stock` && init?.method === 'GET') {
      return Response.json({ variantId: variant, stock: { revision: 7 }, owedQuantity: 2 });
    }
    assert.equal(path, `/api/internal/variants/${variant}/stock/counts`);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('X-Blackbox-Request'), '1');
    assert.equal(headers.get('Origin'), uat);
    requests.push({ body: JSON.parse(String(init?.body)), key: headers.get('Idempotency-Key') });
    if (requests.length === 1) throw new Error(token);
    return Response.json({ variantId: variant, entry: { type: 'count', id: 'count_01J8' }, shortfall: 0 });
  });
  assert.equal(await runOps([...stockArgs, '--env', 'uat', '--apply'], mock), 0, mock.output.join('\n'));
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.deepEqual(requests[0].body, { expectedRevision: 7, countedQuantity: 3, onlineQuantity: 1, notes: null });
  const key = requests[0].key;
  assert.match(key ?? '', /^[0-9a-f-]{36}$/);
  assert.ok(key && !mock.output.join('\n').includes(key));
  assert.match(mock.output.join('\n'), /Stock operationId .* status completed \(count count_01J8\)/);
});

void test('reads the Access token once per invocation and retries a failed read', async () => {
  let reads = 0;
  const client = createStaffClient('uat', {
    cloudflared: async () => {
      reads += 1;
      if (reads === 1) throw new Error('slow cloudflared');
      return token;
    },
    fetcher: async () => Response.json([]),
    wait: async () => {},
  });
  await assert.rejects(client.request('/api/internal/variants'), /Access token unavailable/);
  await client.request('/api/internal/variants');
  await client.request('/api/internal/variants');
  assert.equal(reads, 2);
});

void test('reports the bounded Staff validation reason of a rejected write', async () => {
  const client = createStaffClient('uat', {
    cloudflared: async () => token,
    fetcher: async () =>
      Response.json(
        {
          success: false,
          type: '/problems/invalid_editorial_save',
          detail: 'The editorial save is invalid.',
          error: { message: 'gallery.0.image_alt is required\u202e\u0007' },
        },
        { status: 422 },
      ),
    wait: async () => {},
  });
  await assert.rejects(
    client.request('/_emdash/api/content/releases/01ABC', { method: 'PUT', retry: false, body: { data: {} } }),
    (error: Error) =>
      error.message === 'Staff returned HTTP 422. The editorial save is invalid.; gallery.0.image_alt is required  ',
  );
  assert.equal(problemDetail({ type: '/problems/invalid', detail: 'x'.repeat(900) }).length, 500);
  assert.equal(problemDetail('not an object'), '');
  assert.equal(problemDetail({ type: 'https://example.com/problem', detail: 'Injected text' }), '');
});

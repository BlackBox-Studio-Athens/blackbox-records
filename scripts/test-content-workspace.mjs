// Local-only browser regression: pnpm build:staff && node scripts/test-content-workspace.mjs
// Pass --serve for a fixture workspace at http://127.0.0.1:4399/content/.
import assert from 'node:assert/strict';
import { proseText } from '../packages/content-model/src/prose.ts';
import { resolveProse } from '../packages/content-model/src/prose-rendering.ts';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium, firefox } from 'playwright';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import { exampleOrder } from '../apps/staff/src/components/orders/order-fixtures.test-support.ts';
import { tsImport } from 'tsx/esm/api';
import { previewPolicy } from '../apps/backend/src/cms/preview-policy.ts';
import { guardScript } from './feedback-guard.mjs';

guardScript(import.meta.url);

const root = resolve('apps/staff/dist');
const browserType = process.argv.includes('--firefox') ? firefox : chromium;
const contractViolation = process.argv.includes('--violate-original-artwork');
const expectedWebsiteUrl =
  {
    uat: 'https://blackbox-records-web-uat.pages.dev/',
    prd: 'https://blackbox-records-web.pages.dev/',
  }[process.env.STAFF_PREVIEW_ENVIRONMENT] || 'http://127.0.0.1:4321/blackbox-records/';
const artifacts = resolve(
  process.env.BLACKBOX_VALIDATION_REPORT_DIR || '.codex-artifacts/content-workspace',
  browserType.name(),
);
const pixels = await readFile('apps/staff/public/favicon-96x96.png');
// Editor cards open one at a time and start closed. This journey checks fields, saving and publication, so every
// card opens on load; EditorCards.test.tsx owns the open-one-card behaviour.
function withOpenEditorCards(browser) {
  const openCards = () => {
    const open = () =>
      document.querySelectorAll('details[data-editor-card]').forEach((card) => {
        if (card.dataset.journeyOpened) return;
        card.dataset.journeyOpened = 'true';
        card.removeAttribute('name');
        card.open = true;
      });
    new MutationObserver(open).observe(document, { childList: true, subtree: true });
  };
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    await context.addInitScript(openCards);
    return context;
  };
  browser.newPage = async (...args) => (await browser.newContext(...args)).newPage();
  return browser;
}
// A record page returns to its list through the breadcrumb section link, which keeps the list position.
async function backToList(page, section) {
  await page
    .getByRole('navigation', { name: 'Breadcrumb', exact: true })
    .getByRole('link', { name: section, exact: true })
    .click();
}
const media = [
  {
    id: 'artist-photo',
    filename: 'Ouranopithecus-band-photo.jpg',
    alt: 'Ouranopithecus band portrait',
    storageKey: 'artist-photo.jpg',
    mimeType: 'image/jpeg',
    width: 800,
    height: 1200,
  },
  {
    id: 'record-cover',
    filename: 'mass-culture-barren-point-cover.jpg',
    alt: 'Barren Point sleeve',
    storageKey: 'record-cover.jpg',
    mimeType: 'image/jpeg',
    width: 1200,
    height: 1189,
  },
  {
    id: 'chronoboros',
    filename: 'Chronoboros-band-logo.jpg',
    alt: 'Chronoboros artwork',
    storageKey: 'chronoboros.jpg',
    mimeType: 'image/jpeg',
    width: 1200,
    height: 1200,
  },
];
for (const item of media) {
  item.url = `/_emdash/api/media/file/${item.storageKey}`;
  item.size = 1;
  item.createdAt = '2026-10-01T00:00:00.000Z';
  item.authorId = null;
  item.folderId = null;
}
const images = {
  'artist-photo.jpg': 'artists/Ouranopithecus-band-photo.jpg',
  'record-cover.jpg': 'releases/mass-culture-barren-point-cover.jpg',
  'chronoboros.jpg': 'artists/Chronoboros-band-logo.jpg',
};
const artist = {
  title: 'Ouranopithecus',
  genre: 'Post-rock',
  country: 'Greece',
  image: { id: media[0].id },
  image_alt: 'Band portrait',
  bio: 'Independent music from Athens. New recordings, live shows, and a shared love of loud guitars.',
  profile_links: [{ label: 'Bandcamp', url: 'https://ouranopithecus.bandcamp.com' }],
  videos: [],
  upcoming_release: '',
  body: [
    {
      _type: 'block',
      _key: 'paragraph',
      style: 'normal',
      markDefs: [],
      children: [{ _type: 'span', _key: 'text', text: 'Music made together in Athens.', marks: [] }],
    },
  ],
};
const data = {
  artists: artist,
  releases: {
    title: 'Barren Point',
    artist: 'artists-1',
    catalog_number: 'BBR#001',
    release_date: '2026-09-01',
    cover_image: { id: media[1].id },
    cover_image_alt: 'Barren Point sleeve',
    formats: ['Vinyl'],
    // Physical happy-path fixtures state their condition; publication never infers one.
    product_condition: 'new',
    credits: [],
    body: artist.body,
  },
  news: {
    title: 'New recordings from Athens',
    date: '2026-09-15',
    summary: 'A new chapter for the label.',
    image: { id: media[0].id },
    image_alt: 'Band portrait',
    body: artist.body,
  },
  distro: {
    title: 'Barren Point LP',
    artist_or_label: 'Mass Culture',
    group: 'Vinyl',
    product_condition: 'new',
    image: { id: media[1].id },
    image_alt: 'Album sleeve',
    summary: 'A record from our distro shelf.',
    gallery: [],
    order: 1,
  },
  socials: { title: 'Bandcamp', url: 'https://example.com', order: 1 },
  navigation: { title: 'Artists', url: '/artists/', order: 1, show_in_header: true, show_in_footer: true },
  settings: {
    label_name: 'BlackBox Records',
    established_year: 2018,
    url: 'https://example.com',
    logo: '/logo.png',
    location: { locality: 'Athens', country: 'Greece' },
  },
  home: {
    hero: {
      tagline: 'Music made together',
      image: { id: media[0].id },
      image_alt: 'Band portrait',
    },
    news: { title: 'News', link_text: 'Read more', link_url: '/news/' },
    artists: { title: 'Artists', button_text: 'Meet the roster', button_link: '/artists/' },
  },
  about: {
    hero: {
      title: 'About BlackBox',
      section_label: 'The label',
      image: { id: media[0].id },
      image_alt: 'Band portrait',
    },
    lead: { text: 'A collective in Athens.' },
    story: { title: 'Our story', paragraphs: ['We make records.'] },
    contact: { title: 'Contact', intro: 'Talk to us', items: [] },
    stats: { items: [] },
  },
  services: {
    hero: { title: 'Services', intro: 'Working together', cta_text: 'Contact' },
    services: { items: [] },
    process: { title: 'Process', intro: 'Make a record', steps: [] },
    inquiry: { title: 'Get in touch', intro: 'Tell us more', email: 'label@example.com', submit_text: 'Send' },
  },
  distro_page: { hero: { title: 'Distro', intro: 'Records we love.' }, group_intros: { vinyl: 'Vinyl records' } },
  newsletter: {
    section_label: 'Keep in touch',
    title: 'Newsletter',
    description: 'News from the label',
    placeholder: 'you@example.com',
    button_label: 'Subscribe',
    note: 'Occasional updates.',
  },
  purchase_information: {
    publication: 'pending',
    content: {
      revision: '2026-09-15',
      seller: { name: 'BlackBox', address: 'Athens', support_email: 'label@example.com' },
      terms: {},
      privacy: {},
    },
  },
};
const records = Object.fromEntries(
  Object.entries(data).map(([collection, data]) => [
    collection,
    [{ id: `${collection}-1`, slug: `${collection}-slug`, data, _rev: '1' }],
  ]),
);
if (process.argv.includes('--serve') && process.argv.includes('--catalog-navigation'))
  records.distro.push(
    ...Array.from({ length: 250 }, (_, index) => ({
      ...records.distro[0],
      id: `browse-${index}`,
      slug: `browse-${index}`,
      data: {
        ...records.distro[0].data,
        title: `Browse ${String(index).padStart(3, '0')}`,
        group: index % 2 ? 'Tapes' : 'Clothes',
      },
    })),
  );
const sellingJourney = process.argv.includes('--selling');
if (sellingJourney)
  records.releases.push({
    ...structuredClone(records.releases[0]),
    id: 'releases-retained',
    slug: 'retained',
    // Catalog numbers are unique across releases.
    data: { ...structuredClone(data.releases), title: 'Retained stocked CD', catalog_number: 'BBR#002' },
  });
const strictSelling = (id) => ({
  cmsSourceId: id,
  sourceId: id,
  sourceKind: 'release',
  catalogRevision: 1,
  stockRevision: 3,
  preorderOpen: false,
});
const sellingFixture = {
  amount: null,
  revision: 0,
  conflict: true,
  failRefresh: false,
  reads: 0,
  writes: [],
  publicationReads: 0,
};
records.artists.push({
  ...structuredClone(records.artists[0]),
  id: 'artists-2',
  slug: 'mass-culture',
  data: { ...structuredClone(artist), title: 'Mass Culture saved draft' },
  liveData: { ...structuredClone(artist), title: 'Mass Culture' },
  liveRevisionId: 'live-1',
  draftRevisionId: 'draft-1',
  _rev: '2',
});
const state = {
  counts: [],
  initialStockReads: Promise.resolve(),
  conflict: false,
  failSave: false,
  failUpload: false,
  mediaFailure: false,
  publication: 'pending',
  saveCount: 0,
  saveDelay: 0,
  stockRevision: 3,
  orderDenied: false,
  dispatchFailure: false,
  dispatchDelay: 0,
  dispatchWrites: [],
  corrections: [],
  lastWrite: null,
  publicTitle: artist.title,
  previewRequests: [],
  diagnostics: [],
  previewStyleFailure: false,
  previewImageFailure: false,
  previewFontDisplay: null,
  searchDelay: 0,
  historyDelay: 0,
  detailDelay: 0,
  searchFailure: false,
  historyFailure: false,
  overviewDraftDelay: 0,
  overviewPublicationDelay: 0,
  overviewOrdersDelay: 0,
  overviewDraftFailure: false,
  overviewPublicationFailure: false,
  overviewOrdersFailure: false,
  compactProbe: null,
  requests: [],
  // Review changes states: a required draft, a live-shop confirmation, a refused code, a queued job, a held stage.
  reviewDependency: false,
  liveConfirmation: false,
  refusal: null,
  queued: false,
  stage: null,
  itemPublication: null,
  // A stopped shop update on the first release: what Check again's verify answers ('verified' or a difference),
  // how long it takes, and how it ended for Recently done.
  parkedCheck: null,
  verifyDelay: 0,
  parkedOutcome: null,
  // The website baseline moves with every accepted publication, as the snapshot pointer does.
  baseline: 0,
};
const baselineOf = () => state.baseline.toString(16).padStart(64, 'a');
const parkedVariantId = 'variant_parked';
const parkedOperationId = '6f1c1d3e-9a51-4c43-9a51-7d4b0c2f8e11';
const problem = (code, detail, status = 409) => ({
  status,
  body: { type: `/problems/${code}`, title: 'Publication refused', status, code, detail },
});
const publications = [];
// EmDash blackbox-editorial plugin KV stand-in: price drafts with compare-and-set revisions.
const priceDrafts = new Map();
const preorders = new Map();
const owedFor = (variantId) => (variantId === 'variant_retained' ? 2 : 0);
let priceDraftRevision = 0;
const previewDocuments = new Map();
const previewBridge =
  ts.transpileModule(await readFile('apps/web/src/platform/lib/private-preview.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText + '\nconnectPrivatePreview();';
const previewScrollRuntime = ts.transpileModule(await readFile('apps/web/src/platform/lib/lenis-scroll.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
// CI starts this script with plain Node, which cannot resolve the backend's extensionless imports.
const { buildPaidOrderShippingEmail } = await tsImport(
  '../apps/backend/src/application/email/paid-order-templates.ts',
  import.meta.url,
);
/** The real shipping template with fixture facts, so Staff checks the wording customers get. */
function fixtureShippingEmail(order, facts, correction) {
  const { subject, html } = buildPaidOrderShippingEmail({
    brand: {
      homeUrl: 'https://blackboxrecordsathens.com/',
      logoUrl: 'https://blackboxrecordsathens.com/assets/images/brand/logo-horizontal.png',
    },
    order: {
      orderReference: order.orderReference ?? 'BBR-EXAMPLE',
      shippingLocker: order.fulfillment.shippingLocker,
      lockerUsed: facts.lockerUsed ?? null,
      parcelNumbers: facts.parcelNumbers ?? [],
      lockerChangeReason: facts.lockerChangeReason,
      staffNote: facts.note,
      correction,
    },
    replyToEmail: 'support@example.invalid',
  });
  return { recipient: order.fulfillment.shopperContact.email, subject, html };
}
const correctionOf = (order, facts) => ({
  locker: order.dispatch.lockerUsed?.lockerId !== facts.lockerUsed?.lockerId,
  parcels: order.dispatch.parcelNumbers.join() !== (facts.parcelNumbers ?? []).join(),
});
const fixtureShippingEmails = new Map();
function saveFixtureShippingEmail(order, kind, email) {
  const at = new Date().toISOString();
  const saved = fixtureShippingEmails.get(order) ?? [];
  fixtureShippingEmails.set(order, [
    ...saved,
    {
      id: `${kind}-${saved.length}`,
      kind,
      ...email,
      createdAt: at,
      createdBy: 'fixture@example.invalid',
      sentAt: at,
      status: 'sent',
    },
  ]);
}
const fixtureOrders = Array.from({ length: 51 }, (_, index) => ({
  ...structuredClone(exampleOrder),
  orderReference: `ORDER-${String(index).padStart(3, '0')}`,
  checkoutSessionId: `cs_test_${index}`,
  fulfillment: { ...structuredClone(exampleOrder.fulfillment), recipientName: `Test customer ${index}` },
}));
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.endsWith('/lenis-scroll')) {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    res.end(previewScrollRuntime);
    return;
  }
  const json = (data, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const ok = (data) => json({ success: true, data });
  const fail = (status) => json({ success: false, error: { message: 'Fixture request failed. Try again.' } }, status);
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const body = req.headers['content-type']?.includes('application/json') && bytes.length ? JSON.parse(bytes) : null;
    if (url.pathname === '/__fixture' && process.argv.includes('--serve')) {
      if (['pending', 'failed', 'live'].includes(body?.publication)) state.publication = body.publication;
      if (typeof body?.mediaFailure === 'boolean') state.mediaFailure = body.mediaFailure;
      for (const key of ['previewStyleFailure', 'previewImageFailure', 'searchFailure', 'historyFailure'])
        if (typeof body?.[key] === 'boolean') state[key] = body[key];
      for (const key of ['searchDelay', 'historyDelay', 'detailDelay'])
        if (typeof body?.[key] === 'number') state[key] = Math.min(10_000, Math.max(0, body[key]));
      for (const key of ['overviewDraftDelay', 'overviewPublicationDelay', 'overviewOrdersDelay'])
        if (typeof body?.[key] === 'number') state[key] = Math.min(10_000, Math.max(0, body[key]));
      for (const key of ['overviewDraftFailure', 'overviewPublicationFailure', 'overviewOrdersFailure'])
        if (typeof body?.[key] === 'boolean') state[key] = body[key];
      if (body && 'itemPublication' in body)
        state.itemPublication = body.itemPublication === 'completed' ? 'completed' : null;
      for (const key of ['reviewDependency', 'liveConfirmation', 'queued'])
        if (typeof body?.[key] === 'boolean') state[key] = body[key];
      if (body && 'refusal' in body) state.refusal = typeof body.refusal === 'string' ? body.refusal : null;
      if (body && 'stage' in body) state.stage = typeof body.stage === 'string' ? body.stage : null;
      if (body && 'parkedCheck' in body) {
        state.parkedCheck = typeof body.parkedCheck === 'string' ? body.parkedCheck : null;
        state.parkedOutcome = null;
      }
      if (typeof body?.verifyDelay === 'number') state.verifyDelay = Math.min(10_000, Math.max(0, body.verifyDelay));
      return ok({
        saveCount: state.saveCount,
        previewRequests: state.previewRequests.length,
        requests: state.requests,
      });
    }
    state.requests.push({ path: url.pathname, method: req.method, at: Date.now() });
    if (url.pathname === '/preview-test.css') {
      if (state.previewStyleFailure) return fail(503);
      res.writeHead(200, { 'Content-Type': 'text/css', 'Cache-Control': 'no-store' });
      return res.end(
        'body {background: #121212; color: white}' +
          (state.previewFontDisplay
            ? `@font-face {font-family: PreviewFont; src: url('/preview-font.woff2'); font-display: ${state.previewFontDisplay};} body {font-family: PreviewFont, sans-serif}`
            : ''),
      );
    }
    if (url.pathname === '/preview-font.woff2') return fail(503);
    if (url.pathname === '/preview-test.png') {
      if (state.previewImageFailure) return fail(503);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      return res.end(pixels);
    }
    if (url.pathname === '/_emdash/api/blackbox/workspace') {
      // The Worker's combined record read, composed from this fixture's own record, workspace and commerce reads.
      if (url.searchParams.get('view') === 'record') {
        const self = `http://127.0.0.1:${server.address().port}`;
        const get = async (path) => {
          const response = await fetch(self + path);
          return response.ok ? await response.json() : null;
        };
        const ready = (value) => (value ? { kind: 'ready', value } : { kind: 'unavailable' });
        const collection = url.searchParams.get('collection');
        const id = encodeURIComponent(url.searchParams.get('id') ?? '');
        const record = await get(`/_emdash/api/content/${collection}/${id}`);
        if (!record) return fail(404);
        const summary = await get(`/_emdash/api/blackbox/workspace?collection=${collection}&id=${id}`);
        const workspace = summary?.data?.items?.[0] ?? null;
        const variantId = workspace?.selling?.variantId;
        const part = async (name) =>
          ready(await get(`/api/internal/variants/${encodeURIComponent(variantId)}/${name}`));
        const reference = (value) => (typeof value === 'string' ? value : value?.id);
        const artistId = reference(record.data.item.data.artist);
        const coverId = reference(record.data.item.data.cover_image);
        const part3 = async (path, pick) => {
          const found = path ? await get(path) : { data: null };
          return found ? { kind: 'ready', value: pick(found.data) } : { kind: 'unavailable' };
        };
        return ok({
          record: record.data,
          workspace,
          entryChanges: (await get(
            `/_emdash/api/blackbox/workspace?view=entry-changes&collection=${collection}&id=${id}`,
          )) ?? {
            kind: 'unavailable',
          },
          reviewCount: (await get('/_emdash/api/blackbox/workspace?view=review-count')) ?? { kind: 'unavailable' },
          ...(summary?.data?.priceDraftsUnavailable ? { priceDraftsUnavailable: true } : {}),
          artistTitle: await part3(
            artistId && `/_emdash/api/content/artists/${encodeURIComponent(artistId)}`,
            (data) => (data ? String(data.item.data.title ?? data.item.slug) : null),
          ),
          catalogNumbers: await part3(
            collection === 'releases' && '/_emdash/api/blackbox/release-catalog-numbers',
            (data) => data,
          ),
          coverMedia: await part3(
            coverId && `/_emdash/api/media/${encodeURIComponent(coverId)}`,
            (data) => data?.item ?? null,
          ),
          // The latest website attempt that includes this record, as the Worker's publication summary.
          publicationSummary: await (async () => {
            const read = await get('/_emdash/api/blackbox/publications');
            if (!read) return { kind: 'unavailable' };
            const latest = (read.items ?? read.data?.items ?? []).find((item) =>
              item.entries?.some((entry) => entry.recordId === url.searchParams.get('id')),
            );
            if (!latest) return { kind: 'ready', value: null };
            const { id: attempt, status, requestedAt, completedAt, stage, failureReason } = latest;
            return { kind: 'ready', value: { id: attempt, status, requestedAt, completedAt, stage, failureReason } };
          })(),
          commerce: variantId
            ? {
                variantId,
                stock: await part('stock'),
                selling: await part('selling'),
                publication: await part('publication'),
              }
            : null,
        });
      }
      if ((!url.search || url.searchParams.get('view') === 'overview') && state.overviewDraftDelay)
        await new Promise((resolve) => setTimeout(resolve, state.overviewDraftDelay));
      if ((!url.search || url.searchParams.get('view') === 'overview') && state.overviewDraftFailure) return fail(503);
      // The shell's Review changes count and the Overview To do read the same saved changes.
      if (['review-count', 'todo'].includes(url.searchParams.get('view'))) {
        const waiting = Object.entries(records).flatMap(([collection, entries]) =>
          entries
            .filter((item) => !(item.liveRevisionId && !item.draftRevisionId))
            .map((item) => ({ entryId: item.id, collection, title: String(item.data.title ?? collection) })),
        );
        const count = { total: true, count: waiting.length };
        if (url.searchParams.get('view') === 'review-count') return json({ kind: 'ready', value: count });
        const none = { total: true, count: 0 };
        return json({
          changes: { kind: 'ready', value: { count, firstEntries: waiting.slice(0, 3) } },
          // The Worker reports a failed orders read as unavailable beside the sources it could read.
          orders: state.overviewOrdersFailure
            ? { kind: 'unavailable' }
            : { kind: 'ready', value: { toShip: { kind: 'empty' }, waitingForStock: none, needsReview: none } },
          checks: {
            kind: 'ready',
            value: {
              kind: 'complete',
              entries:
                state.parkedCheck && !state.parkedOutcome
                  ? [
                      {
                        kind: 'item',
                        status: 'needs_review',
                        variantId: parkedVariantId,
                        entryId: records.releases[0].id,
                        collection: 'releases',
                        title: String(records.releases[0].data.title),
                        operationId: parkedOperationId,
                        reason: 'provider_outcome_unknown',
                      },
                    ]
                  : [],
            },
          },
          recentlyDone: {
            kind: 'ready',
            value: state.parkedOutcome
              ? [
                  {
                    kind: 'check_resolved',
                    finishedAt: new Date().toISOString(),
                    entry: {
                      entryId: records.releases[0].id,
                      collection: 'releases',
                      title: String(records.releases[0].data.title),
                    },
                    outcome: state.parkedOutcome,
                  },
                ]
              : [],
          },
        });
      }
      if (url.searchParams.get('view') === 'entry-changes') {
        const section = url.searchParams.get('collection');
        const item = records[section]?.find((row) => row.id === url.searchParams.get('id'));
        if (!item) return json({ kind: 'unavailable' });
        const priceDraft = priceDrafts.has(`${section}:${item.id}`);
        if (!item.liveRevisionId) return json({ kind: 'ready', value: { kind: 'draft', priceDraft } });
        const live = item.liveData ?? item.data;
        const changedFields = [...new Set([...Object.keys(item.data), ...Object.keys(live)])].filter(
          (key) => JSON.stringify(item.data[key]) !== JSON.stringify(live[key]),
        );
        return json({ kind: 'ready', value: { kind: 'published', changedFields, priceDraft } });
      }
      // The picker read: saved data by position, no website states, counts or selling.
      if (url.searchParams.get('view') === 'picker') {
        const search = (url.searchParams.get('q') ?? '').toLowerCase();
        const offset = Number(url.searchParams.get('cursor') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 25);
        const matching = (records[url.searchParams.get('collection')] ?? []).filter(
          (item) =>
            !search ||
            String(item.data.title ?? '')
              .toLowerCase()
              .includes(search),
        );
        return ok({
          items: matching
            .slice(offset, offset + limit)
            .map(({ id, slug, data }) => ({ id, slug, data, artistTitle: null })),
          ...(matching.length > offset + limit ? { nextCursor: String(offset + limit) } : {}),
        });
      }
      const collection = url.searchParams.get('collection');
      const id = url.searchParams.get('id');
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const area = url.searchParams.get('area') ?? 'all';
      const scope = url.searchParams.get('scope') ?? 'all';
      const format = url.searchParams.get('format');
      // The list read rejects a status filter, as the Worker route does.
      if (collection && url.searchParams.has('status')) return fail(400);
      const stateOf = (item) =>
        item.draftRevisionId
          ? item.liveRevisionId
            ? 'changes'
            : 'draft'
          : item.liveRevisionId
            ? 'published'
            : 'draft';
      const listed = Object.entries(records).flatMap(([section, entries]) =>
        (section === collection || !collection) &&
        (scope === 'all' || (scope === 'catalog') === ['artists', 'releases', 'distro'].includes(section))
          ? entries
              .filter(
                (item) =>
                  (!id || item.id === id || item.slug === id) &&
                  (!url.searchParams.has('variantId') ||
                    (url.searchParams.get('variantId') === 'variant_retained'
                      ? item.id === 'releases-retained'
                      : item.id === 'releases-1')) &&
                  (!q ||
                    String(item.data.title ?? '')
                      .toLowerCase()
                      .includes(q)) &&
                  (section !== 'distro' ||
                    ((!format || item.data.group === format) &&
                      (area === 'all' ||
                        (area === 'merch' ? item.data.group === 'Clothes' : item.data.group !== 'Clothes')))),
              )
              .map((item) => ({
                ...item,
                collection: section,
                updatedAt: item.updatedAt ?? '2026-12-01T10:00:00.000Z',
                artistTitle: null,
                liveRevisionId: item.liveRevisionId ?? null,
                draftRevisionId: item.draftRevisionId ?? null,
                acceptedRevisionId: null,
                orderRevision: ['navigation', 'socials'].includes(section) ? `order-${item._rev}` : null,
                publicationState: stateOf(item),
                selling:
                  section === 'releases' && item.id === 'releases-retained'
                    ? {
                        variantId: 'variant_retained',
                        storeItemSlug: 'retained',
                        itemType: sellingFixture.amount === null ? null : 'CDs',
                        quantity: 1,
                        onlineQuantity: 1,
                        amountMinor: sellingFixture.amount,
                        currencyCode: 'EUR',
                        catalogAvailability: 'withheld',
                        freshUntil: null,
                        ...strictSelling('releases-retained'),
                      }
                    : section === 'releases' && item.id === 'releases-1'
                      ? {
                          variantId: 'first',
                          storeItemSlug: 'barren-point',
                          itemType: 'Black vinyl LP',
                          quantity: 99,
                          onlineQuantity: 99,
                          amountMinor: 2800,
                          currencyCode: 'EUR',
                          catalogAvailability: 'published',
                          freshUntil: null,
                          ...strictSelling('releases-1'),
                        }
                      : null,
                priceDraft: priceDrafts.get(`${section}:${item.id}`) ?? null,
              }))
          : [],
      );
      const items = [...listed];
      const sort = url.searchParams.get('sort');
      if (sort === 'title')
        items.sort((a, b) => String(a.data.title).localeCompare(String(b.data.title)) || a.id.localeCompare(b.id));
      if (sort === 'updated') items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      if (!sort && ['navigation', 'socials'].includes(collection))
        items.sort((a, b) => Number(a.data.order ?? 0) - Number(b.data.order ?? 0));
      const offset = Number(url.searchParams.get('cursor') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 25);
      // total covers the whole collection, as the Worker list read does.
      // The Staff list read is strict: rows carry no editor revision or live copy.
      const listRead = collection && !id && !url.searchParams.has('variantId');
      const page = items.slice(offset, offset + limit).map((item) => ({ ...item }));
      // Review changes rows carry their selling state, as the Worker's changes read does.
      if (url.searchParams.get('view') === 'changes')
        for (const row of page)
          if (row.selling) {
            const response = await fetch(
              `http://127.0.0.1:${server.address().port}/api/internal/variants/${encodeURIComponent(row.selling.variantId)}/selling`,
            );
            row.sellingDetail = response.ok ? { kind: 'ready', value: await response.json() } : { kind: 'unavailable' };
          }
      return ok({
        items: page.map(({ _rev, liveData, ...item }) => (listRead ? item : { ...item, _rev, liveData })),
        total: (records[collection] ?? []).length,
        nextCursor: items.length > offset + limit ? String(offset + limit) : undefined,
      });
    }
    if (url.pathname === '/_emdash/api/blackbox/link-order' && req.method === 'PUT') {
      const links = records[body?.collection];
      const entries = Array.isArray(body?.entries) ? body.entries : [];
      if (!['navigation', 'socials'].includes(body?.collection) || entries.length !== links.length) return fail(400);
      const rows = entries.map(({ id, expectedRevision }) => {
        const link = links.find((row) => row.id === id);
        return link && `order-${link._rev}` === expectedRevision ? link : null;
      });
      if (rows.some((row) => !row))
        return json(
          { type: '/problems/order_conflict', code: 'order_conflict', title: 'Conflict', detail: 'Links changed.' },
          409,
        );
      const changedIds = rows
        .map((link, index) => [link, index])
        .filter(([link, order]) => link.data.order !== order)
        .map(([link, order]) => {
          link.data = { ...link.data, order };
          link._rev = String(Number(link._rev) + 1);
          return link.id;
        });
      return ok({ changedIds });
    }
    if (url.pathname === '/_emdash/api/plugins/blackbox-editorial/price-drafts') {
      if (req.method === 'GET') {
        const collection = url.searchParams.get('collection');
        const id = url.searchParams.get('id');
        return ok({
          items: [...priceDrafts.values()].filter(
            (draft) => !collection || (draft.collection === collection && draft.recordId === id),
          ),
        });
      }
      // Like EmDash, DELETE route input comes from the query string.
      const input = req.method === 'DELETE' ? Object.fromEntries(url.searchParams) : body;
      const target = req.method === 'PUT' ? input.draft : input;
      const key = `${target.collection}:${target.recordId}`;
      if ((priceDrafts.get(key)?.revision ?? null) !== (input.revision ?? null)) return fail(409);
      if (req.method === 'DELETE') {
        priceDrafts.delete(key);
        return ok({ deleted: true });
      }
      const item = {
        ...body.draft,
        updatedBy: null,
        updatedAt: new Date().toISOString(),
        revision: `d${++priceDraftRevision}`,
      };
      priceDrafts.set(key, item);
      return ok({ item });
    }
    if (url.pathname === '/api/internal/orders/search') {
      if (url.searchParams.get('status') === 'needs_review' && url.searchParams.get('limit') === '1') {
        await new Promise((resolve) => setTimeout(resolve, state.overviewOrdersDelay));
        if (state.overviewOrdersFailure) return fail(503);
      }
      if (state.orderDenied) return json({ error: 'Unauthorized', code: 'unauthorized' }, 403);
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const rows = fixtureOrders.filter((order) =>
        `${order.orderReference} ${order.fulfillment.recipientName} ${order.fulfillment.shopperContact.email} ${order.checkoutSessionId}`
          .toLowerCase()
          .includes(q),
      );
      const offset = Number(url.searchParams.get('cursor') ?? 0);
      return json({
        items: rows.slice(offset, offset + 25),
        nextCursor: rows.length > offset + 25 ? String(offset + 25) : null,
      });
    }
    if (url.pathname.startsWith('/api/internal/orders/checkout-sessions/')) {
      if (state.orderDenied) return json({ error: 'Unauthorized', code: 'unauthorized' }, 403);
      const [session, ...action] = url.pathname.split('/checkout-sessions/')[1].split('/');
      const order = fixtureOrders.find((order) => order.checkoutSessionId === session);
      if (action.join('/') === 'shipping-emails') return json(fixtureShippingEmails.get(order) ?? []);
      if (action.join('/') === 'shipping-email/preview')
        return json(fixtureShippingEmail(order, body, body.correction ? correctionOf(order, body) : undefined));
      if (action.join('/') === 'shipping-email/corrections') {
        state.corrections.push(body);
        if (body.expectedUpdatedAt !== order.dispatch.updatedAt) return fail(409);
        saveFixtureShippingEmail(
          order,
          'shopper_shipping_correction',
          fixtureShippingEmail(order, body, correctionOf(order, body)),
        );
        const at = new Date().toISOString();
        order.dispatch = {
          ...order.dispatch,
          lockerUsed: body.lockerUsed ?? null,
          parcelNumbers: body.parcelNumbers ?? [],
          updatedAt: at,
        };
        order.deliveries = [
          ...order.deliveries.filter(({ kind }) => kind !== 'shopper_shipping_correction'),
          { ...structuredClone(exampleOrder.deliveries[0]), kind: 'shopper_shipping_correction', deliveredAt: at },
        ];
        return json(order);
      }
      if (action[0] === 'dispatch' && req.method === 'PUT') {
        state.dispatchWrites.push(body);
        await new Promise((resolve) => setTimeout(resolve, state.dispatchDelay));
        if (state.dispatchFailure) return fail(503);
        if (!order) return fail(404);
        if (Boolean(order.dispatch.shippedAt) !== body.expectedShipped) return fail(409);
        const existing = order.deliveries.some((delivery) => delivery.kind === 'shopper_shipping');
        const at = new Date().toISOString();
        order.dispatch = {
          shippedAt: body.shipped ? at : null,
          updatedAt: at,
          updatedBy: 'fixture@example.invalid',
          shippingEmailSuppressed:
            order.dispatch.shippingEmailSuppressed || (body.shipped && body.sendShippingEmail === false && !existing),
          lockerUsed: body.shipped ? (body.lockerUsed ?? null) : order.dispatch.lockerUsed,
          parcelNumbers: body.shipped ? (body.parcelNumbers ?? []) : order.dispatch.parcelNumbers,
        };
        const pending = order.deliveries.some(
          ({ kind, status }) => kind === 'shopper_shipping' && status === 'pending',
        );
        if (body.shipped && !order.dispatch.shippingEmailSuppressed && (!existing || pending)) {
          fixtureShippingEmails.delete(order);
          saveFixtureShippingEmail(order, 'shopper_shipping', fixtureShippingEmail(order, body));
        }
        if (body.shipped && !order.dispatch.shippingEmailSuppressed && !existing) {
          order.deliveries.push({
            ...structuredClone(exampleOrder.deliveries[0]),
            kind: 'shopper_shipping',
            status: 'pending',
            attemptCount: 0,
            createdAt: at,
            updatedAt: at,
            nextAttemptAt: at,
            deliveredAt: null,
          });
        }
        return json(order);
      }
      return json(order);
    }
    if (url.pathname === '/_emdash/api/blackbox/inventory-artwork') {
      return ok({
        items: JSON.parse(url.searchParams.get('items') ?? '[]').map((item) => ({
          ...item,
          image: {
            id: `artwork-${item.variantId}`,
            filename: `${item.variantId}.jpg`,
            storageKey: item.variantId === 'first' ? 'missing.jpg' : `${item.variantId}.jpg`,
            alt: `${item.variantId} artwork`,
          },
        })),
      });
    }
    if (url.pathname === '/api/internal/inventory' || url.pathname === '/api/internal/variants') {
      await state.initialStockReads;
      await new Promise((resolve) => setTimeout(resolve, state.searchDelay));
      if (state.searchFailure) return fail(503);
      const rows = [
        'first',
        'second',
        ...Array.from({ length: 250 }, (_, index) => `shelf-${String(index).padStart(3, '0')}`),
      ]
        .map((variantId, index) => ({
          variantId,
          storeItemSlug: variantId,
          displayName: variantId,
          sourceId: variantId,
          sourceKind: index < 2 ? 'release' : 'distro',
          cmsSourceId: null,
          websiteListing: 'listed',
          availabilityState: 'stocked',
          itemType: index % 3 === 0 ? 'Clothes' : 'Tapes',
          quantity: 17,
          onlineQuantity: 10,
        }))
        .filter((item) => {
          const area = url.searchParams.get('area');
          const format = url.searchParams.get('format');
          const q = url.searchParams.get('q') ?? '';
          return (
            item.displayName.includes(q) &&
            (!format || item.itemType === format) &&
            (!area ||
              area === 'all' ||
              (area === 'release'
                ? item.sourceKind === 'release'
                : area === 'merch'
                  ? item.itemType === 'Clothes'
                  : item.sourceKind === 'distro' && item.itemType !== 'Clothes'))
          );
        });
      if (url.pathname.endsWith('/variants')) return json(rows.slice(0, 25));
      const offset = Number(url.searchParams.get('cursor') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 25);
      return json({
        items: rows.slice(offset, offset + limit),
        nextCursor: rows.length > offset + limit ? String(offset + limit) : undefined,
        before: new Date().toISOString(),
      });
    }
    if (/^\/api\/internal\/variants\/[^/]+\/stock\/counts$/.test(url.pathname)) {
      if (state.countFailure) return fail(503);
      if (body.expectedRevision !== state.stockRevision) return fail(409);
      state.stockRevision++;
      state.counts.push(body);
      const owed = owedFor(url.pathname.split('/')[4]);
      return json({
        owedQuantity: owed,
        shortfall: Math.max(0, owed - body.countedQuantity),
        stock: {
          quantity: Math.max(0, body.countedQuantity - owed),
          onlineQuantity: body.onlineQuantity,
          revision: state.stockRevision,
        },
      });
    }
    if (/^\/api\/internal\/variants\/[^/]+\/selling$/.test(url.pathname)) {
      sellingFixture.reads++;
      const variantId = url.pathname.split('/')[4];
      if (sellingFixture.failRefresh) {
        sellingFixture.failRefresh = false;
        return fail(503);
      }
      if (variantId !== 'variant_retained' || sellingFixture.amount !== null)
        return json({
          state: 'ready',
          detail: {
            variantId,
            expectedRevision: sellingFixture.revision || 1,
            requiresLiveConfirmation: state.liveConfirmation,
            price: {
              kind: 'fixed',
              currencyCode: 'EUR',
              amountMinor: variantId === 'variant_retained' ? sellingFixture.amount : 2800,
            },
          },
        });
      return json({
        state: 'setup_required',
        variantId,
        expectedRevision: sellingFixture.revision,
        cmsRevision: '1',
        cmsSourceId: 'releases-retained',
        itemType: null,
        priceKind: 'fixed',
        requiresLiveConfirmation: false,
      });
    }
    if (/^\/api\/internal\/variants\/[^/]+\/price\/initialize$/.test(url.pathname)) {
      sellingFixture.writes.push(body);
      if (sellingFixture.conflict) {
        sellingFixture.conflict = false;
        sellingFixture.revision++;
        return fail(409);
      }
      assert.equal(body.expectedRevision, sellingFixture.revision);
      assert.equal(body.cmsRevision, '1');
      assert.equal(body.itemType, 'CDs');
      sellingFixture.amount = body.price.amountMinor;
      sellingFixture.revision++;
      sellingFixture.failRefresh = true;
      return json({ operationId: body.operationId, variantId: 'variant_retained', status: 'completed' });
    }
    // Check again on the stopped shop update: verified closes it; otherwise the Worker names one difference.
    if (url.pathname === `/api/internal/variants/${parkedVariantId}/publication/verify` && req.method === 'POST') {
      if (req.headers['x-blackbox-request'] !== '1' || body?.operationId !== parkedOperationId) return fail(400);
      await new Promise((resolve) => setTimeout(resolve, state.verifyDelay));
      if (state.parkedCheck === 'verified') {
        state.parkedOutcome = 'verified';
        return json({ outcome: 'verified' });
      }
      return json({ outcome: 'needs_review', reason: 'provider_outcome_unknown', difference: state.parkedCheck });
    }
    // Publish again replaces the stopped update with a new operation.
    if (url.pathname === `/api/internal/variants/${parkedVariantId}/publication` && body?.supersede) {
      if (body.supersede.operationId !== parkedOperationId || body.operationId === parkedOperationId) return fail(409);
      state.parkedOutcome = 'published_again';
      return json({
        operationId: body.operationId,
        variantId: parkedVariantId,
        status: 'completed',
        publicationId: null,
      });
    }
    if (/^\/api\/internal\/variants\/[^/]+\/publication$/.test(url.pathname)) {
      sellingFixture.publicationReads++;
      if (req.method === 'POST' && state.itemPublication === 'completed')
        return json({ operationId: body.operationId, status: 'completed', publicationId: null });
      const item =
        url.pathname.split('/')[4] === 'variant_retained'
          ? records.releases.find((entry) => entry.id === 'releases-retained')
          : records.releases[0];
      return json({
        expectedRevision: sellingFixture.revision || 1,
        cmsRevision: '1',
        requiresLiveConfirmation: false,
        title: item.data.title,
        collection: 'releases',
        cmsSourceId: item.id,
        availability: 'withheld',
        pending: null,
        publicationStatus: null,
        startedAt: null,
      });
    }
    if (/^\/api\/internal\/variants\/[^/]+\/stock\/preorder$/.test(url.pathname) && req.method === 'PATCH') {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (state.preorderFailure) {
        const status = state.preorderFailure;
        state.preorderFailure = 0;
        if (status === 409) state.stockRevision++;
        return fail(status);
      }
      if (body.expectedRevision !== state.stockRevision) return fail(409);
      state.stockRevision++;
      const preorder = body.shipEstimate
        ? { startedAt: new Date().toISOString(), open: true, shipEstimate: body.shipEstimate }
        : null;
      preorders.set(url.pathname.split('/')[4], preorder);
      return json({ stock: { revision: state.stockRevision, preorder } });
    }
    if (/^\/api\/internal\/variants\/[^/]+\/stock(?:\/history)?$/.test(url.pathname)) {
      const variantId = url.pathname.split('/')[4];
      if (url.pathname.endsWith('/history')) {
        await state.initialStockReads;
        await new Promise((resolve) => setTimeout(resolve, state.historyDelay));
        return state.historyFailure ? fail(503) : json({ entries: [] });
      }
      await new Promise((resolve) => setTimeout(resolve, state.detailDelay));
      return json({
        variantId,
        storeItemSlug: variantId,
        displayName: variantId,
        owedQuantity: owedFor(variantId),
        stock: {
          quantity: variantId === 'variant_retained' ? 1 : variantId === 'first' ? 17 : 29,
          onlineQuantity: variantId === 'variant_retained' ? 1 : 5,
          revision: state.stockRevision,
          updatedAt: '2026-09-15T12:00:00Z',
          preorder: preorders.get(variantId) ?? null,
        },
      });
    }
    if (url.pathname === '/preview-login') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "frame-ancestors 'none'" });
      return res.end('<h1>Sign in</h1>');
    }
    if (state.previewSessionDenied && ['/_preview/session', '/preview-document'].includes(url.pathname)) {
      res.writeHead(302, { Location: '/preview-login' });
      return res.end();
    }
    if (url.pathname === '/_preview/session') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' });
      return res.end();
    }
    if (url.pathname === '/_emdash/preview-diagnostics') {
      state.diagnostics.push(body);
      res.writeHead(204);
      return res.end();
    }
    if (url.pathname === '/_emdash/preview') {
      res.setHeader('X-Preview-Request-Id', '00000000-0000-4000-8000-000000000001');
      res.setHeader('X-Preview-Generation', req.headers['x-preview-generation'] ?? '0');
      res.setHeader('X-Release-SHA', 'local');
      state.previewRequests.push(body);
      if (body.publication) body.data = records[body.collection].find((item) => item.id === body.id).data;
      const title = String(body.data.title ?? body.collection);
      if (title === 'invalid preview') return json({ error: 'Check the preview fields.' }, 422);
      if (title === 'expired preview') return json({ error: 'Sign in again.' }, 403);
      if (title === 'unexpected preview') return json({ error: null });
      if (title === 'slow preview') await new Promise((resolve) => setTimeout(resolve, 1500));
      const context = randomUUID();
      const generation = Number(req.headers['x-preview-generation'] ?? 0);
      previewDocuments.set(context, {
        title,
        description: proseText(resolveProse(body.data.description ?? body.data.lead?.text, body.data.description_rich)),
        generation,
      });
      res.setHeader('X-Preview-Environment', 'local');
      return json({ context, url: `http://localhost:${server.address().port}/preview-document?__preview=${context}` });
    }
    if (url.pathname === '/_emdash/preview-release') {
      previewDocuments.delete(body.context);
      res.writeHead(204);
      return res.end();
    }
    if (url.pathname === '/preview-bridge.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      return res.end(previewBridge);
    }
    if (url.pathname === '/preview-document') {
      const context = url.searchParams.get('__preview');
      const item = previewDocuments.get(context);
      if (!item) return fail(410);
      const escape = (text) =>
        text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
      const config = escape(JSON.stringify({ context, generation: item.generation, parentOrigin: origin }));
      res.writeHead(200, {
        'Content-Type': 'text/html',
        'Content-Security-Policy': previewPolicy(origin),
        'Cache-Control': 'private, no-store',
      });
      return res.end(
        `<!doctype html><html><head><meta name="blackbox-preview" content="${config}"><link rel="stylesheet" href="/preview-test.css"><script type="module" src="/preview-bridge.js"></script></head><body style="min-height:2000px"><h1>${escape(item.title)}</h1><p id="newsletter-signup-area">${escape(item.description)}</p><img src="/preview-test.png" alt="Preview fixture" loading="eager"></body></html>`,
      );
    }
    if (url.pathname === '/_emdash/api/blackbox/publication-review') {
      if (
        body.records.some(
          (record) =>
            record.expectedRevision &&
            record.expectedRevision !== records[record.collection].find((item) => item.id === record.recordId)?._rev,
        )
      ) {
        const refused = problem('selected_draft_changed', 'A selected draft changed. Review its latest saved version.');
        return json(refused.body, refused.status);
      }
      const entries = body.records.map((record) => {
        const item = records[record.collection].find((item) => item.id === record.recordId);
        return {
          collection: record.collection,
          recordId: item.id,
          expectedRevision: item._rev,
          title: item.data.title ?? item.data.label_name ?? record.collection,
          slug: item.slug,
          before: { ...item.data, title: 'Previously published title' },
          after: item.data,
          issues: [],
        };
      });
      // The required draft is referenced from the news entry, as a review dependency always is.
      if (state.reviewDependency)
        for (const entry of entries.filter((entry) => entry.collection === 'news'))
          entry.after = { ...entry.after, artist: 'artists-2' };
      return json({
        baseline: baselineOf(),
        environment: 'local',
        publicUrl: expectedWebsiteUrl,
        entries,
        dependencies:
          state.reviewDependency &&
          body.records.some((record) => record.collection === 'news') &&
          !body.records.some((record) => record.recordId === 'artists-2')
            ? [
                {
                  collection: 'artists',
                  recordId: 'artists-2',
                  title: records.artists[1].data.title,
                  requiredBy: entries.find((entry) => entry.collection === 'news').title,
                  available: true,
                },
              ]
            : [],
        media: Object.fromEntries(
          media.map((item) => [item.id, { src: `/preview-test.png`, width: 96, height: 96, format: 'png' }]),
        ),
        referenceTitles: {},
        baselineReferenceTitles: {},
      });
    }
    if (url.pathname === '/_emdash/api/blackbox/publications/history') {
      if (state.historyFailure) return fail(503);
      const collection = url.searchParams.get('collection'),
        id = url.searchParams.get('recordId');
      return json({
        items: publications.filter(
          (item) => !id || item.entries?.some((entry) => entry.collection === collection && entry.recordId === id),
        ),
      });
    }
    if (/^\/_emdash\/api\/blackbox\/publications\/[^/]+$/.test(url.pathname)) {
      const publication = publications.find((item) => item.id === url.pathname.split('/').at(-1));
      if (!publication) return json({ error: 'Not found' }, 404);
      if (state.publication !== 'pending') publication.status = state.publication;
      if (publication.status === 'pending') {
        // Stages advance with time unless a state is held: queued behind another job, or one held stage.
        const elapsed = Date.now() - publication.requestedAt;
        publication.stage = state.queued
          ? 'queued'
          : (state.stage ?? (elapsed < 400 ? 'preparing' : elapsed < 800 ? 'verifying' : 'confirming'));
      } else publication.stage = undefined;
      return json(publication);
    }
    if (['/_emdash/api/blackbox/publications', '/_emdash/api/blackbox/content-publications'].includes(url.pathname)) {
      if (!body) {
        await new Promise((resolve) => setTimeout(resolve, state.overviewPublicationDelay));
        if (state.overviewPublicationFailure) return fail(503);
      }
      if (body && state.refusal) {
        const reasons = {
          website_changed: 'The website changed. Review the latest comparison before publishing.',
          publication_dependency_required: 'Include the required drafts before publishing.',
          incomplete_drafts: 'Resolve the highlighted issues before publishing.',
          entry_already_updating: 'These changes are already updating the website.',
          publication_unavailable: 'Publication is temporarily unavailable. Try again.',
        };
        const refused = problem(
          state.refusal,
          reasons[state.refusal] ?? 'The publication request conflicts with another request.',
          state.refusal === 'publication_unavailable' ? 503 : 409,
        );
        return json(refused.body, refused.status);
      }
      if (body) {
        assert.equal(url.pathname, '/_emdash/api/blackbox/content-publications');
        for (const record of body.records ?? [body]) {
          const selected = records[record.collection].find((item) => item.id === record.recordId);
          assert.equal(record.expectedRevision, selected._rev);
        }
        if (state.publication !== 'pending')
          for (const publication of publications)
            if (publication.status === 'pending') publication.status = state.publication;
        const existing = publications.find((item) => item.id === body.id);
        if (existing) return json(existing);
        if (body.baseline && body.baseline !== baselineOf()) {
          const refused = problem(
            'website_changed',
            'The website changed. Review the latest comparison before publishing.',
          );
          return json(refused.body, refused.status);
        }
        state.baseline++;
        publications.unshift({
          id: body.id,
          status: state.publication,
          stage: state.publication === 'pending' ? (state.queued ? 'queued' : (state.stage ?? 'preparing')) : undefined,
          requestedAt: Date.now(),
          environment: 'local',
          actorEmail: 'editor@example.com',
          entries: (body.records ?? [body]).map((record) => ({
            ...record,
            title: records[record.collection].find((item) => item.id === record.recordId).data.title,
          })),
        });
        if (state.publication === 'live') state.publicTitle = records.artists[0].data.title;
        return json(publications[0]);
      }
      if (state.publication !== 'pending')
        for (const publication of publications)
          if (publication.status === 'pending') publication.status = state.publication;
      // A queued job waits behind another pending publication.
      return json({
        items: state.queued
          ? [
              { id: 'publication-ahead', status: 'pending', stage: 'verifying', requestedAt: Date.now() - 1000 },
              ...publications,
            ]
          : publications,
      });
    }
    if (url.pathname.startsWith('/_emdash/api/media/file/')) {
      if (state.compactProbe) state.compactProbe.originalRequests++;
      if (contractViolation && state.compactProbe) return fail(404);
      const key = url.pathname.split('/').at(-1);
      res.writeHead(200, { 'Content-Type': key.endsWith('.jpg') ? 'image/jpeg' : 'image/png' });
      return res.end(images[key] ? await readFile(resolve('apps/web/src/content', images[key])) : pixels);
    }
    if (url.pathname.startsWith('/_emdash/api/blackbox/thumbnails/')) {
      const key = decodeURIComponent(url.pathname.slice('/_emdash/api/blackbox/thumbnails/'.length));
      if (state.compactProbe) {
        state.compactProbe.thumbnailRequests++;
        state.compactProbe.byKey[key] = (state.compactProbe.byKey[key] ?? 0) + 1;
      }
      if (contractViolation && state.compactProbe) {
        res.writeHead(302, { Location: `/_emdash/api/media/file/${encodeURIComponent(key)}` });
        return res.end();
      }
      if (key === 'missing.jpg') return fail(404);
      if (state.compactProbe) state.compactProbe.thumbnailBytes += pixels.byteLength;
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' });
      return res.end(pixels);
    }
    if (url.pathname === '/_emdash/api/media') {
      if (req.method === 'POST') {
        if (state.failUpload) return fail(500);
        const uploaded = {
          id: 'uploaded',
          filename: 'uploaded.png',
          alt: null,
          storageKey: 'uploaded.png',
          mimeType: 'image/png',
          width: 96,
          height: 96,
          url: '/_emdash/api/media/file/uploaded.png',
          size: pixels.byteLength,
          createdAt: '2026-10-01T00:00:00.000Z',
          authorId: null,
          folderId: null,
        };
        media.unshift(uploaded);
        return ok({ item: uploaded });
      }
      if (state.mediaFailure) return fail(500);
      const matching = media.filter((item) =>
        item.filename.toLowerCase().includes((url.searchParams.get('q') || '').toLowerCase()),
      );
      const offset = Number(url.searchParams.get('cursor') || 0);
      return ok({
        items: matching.slice(offset, offset + 2),
        ...(matching.length > offset + 2 ? { nextCursor: String(offset + 2) } : {}),
      });
    }
    if (['/_emdash/api/media/folders', '/_emdash/api/media/providers'].includes(url.pathname)) return ok({ items: [] });
    if (url.pathname.startsWith('/_emdash/api/media/'))
      return ok({ item: media.find((item) => item.id === url.pathname.split('/').at(-1)) });
    if (url.pathname.startsWith('/_emdash/api/content/')) {
      const [, , , , collection, id, action] = url.pathname.split('/');
      const list = records[collection] || [];
      const item = list.find((row) => row.id === id || row.slug === id);
      if (action === 'publish') {
        item.liveRevisionId = 'live-1';
        return ok({ item, _rev: item._rev });
      }
      if (action === 'discard-draft') {
        assert.equal(req.method, 'POST');
        assert.equal(body._rev, item._rev);
        assert.ok(item.liveRevisionId && item.draftRevisionId);
        item.data = structuredClone(item.liveData);
        item.draftRevisionId = null;
        item._rev = String(Number(item._rev) + 1);
        return ok({ item, _rev: item._rev });
      }
      if (req.method === 'PUT') {
        await new Promise((resolve) => setTimeout(resolve, state.saveDelay));
        if (state.conflict) return fail(409);
        if (state.failSave) return fail(500);
        assert.equal(body._rev, item._rev);
        state.lastWrite = body;
        state.saveCount++;
        item.data = body.data;
        item._rev = String(Number(item._rev) + 1);
        return ok({ item, _rev: item._rev });
      }
      if (req.method === 'DELETE') {
        assert.equal(body.confirm, true);
        records[collection] = list.filter((row) => row !== item);
        return ok({});
      }
      if (req.method === 'POST') {
        const created = { id: body.slug, slug: body.slug, data: body.data, _rev: '1' };
        list.unshift(created);
        return ok({ item: created, _rev: '1' });
      }
      if (id) return item ? ok({ item, _rev: item._rev }) : fail(404);
      const matching = list.filter((item) =>
        String(item.data.title || '')
          .toLowerCase()
          .includes((url.searchParams.get('q') || '').toLowerCase()),
      );
      const offset = Number(url.searchParams.get('cursor') || 0);
      return ok({
        items: matching.slice(offset, offset + 1),
        ...(matching.length > offset + 1 ? { nextCursor: String(offset + 1) } : {}),
      });
    }
    if (url.pathname.startsWith('/_emdash/api/')) return ok({ items: [] });
    const path = resolve(root, '.' + decodeURIComponent(url.pathname), url.pathname.endsWith('/') ? 'index.html' : '');
    if (!path.startsWith(root + sep)) return fail(403);
    res.writeHead(200, {
      'Content-Type':
        {
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
        }[extname(path)] || 'application/octet-stream',
    });
    res.end(await readFile(path));
  } catch (error) {
    res.statusCode = 500;
    res.end(String(error));
  }
});
await new Promise((resolve) =>
  server.listen(
    process.argv.includes('--serve') ? Number(process.env.BLACKBOX_FIXTURE_PORT ?? 4399) : 0,
    '127.0.0.1',
    resolve,
  ),
);
const origin = `http://127.0.0.1:${server.address().port}`;
async function reviewAndSend(page) {
  await page.getByRole('button', { name: 'Review email', exact: true }).click();
  await page.getByRole('button', { name: 'Mark shipped and send', exact: true }).click();
}
/** A full locker: staff check the email, send it, read the sent copy and correct a wrong parcel number once. */
async function checkCorrection(page, index, width) {
  const order = fixtureOrders[index];
  const used = { lockerId: '12868', name: 'BOX NOW STORE - Εμπεδοκλέους (Παγκράτι)' };
  // Staff's map is a BOX NOW page; the undone mark supplies the changed locker instead.
  order.dispatch = { ...order.dispatch, lockerUsed: used, parcelNumbers: [] };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const shot = async (step) => {
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      `No horizontal overflow at ${width}px: ${step}`,
    );
    // The shell scrolls inside itself, so a tall window shows the whole step.
    await page.setViewportSize({ width, height: 2400 });
    await page
      .locator('.order-dispatch')
      .screenshot({ path: resolve(artifacts, `orders-shipping-${step}-${width}.png`) });
  };
  const email = (at = 0) => page.locator('.order-email iframe').nth(at).contentFrame();
  const writes = state.dispatchWrites.length;
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${origin}/orders/?checkoutSessionId=cs_test_${index}`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Why a different locker?').waitFor();
  await page.getByLabel('BOX NOW parcel number').fill('1234567890');
  await page.getByLabel('Note to the customer (optional)').fill('Sorry for the change! <b>Five</b> minutes away.');
  await shot('form');
  await button('Review email').click();
  await page.getByRole('heading', { name: 'Check the email, then send' }).waitFor();
  await email().getByText('was full, so we sent your parcel to the one above.').waitFor();
  await email().getByText('<b>Five</b> minutes away.').waitFor();
  assert.equal(state.dispatchWrites.length, writes, 'A preview records nothing');
  await page.waitForFunction(() => {
    const frame = document.querySelector('.order-email iframe');
    return frame.contentDocument.documentElement.scrollHeight - frame.clientHeight <= 1;
  });
  await shot('review');
  await button('Back to edit').click();
  assert.equal(await page.getByLabel('BOX NOW parcel number').inputValue(), '1234567890', 'Back keeps the entries');
  await reviewAndSend(page);
  await button('View email').waitFor();
  assert.equal(await button('Send correction').count(), 0, 'An unsent email is not corrected');
  assert.equal(state.dispatchWrites.at(-1).lockerChangeReason, 'locker_full');
  Object.assign(
    order.deliveries.find(({ kind }) => kind === 'shopper_shipping'),
    { status: 'delivered', nextAttemptAt: null, deliveredAt: new Date().toISOString() },
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button('View sent email').click();
  await email().getByText('was full, so we sent your parcel to the one above.').waitFor();
  await shot('sent');
  await button('Send correction').click();
  await button('Review email').click();
  await page.getByRole('alert').filter({ hasText: 'Change the locker or parcel number, or add a note.' }).waitFor();
  await page.getByLabel('BOX NOW parcel number').fill('1234567809');
  await button('Review email').click();
  await page.getByRole('heading', { name: 'Check the correction, then send' }).waitFor();
  await email().getByText('We have corrected the parcel number.').waitFor();
  await shot('correction');
  const corrections = state.corrections.length;
  await button('Send correction').dblclick();
  await button('View sent emails').click();
  await email(1).getByText('Your order has been shipped').waitFor();
  assert.equal(await page.locator('.order-email').count(), 2, 'The first email stays beside the correction');
  assert.equal(state.corrections.length, corrections + 1, 'A double click sends one correction');
}
if (process.argv.includes('--serve')) console.log(`Local CMS fixtures: ${origin}/content/`);
else if (process.argv.includes('--orders-shipping')) {
  const browser = withOpenEditorCards(await browserType.launch());
  const page = await browser.newPage();
  await page.clock.install();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mkdir(artifacts, { recursive: true });
  try {
    for (const [index, width] of [320, 390, 1280].entries()) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/orders/?checkoutSessionId=cs_test_${index}`, { waitUntil: 'domcontentloaded' });
      const choice = page.getByRole('checkbox', { name: 'Send shipping email', exact: true });
      const mark = page.getByRole('button', { name: 'Mark shipped', exact: true });
      const review = page.getByRole('button', { name: 'Review email', exact: true });
      await choice.waitFor();
      assert.equal(await choice.isChecked(), true, 'A newly opened order defaults to email');
      assert.equal(await review.count(), 1, 'With an email, the first step is to check it');
      assert.equal(await mark.count(), 0, 'Nothing is sent before staff check the email');
      const label = await choice.locator('..').boundingBox();
      assert.ok(
        label && label.height >= 44 && label.x >= 0 && label.x + label.width <= width,
        'Reachable checkbox label',
      );
      await page
        .locator('.order-dispatch')
        .screenshot({ path: resolve(artifacts, `orders-shipping-choice-${width}.png`) });
      await choice.focus();
      assert.equal(await choice.evaluate((element) => element === document.activeElement), true);
      await page.keyboard.press('Space');
      assert.equal(await choice.isChecked(), false, 'Keyboard can opt out');
      assert.equal(
        await choice.evaluate((element) => getComputedStyle(element).outlineStyle !== 'none'),
        true,
        'Visible keyboard focus',
      );
      const refresh = page.waitForResponse((response) =>
        response.url().endsWith(`/checkout-sessions/cs_test_${index}`),
      );
      await page.clock.fastForward(61_000);
      await refresh;
      assert.equal(await choice.isChecked(), false, 'Automatic refresh preserves the choice');
      state.dispatchFailure = true;
      await mark.click();
      await page.getByRole('alert').filter({ hasText: 'Orders could not be read.' }).waitFor();
      assert.equal(await choice.isChecked(), false, 'Submission failure preserves the choice');
      state.dispatchFailure = false;
      state.dispatchDelay = 500;
      await mark.click();
      assert.equal(await page.getByRole('button', { name: 'Saving…', exact: true }).isDisabled(), true);
      await page.getByRole('status').filter({ hasText: 'Marked shipped without queuing a shipping email.' }).waitFor();
      state.dispatchDelay = 0;
      assert.equal(state.dispatchWrites.at(-1).sendShippingEmail, false);
      assert.equal(
        fixtureOrders[index].deliveries.some((delivery) => delivery.kind === 'shopper_shipping'),
        false,
      );
      await page.getByText('Shipping email skipped', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Send correction', exact: true }).count(), 0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByText('Shipping email skipped', { exact: true }).waitFor();
      const undo = page.getByRole('button', { name: 'Mark not shipped', exact: true });
      await undo.click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Mark not shipped', exact: true }).click();
      await mark.waitFor();
      assert.equal(await choice.count(), 0, 'An undone skip cannot be changed');
      await mark.click();
      await undo.waitFor();
      assert.equal(fixtureOrders[index].dispatch.shippingEmailSuppressed, true);
      assert.equal(
        fixtureOrders[index].deliveries.some((delivery) => delivery.kind === 'shopper_shipping'),
        false,
      );
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await page.screenshot({ path: resolve(artifacts, `orders-shipping-skipped-${width}.png`), fullPage: true });
    }
    await page.goto(`${origin}/orders/?checkoutSessionId=cs_test_10`, { waitUntil: 'domcontentloaded' });
    const choice = page.getByRole('checkbox', { name: 'Send shipping email', exact: true });
    await choice.waitFor();
    await choice.uncheck();
    await page.evaluate(() => {
      history.pushState({}, '', '/orders/?checkoutSessionId=cs_test_11');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await page.getByText('ORDER-011', { exact: true }).first().waitFor();
    assert.equal(await choice.isChecked(), true, 'Another order resets to the checked default');
    const box = await choice.locator('..').boundingBox();
    assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= 1280, 'Reachable checkbox label');
    await page.screenshot({ path: resolve(artifacts, 'orders-shipping-choice-1280.png'), fullPage: true });
    await reviewAndSend(page);
    await page.getByText('Email pending', { exact: true }).first().waitFor();
    assert.equal(state.dispatchWrites.at(-1).sendShippingEmail, true);
    assert.equal(fixtureOrders[11].deliveries.filter((delivery) => delivery.kind === 'shopper_shipping').length, 1);
    await page.getByRole('button', { name: 'Mark not shipped', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Mark not shipped', exact: true }).click();
    await page.getByRole('button', { name: 'Review email', exact: true }).waitFor();
    assert.equal(await choice.count(), 0, 'An existing email keeps its outcome after undo');
    await reviewAndSend(page);
    await page.getByRole('button', { name: 'Mark not shipped', exact: true }).waitFor();
    assert.equal(fixtureOrders[11].deliveries.filter((delivery) => delivery.kind === 'shopper_shipping').length, 1);
    for (const [index, width] of [320, 390, 1280].entries()) await checkCorrection(page, index + 20, width);
    assert.deepEqual(errors, []);
    await writeFile(
      resolve(artifacts, 'orders-shipping-summary.json'),
      JSON.stringify(
        {
          status: 'passed',
          browser: browserType.name(),
          widths: [320, 390, 1280],
          realProviderCalls: 0,
          dispatchWrites: state.dispatchWrites.length,
          corrections: state.corrections.length,
        },
        null,
        2,
      ),
    );
    console.log(
      'PASS: shipping-email choice, review, sent copy, correction, refresh/failure retention, undo/re-mark, default reset, keyboard and 320/390/1280px layout. Fixture email only.',
    );
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
} else if (process.argv.includes('--editor-recovery')) {
  const browser = withOpenEditorCards(await browserType.launch());
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(15_000);
  const recoveryRequests = [];
  page.on('request', (request) =>
    recoveryRequests.push(request.method() + ' ' + new URL(request.url()).pathname + new URL(request.url()).search),
  );
  page.on('pageerror', (error) => console.error(error.message));
  await mkdir(artifacts, { recursive: true });
  try {
    records.releases[0].data.body = [
      {
        _type: 'image',
        _key: 'replacement',
        asset: { _ref: 'artist-photo' },
        alt: 'Replacement image',
        width: 800,
        height: 1200,
        displayWidth: 240,
        displayHeight: 360,
      },
    ];
    await page.goto(`${origin}/content/?collection=releases&id=releases-1`);
    const releaseArtist = page.getByRole('combobox', { name: 'Artist', exact: true });
    await releaseArtist.waitFor();
    assert.equal(await releaseArtist.getAttribute('aria-required'), 'true');
    // The Text section shows the full text editor directly; the journey opens every section.
    const fullText = page.getByRole('group', { name: 'Full text', exact: true });
    const fullEditor = fullText.getByRole('textbox', { name: 'Full text', exact: true });
    await fullEditor.waitFor();
    assert.equal(await fullText.getByRole('button', { name: 'Insert image', exact: true }).count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    await fullEditor.getByRole('img', { name: 'Replacement image', exact: true }).click();
    await page.getByRole('button', { name: 'Replace', exact: true }).click();
    const imagePicker = page.getByRole('dialog');
    await imagePicker
      .getByRole('searchbox', { name: 'Search media', exact: true })
      .fill('mass-culture-barren-point-cover');
    await imagePicker.getByRole('button', { name: 'mass-culture-barren-point-cover.jpg', exact: true }).click();
    await imagePicker.getByRole('button', { name: 'Replace', exact: true }).click();
    await imagePicker.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('.ProseMirror img')?.naturalWidth === 1200);
    const dimensions = await fullEditor.locator('img').evaluate((image) => ({
      width: image.getBoundingClientRect().width,
      height: image.getBoundingClientRect().height,
    }));
    assert.ok(Math.abs(dimensions.width - 240) < 2, 'Replacement preserves the chosen display width');
    assert.ok(Math.abs(dimensions.height - 238) < 2, 'Replacement uses the new image proportions');
    await page.setViewportSize({ width: 1600, height: 1000 });
    await fullEditor.press('ArrowRight');
    await fullEditor.press('Enter');
    await fullEditor.fill('');
    await fullEditor.pressSequentially('/video');
    await page.locator('[data-slash-command-menu]').getByText('No results', { exact: true }).waitFor();
    await fullEditor.press('Escape');
    const uploadsBefore = recoveryRequests.filter((request) => request === 'POST /_emdash/api/media').length;
    await fullEditor.evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['unsupported video'], 'clip.mp4', { type: 'video/mp4' }));
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
      element.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(350);
    assert.equal(await fullEditor.locator('video').count(), 0, 'Unsupported uploads cannot insert video blocks');
    assert.equal(
      recoveryRequests.filter((request) => request === 'POST /_emdash/api/media').length,
      uploadsBefore,
      'Unsupported video paste/drop must not upload media',
    );
    await fullEditor.fill('Supported text after upgrade');
    await fullText.getByLabel('YouTube or Vimeo video URL', { exact: true }).fill('https://youtu.be/1sp213QHLX0');
    const embedSave = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response
          .request()
          .postDataJSON()
          ?.data?.body?.some(
            (block) => block._type === 'iframe' && block.src === 'https://www.youtube-nocookie.com/embed/1sp213QHLX0',
          ),
    );
    await fullText.getByRole('button', { name: 'Add video', exact: true }).click();
    await embedSave;
    assert.ok(
      records.releases[0].data.body.some((block) => block._type === 'iframe'),
      'Approved embeds still save',
    );
    assert.equal(
      await releaseArtist.evaluate(
        (element) =>
          getComputedStyle(
            element.closest('[data-slot="field"]').querySelector('[data-slot="field-label"] span[aria-hidden="true"]'),
            '::after',
          ).content,
      ),
      '"*"',
    );

    await page.goto(`${origin}/content/?collection=artists&new=1`);
    const artistName = page.getByLabel('Artist name', { exact: true });
    await artistName.waitFor();
    assert.equal(await artistName.getAttribute('required'), '');
    assert.equal(
      await page
        .locator('label[for="content-title"] span[aria-hidden="true"]')
        .evaluate((node) => getComputedStyle(node, '::after').content),
      '"*"',
    );
    const artistImage = page.getByRole('group', { name: /Artist image.*\(required\)/i });
    await artistImage.waitFor();
    assert.equal(
      await artistImage
        .locator('legend span[aria-hidden="true"]')
        .evaluate((node) => getComputedStyle(node, '::after').content),
      '"*"',
    );
    await page.getByRole('textbox', { name: 'Short biography', exact: true }).waitFor();
    const invalidPreviewStatus = page.getByRole('status').filter({
      hasText: 'Complete the required details to preview this draft',
    });
    await invalidPreviewStatus.waitFor();
    assert.match(await invalidPreviewStatus.innerText(), /Required fields are marked with \*/);
    await page.getByRole('button', { name: 'Show required details', exact: true }).click();
    await page.locator('#content-title[aria-invalid=true]').waitFor();
    assert.ok(await page.locator('#content-title-error').innerText());
    await page.getByLabel('Artist name', { exact: true }).fill('Incomplete recovery artist');
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).first().waitFor();
    const editor = page.locator('.cms-editor');
    const box = await editor.boundingBox();
    await page.mouse.move(box.x + box.width - 25, box.y + box.height / 2);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(350);
    const before = await editor.evaluate((node) => node.scrollTop);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(800);
    assert.ok((await editor.evaluate((node) => node.scrollTop)) > before + 50, 'Wheel scrolling must advance');
    await page.clock.install();
    await page.clock.fastForward(31_000);
    let reads = 0;
    const countRead = (request) => {
      if (request.url().includes('/blackbox/workspace')) reads++;
    };
    page.on('request', countRead);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(500);
    assert.equal(reads, 0, 'Returning to the tab must not refresh workspace data');
    page.off('request', countRead);
    await page.clock.resume();
    assert.equal(await page.getByRole('link', { name: /^Review changes/ }).count(), 1);
    assert.equal(await page.getByRole('button', { name: /^Review changes/ }).count(), 0);
    await page.getByRole('link', { name: /^Review changes/ }).click();
    await page.getByRole('link', { name: 'All saved changes', exact: true }).click();
    await page.getByRole('heading', { name: 'Review changes', exact: true }).waitFor();
    await page.getByRole('button', { name: 'More for Incomplete recovery artist', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Discard saved changes', exact: true }).click();
    await page.getByRole('alertdialog').waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
    await page.locator('.rv-entry-title', { hasText: 'Incomplete recovery artist' }).waitFor({ state: 'hidden' });
    assert.equal(
      records.artists.some((item) => item.data.title === 'Incomplete recovery artist'),
      false,
    );
    // All means every page, and confirmation is bound to the revisions shown.
    for (const collection of Object.keys(records)) records[collection] = [];
    records.artists = Array.from({ length: 28 }, (_, index) => ({
      id: `bulk-${index}`,
      slug: `bulk-${index}`,
      _rev: '1',
      data: { ...artist, title: `Bulk artist ${index}` },
    }));
    await page.reload();
    await page
      .locator('.rv-entry-title')
      .filter({ hasText: /^Bulk artist 0$/ })
      .waitFor();
    await page.getByRole('button', { name: 'Discard all changes', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('heading', { name: 'Discard 28 changes?' }).waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep saved changes' }).click();
    assert.equal(records.artists.length, 28, 'Cancel preserves every draft');
    await page.getByRole('button', { name: 'Discard all changes', exact: true }).click();
    await page.getByRole('alertdialog').waitFor();
    await page.route('**/_emdash/api/content/artists/bulk-1', (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ error: { message: 'Changed revision' } }),
          })
        : route.continue(),
    );
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: '1 changes discarded' }).waitFor();
    assert.equal(records.artists.length, 27, 'Conflict stops remaining writes');
    await page.unroute('**/_emdash/api/content/artists/bulk-1');
    // Discard selected covers the ticked changes, 20 at most.
    await page.getByRole('button', { name: 'Discard selected', exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('heading', { name: /^Discard \d+ changes\?$/ })
      .waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep saved changes' }).click();
    await page.getByRole('button', { name: 'Discard all changes', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('heading', { name: 'Discard 27 changes?' }).waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
    assert.equal(records.artists.length, 0, 'All pages discarded');
    await page.screenshot({ path: resolve(artifacts, 'editor-recovery.png') });
    console.log(`${browserType.name()}: editor validation, wheel, tab return, review and discard passed.`);
  } catch (error) {
    console.error(recoveryRequests.slice(-10));
    console.error((await page.locator('body').innerText()).slice(0, 1800));
    await page.screenshot({ path: resolve(artifacts, 'editor-recovery-failure.png') });
    throw error;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
} else if (process.argv.includes('--artist-journey')) {
  const browser = withOpenEditorCards(await browserType.launch());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await mkdir(artifacts, { recursive: true });
  try {
    const artistCount = records.artists.length;
    await page.goto(`${origin}/content/?collection=artists&new=1`);
    await page.getByLabel('Artist name', { exact: true }).waitFor();
    await page.waitForTimeout(1700);
    assert.equal(records.artists.length, artistCount, 'Opening a form must not create an empty draft');
    assert.equal(await page.getByText('We could not confirm this request.', { exact: false }).count(), 0);
    await page.getByLabel('Artist name', { exact: true }).fill('Artist journey');
    await page.getByRole('combobox', { name: 'Countries', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search countries', exact: true }).fill('Greece');
    await page.getByRole('option', { name: 'Greece', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search countries', exact: true }).fill('Germany');
    await page.getByRole('option', { name: 'Germany', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByLabel('Genre', { exact: true }).fill('Post Rock / Post Metal');
    await page.getByRole('button', { name: 'Choose artist image', exact: true }).click();
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await page
      .getByRole('dialog')
      .locator('input[type=file]:enabled')
      .setInputFiles({ name: 'artist.png', mimeType: 'image/png', buffer: pixels });
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Change artist image', exact: true }).waitFor();
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).first().waitFor();
    const artist = records.artists.find((item) => item.data.title === 'Artist journey');
    assert.equal(artist.data.country, 'Greece / Germany');
    assert.equal(artist.data.image.id, 'uploaded');
    assert.equal(artist.data.image_alt, 'Artist journey');
    await page.screenshot({ path: resolve(artifacts, 'artist-journey.png') });
    await page.getByRole('button', { name: 'Add upcoming release', exact: true }).click();
    await page.getByLabel('Release title', { exact: true }).fill('Upcoming journey');
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).first().waitFor();
    const release = records.releases.find((item) => item.data.title === 'Upcoming journey');
    assert.equal(release.data.artist, artist.id);
    assert.equal(release.data.release_stage, 'upcoming');
    assert.equal(release.data.release_date ?? '', '');
    await page.getByRole('button', { name: 'Choose cover image', exact: true }).click();
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await page
      .getByRole('dialog')
      .locator('input[type=file]:enabled')
      .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: pixels });
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await page
      .getByRole('radiogroup', { name: 'Release stage', exact: true })
      .getByText('Released', { exact: true })
      .click();
    await page.getByLabel('Digital release date', { exact: true }).fill('2026-09-27');
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).first().waitFor();
    await page.reload();
    await page.getByLabel('Release title', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Release title', { exact: true }).inputValue(), 'Upcoming journey');
    assert.equal(release.data.cover_image.id, 'uploaded');
    assert.equal(release.data.release_stage, 'released');
    assert.equal(records.releases.filter((item) => item.id === release.id).length, 1);
    await page.screenshot({ path: resolve(artifacts, 'release-journey.png') });
    console.log(
      `${browserType.name()}: artist creation, countries, upload selection, save and release transition passed.`,
    );
  } catch (error) {
    await page.screenshot({ path: resolve(artifacts, 'artist-journey-failure.png') });
    throw error;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
} else if (sellingJourney && process.argv.includes('--mobile-preorders')) {
  const browser = withOpenEditorCards(await browserType.launch());
  const page = await browser.newPage({ viewport: { width: 320, height: 900 } });
  await mkdir(artifacts, { recursive: true });
  async function fits(locator, name) {
    const box = await locator.boundingBox();
    const width = page.viewportSize().width;
    assert.ok(box && box.x >= -0.5 && box.x + box.width <= width + 0.5, name + ' fits ' + width);
    assert.ok(box.height >= 43.99, name + ' has a 44px touch target');
    assert.ok(
      await locator.evaluate((field) => {
        if (field.tagName !== 'SELECT') return true;
        const style = getComputedStyle(field);
        const context = document.createElement('canvas').getContext('2d');
        context.font = style.font;
        const text = Math.max(...[...field.options].map((option) => context.measureText(option.text).width));
        // ponytail: 24px native arrow allowance; screenshots catch platform-specific clipping.
        return field.clientWidth >= text + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 24;
      }),
      name + ' values remain readable',
    );
    await locator.scrollIntoViewIfNeeded();
    await locator.click({ trial: true });
  }
  async function capture(name, anchor) {
    if (anchor) {
      await anchor.evaluate((field) => {
        const editor = field.closest('.cms-editor');
        if (!editor) return field.scrollIntoView({ block: 'start' });
        const main = editor.closest('#main');
        if (main) main.scrollTop = 0;
        const toolbar = editor.querySelector('.cms-editor-toolbar');
        editor.scrollTop += field.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom - 16;
      });
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + ' has no document overflow',
    );
    const layout = await page.evaluate(() => {
      const form = [...document.querySelectorAll('form')].find(
        (node) => node.querySelector('legend')?.textContent === 'Pre-order settings',
      );
      const ancestors = [];
      for (let node = form; node && ancestors.length < 24; node = node.parentElement) {
        const style = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        ancestors.push({
          tag: node.tagName,
          class: node.className,
          rect: { x: box.x, y: box.y, width: box.width, height: box.height },
          clientHeight: node.clientHeight,
          scrollHeight: node.scrollHeight,
          scrollTop: node.scrollTop,
          overflow: style.overflow,
          gridColumns: style.gridTemplateColumns,
        });
      }
      return {
        viewport: { width: innerWidth, height: innerHeight },
        font: getComputedStyle(document.body).fontFamily,
        fonts: [...document.fonts].filter((font) => font.family.includes('Inter')).map((font) => font.status),
        ancestors,
      };
    });
    await writeFile(resolve(artifacts, name + '.json'), JSON.stringify(layout, null, 2));
    await page.screenshot({ path: resolve(artifacts, name + '.png') });
    const workspace = layout.ancestors.find((node) => node.class.includes('cms-workspace'));
    if (workspace && page.viewportSize().width < 768)
      assert.equal(workspace.scrollTop, 0, name + ' keeps the phone editor in its frame');
  }
  // Phones keep the order filters, search included, behind the Filters toggle.
  const filtersToggle = page.locator('.order-filters-toggle');
  async function openOrderFilters() {
    if ((await filtersToggle.isVisible()) && (await filtersToggle.getAttribute('aria-expanded')) !== 'true')
      await filtersToggle.click();
  }
  try {
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 900 });
      preorders.delete('variant_retained');
      await page.goto(origin + '/content/?collection=releases&id=releases-retained&tab=selling');
      await page.getByRole('textbox', { name: 'Price (EUR)', exact: true }).waitFor();
      await capture('staff-selling-' + width);
      await fits(page.getByRole('button', { name: 'Menu', exact: true }), 'Menu');
      await fits(page.getByRole('button', { name: /^Publish changes/ }), 'Publish changes');
      await fits(page.getByRole('button', { name: 'Publishing options', exact: true }), 'Publishing options');
      await fits(page.getByRole('button', { name: 'More draft actions', exact: true }), 'More draft actions');
      await fits(page.getByRole('textbox', { name: 'Price (EUR)', exact: true }), 'Selling price');
      const toggle = page.getByRole('switch', { name: /^Pre-order/ });
      await fits(toggle.locator('..'), 'Pre-order switch');
      await toggle.press('Space');
      const kind = page.getByRole('radiogroup', { name: 'When it ships', exact: true });
      const month = page.getByRole('combobox', { name: 'Month', exact: true });
      assert.equal(
        await page.getByRole('radiogroup', { name: 'Part of the month' }).count(),
        0,
        'No part of the month',
      );
      for (const [control, name] of [
        [kind, 'Ship estimate kind'],
        [month, 'Month'],
      ])
        await fits(control, name);
      await page.getByText(/^Pre-order · ships around /).waitFor();
      await capture('staff-preorder-month-start-' + width, toggle.locator('..'));
      await capture('staff-preorder-month-' + width, page.getByRole('button', { name: 'Save pre-order', exact: true }));
      await page.getByRole('button', { name: 'Save pre-order', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Pre-order saved.' }).waitFor();
      assert.equal(preorders.get('variant_retained').shipEstimate.part, null);
      await page.waitForFunction(() => document.querySelector('#stock-change-reason')?.value === 'preorder');
      await fits(page.getByRole('button', { name: 'Copies arrived', exact: true }), 'Copies arrived');
      await page.getByRole('button', { name: 'Save pre-order', exact: true }).press('Tab');
      assert.equal(await page.locator(':focus').innerText(), 'Copies arrived', 'Keyboard reaches arrival action');
      await capture(
        'staff-preorder-month-saved-' + width,
        page.getByRole('button', { name: 'Save pre-order', exact: true }),
      );
      await kind.getByText('Exact date', { exact: true }).click();
      const date = page.getByLabel('Exact ship date', { exact: true });
      await fits(date, 'Exact ship date');
      const writes = state.requests.filter((request) => request.method === 'PATCH').length;
      await page.getByRole('button', { name: 'Save pre-order', exact: true }).click();
      assert.equal(await date.evaluate((field) => field.validity.valueMissing), true);
      assert.equal(
        await date.evaluate((field) => field === document.activeElement),
        true,
        'Validation focuses the date',
      );
      assert.equal(state.requests.filter((request) => request.method === 'PATCH').length, writes);
      const tomorrow = await date.getAttribute('min');
      await date.fill(tomorrow);
      await capture('staff-preorder-date-' + width, date.locator('..'));
      if (width === 390) {
        for (const status of [409, 503]) {
          state.preorderFailure = status;
          await page.getByRole('button', { name: 'Save pre-order', exact: true }).click();
          await page
            .getByRole('status')
            .filter({
              hasText: status === 409 ? 'Stock changed. Review the current item' : 'Pre-order was not confirmed.',
            })
            .waitFor();
          await capture('staff-preorder-recovery-' + status);
          await kind.getByText('Exact date', { exact: true }).click();
          await date.fill(tomorrow);
          await fits(page.getByRole('button', { name: 'Save pre-order', exact: true }), 'Retry pre-order');
        }
      }
      await page.getByRole('button', { name: 'Save pre-order', exact: true }).click();
      await page.getByRole('button', { name: 'Saving pre-order…', exact: true }).waitFor();
      assert.equal(
        await kind.locator('button').first().isDisabled(),
        true,
        'Stock controls disable during the immediate write',
      );
      await page.getByRole('status').filter({ hasText: 'Pre-order saved.' }).waitFor();
      assert.deepEqual(preorders.get('variant_retained').shipEstimate, { kind: 'date', date: tomorrow });
      await page.getByRole('button', { name: 'Copies arrived', exact: true }).click();
      const have = page.getByLabel('How many copies do we have now?', { exact: true });
      assert.equal(await have.inputValue(), '3', 'Arrival starts with for sale plus sold, not sent');
      await page.getByText('1 for sale', { exact: false }).first().waitFor();
      await fits(page.getByRole('button', { name: 'Save and end pre-order', exact: true }), 'Save arrival');
      await fits(page.getByRole('button', { name: 'The records did not come', exact: true }), 'Records did not come');
      await capture('staff-preorder-arrival-' + width, have.locator('..'));
      const countsBefore = state.counts.length;
      await page.getByRole('button', { name: 'Save and end pre-order', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Pre-order ended.' }).waitFor();
      await page.getByText('copies ready to send.', { exact: false }).waitFor();
      assert.equal(await toggle.isChecked(), false);
      assert.equal(preorders.get('variant_retained'), null);
      assert.deepEqual(state.counts.slice(countsBefore), [
        { expectedRevision: state.stockRevision - 2, countedQuantity: 3, notes: 'Copies arrived', onlineQuantity: 1 },
      ]);
      await capture('staff-preorder-ended-' + width, toggle.locator('..'));
      if (width === 390) {
        preorders.set('variant_retained', {
          startedAt: new Date().toISOString(),
          open: true,
          shipEstimate: { kind: 'month', month: '2000-01', part: null },
        });
        await page.reload();
        await page.getByRole('alert').filter({ hasText: 'This month has passed.' }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Save pre-order', exact: true }).isDisabled(), true);
        await fits(page.getByRole('button', { name: 'Copies arrived', exact: true }), 'Arrival for a passed month');
        await capture(
          'staff-preorder-passed-month-390',
          page.getByRole('alert').filter({ hasText: 'This month has passed.' }),
        );
        // Switching off also asks first; Not yet keeps the pre-order open.
        await toggle.press('Space');
        await page.getByRole('button', { name: 'Not yet', exact: true }).click();
        assert.equal(await toggle.isChecked(), true, 'Not yet keeps the pre-order open');
        await page.getByRole('button', { name: 'Copies arrived', exact: true }).click();
        await page.getByLabel('How many copies do we have now?', { exact: true }).fill('1');
        await page.getByRole('alert').filter({ hasText: '1 short.' }).waitFor();
        await capture('staff-preorder-arrival-short-390', page.getByRole('alert').filter({ hasText: '1 short.' }));
        await page.getByRole('button', { name: 'Save anyway', exact: true }).click();
        await page.getByRole('status').filter({ hasText: 'Pre-order ended.' }).waitFor();
      }
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const menu = page.getByRole('dialog', { name: 'Staff navigation', exact: true });
      await fits(menu.getByRole('link', { name: 'Stock', exact: true }), 'Stock navigation');
      await capture('staff-menu-' + width);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menu');
      await page.goto(origin + '/stock/');
      await page.locator('.inventory-row').first().waitFor();
      await capture('staff-stock-' + width);
      await fits(page.getByRole('button', { name: 'Count stock', exact: true }), 'Count stock');
      await page.locator('.inventory-row').first().click();
      const stockMode = page.locator('.staff-stock-controls [data-slot="button-group"]');
      await stockMode.waitFor();
      await capture('staff-stock-task-' + width);
      await fits(stockMode.getByRole('button', { name: 'Add or remove copies', exact: true }), 'Adjust stock mode');
      await fits(stockMode.getByRole('button', { name: 'Count stock', exact: true }), 'Count stock mode');
      await stockMode.getByRole('button', { name: 'Count stock', exact: true }).click();
      await fits(page.getByLabel(/^How many (copies|units) do we have\?$/), 'Stock count');
      await fits(page.getByRole('button', { name: 'Save count', exact: true }), 'Record stock count');
      await capture('staff-stock-count-' + width);
      await page.goto(origin + '/orders/');
      await page.locator('.order-row').first().waitFor();
      await capture('staff-orders-' + width);
      await fits(filtersToggle, 'Order filters');
      await openOrderFilters();
      await fits(page.getByLabel('Search orders', { exact: true }), 'Order search');
      await fits(
        page.getByLabel('Awaiting stock', { exact: true }).locator('..').locator('..'),
        'Awaiting stock filter',
      );
      await page.locator('.order-row').first().click();
      await page.locator('.order-facts').waitFor();
      await fits(page.locator('[data-staff-back]'), 'Back to Orders');
      await fits(page.locator('.order-references summary'), 'Order references');
      await capture('staff-order-detail-' + width);
      await page.locator('[data-staff-back]').click();
      await page.locator('.order-row').first().waitFor();
      await openOrderFilters();
      await page.getByLabel('Search orders', { exact: true }).fill('no matching fixture order');
      await page.getByRole('heading', { name: 'No matching orders', exact: true }).waitFor();
      await fits(page.getByRole('button', { name: 'Clear filters', exact: true }), 'Clear filters');
      await capture('staff-orders-empty-' + width);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(origin + '/content/?collection=artists&id=artists-1');
    const basics = page.locator('[data-editor-card="basics"]');
    await basics.waitFor();
    if ((await basics.getAttribute('open')) === null) await basics.locator('> summary').click();
    const title = page.getByLabel('Artist name', { exact: true });
    await title.waitFor();
    state.failSave = true;
    await title.fill('Private mobile recovery draft');
    await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor();
    await fits(page.getByRole('button', { name: 'Retry save', exact: true }), 'Retry private autosave');
    await fits(page.getByRole('button', { name: /^Publish changes/ }), 'Publication after failed autosave');
    await capture('staff-editor-recovery-390');
    assert.equal(await title.inputValue(), 'Private mobile recovery draft');
    state.failSave = false;
    await page.getByRole('button', { name: 'Retry save', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    assert.equal(publications.length, 0, 'Mobile editing and stock writes never publish content');
    // The sidebar replaces Menu from 768px.
    await page.setViewportSize({ width: 1920, height: 1000 });
    await page.goto(origin + '/content/?collection=releases&id=releases-retained&tab=selling');
    await page.getByRole('textbox', { name: 'Price (EUR)', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Menu', exact: true }).isVisible(), false);
    await page.getByRole('switch', { name: /^Pre-order/ }).press('Space');
    await fits(page.getByRole('combobox', { name: 'Month', exact: true }), 'Desktop month');
    await fits(page.getByRole('button', { name: 'Save pre-order', exact: true }), 'Desktop save');
    await capture('staff-preorder-desktop', page.getByRole('switch', { name: /^Pre-order/ }).locator('..'));
    console.log(
      'Staff mobile pre-orders passed: 320/390/430px, month/date, validation, revision recovery, arrival, keyboard, Menu, editor, Stock and Orders.',
    );
  } catch (error) {
    await page.screenshot({ path: resolve(artifacts, 'staff-mobile-failure.png') });
    console.error('Messages on failure:', await page.locator('[role=status], [role=alert]').allInnerTexts());
    console.error('Last requests:', state.requests.slice(-4));
    throw error;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
} else if (sellingJourney) {
  const browser = withOpenEditorCards(await chromium.launch());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await mkdir(artifacts, { recursive: true });
  try {
    await page.goto(`${origin}/stock/?variantId=variant_retained`);
    await page.getByRole('link', { name: 'Selling', exact: true }).click();
    await page.waitForURL(/collection=releases.*id=releases-retained.*tab=selling/);
    // The record page opens Edit price as a side sheet; stock stays on Stock.
    const sheet = page.getByRole('dialog', { name: 'Edit price', exact: true });
    await sheet.getByText('No price yet', { exact: true }).waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Price & stock' }).count(), 0, 'Price lives on the record page');
    const amount = sheet.getByRole('textbox', { name: 'Price (EUR)', exact: true });
    assert.equal(await amount.inputValue(), '');
    await sheet.getByRole('combobox', { name: /^Format/ }).selectOption('CDs');
    await amount.focus();
    await page.keyboard.type('12,50');
    await page.keyboard.press('Tab');
    await sheet.getByText('Unpublished change', { exact: true }).waitFor();
    assert.deepEqual(priceDrafts.get('releases:releases-retained')?.price, {
      kind: 'fixed',
      currencyCode: 'EUR',
      amountMinor: 1250,
    });
    assert.equal(priceDrafts.get('releases:releases-retained')?.itemType, 'CDs');
    assert.equal(sellingFixture.writes.length, 0, 'Typing a price never changes the live price');
    await page.reload();
    await sheet.getByText('Unpublished change', { exact: true }).waitFor();
    assert.equal(await amount.inputValue(), '12.50');
    await page.setViewportSize({ width: 320, height: 780 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 320),
      'No horizontal overflow at 320px',
    );
    assert.ok((await sheet.getByRole('button', { name: 'Undo price change', exact: true }).boundingBox()).height >= 44);
    await page.screenshot({ path: resolve(artifacts, 'selling-initial-320.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await sheet.getByRole('button', { name: 'Check and publish', exact: true }).click();
    const goesLive = page.getByRole('region', { name: 'What goes live', exact: true });
    await goesLive.getByText('€12.50', { exact: true }).waitFor();
    await page.getByRole('checkbox', { name: /^Put this item on sale in the shop/ }).waitFor();
    assert.equal(await page.getByRole('checkbox', { name: /^Put this item on sale in the shop/ }).isChecked(), false);
    await page.screenshot({ path: resolve(artifacts, 'selling-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
    if (!(await sheet.isVisible())) await page.getByRole('button', { name: 'Edit price', exact: true }).click();
    await sheet.getByRole('button', { name: 'Undo price change', exact: true }).click();
    await page.waitForFunction(() => !/Unpublished change(?!s)/.test(document.body.innerText));
    assert.equal(priceDrafts.size, 0, 'Undo removes the EmDash draft');
    assert.equal(sellingFixture.writes.length, 0);
    await page.goto(`${origin}/stock/?variantId=variant_retained`);
    await page.getByRole('link', { name: 'Selling', exact: true }).waitFor();
    const stock = await (await page.request.get(`${origin}/api/internal/variants/variant_retained/stock`)).json();
    assert.equal(stock.stock.quantity, 1);
    assert.equal(stock.stock.onlineQuantity, 1);
    await page.goto(`${origin}/content/?collection=releases&id=releases-1&tab=selling`);
    await sheet.getByRole('textbox', { name: 'Price (EUR)', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });
    const priceCard = page.getByRole('region', { name: 'Price', exact: true });
    await priceCard.getByText('€28.00', { exact: true }).waitFor();
    await priceCard.getByText('In the shop', { exact: true }).waitFor();
    console.log(
      'Retained Selling journey passed: Edit price sheet, keyboard, comma/point, EmDash price draft, reload, Check and publish review rows, first sale option, undo, 320px, Stock handoff, Price card.',
    );
  } catch (error) {
    await page.screenshot({ path: resolve(artifacts, 'selling-failure.png'), fullPage: true });
    console.error((await page.locator('body').innerText()).slice(-2500));
    throw error;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
} else {
  const optionalChunk =
    /\/_astro\/(?:PublicationHistory|PublicationReviewFlow|ContentBodyEditor|ContentFields|ContentPreview|MediaLibrary|EditorialPicker|CatalogSelling)[^/]*\.(?:js|css)$/;

  async function assertClosedOptionalFeatures(browser) {
    for (const [label, path, ready] of [
      [
        'Overview',
        '/',
        (probe) => probe.getByRole('heading', { name: /^(To do|Nothing needs you right now\.)$/ }).waitFor(),
      ],
      ['Stock', '/stock/', (probe) => probe.locator('.inventory-row').first().waitFor()],
      ['Orders', '/orders/', (probe) => probe.getByText('Test customer 0', { exact: true }).waitFor()],
      ['Pages', '/content/', (probe) => probe.getByRole('heading', { name: 'Pages', exact: true }).waitFor()],
      ['Releases', '/content/?collection=releases', (probe) => probe.locator('.lst-row-link').first().waitFor()],
      ['Distro', '/content/?collection=distro', (probe) => probe.locator('.lst-row-link').first().waitFor()],
    ]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const probe = await context.newPage();
      const requests = [];
      const resources = [];
      probe.on('request', (request) => requests.push(new URL(request.url()).pathname));
      probe.on('response', (response) => {
        if (['document', 'script', 'stylesheet'].includes(response.request().resourceType()))
          resources.push(response.text().catch(() => ''));
      });
      try {
        await probe.goto(`${origin}${path}`);
        await ready(probe);
        assert.deepEqual(
          requests.filter((requestPath) => optionalChunk.test(requestPath)),
          [],
          `${label} must not request closed history/editor chunks`,
        );
        const source = (await Promise.all(resources)).join('\n');
        assert.ok(!source.includes('.cms-media-grid'), `${label} must not contain unopened picker CSS`);
        assert.ok(!source.includes('.tiptap'), `${label} must not contain unopened rich editor CSS`);
      } finally {
        await context.close();
      }
    }
  }

  async function assertOptionalFeatures(browser) {
    const historyContext = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
    const historyPage = await historyContext.newPage();
    historyPage.on('pageerror', (error) => console.error('History browser error:', error.message));
    const historyRequests = [];
    historyPage.on('request', (request) => historyRequests.push(new URL(request.url()).pathname));
    try {
      await historyPage.goto(`${origin}/`);
      const trigger = historyPage.getByRole('button', { name: 'History', exact: true });
      await trigger.click();
      await historyPage.getByRole('heading', { name: 'Publication history', exact: true }).waitFor();
      assert.ok(
        historyRequests.some((requestPath) => /\/PublicationHistory[^/]*\.js$/.test(requestPath)),
        'Opening history must load the history chunk',
      );
      await historyPage.getByRole('button', { name: 'Close', exact: true }).click();
      await historyPage.waitForFunction(() => document.activeElement?.textContent?.trim() === 'History');
      assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);

      state.historyFailure = true;
      await trigger.click();
      await historyPage.getByRole('dialog').getByRole('alert').waitFor();
      state.historyFailure = false;
      await historyPage.getByRole('button', { name: 'Retry history', exact: true }).click();
      await historyPage.getByText('No publications recorded.', { exact: true }).waitFor();
    } catch (error) {
      await historyPage.screenshot({ path: resolve(artifacts, 'history-failure.png') });
      throw error;
    } finally {
      state.historyFailure = false;
      await historyContext.close();
    }

    const editorContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const editorPage = await editorContext.newPage();
    const editorRequests = [];
    editorPage.on('request', (request) => editorRequests.push(new URL(request.url()).pathname));
    try {
      await editorPage.goto(`${origin}/content/?collection=artists&id=artists-1`);
      await editorPage.getByLabel('Artist name', { exact: true }).waitFor();
      assert.ok(
        editorRequests.some((requestPath) => /\/ContentBodyEditor[^/]*\.js$/.test(requestPath)),
        'Opening an editor must load the editor chunk',
      );
      await editorPage.locator('style[data-href="staff-content-editor"]').waitFor({ state: 'attached' });
      assert.match(await editorPage.locator('style[data-href="staff-content-editor"]').textContent(), /@layer emdash/);
      assert.equal(await editorPage.locator('style[data-href="staff-content-editor"]').count(), 1);
      assert.equal(
        editorRequests.some((path) => /ContentBodyEditor[^/]*\.css$/.test(path)),
        false,
      );
    } finally {
      await editorContext.close();
    }
  }

  async function assertDirectPublishing(browser) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const original = structuredClone(records.artists[0]);
    const originalPublications = structuredClone(publications);
    const previousStatus = state.publication;
    const previousTitle = state.publicTitle;
    const posts = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/blackbox/content-publications'))
        posts.push(request.postDataJSON());
    });
    // Artist name lives in the Basics card, which each load opens closed.
    async function openBasics() {
      const basics = page.locator('[data-editor-card="basics"]');
      await basics.waitFor();
      if ((await basics.getAttribute('open')) === null) await basics.locator('> summary').click();
    }
    try {
      state.publication = 'live';
      await page.goto(`${origin}/content/?collection=artists&id=${original.id}`);
      await openBasics();
      const title = page.getByRole('textbox', { name: 'Artist name', exact: true });
      await title.fill('Immediate publication');
      await page.getByRole('button', { name: 'Publish changes', exact: true }).click();
      await page.getByRole('heading', { name: 'Your changes are on the website', exact: true }).waitFor();
      assert.equal(posts.length, 1, 'Explicit publish sends one command');
      assert.deepEqual(posts[0].records, [
        { collection: 'artists', recordId: original.id, expectedRevision: records.artists[0]._rev },
      ]);
      assert.equal(state.publicTitle, 'Immediate publication', 'Publish flushes the latest edit first');
      await page.screenshot({ path: resolve(artifacts, 'direct-publication-mobile.png') });

      await page.goto(`${origin}/content/?collection=artists&id=${original.id}`);
      await openBasics();
      await title.fill('Still a private draft');
      await page
        .getByText(/Changes saved/)
        .first()
        .waitFor();
      await page.reload();
      await openBasics();
      await title.waitFor();
      assert.equal(await title.inputValue(), 'Still a private draft');
      assert.equal(posts.length, 1, 'Reopening an autosaved draft never publishes');
      assert.equal(state.publicTitle, 'Immediate publication');
      await page.getByRole('button', { name: 'Publishing options', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Review before publishing', exact: true }).click();
      await page.getByRole('heading', { name: 'Review your changes', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Publish change', exact: true }).waitFor();
      assert.equal(posts.length, 1, 'Review is a non-publishing alternative');

      await page.goto(`${origin}/content/?collection=artists&id=${original.id}`);
      await page.route('**/_emdash/api/blackbox/publication-review', (route) =>
        route.fulfill({ status: 409, json: { error: 'Saved draft changed. Review again.' } }),
      );
      await page.getByRole('button', { name: 'Publish changes', exact: true }).click();
      await page.getByRole('button', { name: 'Review again', exact: true }).waitFor();
      assert.equal(posts.length, 1, 'A changed saved revision cannot publish');
      await page.unroute('**/_emdash/api/blackbox/publication-review');
      await page.getByRole('button', { name: 'Review again', exact: true }).click();
      await page.getByRole('heading', { name: '1 change to review', exact: true }).waitFor();
      assert.equal(posts.length, 1, 'Refreshing after conflict consumes the initial publish intent');
    } finally {
      await context.close();
      records.artists[0] = original;
      publications.splice(0, publications.length, ...originalPublications);
      state.publication = previousStatus;
      state.publicTitle = previousTitle;
    }
  }

  async function assertCreationPublication(browser) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const original = structuredClone(records.distro);
    const commands = [];
    let published = false;
    await page.route('**/api/internal/items/setup', (route) => {
      commands.push({ action: 'setup', ...route.request().postDataJSON() });
      return route.fulfill({ json: { status: 'completed', variantId: 'new-distro-variant' } });
    });
    await page.route('**/api/internal/variants/new-distro-variant/publication', (route) => {
      if (route.request().method() === 'POST') {
        commands.push({ action: 'publish', ...route.request().postDataJSON() });
        published = true;
        return route.fulfill({ json: { status: 'completed', publicationStatus: 'live' } });
      }
      const item = records.distro.find((item) => item.data.title === 'New draft for sale');
      return route.fulfill({
        json: {
          expectedRevision: 1,
          cmsRevision: item._rev,
          requiresLiveConfirmation: true,
          title: item.data.title,
          collection: 'distro',
          cmsSourceId: item.id,
          availability: published ? 'published' : 'withheld',
          pending: null,
          // The Worker contract always sends the operation state; startedAt is epoch milliseconds.
          publicationStatus: published ? 'live' : null,
          startedAt: published ? Date.now() : null,
        },
      });
    });
    try {
      await page.goto(`${origin}/items/new/?kind=distro`);
      await page.getByLabel('Title', { exact: true }).fill('New draft for sale');
      await page.getByLabel('Artist or label', { exact: true }).fill('Mass Culture');
      await page.getByRole('textbox', { name: 'Short description', exact: true }).fill('A new distro record.');
      await page.getByRole('button', { name: 'Choose artwork', exact: true }).click();
      await page.getByRole('button', { name: media[0].filename, exact: true }).click();
      await page.getByLabel(/^Describe the artwork/).fill('Black and white cover');
      // Used proves the explicit choice is kept rather than replaced by a New default.
      await page
        .getByRole('radiogroup', { name: 'Physical condition', exact: true })
        .getByText('Used', { exact: true })
        .click();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      // Setup shows a euro amount labelled Price beside the Price choice; the id names the amount itself.
      await page.locator('#setup-amount').fill('15');
      await page.getByLabel(/^How many copies do you have/).fill('3');
      await page.reload();
      await page.getByRole('status').filter({ hasText: 'Changes saved privately' }).waitFor();
      assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), 'New draft for sale');
      assert.equal(
        await page
          .getByRole('radiogroup', { name: 'Physical condition', exact: true })
          .getByText('Used', { exact: true })
          .getAttribute('aria-checked'),
        'true',
      );
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      assert.equal(await page.locator('#setup-amount').inputValue(), '15');
      assert.equal(await page.getByLabel(/^How many copies do you have/).inputValue(), '3');
      assert.equal(commands.length, 0, 'Unfinished creation remains a draft, including unapplied commerce inputs');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByLabel('I confirm this price and starting stock', { exact: true }).check();
      await page.screenshot({ path: resolve(artifacts, 'create-and-publish-mobile.png') });
      await page.getByRole('button', { name: 'Create and publish', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Shop status: In the shop' }).waitFor();
      assert.deepEqual(
        commands.map((command) => command.action),
        ['setup', 'publish'],
      );
      assert.equal(commands[1].confirmLivePublication, true);
      const created = records.distro.find((item) => item.data.title === 'New draft for sale');
      assert.equal(commands[1].cmsRevision, created._rev);
      assert.equal(created.data.product_condition, 'used', 'The created source carries the chosen condition');
    } finally {
      await context.close();
      records.distro = original;
    }
  }

  async function assertArtistPicker(browser) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const original = structuredClone(records.releases[0]);
    const selected = { ...structuredClone(records.artists[0]), id: 'artists-outside-page' };
    selected.data.title = 'Mass Culture';
    records.releases[0].data.artist = selected.id;
    const delayed = Promise.withResolvers();
    let reads = 0;
    await page.route(`**/_emdash/api/content/artists/${selected.id}`, async (route) => {
      if (++reads === 2) await delayed.promise;
      await route.fulfill({ json: { success: true, data: { item: selected } } });
    });
    try {
      await page.goto(`${origin}/content/?collection=releases&id=${original.id}`);
      const artist = page.getByRole('combobox', { name: 'Artist', exact: true });
      await artist.filter({ hasText: 'Mass Culture' }).waitFor();
      assert.equal(
        await artist.getAttribute('aria-expanded'),
        'false',
        'Saved name resolves without opening the picker',
      );
      await page.screenshot({ path: resolve(artifacts, 'artist-picker-selected.png') });
      await page.reload();
      await artist.click();
      await page.getByRole('option', { name: records.artists[0].data.title, exact: true }).waitFor();
      const search = page.getByRole('combobox', { name: 'Search artist', exact: true });
      const box = await search.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 390, 'Search fits the mobile dropdown');
      assert.equal(await search.evaluate((element) => getComputedStyle(element).outlineStyle), 'none');
      assert.notEqual(
        await search.evaluate((element) => getComputedStyle(element.parentElement).boxShadow),
        'none',
        'Keyboard focus remains visible on the search row',
      );
      await page.screenshot({ path: resolve(artifacts, 'artist-picker-mobile.png') });
      await page.getByRole('option', { name: records.artists[0].data.title, exact: true }).click();
      delayed.resolve();
      await page
        .getByText(/Saved \d{2}:\d{2}$/) // The record page header shows when the last save finished.
        .first()
        .waitFor();
      assert.equal(
        await artist.textContent(),
        records.artists[0].data.title,
        'Late lookup cannot replace a new selection',
      );
      assert.equal(records.releases[0].data.artist, records.artists[0].id);
    } finally {
      delayed.resolve();
      await context.close();
      records.releases[0] = original;
    }
  }

  async function assertUnifiedCatalog(browser) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const original = structuredClone(records.releases[0]);
    const originalDistro = structuredClone(records.distro[0]);
    await page.route('**/api/internal/variants/*/selling', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.detail.requiresLiveConfirmation = true;
      await route.fulfill({ response, json: body });
    });
    let uploads = 0;
    let releaseUpload;
    const uploadGate = new Promise((resolve) => {
      releaseUpload = resolve;
    });
    await page.route('**/_emdash/api/media', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const index = ++uploads;
      if (index === 1) await uploadGate;
      if (index === 2) return route.fulfill({ status: 503, json: { success: false, error: 'Upload failed' } });
      const item = { id: `bulk-${index}`, filename: `bulk-${index}.png`, storageKey: `bulk-${index}.png`, alt: null };
      media.push(item);
      return route.fulfill({ json: { success: true, data: { item } } });
    });
    try {
      await page.goto(`${origin}/content/?collection=releases&id=${original.id}`);
      await page.getByLabel('Release title', { exact: true }).waitFor();
      // Stock is edited on the Stock page; the record page links there for this variant.
      const stockHref = await page.getByRole('link', { name: 'Open stock', exact: true }).getAttribute('href');
      assert.match(stockHref, /^\/stock\/\?variantId=./);
      const publicationRoute = '**/api/internal/variants/*/publication';
      const reviewRoute = '**/_emdash/api/blackbox/publication-review';
      let shopWrites = 0;
      await page.route(publicationRoute, async (route) => {
        if (route.request().method() === 'POST') shopWrites++;
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), requiresLiveConfirmation: true, operationStatus: 'needs_review' },
        });
      });
      await page.route(reviewRoute, async (route) => {
        const response = await route.fetch();
        const review = await response.json();
        review.entries[0].before = { ...review.entries[0].after };
        delete review.entries[0].before.catalog_number;
        await route.fulfill({ response, json: review });
      });
      const previousPublications = structuredClone(publications);
      const previousStatus = state.publication;
      const previousTitle = state.publicTitle;
      try {
        await page.reload();
        await page.getByRole('button', { name: 'Check and publish', exact: true }).click();
        await page.getByRole('heading', { name: 'Catalog Number', exact: true }).waitFor();
        assert.equal(await page.getByText('Shop checkout', { exact: true }).count(), 0);
        assert.equal(await page.getByRole('checkbox', { name: /live shop/ }).count(), 0);
        state.publication = 'live';
        const published = page.waitForRequest(
          (request) => request.method() === 'POST' && request.url().endsWith('/blackbox/content-publications'),
        );
        // The fixture moves its baseline once a publication is accepted; the request carries the reviewed one.
        const reviewedBaseline = baselineOf();
        await page.getByRole('button', { name: 'Publish change', exact: true }).click();
        const input = (await published).postDataJSON();
        assert.equal(input.baseline, reviewedBaseline);
        assert.deepEqual(input.records, [
          { collection: 'releases', recordId: original.id, expectedRevision: records.releases[0]._rev },
        ]);
        await page.getByRole('heading', { name: 'Your changes are on the website', exact: true }).waitFor();
        assert.equal(shopWrites, 0, 'A BBR-only update never resends or clears the retained shop operation');
        await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
      } finally {
        await page.unroute(publicationRoute);
        await page.unroute(reviewRoute);
        publications.splice(0, publications.length, ...previousPublications);
        state.publication = previousStatus;
        state.publicTitle = previousTitle;
      }
      // Price, text and photos go live together: the Edit price sheet ends with the one Check and publish.
      await page.getByRole('button', { name: 'Edit price', exact: true }).click();
      const priceSheet = page.getByRole('dialog', { name: 'Edit price', exact: true });
      await priceSheet.getByRole('button', { name: 'Check and publish', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Selling', exact: true }).count(), 0);
      for (const removed of ['Publish item to shop', 'Change price', 'Refresh'])
        assert.equal(await page.getByRole('button', { name: removed, exact: true }).count(), 0, `${removed} is gone`);
      assert.equal(
        await page.getByRole('checkbox', { name: 'Confirm this price for the live shop', exact: true }).count(),
        0,
        'Live confirmation moves to the single publish review',
      );
      await page.keyboard.press('Escape');
      await priceSheet.waitFor({ state: 'hidden' });
      const files = [1, 2, 3].map((index) => ({ name: `photo-${index}.png`, mimeType: 'image/png', buffer: pixels }));
      await page.getByLabel('Upload photos', { exact: true }).setInputFiles(files);
      await page.getByText(/Uploading 1 of 3/).waitFor();
      await page.getByLabel('Release title', { exact: true }).fill('Title edited during upload');
      await backToList(page, 'Releases');
      assert.equal(new URL(page.url()).searchParams.get('id'), original.id, 'Uploading keeps the item open');
      releaseUpload();
      await page.getByRole('button', { name: 'Retry failed images', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Retry failed images', exact: true }).click();
      await page.getByText('1 photo added in order.', { exact: true }).waitFor();
      await page
        .getByText(/Saved \d{2}:\d{2}$/) // The record page header shows when the last save finished.
        .first()
        .waitFor();
      assert.deepEqual(records.releases[0].data.cover_image, original.data.cover_image);
      assert.equal(records.releases[0].data.title, 'Title edited during upload');
      assert.deepEqual(
        records.releases[0].data.gallery.map((item) => item.image.id),
        ['bulk-1', 'bulk-3', 'bulk-4'],
      );
      assert.equal(uploads, 4, 'Only the failed file is retried');
      // The edited title survives the upload round; stock counts run on the Stock page (see stockHref below).
      assert.equal(await page.getByLabel('Release title', { exact: true }).inputValue(), 'Title edited during upload');
      assert.equal(new URL(page.url()).searchParams.get('id'), original.id);
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const title = await page.locator('.rec-title').boundingBox();
        assert.ok(title.x >= 0 && title.x + title.width <= width, 'The record title row fits every viewport');
        await page.screenshot({ path: resolve(artifacts, `unified-catalog-${width}.png`) });
      }
      await page.getByRole('button', { name: 'Edit price', exact: true }).click();
      await priceSheet.getByRole('textbox', { name: 'Price (EUR)', exact: true }).fill('29');
      await priceSheet.getByText('Unpublished change', { exact: true }).waitFor();
      assert.equal(priceDrafts.get(`releases:${original.id}`)?.price.amountMinor, 2900);
      let dialogs = 0;
      page.on('dialog', (dialog) => {
        dialogs++;
        void dialog.dismiss();
      });
      await page.keyboard.press('Escape');
      await priceSheet.waitFor({ state: 'hidden' });
      await backToList(page, 'Releases');
      await page.waitForURL((url) => !url.searchParams.has('id'));
      assert.equal(dialogs, 0, 'A saved price draft never blocks leaving');
      await page.goto(`${origin}/content/?collection=releases&id=${original.id}&tab=selling`);
      await priceSheet.getByText('Unpublished change', { exact: true }).waitFor();
      assert.equal(await priceSheet.getByRole('textbox', { name: 'Price (EUR)', exact: true }).inputValue(), '29');
      await page.keyboard.press('Escape');
      await priceSheet.waitFor({ state: 'hidden' });
      // The Price card shows the draft beside the live price until it is published.
      await page.locator('.rec-price-draft').filter({ hasText: '€29.00' }).waitFor();
      await page.getByRole('button', { name: 'Check and publish', exact: true }).click();
      const goesLive = page.getByRole('region', { name: 'What goes live', exact: true });
      await goesLive.getByText('€29.00', { exact: true }).waitFor();
      await goesLive.getByText('Shop checkout', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
      if (!(await priceSheet.isVisible())) await page.getByRole('button', { name: 'Edit price', exact: true }).click();
      await priceSheet.getByRole('button', { name: 'Undo price change', exact: true }).click();
      await priceSheet.getByText('Unpublished change', { exact: true }).waitFor({ state: 'detached' });
      assert.equal(priceDrafts.size, 0, 'Undo removes the EmDash draft');
      await page.keyboard.press('Escape');
      await priceSheet.waitFor({ state: 'hidden' });
      await backToList(page, 'Releases');
      await page.waitForURL((url) => !url.searchParams.has('id'));
      await page.goto(`${origin}/content/?collection=distro&id=${originalDistro.id}`);
      await page.getByLabel('Upload photos', { exact: true }).setInputFiles(files.slice(0, 2));
      await page.getByText('2 photos added in order.', { exact: true }).waitFor();
      await page
        .getByText(/Saved \d{2}:\d{2}$/) // The record page header shows when the last save finished.
        .first()
        .waitFor();
      assert.deepEqual(records.distro[0].data.image, originalDistro.data.image);
      assert.deepEqual(
        records.distro[0].data.gallery.slice(-2).map((item) => item.image.id),
        ['bulk-5', 'bulk-6'],
      );
      await page.evaluate(() =>
        sessionStorage.setItem(
          'blackbox-pending-change',
          JSON.stringify({
            variantId: 'other-item',
            delta: 2,
            reason: 'delivery',
            notes: null,
            idempotencyKey: '00000000-0000-4000-8000-000000000099',
          }),
        ),
      );
      await page.goto(`${origin}${stockHref}`);
      await page.getByRole('alert').filter({ hasText: "Another item's stock update is unconfirmed" }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Update stock now', exact: true }).isEnabled(), false);
      assert.equal(
        await page.evaluate(() => JSON.parse(sessionStorage.getItem('blackbox-pending-change')).variantId),
        'other-item',
      );
    } catch (error) {
      await page.screenshot({ path: resolve(artifacts, 'unified-catalog-failure.png') });
      throw error;
    } finally {
      releaseUpload();
      records.releases[0] = original;
      records.distro[0] = originalDistro;
      await context.close();
    }
  }

  async function assertOverviewPanels(browser) {
    const delayedContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const delayedPage = await delayedContext.newPage();
    // To do is one Worker read that already includes orders, so a slow orders source cannot delay one row
    // and not another; the Worker marks it unavailable instead (checked below). The figures panel is the
    // separate slow read here: To do must not wait for it.
    let figuresHeld = 0;
    await delayedPage.route('**/api/internal/stats?*', async (route) => {
      figuresHeld++;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue().catch(() => {});
    });
    try {
      await delayedPage.goto(`${origin}/`);
      // The To do row for unpublished changes names Ouranopithecus and never waits for the slow figures.
      await delayedPage.getByRole('link', { name: /unpublished changes.*Ouranopithecus/ }).waitFor({ timeout: 1500 });
      assert.ok(figuresHeld > 0, 'The figures read is still held');
      assert.equal(await delayedPage.getByLabel('Reading to do', { exact: true }).count(), 0, 'To do left Reading…');
    } finally {
      await delayedContext.close();
    }

    state.overviewOrdersDelay = 0;
    state.overviewOrdersFailure = true;
    const failedContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const failedPage = await failedContext.newPage();
    try {
      await failedPage.goto(`${origin}/`);
      await failedPage.getByRole('link', { name: /unpublished changes.*Ouranopithecus/ }).waitFor();
      await failedPage.getByRole('alert').filter({ hasText: 'Orders could not be read just now.' }).waitFor();
      assert.equal(await failedPage.getByRole('link', { name: /unpublished changes.*Ouranopithecus/ }).count(), 1);
    } finally {
      state.overviewOrdersFailure = false;
      await failedContext.close();
    }
  }

  async function assertNavigationStartup(browser) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const probe = await context.newPage();
    try {
      // Hold the selected list and inspect SSR plus the hydrated loading state.
      for (const collection of ['releases', 'distro']) {
        const response = await probe.request.get(`${origin}/content/?collection=${collection}`);
        assert.match(await response.text(), /Loading workspace/);
        const gate = Promise.withResolvers();
        await probe.route('**/_emdash/api/blackbox/workspace?*', async (route) => {
          await gate.promise;
          await route.continue();
        });
        await probe.goto(`${origin}/content/?collection=${collection}`);
        await probe
          .getByRole('status')
          .filter({ hasText: /^Loading (releases|items)…$/ })
          .waitFor();
        assert.equal(await probe.getByRole('heading', { name: 'Artists', exact: true }).count(), 0);
        assert.equal(await probe.getByText('No matching content. Try another search.', { exact: true }).count(), 0);
        assert.equal(await probe.locator('.cms-records [data-slot="badge"]').count(), 0);
        gate.resolve();
        await probe.locator('.lst-row-link').first().waitFor();
        await probe.unroute('**/_emdash/api/blackbox/workspace?*');
      }
      await probe.locator('.lst-row-link').first().click();
      await probe.locator('#content-editor-form input').first().waitFor();
      assert.equal(
        await probe.locator('.rec-title h1').evaluate((element) => element === document.activeElement),
        true,
      );
      await probe
        .getByRole('button', { name: /(?:Change|Choose) item image/i })
        .first()
        .click();
      await probe.locator('.cms-media').waitFor();
      await probe.locator('style[data-href="staff-content-media"]').waitFor({ state: 'attached' });
    } finally {
      await context.close();
    }
    const failureContext = await browser.newContext();
    const failurePage = await failureContext.newPage();
    try {
      await failurePage.route('**/ContentFields*.js', (route) => route.abort());
      await failurePage.goto(`${origin}/content/?collection=artists&id=artists-1`);
      await failurePage.getByRole('alert').filter({ hasText: 'Editor could not load.' }).waitFor();
      await failurePage.route('**/_emdash/api/blackbox/workspace?*', (route) =>
        route.fulfill({
          status: 503,
          json: { success: false, error: { message: 'Unavailable' } },
        }),
      );
      await failurePage.goto(`${origin}/content/?collection=releases`);
      await failurePage.getByRole('alert').filter({ hasText: 'The releases could not be read.' }).waitFor();
      assert.equal(await failurePage.getByText('No matching content. Try another search.', { exact: true }).count(), 0);
      await failurePage.unroute('**/_emdash/api/blackbox/workspace?*');
      await failurePage.route('**/_emdash/api/blackbox/workspace?*', (route) =>
        route.fulfill({
          json: { success: true, data: { items: [], total: 0 } },
        }),
      );
      await failurePage.reload();
      await failurePage.getByText('No releases yet.', { exact: true }).waitFor();
    } finally {
      await failureContext.close();
    }
  }

  async function assertOverviewRefresh(browser) {
    const context = await browser.newContext();
    const probe = await context.newPage();
    let fail = false;
    let gate = Promise.withResolvers();
    const views = [];
    const waiters = [];
    const reads = (view) => views.filter((read) => read === view).length;
    // Resolves once `count` reads of one view have started.
    const readsStarted = (view, count) => {
      const waiter = Promise.withResolvers();
      waiters.push({ view, count, resolve: waiter.resolve });
      return waiter.promise;
    };
    // Overview reads To do in one Worker read; a separate Review changes count read would also be caught.
    const overviewApi = /\/_emdash\/api\/blackbox\/workspace\?view=(?:todo|review-count)$/;
    await probe.route(overviewApi, async (route) => {
      views.push(new URL(route.request().url()).searchParams.get('view'));
      for (const waiter of waiters) if (reads(waiter.view) === waiter.count) waiter.resolve();
      await gate.promise;
      if (fail)
        await route.fulfill({ status: 503, json: { success: false, error: { message: 'Refresh unavailable' } } });
      else await route.continue();
    });
    const refresh = () =>
      probe.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('online'));
      });
    try {
      const started = readsStarted('todo', 1);
      await probe.goto(`${origin}/`);
      await started;
      await refresh();
      // Flush queued browser work while To do is pending.
      await probe.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(reads('todo'), 1, 'Refresh triggers share the pending To do read');
      // On Overview the header Review changes count comes from the same To do read.
      assert.equal(reads('review-count'), 0, 'Overview needs no separate Review changes read');
      gate.resolve();
      const changes = probe.getByRole('link', { name: /unpublished changes.*Ouranopithecus/ });
      await changes.waitFor();
      // To do reads again on return at most once a minute (staff-todo-query todoReturnEvery).
      await probe.clock.install();
      await probe.clock.fastForward(61_000);
      gate = Promise.withResolvers();
      const rechecked = readsStarted('todo', 2);
      await refresh();
      await rechecked;
      // While the recheck is pending, Overview keeps the last answer instead of returning to Reading….
      assert.equal(await changes.count(), 1);
      assert.equal(await probe.getByLabel('Reading to do', { exact: true }).count(), 0);
      fail = true;
      gate.resolve();
      const failed = probe.getByRole('alert').filter({ hasText: 'could not be read just now.' });
      await failed.waitFor();
      assert.equal(await changes.count(), 1, 'A failed recheck keeps the last answer');
      fail = false;
      await failed.getByRole('button', { name: 'Retry', exact: true }).click();
      await failed.waitFor({ state: 'detached' });
      await changes.waitFor();
    } finally {
      gate.resolve();
      await context.close();
    }
  }

  async function assertStockStartup(browser) {
    const context = await browser.newContext();
    const probe = await context.newPage();
    const now = Date.now();
    await probe.clock.install({ time: now });
    await probe.clock.pauseAt(now + 1000);
    const reads = [];
    probe.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/internal/inventory') reads.push(url);
    });
    try {
      await probe.goto(`${origin}/stock/?q=shelf&cursor=25`);
      await probe.locator('.inventory-row').first().waitFor();
      assert.equal(reads.length, 1);
      assert.equal(reads[0].searchParams.get('q'), 'shelf');
      assert.equal(reads[0].searchParams.get('cursor'), '25');
      await Promise.all([
        probe.waitForResponse(
          (response) => response.url().includes('/api/internal/inventory?') && response.url().includes('area=distro'),
        ),
        probe.getByLabel('Inventory area', { exact: true }).selectOption('distro'),
      ]);
      await Promise.all([
        probe.waitForResponse(
          (response) => response.url().includes('/api/internal/inventory?') && response.url().includes('cursor='),
        ),
        probe
          .getByRole('navigation', { name: 'Inventory pages', exact: true })
          .getByRole('button', { name: 'Next', exact: true })
          .click(),
      ]);
      const beforeTyping = reads.length;
      await probe.getByLabel('Search items', { exact: true }).fill('shelf-0');
      await probe.clock.runFor(150);
      await probe.getByLabel('Search items', { exact: true }).fill('shelf-01');
      await probe.clock.runFor(150);
      assert.equal(reads.length, beforeTyping);
      await Promise.all([
        probe.waitForResponse(
          (response) => response.url().includes('/api/internal/inventory?') && response.url().includes('q=shelf-01'),
        ),
        probe.clock.runFor(151),
      ]);
      assert.equal(reads.length, beforeTyping + 1);
      await probe
        .getByRole('status')
        .filter({ hasText: /items on this page/ })
        .waitFor();
      await probe.evaluate(() =>
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }),
      );
      const settledReads = reads.length;
      await probe.getByLabel('Inventory area', { exact: true }).selectOption('merch');
      await probe.clock.fastForward(61_000);
      assert.equal(reads.length, settledReads, 'Hidden inventory navigation and polling pause reads');
      await Promise.all([
        probe.waitForResponse(
          (response) => response.url().includes('/api/internal/inventory?') && response.url().includes('area=merch'),
        ),
        (async () => {
          await probe.evaluate(() => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
            document.dispatchEvent(new Event('visibilitychange'));
          });
          assert.equal(reads.length, settledReads, 'Tab return does not refresh inventory');
          await probe.clock.fastForward(61_000);
        })(),
      ]);
      await probe
        .getByRole('status')
        .filter({ hasText: /items on this page/ })
        .waitFor();
      await context.setOffline(true);
      const beforeOffline = reads.length;
      await probe.getByLabel('Inventory area', { exact: true }).selectOption('distro');
      await probe.clock.fastForward(61_000);
      assert.equal(reads.length, beforeOffline, 'Offline inventory navigation and polling pause reads');
      await Promise.all([
        probe.waitForResponse(
          (response) => response.url().includes('/api/internal/inventory?') && response.url().includes('area=distro'),
        ),
        context.setOffline(false),
      ]);
      await probe
        .getByRole('status')
        .filter({ hasText: /items on this page/ })
        .waitFor();
      const oldRead = Promise.withResolvers();
      const oldStarted = Promise.withResolvers();
      await probe.route('**/api/internal/inventory?*', async (route) => {
        if (new URL(route.request().url()).searchParams.get('q') === 'shelf-02') {
          oldStarted.resolve();
          await oldRead.promise;
        }
        await route.continue();
      });
      try {
        await probe.getByLabel('Search items', { exact: true }).fill('shelf-02');
        await probe.clock.runFor(301);
        await oldStarted.promise;
        await probe.getByLabel('Search items', { exact: true }).fill('shelf-03');
        await probe.clock.runFor(301);
        await probe.locator('.inventory-row').filter({ hasText: 'shelf-03' }).first().waitFor();
        const obsoleteResponse = probe.waitForResponse((response) => response.url().includes('q=shelf-02'));
        oldRead.resolve();
        await obsoleteResponse;
        await probe.clock.runFor(50);
        assert.ok(
          (await probe.locator('.inventory-row').allTextContents()).every((row) => row.includes('shelf-03')),
          'Obsolete inventory responses never replace the current typed query',
        );
      } finally {
        oldRead.resolve();
      }
    } finally {
      await context.close();
    }
  }

  const browser = withOpenEditorCards(await browserType.launch({ headless: true }));
  const initialStockReads = Promise.withResolvers();
  state.initialStockReads = initialStockReads.promise;
  let page;
  try {
    await mkdir(artifacts, { recursive: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(30_000);
    if (process.env.BLACKBOX_VALIDATION_TRACE === '1')
      await page.context().tracing.start({ screenshots: true, snapshots: true, sources: true });
    initialStockReads.resolve();
    await assertDirectPublishing(browser);
    await assertCreationPublication(browser);
    await assertArtistPicker(browser);
    await assertUnifiedCatalog(browser);
    {
      const probe = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const originalGroup = records.distro[0].data.group;
      try {
        records.distro[0].data.group = 'Tapes';
        state.previewSessionDenied = true;
        await probe.goto(`${origin}/content/?collection=distro&id=distro-1`);
        // The record page opens Preview as a side sheet from the Website card.
        await probe.locator('.rec-website').getByRole('button', { name: 'Preview', exact: true }).click();
        const signIn = probe.getByRole('link', { name: 'Sign in to preview (new tab)', exact: true });
        await signIn.waitFor({ timeout: 10_000 });
        assert.equal(await signIn.getAttribute('target'), '_blank');
        assert.equal(await probe.locator('.cms-preview iframe').count(), 0, 'No blocked login frame is mounted');
        assert.equal(state.diagnostics.at(-1)?.stage, 'access');
        state.previewSessionDenied = false;
        await probe.getByRole('button', { name: 'Retry preview', exact: true }).click();
        await probe.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
        state.previewSessionDenied = true;
        await probe.getByRole('combobox', { name: 'View', exact: true }).selectOption('listing');
        await signIn.waitFor({ timeout: 10_000 });
        assert.equal(await probe.locator('iframe[data-preview-readiness="ready"]').count(), 1);
        state.previewSessionDenied = false;
        await probe.getByRole('button', { name: 'Retry preview', exact: true }).click();
        await probe.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
        console.log('Preview Access redirect regression passed: sign-in recovery and previous frame retention.');
      } catch (error) {
        console.error('Preview Access regression state:', {
          text: await probe
            .locator('.cms-preview')
            .innerText({ timeout: 1000 })
            .catch(() => 'no preview open'),
          visibility: await probe.evaluate(() => document.visibilityState),
          requests: state.previewRequests.length,
          diagnostics: state.diagnostics,
          frames: await probe.locator('.cms-preview iframe').count(),
        });
        throw error;
      } finally {
        state.previewSessionDenied = false;
        records.distro[0].data.group = originalGroup;
        await probe.close();
      }
    }
    {
      const original = [...records.distro];
      records.distro.push(
        ...Array.from({ length: 250 }, (_, index) => ({
          ...original[0],
          id: `browse-${index}`,
          slug: `browse-${index}`,
          data: {
            ...original[0].data,
            title: `Browse ${String(index).padStart(3, '0')}`,
            group: index % 2 ? 'Tapes' : 'Clothes',
          },
        })),
      );
      const failures = [];
      const searchPages = [];
      const searchRoute = '**/_emdash/api/blackbox/workspace?*';
      await page.route(searchRoute, async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('q') !== 'band-search') return route.continue();
        searchPages.push(url.searchParams.get('cursor'));
        // The Worker matches band names in SQL and returns full pages; the fixture matches titles only.
        url.searchParams.set('q', 'Barren Point');
        return route.fulfill({ response: await route.fetch({ url: url.toString() }) });
      });
      await page.goto(`${origin}/content/?collection=distro&q=band-search`);
      await page.getByRole('link', { name: /Barren Point LP/ }).waitFor(); // List rows open records as links.
      assert.ok(
        searchPages.length && searchPages.every((cursor) => cursor === null),
        'Band search shows the first Worker page without chasing later pages',
      );
      await page.unroute(searchRoute);
      await page.goto(`${origin}/content/?collection=distro`);
      await page.getByRole('link', { name: /Browse 000/ }).waitFor();
      const rows = page.locator('[data-staff-scroll]');
      assert.ok(await rows.evaluate((node) => node.scrollHeight > node.clientHeight), 'Distro rows must scroll');
      const rowsBox = await rows.boundingBox();
      await page.mouse.move(rowsBox.x + rowsBox.width / 2, rowsBox.y + rowsBox.height / 2);
      await page.mouse.wheel(0, 350);
      await page.waitForTimeout(350);
      assert.ok(await rows.evaluate((node) => node.scrollTop > 0), 'Distro rows must scroll with the mouse wheel');
      await page
        .getByRole('navigation', { name: 'Pages', exact: true })
        .getByRole('button', { name: 'Next page', exact: true })
        .click();
      await page.getByRole('link', { name: /Browse 024/ }).click();
      await page.locator('#content-title').waitFor();
      await page.reload();
      await page.locator('#content-title').waitFor();
      // The Price card offers selling setup beside the sections.
      await page.getByRole('link', { name: 'Set up selling', exact: true }).waitFor();
      await page.reload();
      await page.getByRole('link', { name: 'Set up selling', exact: true }).waitFor();
      await backToList(page, 'Distro & merch');
      await page.getByRole('link', { name: /Browse 024/ }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('cursor'), '25');
      const check = (condition, message) => {
        if (!condition) failures.push(message);
      };
      await page.goto(`${origin}/content/?collection=distro&q=Browse&area=merch`);
      await page.getByRole('link', { name: /Browse 000/ }).waitFor();
      const next = page.getByRole('button', { name: 'Next page', exact: true });
      const box = await next.first().boundingBox();
      check(box.height >= 44 - 0.001, 'Next keeps a 44px target');
      await next.last().click();
      await page.getByRole('link', { name: /Browse 050/ }).waitFor();
      const heading = page.locator('#lst-heading');
      const arrival = await heading.boundingBox();
      check(arrival.y >= 0 && arrival.y < 400, 'Next must bring the results heading into view');
      // Paging focuses the heading in the frame after the rows render, so wait for it instead of reading once.
      check(
        await page
          .waitForFunction(() => document.activeElement === document.querySelector('.cms-records h1'), null, {
            timeout: 2000,
          })
          .then(
            () => true,
            () => false,
          ),
        'Next must focus the results heading',
      );
      await page.getByRole('link', { name: /Browse 050/ }).click();
      await page.locator('#content-title').waitFor();
      await page.goBack();
      await page.getByRole('link', { name: /Browse 050/ }).waitFor();
      await page.goBack();
      check(
        new URL(page.url()).searchParams.get('cursor') === null &&
          new URL(page.url()).searchParams.get('q') === 'Browse',
        `Browser Back must restore the first filtered page: ${page.url()}`,
      );
      assert.deepEqual(failures, [], 'Catalog navigation regressions');
      // Slice 3 has one pager below the 25 rows instead of a top and a bottom pager, so the earlier
      // "pager in the first viewport" checks no longer apply; the 44px target and fit checks stay.
      const pager = page.getByRole('navigation', { name: 'Pages', exact: true });
      const row = (number) => page.getByRole('link', { name: new RegExp(`Browse ${String(number).padStart(3, '0')}`) });
      await row(0).waitFor();
      for (const number of [50, 100]) {
        await pager.getByRole('button', { name: 'Next page', exact: true }).click();
        await row(number).waitFor();
      }
      await page.goBack();
      await row(50).waitFor();
      await page.goBack();
      await row(0).waitFor();
      await page.goForward();
      await row(50).waitFor();
      await page.reload();
      await row(50).waitFor();
      assert.equal(await pager.getByRole('button', { name: 'Previous page', exact: true }).isEnabled(), true);
      await row(50).click();
      await page.locator('#content-title').waitFor();
      await page.reload();
      await backToList(page, 'Distro & merch');
      await row(50).waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-staff-row') === 'browse-50');
      assert.equal(
        await row(50).evaluate((node) => node === document.activeElement),
        true,
        'Reloaded detail restores stable row focus',
      );
      await page.goBack();
      await row(0).waitFor();
      await page.goto(`${origin}/content/?collection=distro&q=Browse&area=merch&cursor=25`);
      await row(50).waitFor();
      assert.equal(await pager.getByRole('button', { name: 'Previous page', exact: true }).isEnabled(), false);
      assert.equal((await pager.innerText()).includes('Page 2'), false);
      await pager.getByRole('button', { name: 'First page', exact: true }).click();
      await row(0).waitFor();

      // A failed read must not commit a cursor or trail; retry commits once.
      const workspaceRoute = '**/_emdash/api/blackbox/workspace?*';
      let rejectCursor = '25';
      await page.route(workspaceRoute, (route) =>
        new URL(route.request().url()).searchParams.get('cursor') === rejectCursor
          ? route.fulfill({ status: 503, json: { success: false } })
          : route.continue(),
      );
      const firstUrl = page.url();
      await pager.getByRole('button', { name: 'Next page', exact: true }).click();
      await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
      assert.equal(page.url(), firstUrl);
      // A failed read shows its alert and Retry in place of rows; it never shows the requested page.
      assert.equal(await row(50).count(), 0);
      rejectCursor = 'never';
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await row(50).waitFor();
      const secondUrl = page.url();
      rejectCursor = null;
      await pager.getByRole('button', { name: 'Previous page', exact: true }).click();
      await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
      assert.equal(page.url(), secondUrl);
      assert.equal(await row(0).count(), 0);
      rejectCursor = 'never';
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await row(0).waitFor();
      await page.goBack();
      await row(50).waitFor();
      await page.goBack();
      await row(0).waitFor();
      await page.unroute(workspaceRoute);

      for (const staleStatus of [200, 503]) {
        await page.goto(`${origin}/content/?collection=distro&q=Browse&area=merch`);
        await row(0).waitFor();
        const gate = Promise.withResolvers();
        const started = Promise.withResolvers();
        let pageRequests = 0;
        await page.route(workspaceRoute, async (route) => {
          if (new URL(route.request().url()).searchParams.get('cursor') !== '25') return route.continue();
          pageRequests++;
          const response = staleStatus === 200 ? await route.fetch() : null;
          started.resolve();
          await gate.promise;
          if (response) await route.fulfill({ response });
          else await route.fulfill({ status: 503, json: { success: false } });
        });
        await pager.getByRole('button', { name: 'Next page', exact: true }).evaluate((button) => {
          button.click();
          button.click();
        });
        await started.promise;
        await page.evaluate(() => {
          window.dispatchEvent(new Event('focus'));
          window.dispatchEvent(new Event('online'));
        });
        assert.equal(pageRequests, 1, 'Double activation and background refresh share one page intent');
        await page.getByRole('textbox', { name: 'Search distro & merch', exact: true }).fill('Browse 1');
        await row(100).waitFor();
        gate.resolve();
        await page.unrouteAll({ behavior: 'wait' });
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        assert.equal(await row(100).count(), 1);
        assert.equal(new URL(page.url()).searchParams.get('q'), 'Browse 1');
        assert.equal(
          await page.getByRole('button', { name: 'Retry', exact: true }).count(),
          0,
          'Stale errors cannot replace current results',
        );
      }
      await page.goto(`${origin}/content/?collection=distro&q=Browse&area=merch`);
      await row(0).waitFor();

      await page.route(workspaceRoute, (route) => route.fulfill({ status: 403, json: { success: false } }));
      await pager.getByRole('button', { name: 'Next page', exact: true }).click();
      await page.getByText('Access required. Sign in with an allowed staff account and reload.').waitFor();
      assert.equal(await row(0).count(), 0, 'Access denial removes previously visible protected rows');
      await page.unroute(workspaceRoute);
      await page.reload();
      await row(0).waitFor();

      await page.route(workspaceRoute, async (route) => {
        if (new URL(route.request().url()).searchParams.get('cursor') !== '25') return route.continue();
        const response = await route.fetch();
        const body = await response.json();
        body.data.nextCursor = '25';
        await route.fulfill({ response, json: body });
      });
      await pager.getByRole('button', { name: 'Next page', exact: true }).click();
      await pager
        .getByText('This page did not advance. Return to the first page to continue.', { exact: false })
        .waitFor();
      assert.equal(await pager.getByRole('button', { name: 'Next page', exact: true }).isEnabled(), false);
      await page.unroute(workspaceRoute);
      await pager.getByRole('button', { name: 'First page', exact: true }).click();
      await row(0).waitFor();

      for (const width of [390, 768, 1280, 1600]) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const button = pager.getByRole('button', { name: 'Next page', exact: true });
        const bounds = await button.boundingBox();
        // Firefox reports 44px as 43.999969px at fractional layout positions.
        assert.ok(bounds.height >= 44 - 0.001, `Pager target at ${width}px is ${bounds.height}px high`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await button.focus();
        await page.keyboard.press('Enter');
        await row(50).waitFor();
        assert.equal(await heading.evaluate((node) => node === document.activeElement), true);
        assert.equal(await pager.getByRole('button', { name: 'Previous page', exact: true }).isEnabled(), true);
        await pager.getByRole('button', { name: 'Previous page', exact: true }).click();
        await row(0).waitFor();
        await page.screenshot({ path: resolve(artifacts, `catalog-pager-${width}.png`) });
      }
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.evaluate(() => {
        document.documentElement.style.zoom = '2';
      });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        '200% layout zoom fits',
      );
      await page.evaluate(() => {
        document.documentElement.style.zoom = '';
      });
      const fixtures = records.distro.filter((item) => item.id.startsWith('browse-'));
      for (const count of [0, 1, 25, 26, 50, 51]) {
        records.distro = fixtures.slice(0, count);
        await page.goto(`${origin}/content/?collection=distro`);
        await page.locator('.lst-total, .lst-message:not([role="status"])').first().waitFor();
        assert.equal(await page.locator('.lst-row-link').count(), Math.min(count, 25));
        if (count > 25) {
          assert.equal(await pager.getByRole('button', { name: 'Previous page', exact: true }).isEnabled(), false);
          while (await pager.getByRole('button', { name: 'Next page', exact: true }).isEnabled()) {
            const firstRow = await page.locator('.lst-row-link').first().textContent();
            await pager.getByRole('button', { name: 'Next page', exact: true }).click();
            // The previous page stays shown while the next one loads; wait until its rows replace it.
            await page.waitForFunction(
              (shown) => document.querySelector('.lst-row-link')?.textContent !== shown,
              firstRow,
            );
          }
          assert.equal(await page.locator('.lst-row-link').count(), count % 25 || 25);
        } else assert.equal(await pager.getByRole('button').count(), 0, `${count} rows need no paging buttons`);
        if (!count) await page.getByText('No items yet.', { exact: true }).waitFor();
      }
      records.distro = original;
      await page.setViewportSize({ width: 1600, height: 1000 });

      // Move: one PUT of the complete set with the revisions shown, the saved line, focus kept on the row.
      const originalNavigation = structuredClone(records.navigation);
      records.navigation.push({
        ...structuredClone(records.navigation[0]),
        id: 'navigation-2',
        slug: 'navigation-2',
        data: { ...records.navigation[0].data, title: 'News', url: '/news/', order: 2 },
      });
      await page.goto(`${origin}/content/?collection=navigation`);
      const [orderWrite] = await Promise.all([
        page.waitForRequest((request) => request.url().endsWith('/_emdash/api/blackbox/link-order')),
        page.getByRole('button', { name: 'Move News up', exact: true }).click(),
      ]);
      assert.deepEqual(orderWrite.postDataJSON(), {
        collection: 'navigation',
        entries: [
          { id: 'navigation-2', expectedRevision: 'order-1' },
          { id: 'navigation-1', expectedRevision: 'order-1' },
        ],
      });
      await page.getByText('Order saved. Publish from Review changes.', { exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-move') === 'navigation-2:down');
      records.navigation = originalNavigation;

      // Upload panel: a refused file lists at once with no Retry; an accepted file joins the grid; Hide collapses.
      const mediaBefore = structuredClone(media);
      await page.goto(`${origin}/content/?view=media`);
      await page.getByRole('button', { name: 'Upload images', exact: true }).click();
      await page.locator('.lst-upload-panel input[type=file]').setInputFiles([
        { name: 'moving.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') },
        { name: 'tiny.png', mimeType: 'image/png', buffer: pixels },
      ]);
      await page.getByText('Not added. Only JPG, PNG and WebP images upload.', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Open uploaded.png', exact: true }).waitFor();
      const panel = page.locator('.lst-upload-panel');
      assert.equal(await panel.getByRole('button', { name: 'Retry', exact: true }).count(), 0);
      await panel.getByRole('button', { name: 'Hide', exact: true }).click();
      assert.equal(await page.locator('.lst-drop').isVisible(), false, 'Hide collapses the drop zone');
      media.splice(0, media.length, ...mediaBefore);
      for (const path of [
        '/content/',
        '/content/?view=footer',
        '/content/?view=media',
        '/review/',
        '/stock/',
        '/orders/',
      ]) {
        await page.goto(origin + path);
        await page.locator('main h1').first().waitFor();
        // Top-level areas omit a return that only leads to Overview; the header and logo already open it.
        assert.equal(await page.locator('[data-staff-back]').count(), 0, `No Overview-only return: ${path}`);
      }
      for (const collection of [
        'artists',
        'releases',
        'distro',
        'news',
        'home',
        'about',
        'services',
        'distro_page',
        'purchase_information',
        'settings',
        'newsletter',
        'navigation',
        'socials',
      ]) {
        const parent = ['newsletter', 'navigation', 'socials'].includes(collection)
          ? 'Navigation & footer'
          : ['home', 'about', 'services', 'distro_page', 'purchase_information', 'settings'].includes(collection)
            ? 'Pages'
            : { artists: 'Artists', releases: 'Releases', distro: 'Distro and merch', news: 'News' }[collection];
        await page.goto(`${origin}/content/?collection=${collection}&id=${records[collection][0].id}`);
        // Releases and Distro open the record page, which returns through the breadcrumb section link.
        const recordPage = collection === 'releases' || collection === 'distro';
        await page.locator(recordPage ? '.rec-title h1' : '.cms-editor-toolbar h1').waitFor();
        await (
          recordPage
            ? page
                .getByRole('navigation', { name: 'Breadcrumb', exact: true })
                .getByRole('link', { name: collection === 'releases' ? 'Releases' : 'Distro & merch', exact: true })
            : page.getByRole('link', { name: `Back to ${parent}`, exact: true })
        ).waitFor();
        assert.equal(await page.locator('[data-staff-back]').count(), 1, `One editor return: ${collection}`);
      }
      for (const kind of ['release', 'distro', 'merch']) {
        await page.goto(`${origin}/items/new/?kind=${kind}`);
        await page
          .getByRole('link', { name: `Back to ${kind === 'release' ? 'Releases' : 'Distro and merch'}`, exact: true })
          .waitFor();
        assert.equal(await page.locator('[data-staff-back]').count(), 1);
      }
      await page.goto(`${origin}/content/?collection=distro&area=merch`);
      await page.getByRole('link', { name: 'Add merch', exact: true }).click();
      await page.getByRole('link', { name: 'Back to Distro and merch', exact: true }).click();
      await page.waitForURL((url) => url.pathname === '/content/' && url.searchParams.get('area') === 'merch');
      await page.goto(`${origin}/review/?scope=catalog`);
      await page.getByRole('link', { name: 'Open entry', exact: true }).click();
      await page.getByRole('link', { name: 'Back to Review changes', exact: true }).click();
      await page.waitForURL((url) => url.pathname === '/review/' && url.searchParams.get('scope') === 'catalog');
      await page.goto(`${origin}/content/?collection=artists&id=artists-1`);
      await page.getByLabel('Artist name', { exact: true }).waitFor();
      await page
        .getByRole('navigation', { name: 'Areas', exact: true })
        .getByRole('link', { name: 'Images', exact: true })
        .click();
      await page.getByRole('heading', { name: 'Images', exact: true }).waitFor();
      await page.getByRole('link', { name: 'Back to Artists', exact: true }).click();
      await page.getByLabel('Artist name', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('id'), 'artists-1');
      await page.goto(`${origin}/stock/?q=shelf&area=distro&cursor=25`);
      const stockRow = page.locator('.inventory-row').first();
      await stockRow.waitFor();
      const stockId = await stockRow.getAttribute('data-staff-row');
      await stockRow.click();
      await page.waitForURL((url) => url.searchParams.get('variantId') === stockId);
      await page.getByLabel('How many?', { exact: true }).waitFor();
      await page.reload();
      await page.waitForURL((url) => url.searchParams.get('variantId') === stockId);
      await page.getByLabel('How many?', { exact: true }).waitFor();
      await page.getByLabel('How many?', { exact: true }).fill('3');
      assert.equal(
        await page.getByLabel('How many?', { exact: true }).inputValue(),
        '3',
        'Stock arrival cannot steal input focus',
      );
      await page.goBack();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get('variantId') === stockId);
      assert.equal(await page.getByLabel('How many?', { exact: true }).inputValue(), '3');
      await page.getByRole('link', { name: 'Back to Inventory', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Discard and continue', exact: true }).click();
      await page.waitForURL((url) => !url.searchParams.has('variantId') && url.searchParams.get('cursor') === '25');
      await stockRow.waitFor();
      assert.equal(await page.getByLabel('Search items', { exact: true }).inputValue(), 'shelf');
      await page.waitForFunction((id) => document.activeElement?.getAttribute('data-staff-row') === id, stockId);
      assert.equal(await stockRow.evaluate((node) => node === document.activeElement), true);
      await page.goto(`${origin}/orders/?q=ORDER&status=paid&notification=pending&cursor=25`);
      const orderRow = page.locator('.order-row').first();
      await orderRow.waitFor();
      await orderRow.click();
      await page.getByRole('heading', { name: 'Order detail', exact: true }).waitFor();
      await page.reload();
      await page.getByRole('link', { name: 'Back to Orders', exact: true }).click();
      await page.waitForURL((url) => url.searchParams.get('cursor') === '25');
      await orderRow.waitFor();
      assert.equal(await page.getByLabel('Search orders', { exact: true }).inputValue(), 'ORDER');
      assert.equal(await page.getByRole('combobox', { name: /Email status/ }).inputValue(), 'pending');
      await page.waitForFunction(
        (id) => document.activeElement?.getAttribute('data-staff-row') === id,
        await orderRow.getAttribute('data-staff-row'),
      );
      assert.equal(await orderRow.evaluate((node) => node === document.activeElement), true);
      console.log('Catalog navigation regressions passed');
      if (process.argv.includes('--catalog-navigation')) {
        await browser.close();
        server.close();
        process.exit(0);
      }
    }
    for (const check of [
      assertClosedOptionalFeatures,
      assertOptionalFeatures,
      assertOverviewPanels,
      assertNavigationStartup,
      assertOverviewRefresh,
      assertStockStartup,
    ]) {
      console.log(`Checking ${check.name}`);
      let timer;
      try {
        await Promise.race([
          check(browser),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${check.name} exceeded 60 seconds`)), 60_000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
    await page.goto(`${origin}/content/?collection=about&id=about-1`);
    const opening = page.getByRole('textbox', { name: 'Opening text', exact: true });
    await opening.waitFor();
    await page.waitForTimeout(1800);
    assert.equal(records.about[0]._rev, '1', 'Opening rich editors does not convert or save legacy prose');
    assert.equal(records.about[0].data.lead.text, 'A collective in Athens.');
    const nestedSaved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response
          .request()
          .postDataJSON()
          ?.data?.lead?.text?.[0]?.children?.some((span) => span.marks?.includes('strong')),
    );
    await opening.press('ControlOrMeta+a');
    await opening.press('Backspace');
    await opening.pressSequentially('Formatted nested introduction');
    await opening.press('ControlOrMeta+a');
    await opening.press('ControlOrMeta+b');
    assert.equal((await nestedSaved).status(), 200);
    await page
      .frameLocator('iframe[title="Private site appearance preview"]')
      .getByText('Formatted nested introduction', { exact: true })
      .waitFor();
    assert.equal(proseText(records.about[0].data.lead.text), 'Formatted nested introduction');
    const richFrame = page.frames().find((frame) => frame.url().includes('/preview-document'));
    const focusConfig = await richFrame.evaluate(() => {
      const prose = document.createElement('div');
      prose.className = 'editorial-prose';
      prose.style.marginTop = '1500px';
      prose.innerHTML = '<p>First paragraph</p><ul><li>List item</li></ul>';
      document.body.append(prose);
      return JSON.parse(document.querySelector('meta[name="blackbox-preview"]').content);
    });
    await page.evaluate((config) => {
      const frame = document.querySelector('iframe[title="Private site appearance preview"]');
      frame.contentWindow.postMessage(
        { ...config, type: 'focus', text: 'First paragraph\n\nList item' },
        new URL(frame.src).origin,
      );
    }, focusConfig);
    await richFrame.waitForFunction(() => {
      const box = document.querySelector('.editorial-prose').getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    });
    await page.goto(`${origin}/content/?collection=releases`);
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).waitFor();
    const topNavigation = page.getByRole('navigation', { name: 'Areas', exact: true });
    const navigationLabels = [
      'Overview',
      'Releases',
      'Distro & merch',
      'Artists',
      'Pages',
      'News',
      'Shows',
      'Navigation & footer',
      'Label details',
      'Stock',
      'Orders',
      'Images',
      'Stats',
    ];
    assert.deepEqual(await topNavigation.getByRole('link').allTextContents(), navigationLabels);
    await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
    await page.reload();
    await page.getByRole('button', { name: 'Expand sidebar', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
    for (const [name, path] of [
      ['Stock', '/stock/'],
      ['Orders', '/orders/'],
      ['Images', '/content/?view=media'],
      ['Pages', '/content/'],
      ['Releases', '/content/?collection=releases'],
      ['Overview', '/'],
    ]) {
      if (name === 'Stock')
        state.compactProbe = { originalRequests: 0, thumbnailRequests: 0, thumbnailBytes: 0, byKey: {} };
      await topNavigation.getByRole('link', { name, exact: true }).click();
      const destination = new URL(path, origin);
      await page.waitForURL(
        (url) =>
          url.pathname === destination.pathname &&
          ['collection', 'view'].every((key) => url.searchParams.get(key) === destination.searchParams.get(key)),
      );
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
      await topNavigation.locator(`a[aria-current="page"]`).filter({ hasText: name }).waitFor();
      if (name === 'Stock') {
        await page.locator('.inventory-row').first().waitFor();
        assert.equal(await page.locator('.inventory-row').count(), 25);
        for (const row of await page.locator('.inventory-row').all()) await row.scrollIntoViewIfNeeded();
        await page.waitForFunction(
          () =>
            document.querySelectorAll('.inventory-row img, .inventory-row .inventory-artwork-placeholder').length ===
            25,
        );
        await page.locator('#inventory-first .inventory-artwork-placeholder').waitFor();
        await page.waitForTimeout(250);
        assert.equal(state.compactProbe.originalRequests, 0, 'Compact stock rows must not request original media');
        assert.equal(state.compactProbe.thumbnailRequests, 25, 'Each compact stock row must request one thumbnail');
        assert.ok(state.compactProbe.thumbnailBytes <= 1024 * 1024, 'Compact thumbnails must stay under 1 MiB');
        const missingReads = state.compactProbe.byKey['missing.jpg'];
        assert.equal(missingReads, 1, 'Missing artwork should make one thumbnail request');
        await page.waitForTimeout(250);
        assert.equal(state.compactProbe.byKey['missing.jpg'], missingReads, 'Missing artwork must not retry');
        console.log(
          'Compact artwork contract probe:',
          JSON.stringify({
            originalRequests: state.compactProbe.originalRequests,
            thumbnailRequests: state.compactProbe.thumbnailRequests,
            thumbnailBytes: state.compactProbe.thumbnailBytes,
            missingReads,
          }),
        );
        state.compactProbe = null;
      }
    }
    assert.equal(
      await page.getByRole('link', { name: 'View website', exact: true }).getAttribute('href'),
      expectedWebsiteUrl,
    );
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page
      .getByRole('menu')
      .waitFor({ timeout: 5000 })
      .catch(async (error) => {
        // Diagnostic for the Firefox-only miss: where the New menu and focus are when it does not open.
        console.error('New menu did not open:', {
          url: page.url(),
          expanded: await page.getByRole('button', { name: 'New', exact: true }).getAttribute('aria-expanded'),
          active: await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200)),
          dialogs: await page.getByRole('dialog').count(),
        });
        throw error;
      });
    for (const [name, href] of [
      ['Artist', '/content/?collection=artists&new=1'],
      ['Release', '/items/new/?kind=release'],
      ['Distro', '/items/new/?kind=distro'],
      ['Merch', '/items/new/?kind=merch'],
    ]) {
      assert.equal(await page.getByRole('menuitem', { name, exact: true }).getAttribute('href'), href);
    }
    await page.getByRole('menuitem', { name: 'Artist', exact: true }).click();
    await page.getByLabel('Artist name', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Artist name', { exact: true }).inputValue(), '');
    await page.getByLabel('Artist name', { exact: true }).fill('Navigation test artist');
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).first().waitFor();
    for (const width of [390, 768, 1280, 1439, 1440, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      // The sidebar follows a media query after the resize; wait for the layout it settles on.
      await topNavigation.waitFor({ state: width >= 768 ? 'visible' : 'hidden', timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (width < 768) {
        await page.getByRole('button', { name: 'Menu', exact: true }).click();
        const drawer = page.getByRole('dialog', { name: 'Staff navigation', exact: true });
        await drawer.waitFor();
        assert.deepEqual(
          await drawer.getByRole('navigation', { name: 'Areas', exact: true }).getByRole('link').allTextContents(),
          navigationLabels,
        );
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => !!document.activeElement.closest('[role="dialog"]')), true);
        await page.keyboard.press('Escape');
        await drawer.waitFor({ state: 'hidden' });
        assert.equal(
          await page
            .getByRole('button', { name: 'Menu', exact: true })
            .evaluate((button) => button === document.activeElement),
          true,
        );
      }
      await page.screenshot({ path: resolve(artifacts, `staff-navigation-${width}.png`) });
    }
    // A drawer link must wait for the editor's pending save, even with a slow response.
    await page.setViewportSize({ width: 390, height: 900 });
    state.saveDelay = 1000;
    await page.getByLabel('Artist name', { exact: true }).fill('Saved before switching area');
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Staff navigation', exact: true })
      .getByRole('link', { name: 'Stock', exact: true })
      .click();
    await page.waitForURL((url) => url.pathname === '/stock/');
    assert.ok(records.artists.some((item) => item.data.title === 'Saved before switching area'));
    state.saveDelay = 0;
    await page.goBack();
    await page.getByLabel('Artist name', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Artist name', { exact: true }).inputValue(), 'Saved before switching area');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${origin}/content/?collection=artists&id=artists-1`);
    records.artists = records.artists.filter((item) => item.data.title !== 'Saved before switching area');
    const artistName = page.getByLabel('Artist name', { exact: true });
    await artistName.waitFor();
    const appearance = page.frameLocator('iframe[title="Private site appearance preview"]');
    await appearance.getByRole('heading', { name: 'Ouranopithecus', exact: true }).waitFor();
    await page.evaluate(() => {
      const frame = document.querySelector('iframe[title="Private site appearance preview"]');
      const url = new URL(frame.src);
      const data = {
        type: 'failed',
        stage: 'image',
        context: url.searchParams.get('__preview'),
        generation: Number(frame.dataset.previewGeneration),
      };
      for (const forged of [
        { origin: location.origin, source: frame.contentWindow, data },
        { origin: url.origin, source: window, data },
        { origin: url.origin, source: frame.contentWindow, data: { ...data, context: 'forged' } },
        { origin: url.origin, source: frame.contentWindow, data: { ...data, generation: data.generation + 1 } },
      ]) {
        const event = new MessageEvent('message', { origin: forged.origin, data: forged.data });
        Object.defineProperty(event, 'source', { value: forged.source });
        window.dispatchEvent(event);
      }
    });
    assert.equal(await page.getByRole('alert').filter({ hasText: 'Preview images could not load' }).count(), 0);
    await appearance.getByRole('heading', { name: 'Ouranopithecus', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Save draft', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Refresh preview', exact: true }).count(), 0);
    for (const width of [390, 768, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.ok((await artistName.boundingBox()).width > 200);
      await page.screenshot({ path: resolve(artifacts, `staff-editor-${width}.png`) });
    }
    const contrast = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('.cms-surface'));
      const context = document.createElement('canvas').getContext('2d');
      const luminance = (property) => {
        context.fillStyle = style.getPropertyValue(property).trim();
        context.fillRect(0, 0, 1, 1);
        const rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      };
      return [
        ['--foreground', '--background'],
        ['--muted-foreground', '--background'],
        ['--primary-foreground', '--primary'],
      ].map(([text, background]) => {
        const a = luminance(text),
          b = luminance(background);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
    });
    assert.ok(
      contrast.every((ratio) => ratio >= 4.5),
      `Text contrast: ${contrast}`,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.activeElement !== document.body));
    await artistName.fill('');
    await page.waitForResponse(
      (response) => response.request().method() === 'PUT' && response.url().includes('/content/artists/'),
    );
    assert.equal(records.artists[0].data.title, '', 'Incomplete drafts save privately');
    assert.equal(state.publicTitle, 'Ouranopithecus', 'Saving does not publish');
    await page.getByRole('button', { name: 'Show required details', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Fix the highlighted' }).waitFor();
    state.saveDelay = 1200;
    await artistName.fill('Earlier typing');
    await page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/content/artists/'));
    await artistName.fill('Newer typing survives');
    await page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.request().postDataJSON().data.title === 'Newer typing survives',
    );
    assert.equal(await artistName.inputValue(), 'Newer typing survives');
    assert.equal(records.artists[0].data.title, 'Newer typing survives');
    await artistName.fill('Save before leaving');
    await Promise.all([
      page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/content/artists/')),
      page.getByRole('link', { name: 'Back to Artists', exact: true }).click(),
    ]);
    await artistName.fill('Last typing before leaving');
    await page.getByRole('link', { name: 'Back to Artists', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(
      records.artists[0].data.title,
      'Last typing before leaving',
      'Navigation drains edits made during an in-flight save',
    );
    await page.getByRole('link', { name: /Last typing before leaving/ }).click(); // List rows open records as links.
    state.saveDelay = 0;
    state.failSave = true;
    await artistName.fill('Keep failed save');
    await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor();
    assert.equal(await artistName.inputValue(), 'Keep failed save');
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Staff navigation', exact: true })
      .getByRole('link', { name: 'Orders', exact: true })
      .click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
    await page.getByRole('dialog', { name: 'Staff navigation', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Staff navigation', exact: true }).waitFor({ state: 'hidden' });
    assert.equal(
      await artistName.inputValue(),
      'Keep failed save',
      'Failed navigation retains both the drawer and local typing',
    );
    await page.setViewportSize({ width: 1600, height: 900 });
    state.failSave = false;
    await artistName.fill('Edit after failed save');
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    assert.equal(records.artists[0].data.title, 'Edit after failed save', 'An edit after a failed save saves again');
    await page.context().setOffline(true);
    await artistName.fill('Offline typing');
    await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor();
    await page.context().setOffline(false);
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    assert.equal(records.artists[0].data.title, 'Offline typing');
    state.conflict = true;
    await artistName.fill('My conflicting text');
    await page.getByRole('alert').filter({ hasText: 'Someone changed this entry' }).waitFor();
    assert.equal(await artistName.inputValue(), 'My conflicting text');
    state.conflict = false;
    await page.getByRole('button', { name: 'More draft actions' }).click();
    await page.getByRole('menuitem', { name: 'Discard unsaved changes' }).click();
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    await artistName.fill('Publication review');
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    const reviewed = records.artists[0]._rev;
    await page.evaluate(() =>
      sessionStorage.setItem(
        'blackbox-website-review:',
        JSON.stringify([
          { collection: 'artists', recordId: 'artists-2', expectedRevision: 'old', title: 'Mass Culture' },
        ]),
      ),
    );
    await page.getByRole('link', { name: /^Review changes(, \d+ waiting)?$/ }).click(); // The link names its count.
    await page.getByRole('heading', { name: 'Review your changes', exact: true }).waitFor();
    assert.ok((await page.url()).includes('/content/'), 'Single-entry review stays in the editor');
    for (const width of [390, 768, 1280, 1600]) {
      await page.setViewportSize({ width, height: 960 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `Guided review fits ${width}`,
      );
      await page.screenshot({ path: resolve(artifacts, `publication-guided-${width}.png`) });
    }
    const publishing = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/blackbox/content-publications'),
    );
    await page.getByRole('button', { name: 'Publish change', exact: true }).click();
    assert.equal((await publishing).postDataJSON().records[0].expectedRevision, reviewed);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Check status', exact: true }).click();
    state.publication = 'live';
    await page.getByRole('heading', { name: 'Your changes are on the website', exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => JSON.parse(sessionStorage.getItem('blackbox-website-review:'))[0].recordId),
      'artists-2',
      'Individual publication preserves grouped selection',
    );
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click();
    await artistName.waitFor();
    // Asset failures retain useful preview content and offer a scoped retry.
    state.previewImageFailure = true;
    await artistName.fill('Image failure preview');
    await page.getByRole('alert').filter({ hasText: 'Preview images could not load' }).waitFor();
    state.previewImageFailure = false;
    await page.getByRole('button', { name: 'Retry preview', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
    state.previewStyleFailure = true;
    await artistName.fill('Style failure preview');
    await page.getByRole('alert').filter({ hasText: 'Preview styles could not load' }).waitFor();
    state.previewStyleFailure = false;
    await page.getByRole('button', { name: 'Retry preview', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
    const slowPreviewReads = state.previewRequests.length;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await artistName.fill('slow preview');
    await page.locator('.cms-lattice-loader').waitFor();
    await page.getByRole('status').filter({ hasText: 'Updating preview' }).waitFor();
    assert.equal(
      await page
        .locator('.cms-lattice-dot')
        .first()
        .evaluate((dot) => getComputedStyle(dot).animationName),
      'none',
    );
    assert.equal(
      await page.locator('iframe[data-preview-readiness="ready"]').count(),
      1,
      'The prior preview stays visible while updating',
    );
    await page.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
    assert.equal(state.previewRequests.length, slowPreviewReads + 1, 'The slow preview request completes once');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const successfulGeneration = await page
      .locator('iframe[data-preview-readiness="ready"]')
      .getAttribute('data-preview-generation');
    const beforeShortSwitch = state.previewRequests.length;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(50);
    assert.equal(
      await page.locator('iframe[data-preview-readiness="ready"]').getAttribute('data-preview-generation'),
      successfulGeneration,
      'A short tab switch retains the current preview frame',
    );
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(50);
    assert.equal(
      state.previewRequests.length,
      beforeShortSwitch,
      'Returning with unchanged inputs reuses the current context',
    );
    const expiredRefresh = page.waitForRequest((request) => request.url().includes('/_emdash/preview?'));
    await page.evaluate(() => {
      window.__previewOriginalDateNow = Date.now;
      Date.now = () => window.__previewOriginalDateNow() + 16 * 60 * 1000;
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(50);
    const beforeExpiredSwitch = state.previewRequests.length;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expiredRefresh;
    await page.evaluate(() => {
      Date.now = window.__previewOriginalDateNow;
      delete window.__previewOriginalDateNow;
    });
    await page.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
    assert.equal(
      state.previewRequests.length,
      beforeExpiredSwitch + 1,
      'Returning after the server context lifetime creates one fresh preview',
    );
    await page
      .locator('button[aria-expanded="true"]')
      .filter({ hasText: /^Close preview$/ })
      .click();
    const previewReads = state.previewRequests.length;
    await artistName.fill('Hidden preview');
    await page.waitForTimeout(1800);
    assert.equal(state.previewRequests.length, previewReads, 'Closed preview does no background work');
    await page.getByRole('button', { name: 'Change artist image', exact: true }).click();
    await page.getByLabel('Search images', { exact: true }).fill('mass-culture');
    await page.getByText('mass-culture-barren-point-cover.jpg', { exact: true }).first().waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await artistName.inputValue(), 'Hidden preview');
    await page.goto(`${origin}/items/new/?kind=release`);
    await page.setViewportSize({ width: 390, height: 900 });
    const kindField = page.getByLabel('Title', { exact: true });
    await kindField.waitFor();
    assert.ok((await kindField.boundingBox()).y <= 250, 'Creation starts within 250px');
    await page.getByLabel('Title', { exact: true }).fill('Unfinished release');
    await page.getByRole('status').filter({ hasText: 'Changes saved privately' }).waitFor();
    assert.ok(
      records.releases.some((item) => item.data.title === 'Unfinished release'),
      'Guided creation uses native private drafts',
    );
    assert.equal(
      state.requests.some((request) => request.method === 'POST' && request.path.includes('/api/internal/items')),
      false,
      'No price or stock before confirmation',
    );
    const descriptionEditor = page.getByRole('textbox', { name: 'Short description', exact: true });
    const richSaved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response
          .request()
          .postDataJSON()
          ?.data?.summary_rich?.some((block) => block.children?.some((span) => span.marks?.includes('strong'))),
    );
    await descriptionEditor.fill('Formatted item description');
    await descriptionEditor.press('ControlOrMeta+a');
    await descriptionEditor.press('ControlOrMeta+b');
    assert.equal((await richSaved).status(), 200);
    const created = records.releases.find((item) => item.data.title === 'Unfinished release');
    assert.equal(proseText(created.data.summary_rich), 'Formatted item description');
    assert.ok(created.data.summary_rich[0].children.some((span) => span.marks.includes('strong')));
    assert.ok(!created.data.summary, 'Rich edits do not synchronize a legacy summary');
    await page.screenshot({ path: resolve(artifacts, 'staff-add-release-390.png') });
    await page.goto(`${origin}/content/?collection=releases&id=${created.id}`);
    const bandcamp = page.getByRole('textbox', { name: 'Bandcamp player', exact: true });
    const resolvedPlayer =
      'https://bandcamp.com/EmbeddedPlayer/album=2345223781/size=large/bgcol=0d0d0d/linkcol=f5f5f5/artwork=big/transparent=true/';
    const bandcampCalls = [];
    const bandcampRoute = '**/_emdash/api/blackbox/bandcamp/resolve';
    let finishOldLookup;
    await page.route(bandcampRoute, async (route) => {
      const url = route.request().postDataJSON().url;
      bandcampCalls.push(url);
      if (url.endsWith('/album/stale'))
        await new Promise((resolve) => {
          finishOldLookup = resolve;
        });
      if (url.endsWith('/album/fail')) {
        await route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: '/problems/bandcamp_resolution_failed', detail: 'Bandcamp unavailable.' }),
        });
      } else {
        await route
          .fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
              success: true,
              data: {
                status: 'resolved',
                recording: { kind: 'album', id: url.endsWith('/album/stale') ? '123' : '2345223781' },
              },
            }),
          })
          .catch(() => {});
      }
    });
    const playerSaved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.request().postDataJSON()?.data?.bandcamp_embed_url === resolvedPlayer,
    );
    await bandcamp.fill('https://mistyroute.bandcamp.com/album/ethos');
    assert.equal((await playerSaved).status(), 200);
    await bandcamp.fill('https://mistyroute.bandcamp.com/album/fail');
    // The field error announces it; the section summary repeats it as plain text.
    await page.getByRole('alert').filter({ hasText: 'Bandcamp unavailable.' }).waitFor();
    assert.equal(records.releases.find((item) => item.id === created.id).data.bandcamp_embed_url, resolvedPlayer);
    const releaseTitle = page.getByRole('textbox', { name: 'Release title', exact: true });
    const savedTitle = await releaseTitle.inputValue();
    await releaseTitle.fill(savedTitle + ' unsaved lookup check');
    await page.waitForTimeout(1800);
    assert.equal(records.releases.find((item) => item.id === created.id).data.title, savedTitle);
    await releaseTitle.fill(savedTitle);
    await page.evaluate(() => window.dispatchEvent(new Event('staff:review-changes')));
    await page
      .getByText('Resolve, revert or clear the Bandcamp player before saving or leaving this item.', { exact: true })
      .waitFor();
    const retryLookup = page.waitForResponse((response) => response.url().endsWith('/blackbox/bandcamp/resolve'));
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await retryLookup;
    // The field error announces it; the section summary repeats it as plain text.
    await page.getByRole('alert').filter({ hasText: 'Bandcamp unavailable.' }).waitFor();
    assert.equal(bandcampCalls.filter((url) => url.endsWith('/album/fail')).length, 2);
    await page.getByRole('button', { name: 'Revert', exact: true }).click();
    assert.equal(await bandcamp.inputValue(), resolvedPlayer);
    await bandcamp.fill('https://mistyroute.bandcamp.com/album/stale');
    const lookupDeadline = Date.now() + 10_000;
    while (!finishOldLookup && Date.now() < lookupDeadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(finishOldLookup, 'The stale-response fixture must start its lookup');
    await bandcamp.fill(`<iframe src='${resolvedPlayer}'></iframe>`);
    finishOldLookup();
    await page.waitForTimeout(1600);
    assert.equal(records.releases.find((item) => item.id === created.id).data.bandcamp_embed_url, resolvedPlayer);
    await bandcamp.fill('invalid');
    const playerCleared = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.request().postDataJSON()?.data?.bandcamp_embed_url === null,
    );
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    assert.equal((await playerCleared).status(), 200);
    await page.unroute(bandcampRoute);
    const singles = page.getByRole('group', { name: 'Singles', exact: true });
    await singles.getByRole('button', { name: 'Add row' }).click();
    await singles.getByRole('textbox', { name: 'Single title' }).fill('First single');
    await singles.getByRole('textbox', { name: 'Listening link' }).fill('https://example.com/listen');
    const partners = page.getByRole('group', { name: 'Partner store links', exact: true });
    await partners.getByRole('button', { name: 'Add row' }).click();
    await partners.getByRole('textbox', { name: 'Store name' }).fill('Partner shop');
    await partners.getByRole('textbox', { name: 'Store link' }).fill('https://example.com/record');
    await partners.getByRole('button', { name: 'Add row' }).click();
    await partners.getByRole('textbox', { name: 'Store name' }).nth(1).fill('Second shop');
    await partners.getByRole('textbox', { name: 'Store link' }).nth(1).fill('https://example.org/record');
    await partners.getByRole('button', { name: 'Move up' }).nth(1).click();
    assert.equal(await partners.getByRole('textbox', { name: 'Store name' }).first().inputValue(), 'Second shop');
    await partners.getByRole('button', { name: 'Move down' }).first().click();
    await partners.getByRole('textbox', { name: 'Store name' }).nth(1).fill('Updated shop');
    await partners.getByRole('button', { name: 'Remove row 1', exact: true }).click();
    assert.equal(await partners.getByRole('textbox', { name: 'Store name' }).count(), 1);
    const clips = page.getByRole('group', { name: 'Clips', exact: true });
    await clips.getByRole('button', { name: 'Add row' }).click();
    await clips.getByRole('textbox', { name: 'Clip title' }).fill('First clip');
    await clips.getByRole('textbox', { name: 'YouTube URL' }).fill('https://www.youtube.com/watch?v=1sp213QHLX0');
    await clips.getByRole('button', { name: 'Add row' }).click();
    await clips.getByRole('textbox', { name: 'Clip title' }).nth(1).fill('Second clip');
    await clips
      .getByRole('textbox', { name: 'YouTube URL' })
      .nth(1)
      .fill('https://www.youtube.com/watch?v=abcdefghijk');
    await clips.getByRole('button', { name: 'Move up' }).nth(1).click();
    assert.equal(
      await clips.getByRole('textbox', { name: 'YouTube URL' }).first().inputValue(),
      'https://www.youtube.com/watch?v=abcdefghijk',
    );
    // The record page header shows the last save.
    await page
      .getByText(/Saved \d{2}:\d{2}$/)
      .first()
      .waitFor();
    assert.deepEqual(records.releases.find((item) => item.id === created.id).data.singles, [
      { title: 'First single', url: 'https://example.com/listen' },
    ]);
    assert.deepEqual(records.releases.find((item) => item.id === created.id).data.clips, [
      { title: 'Second clip', youtube_video_id: 'abcdefghijk' },
      { title: 'First clip', youtube_video_id: '1sp213QHLX0' },
    ]);
    assert.deepEqual(records.releases.find((item) => item.id === created.id).data.partner_links, [
      { label: 'Updated shop', url: 'https://example.org/record' },
    ]);
    await page.getByRole('button', { name: 'Add tracklist', exact: true }).click();
    await page.getByLabel('Tracklist format', { exact: true }).selectOption('vinyl');
    await page.getByRole('button', { name: 'Add track', exact: true }).click();
    await page.getByLabel('Track 1 title', { exact: true }).fill('Opening track');
    await page.getByRole('textbox', { name: 'Duration (optional) minutes', exact: true }).fill('3');
    await page.getByRole('textbox', { name: 'Duration (optional) seconds', exact: true }).fill('42');
    await page.getByRole('button', { name: 'Add side', exact: true }).click();
    await page.getByRole('button', { name: 'Add track', exact: true }).nth(1).click();
    await page.getByLabel('Track 1 title', { exact: true }).nth(1).fill('Closing track');
    await page.getByLabel('Tracklist format', { exact: true }).selectOption('cd');
    assert.equal(await page.getByLabel('Track 1 title', { exact: true }).inputValue(), 'Opening track');
    assert.equal(await page.getByLabel('Track 2 title', { exact: true }).inputValue(), 'Closing track');
    await page.getByRole('button', { name: 'Move track 2 up', exact: true }).click();
    await page
      .getByText(/Saved \d{2}:\d{2}$/)
      .first()
      .waitFor();
    assert.deepEqual(records.releases.find((item) => item.id === created.id).data.tracklist, {
      format: 'cd',
      // Track lengths are stored as whole seconds: 3:42 is 222.
      discs: [{ tracks: [{ title: 'Closing track' }, { title: 'Opening track', duration: 222 }] }],
    });
    await page.screenshot({ path: resolve(artifacts, 'staff-tracklist-390.png') });
    await page.getByRole('button', { name: 'Remove tracklist', exact: true }).click();
    await page.getByRole('button', { name: 'Add tracklist', exact: true }).waitFor();
    await page
      .getByText(/Saved \d{2}:\d{2}$/)
      .first()
      .waitFor();
    assert.equal(records.releases.find((item) => item.id === created.id).data.tracklist, null);
    const savedPlayerRelease = records.releases.find((item) => item.id === created.id);
    savedPlayerRelease.liveData = { ...structuredClone(savedPlayerRelease.data), bandcamp_embed_url: resolvedPlayer };
    savedPlayerRelease.liveRevisionId = 'live-player';
    savedPlayerRelease.draftRevisionId = 'draft-player';
    await page.reload();
    assert.equal(await bandcamp.inputValue(), '');
    // The record page More menu names its item; each menu item carries a short reason line.
    await page.getByRole('button', { name: /^More actions for / }).click();
    await page.getByRole('menuitem', { name: /^Discard saved changes/ }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard saved changes', exact: true }).click();
    await page.getByText('Saved changes discarded. The live version is now shown.', { exact: true }).waitFor();
    await page.waitForFunction(
      (expected) => document.querySelector('#content-bandcamp_embed_url')?.value === expected,
      resolvedPlayer,
    );
    assert.equal(savedPlayerRelease.data.bandcamp_embed_url, resolvedPlayer);
    // Complete catalog filtering, pagination and browser navigation with 250 entries.
    const originalDistro = [...records.distro];
    records.distro.push(
      ...Array.from({ length: 250 }, (_, index) => ({
        ...originalDistro[0],
        id: `browse-${index}`,
        slug: `browse-${index}`,
        data: {
          ...originalDistro[0].data,
          title: `Browse ${String(index).padStart(3, '0')}`,
          group: index % 2 ? 'Tapes' : 'Clothes',
        },
      })),
    );
    // Area and format sit in the list toolbar from tablet width; phones open them in the Filters sheet.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${origin}/content/?collection=distro`);
    await page.getByRole('combobox', { name: 'Catalog area', exact: true }).selectOption('merch');
    await page.getByRole('textbox', { name: 'Search distro & merch', exact: true }).fill('Browse');
    await page.getByRole('link', { name: /Browse 000/ }).waitFor();
    await page.getByRole('link', { name: /Browse 001/ }).waitFor({ state: 'hidden' });
    await page
      .getByRole('navigation', { name: 'Pages', exact: true })
      .getByRole('button', { name: 'Next page', exact: true })
      .click();
    await page.getByRole('link', { name: /Browse 050/ }).waitFor();
    await page.getByRole('link', { name: /Browse 050/ }).click();
    await page.locator('#content-title').waitFor();
    await page.goBack();
    await page.getByRole('link', { name: /Browse 050/ }).waitFor();
    await page
      .getByRole('navigation', { name: 'Pages', exact: true })
      .getByRole('button', { name: 'Previous page', exact: true })
      .click();
    await page.getByRole('link', { name: /Browse 000/ }).waitFor();
    // Review changes pre-selects ready changes (20 at most), keeps them across pages and publishes them in one batch.
    await page.goto(`${origin}/review/?scope=catalog`);
    await page.locator('.website-change-list article').first().waitFor();
    for (const width of [390, 768, 1280, 1440, 1600]) {
      await page.setViewportSize({ width, height: 960 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Review fits ${width}`);
      await page.screenshot({ path: resolve(artifacts, `website-review-${width}.png`) });
    }

    await page
      .getByRole('status')
      .filter({ hasText: /^20 selected$/ })
      .waitFor(); // Also shown in the bar.
    const changePages = page.getByRole('navigation', { name: 'Changes pages', exact: true });
    await changePages.getByRole('button', { name: 'Next', exact: true }).click();
    await page.waitForURL((url) => url.searchParams.has('cursor'));
    await page.reload();
    await page
      .getByRole('status')
      .filter({ hasText: /^20 selected$/ })
      .waitFor(); // Also shown in the bar.
    await changePages.getByRole('button', { name: 'Previous', exact: true }).click();
    await page.getByRole('radio', { name: 'Preview', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Preview up to date' }).waitFor();
    const reviewFrame = page.locator('iframe[data-preview-readiness="ready"]');
    assert.ok((await reviewFrame.boundingBox()).height >= 350, 'Standalone review loads the preview layout styles');
    const reviewGeneration = await reviewFrame.getAttribute('data-preview-generation');
    for (const visibility of ['hidden', 'visible']) {
      await page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value });
        document.dispatchEvent(new Event('visibilitychange'));
      }, visibility);
      await page.waitForTimeout(50);
    }
    assert.equal(await page.getByRole('button', { name: 'Review again' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Publish 20 changes', exact: true }).isEnabled(), true);
    assert.equal(await reviewFrame.getAttribute('data-preview-generation'), reviewGeneration);
    const batch = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/blackbox/content-publications'),
    );
    state.publication = 'live';
    await page.getByRole('button', { name: 'Publish 20 changes', exact: true }).click();
    const chosen = (await batch).postDataJSON().records;
    // A selling Release runs its own price, website and shop plan after the batch, never inside it. The review
    // order now fills the first 20 with Distro and Artists, so the batch may hold all 20.
    const batchKeys = chosen.map((item) => `${item.collection}/${item.recordId}`);
    const sellingKeys = ['releases/releases-retained', 'releases/releases-1'];
    assert.equal(
      batchKeys.filter((key) => sellingKeys.includes(key)).length,
      0,
      `Batch records: ${batchKeys.join(', ')}`,
    );
    const ownRuns = 20 - chosen.length;
    assert.ok(ownRuns === 0 || ownRuns === 1, `Only a selling item leaves the batch: ${batchKeys.join(', ')}`);
    assert.ok(new Set(chosen.map((item) => item.collection)).size > 1);
    // The bar shows the outcome and a status region announces it.
    await page
      .getByRole('status')
      .filter({ hasText: /changes? (is|are) on the website/ })
      .waitFor();
    assert.equal(
      await page.evaluate(() => JSON.parse(sessionStorage.getItem('blackbox-website-review:')).length),
      ownRuns,
      'Published changes leave the selection; a selling item stays until its own run finishes',
    );
    records.distro = originalDistro;

    // Explicit visual-preview bypass and lost-response recovery reuse one operation
    // without replacing the unrelated grouped selection, even after reload.
    await page.goto(`${origin}/content/?collection=artists&id=artists-1`);
    await page.locator('#content-title').waitFor();
    await page.evaluate(() =>
      sessionStorage.setItem(
        'blackbox-website-review:',
        JSON.stringify([
          { collection: 'artists', recordId: 'artists-2', expectedRevision: 'old', title: 'Mass Culture' },
        ]),
      ),
    );
    state.previewImageFailure = true;
    state.publication = 'pending';
    await page.getByRole('link', { name: /^Review changes(, \d+ waiting)?$/ }).click(); // The link names its count.
    await page.getByRole('alert').filter({ hasText: 'Preview images could not load' }).waitFor();
    const publicationCount = publications.length;
    const publicationRoute = '**/_emdash/api/blackbox/content-publications';
    await page.route(publicationRoute, async (route) => {
      await route.fetch();
      await route.abort('failed');
    });
    const lostResponse = page.waitForEvent('requestfailed', (request) =>
      request.url().endsWith('/blackbox/content-publications'),
    );
    await page.getByRole('button', { name: 'Publish change', exact: true }).click();
    await lostResponse;
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
    await page.unroute(publicationRoute);
    await page.goto(`${origin}/review/`);
    await page.getByRole('list', { name: 'Publication stages', exact: true }).waitFor();
    await page.reload();
    state.publication = 'live';
    await page.getByText('1 change is on the website.', { exact: true }).waitFor();
    assert.equal(
      publications.length,
      publicationCount + 1,
      'Lost response and reload do not create another publication',
    );
    assert.equal(
      await page.evaluate(() => JSON.parse(sessionStorage.getItem('blackbox-website-review:'))[0].recordId),
      'artists-2',
    );
    state.previewImageFailure = false;

    await page.goto(`${origin}/content/?collection=artists&id=artists-2`);
    const savedDraftArtistName = page.getByLabel('Artist name', { exact: true });
    await savedDraftArtistName.waitFor();
    assert.equal(await savedDraftArtistName.inputValue(), 'Mass Culture saved draft');
    state.failSave = true;
    await savedDraftArtistName.fill('Local edit before discard');
    await page.getByRole('button', { name: 'Retry save', exact: true }).waitFor();
    await page.getByRole('button', { name: 'More draft actions' }).click();
    const savedDiscardItem = page.getByRole('menuitem', { name: 'Discard saved changes', exact: true });
    assert.equal(await savedDiscardItem.isDisabled(), true, 'Saved-draft discard waits for unsaved edits');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More draft actions' }).click();
    await page.getByRole('menuitem', { name: 'Discard unsaved changes', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
    state.failSave = false;
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    await page.waitForFunction(
      (expected) => document.querySelector('#content-title')?.value === expected,
      'Mass Culture saved draft',
    );
    assert.equal(await savedDraftArtistName.inputValue(), 'Mass Culture saved draft');
    await page.getByRole('button', { name: 'More draft actions' }).click();
    await page.getByRole('menuitem', { name: 'Discard saved changes', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep saved changes', exact: true }).click();
    assert.equal(await savedDraftArtistName.inputValue(), 'Mass Culture saved draft');
    await page.getByRole('button', { name: 'More draft actions' }).click();
    await page.getByRole('menuitem', { name: 'Discard saved changes', exact: true }).click();
    const discardRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/content/artists/artists-2/discard-draft'),
    );
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard saved changes', exact: true }).click();
    await discardRequest;
    await page.getByRole('status').filter({ hasText: 'Changes saved' }).waitFor();
    await page.waitForFunction(
      (expected) => document.querySelector('#content-title')?.value === expected,
      'Mass Culture',
    );
    assert.equal(await savedDraftArtistName.inputValue(), 'Mass Culture');
    assert.equal(records.artists.find((item) => item.id === 'artists-2').data.title, 'Mass Culture');
    assert.equal(records.artists.find((item) => item.id === 'artists-2').draftRevisionId, null);

    await page.goto(`${origin}/stock/`);
    await page.locator('.inventory-row').first().waitFor();
    assert.equal(await page.locator('.inventory-row').count(), 25);
    const inventoryPages = page.getByRole('navigation', { name: 'Inventory pages', exact: true });
    await inventoryPages.getByRole('button', { name: 'Next', exact: true }).click();
    await page.waitForURL(/cursor=25/);
    await inventoryPages.getByRole('button', { name: 'Previous', exact: true }).click();
    await page.waitForURL((url) => !url.searchParams.has('cursor'));
    await page.getByRole('combobox', { name: 'Inventory area' }).selectOption('release');
    await page.waitForFunction(() => document.querySelectorAll('.inventory-row').length === 2);
    await page.getByRole('button', { name: 'Count stock', exact: true }).click();
    await page.getByText('Count 1 of 2', { exact: true }).first().waitFor();
    await page.getByLabel('How many copies do we have?', { exact: true }).fill('15');
    await page.getByRole('button', { name: 'Record count and next' }).click();
    await page.getByText('Count 2 of 2', { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText('Count 2 of 2', { exact: true }).first().waitFor();
    state.countFailure = true;
    await page.getByLabel('How many copies do we have?', { exact: true }).fill('14');
    await page.getByRole('button', { name: 'Record count and next' }).click();
    await page.getByRole('button', { name: 'I have reassessed this count' }).waitFor();
    assert.match(await page.locator('.stocktake-progress').innerText(), /1 recorded/);
    state.countFailure = false;
    await page.getByRole('button', { name: 'I have reassessed this count' }).click();
    await page.getByRole('button', { name: 'Record count and next' }).click();
    await page.waitForFunction(() => document.querySelector('.stocktake-progress')?.textContent.includes('2 recorded'));
    await page.getByRole('button', { name: 'Finish counting' }).click();

    for (const width of [390, 768, 1280, 1440, 1600]) {
      await page.setViewportSize({ width, height: 960 });
      await page.goto(`${origin}/stock/?variantId=first`);
      await page.getByLabel('How many?').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Stock fits ${width}`);
      if (width === 390)
        assert.ok((await page.getByLabel('What changed?').boundingBox()).y < 250, 'First stock input within 250px');
      await page.screenshot({ path: resolve(artifacts, `inventory-${width}.png`) });
    }
    // Stock reads must not erase unfinished counts.
    await page.clock.install();
    await page.goto(`${origin}/stock/?variantId=first`);
    await page.getByRole('group').getByRole('button', { name: 'Count stock', exact: true }).click();
    await page.getByLabel('How many copies do we have?', { exact: true }).fill('12');
    const count = page.locator('#stock-count-counted-quantity');
    assert.equal(await count.inputValue(), '12');
    assert.equal(await page.getByRole('button', { name: 'Refresh', exact: true }).count(), 0);
    for (const width of [390, 768, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (width === 390)
        assert.ok((await count.boundingBox()).y <= 250, 'Selected stock starts with its editable count');
      await page.screenshot({ path: resolve(artifacts, `staff-stock-${width}.png`) });
    }
    state.stockRevision = 4;
    await page.clock.fastForward(60_100);
    await page.getByRole('button', { name: /reassessed/ }).waitFor();
    assert.equal(await count.inputValue(), '12', 'Changed stock never clears entered counts');
    assert.equal(await page.getByRole('button', { name: 'Save count', exact: true }).isEnabled(), false);
    await page.goto(`${origin}/orders/`);
    await page.getByText('Test customer 0', { exact: true }).waitFor();
    await page.locator('.order-pagination').first().getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByText('Test customer 25', { exact: true }).waitFor();
    await page.getByLabel('Search orders', { exact: true }).fill('ORDER-050');
    await page.clock.runFor(350);
    await page.getByText('Test customer 50', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Open order:/ }).count(), 1);
    for (const width of [390, 768, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: resolve(artifacts, `staff-orders-${width}.png`) });
    }
    const orderReads = () => state.requests.filter((request) => request.path === '/api/internal/orders/search').length;
    await page.evaluate(() =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }),
    );
    const beforeHidden = orderReads();
    await page.clock.fastForward(120_100);
    assert.equal(orderReads(), beforeHidden, 'Hidden tabs do not poll orders');
    await page.evaluate(() =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }),
    );
    state.orderDenied = true;
    await page.clock.fastForward(60_100);
    await page.getByRole('heading', { name: 'Access required' }).waitFor();
    assert.equal(
      await page.getByText('Test customer 50', { exact: true }).count(),
      0,
      'Access denial clears protected data',
    );
    const pollingPage = await browser.newPage();
    try {
      state.publication = 'pending';
      publications.unshift({ id: '00000000-0000-4000-8000-000000000002', status: 'pending', requestedAt: Date.now() });
      await pollingPage.clock.install();
      await pollingPage.goto(`${origin}/content/`);
      await pollingPage.getByRole('button', { name: /Publishing.*pending/ }).waitFor();
      const reads = () =>
        state.requests.filter((request) => request.path === '/_emdash/api/blackbox/publications').length;
      await pollingPage.evaluate(() =>
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }),
      );
      const before = reads();
      await pollingPage.clock.fastForward(120_000);
      assert.equal(reads(), before, 'Hidden publication polling is paused');
      await pollingPage.evaluate(() =>
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }),
      );
      // Check the elapsed-time deadline without simulating 108,000 smooth-scroll animation frames.
      await pollingPage.clock.fastForward(30 * 60_000);
      await pollingPage.getByRole('button', { name: 'Check publication status' }).waitFor();
      state.publication = 'failed';
      await pollingPage.getByRole('button', { name: 'Check publication status' }).click();
      await pollingPage.getByRole('button', { name: 'Publication failed', exact: true }).waitFor();
    } finally {
      await pollingPage.close();
    }
    console.log(
      'Observed local fixture requests:',
      JSON.stringify(
        state.requests.reduce((counts, request) => {
          counts[request.path] = (counts[request.path] ?? 0) + 1;
          return counts;
        }, {}),
      ),
    );
    console.log('CMS workspace browser regression passed. Screenshots:', artifacts);
  } catch (error) {
    if (page) {
      await page
        .context()
        .tracing.stop({ path: resolve(artifacts, 'failure-trace.zip') })
        .catch(() => {});
      await page.screenshot({ path: resolve(artifacts, 'failure.png') });
      console.error((await page.locator('body').innerText()).slice(-3500));
    }
    throw error;
  } finally {
    initialStockReads.resolve();
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

// Run against pnpm dev:stack:stripe-mock. Mutates and restores Local artist, Release and Distro drafts.
import assert from 'node:assert/strict';
import { formattedProse } from './fixtures/prose.ts';
import { editorialWriteData } from '../apps/staff/src/lib/backend/editorial-api.ts';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  convertTypedValues,
  legacyReleaseCatalogNumber,
  parseCatalogNumber,
} from '../packages/content-model/src/index.ts';
import sharp from 'sharp';

const staff = process.env.PREVIEW_STAFF_ORIGIN || 'http://127.0.0.1:8787';
const site = `${process.env.PREVIEW_PUBLIC_ORIGIN || 'http://127.0.0.1:4321'}/blackbox-records`;
const repository = fileURLToPath(new URL('../', import.meta.url));
assert.ok(['http://127.0.0.1:8787', 'http://127.0.0.1:8799'].includes(staff));
assert.ok(['http://127.0.0.1:4321/blackbox-records', 'http://127.0.0.1:4339/blackbox-records'].includes(site));
const reviewCosts = [];
if (process.env.PREVIEW_FIXTURE_PERSIST_TO) {
  const identity = JSON.parse(await readFile(resolve(process.env.PREVIEW_FIXTURE_PERSIST_TO, 'identity.json'), 'utf8'));
  const home = (await api('content/home?limit=1')).data.items[0];
  assert.equal(home.id, identity.homeId, 'Refuse publication through another worktree’s Worker registry entry.');
}

async function api(path, body, method = 'POST') {
  const response = await fetch(`${staff}/_emdash/api/${path}`, {
    method: body ? method : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-EmDash-Request': '1', Origin: staff },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = await response.text();
    assert.fail(`${path}: ${response.status}${detail ? ` ${detail.slice(0, 800)}` : ''}`);
  }
  if (path === 'blackbox/publication-review')
    reviewCosts.push(Number(response.headers.get('X-Publication-Review-Reads')));
  return response.json();
}

async function save(item, data, collection = 'artists') {
  const path = `content/${collection}/${item.id}`;
  const current = (await api(path)).data;
  return (
    await api(
      path,
      {
        _rev: current._rev,
        data: writeData(collection, item, data),
      },
      'PUT',
    )
  ).data;
}

function writeData(collection, item, data) {
  const { data: fields, problems } = convertTypedValues(collection, {
    ...(collection === 'artists' ? { bio_rich: null } : {}),
    ...data,
  });
  assert.deepEqual(problems, [], `Invalid legacy data for ${item.slug}`);
  if (collection === 'distro') delete fields.group;
  if (collection === 'releases' && !parseCatalogNumber(fields.catalog_number))
    fields.catalog_number = legacyReleaseCatalogNumber(item.slug);
  return editorialWriteData(fields);
}

async function openJournal(item) {
  const persist = process.env.PREVIEW_FIXTURE_PERSIST_TO ?? resolve(repository, 'apps/backend/.wrangler/state');
  const dir = resolve(persist, 'v3/d1/miniflare-D1DatabaseObject');
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.sqlite')) continue;
    const path = resolve(dir, file);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const { count } = db
        .prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name IN ('_blackbox_publications', 'ec_artists')")
        .get();
      if (
        count === 2 &&
        db
          .prepare('SELECT 1 FROM ec_artists WHERE id = ? AND (draft_revision_id = ? OR live_revision_id = ?)')
          .get(item.id, item.draftRevisionId ?? item.liveRevisionId, item.draftRevisionId ?? item.liveRevisionId)
      )
        return new DatabaseSync(path, { timeout: 5000 });
    } finally {
      db.close();
    }
  }
  assert.fail('Could not locate the running Local CMS journal.');
}

async function findBySlug(collection, slug) {
  let cursor;
  do {
    const query = new URLSearchParams({ limit: '100' });
    if (cursor) query.set('cursor', cursor);
    const { items, nextCursor } = (await api(`content/${collection}?${query}`)).data;
    const item = items.find((entry) => entry.slug === slug);
    if (item) return item;
    cursor = nextCursor;
  } while (cursor);
}

async function publish(item, saved, extra = [], inspectPreview = async () => {}, previewOnly = []) {
  const started = performance.now();
  const input = {
    id: randomUUID(),
    records: [{ collection: 'artists', recordId: item.id, expectedRevision: saved._rev }, ...extra],
  };
  const review = await api('blackbox/publication-review', { records: input.records });
  assert.equal(review.dependencies.length, 0);
  assert.ok(
    review.entries.every((entry) => entry.issues.length === 0),
    JSON.stringify(review.entries.map(({ collection, recordId, issues }) => ({ collection, recordId, issues }))),
  );
  input.baseline = review.baseline;
  const beforePreview = await api('blackbox/publications');
  const preview = await fetch(`${staff}/_emdash/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EmDash-Request': '1', Origin: staff },
    body: JSON.stringify({
      collection: 'artists',
      id: item.id,
      publication: { records: input.records, baseline: input.baseline },
    }),
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(preview.status, 200, await preview.clone().text());
  const document = await preview.json();
  const rendered = await fetch(document.url);
  assert.equal(rendered.status, 200);
  const html = await rendered.text();
  assert.ok(html.includes(saved.item.data.genre), 'Shared-template publication preview shows selected saved content.');
  if (saved.item.data.bio_rich) {
    assert.match(html, /<strong>Bold description<\/strong>/);
    assert.ok(html.includes('Band website'));
  }
  assert.equal(preview.headers.get('X-Preview-Environment'), 'local');
  const imagePath = html
    .match(/src="([^" ]*(?:\/_preview\/media\/|href=%2F_preview%2Fmedia%2F)[^" ]+)"/)?.[1]
    ?.replaceAll('&amp;', '&');
  assert.ok(imagePath, 'Combined preview uses immutable accepted images');
  const image = await fetch(new URL(imagePath, document.url));
  assert.equal(image.status, 200, 'Accepted image is available through the private review route');
  await image.body?.cancel();
  await inspectPreview(document);
  const release = await fetch(`${staff}/_emdash/preview-release`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: staff, 'X-EmDash-Request': '1' },
    body: JSON.stringify({ context: document.context }),
  });
  assert.equal(release.status, 204);
  assert.deepEqual(await api('blackbox/publications'), beforePreview, 'Review and preview never create a publication');
  if (previewOnly.length) input.records = input.records.filter(({ recordId }) => !previewOnly.includes(recordId));
  const journal = await openJournal(saved.item);
  const trace = `smoke_${input.id.replaceAll('-', '')}`;
  // Capture short stages at the journal write without adding reads or writes to the deployed Worker.
  try {
    journal.exec(`
      CREATE TABLE ${trace} (stage TEXT PRIMARY KEY, at_ms INTEGER);
      CREATE TRIGGER ${trace}_stage AFTER UPDATE OF stage ON _blackbox_publications
      WHEN NEW.environment = 'local' AND NEW.id = '${input.id}'
        AND NEW.stage IN ('preparing', 'verifying', 'confirming')
      BEGIN
        INSERT OR IGNORE INTO ${trace} VALUES (NEW.stage, CAST(unixepoch('subsec') * 1000 AS INTEGER));
      END;
    `);
    await api('blackbox/content-publications', input);
    // Repeat the same request to exercise response-loss recovery without duplicate publication.
    await api('blackbox/content-publications', input);
    while (performance.now() - started < 60000) {
      const publication = await api(`blackbox/publications/${input.id}`);
      assert.notEqual(publication.status, 'failed', JSON.stringify(publication));
      if (publication.status === 'live') {
        const stages = Object.fromEntries(
          journal
            .prepare(`SELECT stage, at_ms FROM ${trace} ORDER BY rowid`)
            .all()
            .map(({ stage, at_ms }) => [stage, at_ms]),
        );
        assert.deepEqual(Object.keys(stages), ['preparing', 'verifying', 'confirming']);
        const stageTimes = { queued: publication.requestedAt, ...stages, live: publication.completedAt };
        console.log(JSON.stringify({ publicationId: input.id, entries: input.records.length, stageTimes }));
        const html = await fetch(`${site}/artists/${item.slug}/`).then((response) => response.text());
        assert.ok(html.includes(saved.item.data.genre));
        if (saved.item.data.bio_rich) {
          assert.match(html, /<strong>Bold description<\/strong>/);
          assert.match(html, /href="https:\/\/example.com\/band"/);
        }
        return Math.round(performance.now() - started);
      }
      await setTimeout(500);
    }
    assert.fail('Publication exceeded 60 seconds.');
  } finally {
    try {
      journal.exec(`DROP TRIGGER IF EXISTS ${trace}_stage; DROP TABLE IF EXISTS ${trace};`);
    } finally {
      journal.close();
    }
  }
}

// Opt-in to the disposable worktree fixture; never edits canonical or hosted commerce storage.
if (process.env.PREVIEW_FIXTURE_PERSIST_TO) {
  const persistTo = resolve(process.env.PREVIEW_FIXTURE_PERSIST_TO);
  assert.ok(persistTo.startsWith(resolve('.codex-artifacts') + sep));
  assert.equal(staff, 'http://127.0.0.1:8799');
  assert.equal(site, 'http://127.0.0.1:4339/blackbox-records');
  const config = JSON.parse(await readFile('apps/backend/dist/server/wrangler.json', 'utf8'));
  assert.equal(config.vars.PRODUCT_ENVIRONMENT, 'LOCAL');
  const storage = resolve('.codex-artifacts/preview-publication-storage.json');
  await writeFile(
    storage,
    JSON.stringify({
      name: 'preview-publication-storage',
      compatibility_date: config.compatibility_date,
      d1_databases: config.d1_databases.filter((binding) => binding.binding === 'COMMERCE_DB'),
    }),
  );
  const require = createRequire(resolve('apps/backend/package.json'));
  const { getPlatformProxy } = await import(pathToFileURL(require.resolve('wrangler')));
  const proxy = await getPlatformProxy({
    configPath: storage,
    persist: { path: resolve(persistTo, 'v3') },
    envFiles: [],
  });
  try {
    const releaseSummary = (await api('content/releases?limit=1')).data.items[0];
    const release = (await api(`content/releases/${releaseSummary.id}`)).data.item;
    const artist = (await api(`content/artists/${release.data.artist}`)).data.item;
    const option = await proxy.env.COMMERCE_DB.prepare(
      "SELECT variantId, storeItemSlug FROM StoreItemOption WHERE sourceKind = 'release' AND sourceId = ? LIMIT 1",
    )
      .bind(release.slug)
      .first();
    assert.ok(option, 'The isolated release has a catalog identity.');
    const newSlug = option.storeItemSlug + '-preview-check';
    const form = new FormData();
    const bytes = await readFile('apps/staff/public/favicon-96x96.png');
    form.set('file', new Blob([bytes], { type: 'image/png' }), 'preview-publication-fixture.png');
    form.set(
      'thumbnail',
      new Blob([await sharp(bytes).resize({ width: 32, height: 32, fit: 'inside' }).png().toBuffer()], {
        type: 'image/png',
      }),
      'thumbnail.png',
    );
    form.set('width', '96');
    form.set('height', '96');
    const uploaded = await fetch(`${staff}/_emdash/api/media`, {
      method: 'POST',
      headers: { Origin: staff, 'X-EmDash-Request': '1' },
      body: form,
    });
    assert.ok([200, 201].includes(uploaded.status), await uploaded.clone().text());
    const imageId = (await uploaded.json()).data.item.id;
    const imageSource = (html) =>
      html
        .match(
          /src="([^" ]*(?:\/_preview\/media\/|href=%2F_preview%2Fmedia%2F|href=%2Fblackbox-records%2Fmedia%2Fcontent%2F)[^" ]+)"/,
        )?.[1]
        ?.replaceAll('&amp;', '&');
    try {
      await proxy.env.COMMERCE_DB.prepare('UPDATE StoreItemOption SET storeItemSlug = ? WHERE variantId = ?')
        .bind(newSlug, option.variantId)
        .run();
      const savedArtist = await save(artist, { ...artist.data, genre: `Related batch ${randomUUID()}` });
      const savedRelease = await save(release, { ...release.data, cover_image: { id: imageId } }, 'releases');
      let previewBytes;
      await publish(
        artist,
        savedArtist,
        [{ collection: 'releases', recordId: release.id, expectedRevision: savedRelease._rev }],
        async (document) => {
          const target = new URL(
            `/blackbox-records/releases/${release.slug}/?__preview=${document.context}`,
            document.url,
          );
          const response = await fetch(target);
          assert.equal(response.status, 200);
          const html = await response.text();
          assert.ok(html.includes(`/store/${newSlug}/`), 'Preview uses the selected Store Item identity.');
          assert.ok(imageSource(html));
          previewBytes = Buffer.from(await (await fetch(new URL(imageSource(html), target))).arrayBuffer());
          assert.deepEqual(previewBytes, bytes, 'Preview uses the newly selected image.');
        },
      );
      const target = `${site}/releases/${release.slug}/`;
      const html = await (await fetch(target)).text();
      assert.ok(html.includes(`/store/${newSlug}/`), 'Published output uses the same Store Item identity.');
      assert.ok(imageSource(html));
      assert.deepEqual(
        Buffer.from(await (await fetch(new URL(imageSource(html), target))).arrayBuffer()),
        previewBytes,
      );
      console.log(
        'Related Artist/Release batch: new media bytes and Store Item identity match actual published output.',
      );
    } finally {
      await proxy.env.COMMERCE_DB.prepare('UPDATE StoreItemOption SET storeItemSlug = ? WHERE variantId = ?')
        .bind(option.storeItemSlug, option.variantId)
        .run();
      const savedArtist = await save(artist, artist.data);
      const savedRelease = await save(release, release.data, 'releases');
      await publish(artist, savedArtist, [
        { collection: 'releases', recordId: release.id, expectedRevision: savedRelease._rev },
      ]);
      assert.ok(
        (await (await fetch(`${site}/releases/${release.slug}/`)).text()).includes(`/store/${option.storeItemSlug}/`),
      );
    }
  } finally {
    await proxy.dispose();
  }
}
const { items } = (await api('content/artists?limit=100')).data;
const artists = items.filter((item) => item.liveRevisionId && !item.draftRevisionId);
assert.ok(artists.length >= 2, 'The smoke needs two published Artists without private drafts.');
const [selected, other] = await Promise.all(
  artists.slice(0, 2).map(async (item) => (await api(`content/artists/${item.id}`)).data.item),
);
const tracklistExamples = [];
const releaseDetails = {
  singles: [{ title: 'Local preview single', url: 'https://example.com/listen' }],
  clips: [{ title: 'Local preview clip', youtube_video_id: '1sp213QHLX0' }],
  body: formattedProse,
  release_date: '2099-01-01',
};
function assertReleaseDetails(html) {
  assert.ok(html.includes('Local opening track'), 'Release details show the authored tracklist.');
  assert.ok(html.indexOf('Local opening track') < html.indexOf('Local closing track'), 'Track order is preserved.');
  assert.ok(html.includes('Side A') && html.includes('Side B'));
  assert.ok(html.includes('A1') && html.includes('B1') && html.includes('3:42'));
  assert.match(html, /<strong>Bold description<\/strong>/);
  assert.match(html, /href="https:\/\/example.com\/band"/);
  assert.match(html, /id="release-description-title"/);
  assert.match(html, /id="release-tracklist-title"/);
  assert.ok(html.indexOf('id="release-description-title"') < html.indexOf('id="release-tracklist-title"'));
}
for (const [collection, slug, storeSlug, tracklist] of [
  [
    'releases',
    'caregivers',
    'caregivers-vinyl',
    {
      format: 'vinyl',
      sides: [
        { label: 'A', tracks: [{ title: 'Local opening track', duration: 222 }] },
        { label: 'B', tracks: [{ title: 'Local closing track' }] },
      ],
    },
  ],
  [
    'distro',
    'adolf-plays-the-jazz-form-follows-function-cd',
    'adolf-plays-the-jazz-form-follows-function-cd',
    { discs: [{ tracks: [{ title: 'Local cello improvisation', duration: 245 }] }] },
  ],
]) {
  const item = await findBySlug(collection, slug);
  assert.ok(item, collection + '/' + slug);
  const original = (await api('content/' + collection + '/' + item.id)).data.item;
  const canRestore = ['new', 'used'].includes(original.data.product_condition);
  tracklistExamples.push({ collection, item: original, storeSlug, tracklist, canRestore });
}
for (const item of [selected, other, ...tracklistExamples.map(({ item }) => item)])
  assert.ok(item.liveRevisionId && !item.draftRevisionId, `Refusing to overwrite an existing draft for ${item.slug}`);
const releaseExample = tracklistExamples.find((example) => example.collection === 'releases');
for (const details of [
  { ...releaseDetails, formats: ['Digital'], tracklist: releaseExample.tracklist },
  { ...releaseDetails, release_date: '2000-01-01', tracklist: releaseExample.tracklist },
  { ...releaseDetails, body: [], tracklist: null },
]) {
  const preview = await fetch(`${staff}/_emdash/preview?view=detail`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-EmDash-Request': '1', Origin: staff },
    body: JSON.stringify({
      collection: 'releases',
      id: releaseExample.item.id,
      slug: releaseExample.item.slug,
      data: writeData('releases', releaseExample.item, { ...releaseExample.item.data, ...details }),
    }),
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(preview.status, 200, await preview.clone().text());
  const document = await preview.json();
  try {
    for (const path of ['releases', 'app-shell-overlay/releases']) {
      const response = await fetch(
        new URL(`/blackbox-records/${path}/${releaseExample.item.slug}/?__preview=${document.context}`, document.url),
      );
      assert.equal(response.status, 200);
      const html = await response.text();
      if (details.tracklist) assertReleaseDetails(html);
      else {
        assert.doesNotMatch(html, /id="release-description-title"|id="release-tracklist-title"/);
        assert.ok(!html.includes('Bold description') && !html.includes('Local opening track'));
      }
    }
  } finally {
    const response = await fetch(`${staff}/_emdash/preview-release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: staff, 'X-EmDash-Request': '1' },
      body: JSON.stringify({ context: document.context }),
    });
    assert.equal(response.status, 204);
  }
}
console.log('Release previews: future/past dates, authored format, empty fields and overlay parity passed.');
// Explicit schema setup on populated Local data must be repeatable and preserve records.
for (let repeat = 0; repeat < 2; repeat++) {
  const response = await fetch(staff + '/_emdash/api/blackbox/catalog-schema', {
    method: 'POST',
    headers: { Origin: staff, 'X-EmDash-Request': '1' },
  });
  assert.equal(response.status, 200, await response.text());
}
for (const example of tracklistExamples) {
  assert.deepEqual(
    (await api('content/' + example.collection + '/' + example.item.id)).data.item.data,
    example.item.data,
  );
}
const marker = `Private draft ${randomUUID()}`;
let primaryError;
const touched = new Map();
async function saveFixture(item, data, collection = 'artists') {
  const saved = await save(item, data, collection);
  touched.set(item.id, { item, collection, draftId: saved.item.draftRevisionId });
  return saved;
}
try {
  await saveFixture(other, { ...other.data, genre: marker });
  const saved = await saveFixture(selected, {
    ...selected.data,
    bio_rich: formattedProse,
    genre: `Publication check ${randomUUID()}`,
  });
  const tracklistRecords = [];
  for (const example of tracklistExamples) {
    const before = await fetch(site + '/store/' + example.storeSlug + '/').then((response) => response.text());
    const edited = await saveFixture(
      example.item,
      {
        ...example.item.data,
        tracklist: example.tracklist,
        // A legacy offer without a condition can be previewed, but its original cannot be republished.
        product_condition: example.canRestore ? example.item.data.product_condition : 'new',
        ...(example.collection === 'releases' ? releaseDetails : {}),
      },
      example.collection,
    );
    tracklistRecords.push({ collection: example.collection, recordId: example.item.id, expectedRevision: edited._rev });
    const privateHtml = await fetch(site + '/store/' + example.storeSlug + '/').then((response) => response.text());
    assert.equal(privateHtml.includes('Local opening track'), before.includes('Local opening track'));
    assert.equal(privateHtml.includes('Local cello improvisation'), before.includes('Local cello improvisation'));
  }
  const previewOnly = tracklistExamples.filter((example) => !example.canRestore).map(({ item }) => item.id);
  const elapsedMs = await publish(
    selected,
    saved,
    tracklistRecords,
    async (document) => {
      for (const example of tracklistExamples) {
        const response = await fetch(
          new URL('/blackbox-records/store/' + example.storeSlug + '/?__preview=' + document.context, document.url),
        );
        assert.equal(response.status, 200);
        const html = await response.text();
        assert.ok(html.includes('Tracklist'));
        assert.ok(html.includes(example.collection === 'distro' ? 'Local cello improvisation' : 'Local opening track'));
        if (example.collection === 'distro') {
          const hasBandcamp = Boolean(example.item.data.bandcamp_embed_url);
          const hasTidal = Boolean(example.item.data.tidal_url);
          if (hasBandcamp || hasTidal) {
            assert.ok(
              html.includes(`data-music-streaming-service-embedded-player-release-id="distro:${example.item.slug}"`),
            );
            if (hasBandcamp)
              assert.ok(html.includes('data-music-streaming-service-embedded-player-bandcamp-embed-url='));
            if (hasTidal) assert.ok(html.includes('data-music-streaming-service-embedded-player-tidal-embed-url='));
          } else {
            assert.doesNotMatch(html, /data-music-streaming-service-embedded-player-release-id="distro:/);
          }
          assert.doesNotMatch(html, /<iframe\b/i, 'Preview keeps provider players inert until Listen is activated.');
        }
        if (example.tracklist.format === 'vinyl') {
          assert.ok(html.includes('Side B'));
          assert.ok(html.includes('B1'));
          const release = await fetch(
            new URL(`/blackbox-records/releases/${example.item.slug}/?__preview=${document.context}`, document.url),
          );
          assert.equal(release.status, 200);
          const releaseHtml = await release.text();
          assertReleaseDetails(releaseHtml);
          assert.ok(releaseHtml.includes('Local preview single'));
          assert.ok(releaseHtml.includes('Local preview clip'));
          assert.ok(releaseHtml.includes('youtube-nocookie.com/embed/1sp213QHLX0'));
        }
      }
    },
    previewOnly,
  );
  for (const example of tracklistExamples.filter((example) => example.canRestore)) {
    const html = await fetch(site + '/store/' + example.storeSlug + '/').then((response) => response.text());
    assert.ok(html.includes(example.collection === 'distro' ? 'Local cello improvisation' : 'Local opening track'));
    if (example.collection === 'distro') {
      const reloaded = (await api(`content/distro/${example.item.id}`)).data.item;
      assert.equal(reloaded.data.bandcamp_embed_url, example.item.data.bandcamp_embed_url);
      assert.equal(reloaded.data.tidal_url, example.item.data.tidal_url);
      if (example.item.data.bandcamp_embed_url || example.item.data.tidal_url) {
        assert.ok(
          html.includes(`data-music-streaming-service-embedded-player-release-id="distro:${example.item.slug}"`),
        );
      } else {
        assert.doesNotMatch(html, /data-music-streaming-service-embedded-player-release-id="distro:/);
      }
      assert.doesNotMatch(html, /<iframe\b/i, 'Published player remains inert until Listen is activated.');
    } else {
      const releaseHtml = await fetch(`${site}/releases/${example.item.slug}/`).then((response) => response.text());
      assertReleaseDetails(releaseHtml);
      assert.ok(releaseHtml.includes('Local preview single'));
      assert.ok(releaseHtml.includes('Local preview clip'));
    }
  }
  const unrelated = await fetch(`${site}/artists/${other.slug}/`).then((response) => response.text());
  assert.ok(!unrelated.includes(marker), 'Unrelated draft leaked to the public site.');
  const second = (await api(`content/artists/${other.id}`)).data;
  const latest = (await api(`content/artists/${selected.id}`)).data;
  const batchRecords = [{ collection: 'artists', recordId: other.id, expectedRevision: second._rev }];
  if (releaseExample.canRestore) {
    const released = await saveFixture(
      releaseExample.item,
      {
        ...releaseExample.item.data,
        ...releaseDetails,
        tracklist: releaseExample.tracklist,
        release_date: '2000-01-01',
      },
      'releases',
    );
    batchRecords.push({ collection: 'releases', recordId: releaseExample.item.id, expectedRevision: released._rev });
  }
  const batchElapsedMs = await publish(selected, latest, batchRecords);
  if (releaseExample.canRestore) {
    for (const path of ['releases', 'app-shell-overlay/releases']) {
      const response = await fetch(`${site}/${path}/${releaseExample.item.slug}/`);
      assert.equal(response.status, 200);
      assertReleaseDetails(await response.text());
    }
  }
  const together = await fetch(`${site}/artists/${other.slug}/`).then((response) => response.text());
  assert.ok(together.includes(marker), 'Selected batch record did not go live.');
  console.log(
    JSON.stringify({
      elapsedMs,
      batchElapsedMs,
      unrelatedDraftPrivate: true,
      idempotency: true,
      reviewCmsReads: reviewCosts,
      combinedPreview: true,
      previewOnly: tracklistExamples.filter((example) => !example.canRestore).map(({ item }) => item.slug),
    }),
  );
} catch (error) {
  primaryError = error;
}

let cleanupError;
try {
  const restored = [];
  let restoredArtist;
  for (const { item, collection, draftId } of touched.values()) {
    const path = `content/${collection}/${item.id}`;
    const current = (await api(path)).data;
    if (current.item.liveRevisionId === item.liveRevisionId) {
      if (!current.item.draftRevisionId) continue;
      assert.equal(current.item.draftRevisionId, draftId, `A different draft exists for ${item.slug}`);
      // Selling-linked entries can reject native discard. Detach exactly the draft this smoke saved.
      const journal = await openJournal((await api(`content/artists/${selected.id}`)).data.item);
      try {
        const cleared = journal
          .prepare(
            `UPDATE ec_${collection} SET draft_revision_id = NULL, version = version + 1
          WHERE id = ? AND live_revision_id = ? AND draft_revision_id = ?`,
          )
          .run(item.id, item.liveRevisionId, draftId);
        assert.equal(Number(cleared.changes), 1, `Could not discard the smoke draft for ${item.slug}`);
      } finally {
        journal.close();
      }
      continue;
    }
    const original = { ...item.data };
    if (collection !== 'artists') original.tracklist ??= null;
    if (collection === 'releases') {
      original.singles ??= [];
      original.clips ??= [];
      original.body ??= [];
    }
    const saved = await save(item, original, collection);
    if (item.id === selected.id) restoredArtist = saved;
    else restored.push({ collection, recordId: item.id, expectedRevision: saved._rev });
  }
  if (restoredArtist) await publish(selected, restoredArtist, restored);
  else assert.equal(restored.length, 0, 'Fixture publication changed entries without the selected Artist.');
  for (const { item, collection } of touched.values()) {
    const restored = (await api(`content/${collection}/${item.id}`)).data.item;
    assert.equal(restored.draftRevisionId, null, `Smoke draft remains for ${item.slug}`);
    const editedFields =
      collection === 'artists'
        ? ['genre', 'bio_rich']
        : ['tracklist', 'product_condition', ...Object.keys(releaseDetails)];
    for (const field of editedFields) {
      const empty = ['singles', 'clips', 'body'].includes(field) ? [] : null;
      assert.deepEqual(restored.data[field] ?? empty, item.data[field] ?? empty, `${item.slug}.${field}`);
    }
  }
} catch (error) {
  cleanupError = error;
}

if (primaryError) {
  if (cleanupError) {
    console.error('Local publication smoke cleanup failed after the original failure:', cleanupError);
  }
  throw primaryError;
}
if (cleanupError) {
  throw cleanupError;
}

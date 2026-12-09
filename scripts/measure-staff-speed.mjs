import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({
  options: {
    'base-url': { type: 'string', default: 'http://127.0.0.1:8787' },
    enforce: { type: 'boolean', default: false },
  },
});
const baseUrl = new URL(values['base-url']).origin;
const repo = fileURLToPath(new URL('../', import.meta.url));
const recordId = '01M2G9GBYXTH2PTFD62XBRFKNP';
const screens = [
  { name: 'Overview', path: '/', ready: '.overview-todo-title' },
  { name: 'Review changes', path: '/review/', ready: '.rv-row' },
  { name: 'Stock', path: '/stock/', ready: '.inventory-row[data-staff-row]', group: 'Shop' },
  { name: 'Orders', path: '/orders/', ready: '.order-row[data-staff-row]', group: 'Shop' },
  { name: 'Releases list', path: '/content/?collection=releases', ready: '.lst-row-link', group: 'Catalog' },
  {
    name: 'Record page',
    path: `/content/?collection=releases&id=${recordId}`,
    ready: '.rec-title h1',
    link: `a.lst-row-link[data-staff-row="${recordId}"]`,
  },
];
const targets = {
  cold: { contentMs: 500, settledMs: 1000 },
  warm: { contentMs: 500, settledMs: 1000 },
  unseen: { contentMs: 300, settledMs: 500 },
  seen: { contentMs: 100, settledMs: 300 },
};
const viewport = { width: 1280, height: 720 };
const timeoutMs = 20_000;
const quietMs = 750;

function isDataRead(request) {
  const { origin, pathname } = new URL(request.url());
  return (
    origin === baseUrl &&
    request.method() === 'GET' &&
    request.resourceType() !== 'image' &&
    (pathname.startsWith('/_emdash/api/') || pathname.startsWith('/api/internal/'))
  );
}

async function measure(page, screen, mode, run) {
  const transition = mode === 'unseen' || mode === 'seen';
  const result = { run, mode, screen: screen.name, contentMs: null, settledMs: null, dataReads: 0 };
  const url = new URL(screen.path, baseUrl);
  const pending = new Set();
  let lastReadAt;
  let lastEventAt;
  function onRequest(request) {
    if (!isDataRead(request)) return;
    pending.add(request);
    result.dataReads++;
    lastEventAt = performance.now();
  }
  function onFinished(request) {
    if (!pending.delete(request)) return;
    lastReadAt = lastEventAt = performance.now();
  }
  function onFailed(request) {
    if (!pending.delete(request)) return;
    lastEventAt = performance.now();
    result.failedReads ??= [];
    result.failedReads.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText });
  }

  let beforeDocument;
  try {
    const link = page
      .locator(screen.link ?? `a.staff-side-link[href="${screen.path}"]`)
      .filter({ visible: true })
      .first();
    if (transition) {
      if (screen.group) {
        const folded = page
          .getByRole('button', { name: screen.group, exact: true })
          .and(page.locator('[aria-expanded="false"]'));
        if (await folded.isVisible()) await folded.click();
      }
      await link.click({ trial: true });
      beforeDocument = await page.evaluate(() => performance.timeOrigin);
    }

    page.on('request', onRequest);
    page.on('requestfinished', onFinished);
    page.on('requestfailed', onFailed);
    const startedAt = performance.now();
    lastReadAt = lastEventAt = startedAt;
    if (transition) {
      await link.click({ noWaitAfter: true });
    } else {
      const response = await page.goto(url.href, { waitUntil: 'commit' });
      if (!response?.ok()) throw new Error(`Page returned HTTP ${response?.status()}`);
    }
    await page.waitForURL(
      (current) =>
        current.origin === url.origin &&
        current.pathname === url.pathname &&
        [...url.searchParams].every(([key, value]) => current.searchParams.get(key) === value),
      { waitUntil: 'commit' },
    );
    if (transition) result.documentReloaded = beforeDocument !== (await page.evaluate(() => performance.timeOrigin));
    await page.locator(screen.ready).first().waitFor({ state: 'visible' });
    const readyAt = performance.now();
    result.contentMs = Math.round(readyAt - startedAt);

    // Allow delayed reads to start without adding the observation window to the reported time.
    while (pending.size || performance.now() - Math.max(readyAt, lastEventAt) < quietMs) {
      if (performance.now() - readyAt > timeoutMs) throw new Error('Staff data reads did not settle');
      await delay(50);
    }
    result.settledMs = Math.round(lastReadAt - startedAt);
  } catch (error) {
    result.error = error.message;
  } finally {
    page.off('request', onRequest);
    page.off('requestfinished', onFinished);
    page.off('requestfailed', onFailed);
  }
  return result;
}

function git(...args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
}

function workingTree() {
  return {
    head: git('rev-parse', 'HEAD'),
    runtimeChanges: git('status', '--short', '--', 'apps/backend', 'apps/staff', 'libs', 'packages'),
  };
}

async function directRuns(browser, results) {
  const warm = await browser.newContext({ viewport });
  try {
    for (const [mode, groups] of [
      ['cold', [1, 2, 3]],
      ['warmup', [0]],
      ['warm', [1, 2, 3]],
    ]) {
      for (const run of groups) {
        console.error(`Measuring Staff screens (${mode}${run ? ` ${run}/3` : ''})`);
        for (const screen of screens) {
          const context = mode === 'cold' ? await browser.newContext({ viewport }) : warm;
          try {
            const page = await context.newPage();
            page.setDefaultTimeout(timeoutMs);
            const result = await measure(page, screen, mode, run);
            await page.close();
            if (mode !== 'warmup' || result.error) results.push(result);
          } finally {
            if (mode === 'cold') await context.close();
          }
        }
      }
    }
  } finally {
    await warm.close();
  }
}

async function movementRun(browser, results) {
  console.error('Measuring Staff navigation');
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    const initial = await measure(page, screens[0], 'warmup', 0);
    if (initial.error) results.push(initial);
    // Visit Review changes from Overview. The record editor opens its own review when this link is clicked.
    for (const mode of ['unseen', 'seen']) {
      const route = mode === 'unseen' ? screens.slice(1) : screens;
      for (const screen of route) {
        results.push(await measure(page, screen, mode, 1));
      }
    }
  } finally {
    await context.close();
  }
}

const startedAt = new Date();
const sourceAtStart = workingTree();
const browser = await chromium.launch();
const results = [];
const browserVersion = browser.version();
try {
  await directRuns(browser, results);
  await movementRun(browser, results);
} finally {
  await browser.close();
}

const violations = [];
for (const result of results) {
  const target = targets[result.mode];
  if (result.error) {
    violations.push({ ...result, check: 'measurement' });
    continue;
  }
  for (const field of ['contentMs', 'settledMs']) {
    if (result[field] > target[field]) violations.push({ ...result, check: field, limit: target[field] });
  }
  if (result.dataReads > 1) violations.push({ ...result, check: 'dataReads', limit: 1 });
  if (result.documentReloaded) violations.push({ ...result, check: 'documentReloaded' });
}

const sourceAtEnd = workingTree();
const outputDirectory = join(repo, '.codex-artifacts', 'staff-speed');
const output = join(outputDirectory, `${startedAt.toISOString().replaceAll(':', '-')}.json`);
await mkdir(outputDirectory, { recursive: true });
await writeFile(
  output,
  `${JSON.stringify({ baseUrl, viewport, browserVersion, startedAt, sourceAtStart, sourceAtEnd, results, violations }, null, 2)}\n`,
);
console.log(output);
console.log(`${results.length} measurements, ${violations.length} violations`);
if (results.some((result) => result.error) || (values.enforce && violations.length)) process.exitCode = 1;

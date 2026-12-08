import { env } from 'cloudflare:workers';
import { applyD1Migrations } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';

import { PrismaOrderStateRepository, createPrismaClient, readStaffOrderSummaryRows } from './';
import { PrismaStockRepository } from './prisma-stock-repository';
import { athensToday } from '../../../domain/commerce';
import { D1OrderDispatchRepository } from '../d1-order-dispatch-repository';

it('keeps the active queue bounded after migrating older shipped orders', async ({ task }) => {
  const db = env.TEST_MIGRATION_DB;
  const migrationIndex = env.TEST_MIGRATIONS.findIndex(({ name }) => name.startsWith('0044_'));
  expect(migrationIndex).toBeGreaterThan(0);
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, migrationIndex));
  const oldPaidAt = '2024-01-01T10:00:00.000Z';
  const paidAt = '2026-10-12T10:00:00.000Z';
  await db.batch([
    db
      .prepare(
        `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 1200)
      INSERT INTO "CheckoutOrder" ("id", "storeItemSlug", "variantId", "checkoutExpiresAt",
        "status", "statusUpdatedAt", "paidAt", "createdAt", "updatedAt")
      SELECT printf('history-%04d', n), 'record', 'variant_record', ?1, 'paid', ?1, ?1, ?1, ?1 FROM seq`,
      )
      .bind(oldPaidAt),
    db.prepare(`INSERT INTO "OrderDispatch" ("orderId", "shippedAt", "updatedAt", "updatedBy")
      SELECT "id", CASE WHEN "id" <> 'history-1200' THEN "paidAt" END, "paidAt", 'operator@example.com'
      FROM "CheckoutOrder"`),
    db
      .prepare(
        `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 105)
      INSERT INTO "CheckoutOrder" ("id", "storeItemSlug", "variantId", "checkoutExpiresAt",
        "status", "statusUpdatedAt", "paidAt", "createdAt", "updatedAt")
      SELECT printf('active-%03d', n), 'record', 'variant_record', ?1,
        CASE WHEN n <= 52 THEN 'paid' ELSE 'needs_review' END, ?1, ?1, ?1, ?1 FROM seq`,
      )
      .bind(paidAt),
    db
      .prepare(
        `WITH line(n) AS (VALUES (1), (2), (3))
      INSERT INTO "CheckoutOrderLine" ("id", "orderId", "storeItemSlug", "variantId", "quantity", "createdAt", "preorderStartedAt")
      SELECT o."id" || '-' || line.n, o."id", 'record', 'variant_' || line.n, 1, ?1,
        CASE WHEN line.n = 1 AND o."id" LIKE '%1' THEN ?1 END
      FROM "CheckoutOrder" AS o CROSS JOIN line WHERE o."id" GLOB 'active-*' AND o."status" = 'paid'`,
      )
      .bind(paidAt),
    db
      .prepare(
        `INSERT INTO "Stock" ("id", "variantId", "quantity", "onlineQuantity", "updatedAt",
        "preorderStartedAt", "preorderShipDate")
      VALUES ('active-stock', 'variant_1', 1, 1, ?1, ?1, '2026-10-14')`,
      )
      .bind(paidAt),
  ]);
  const migration = env.TEST_MIGRATIONS[migrationIndex]!;
  const migrated = await db.batch(migration.queries.map((sql) => db.prepare(sql)));
  expect(migrated[1]?.meta.changes).toBe(1199);
  expect(
    await db.prepare('SELECT COUNT(*) AS count FROM "CheckoutOrder" WHERE "dispatchShipped" = 1').first('count'),
  ).toBe(1199);

  const statements: string[] = [];
  const usage: { rowsRead: number; rowsWritten: number }[] = [];
  const summary = await readStaffOrderSummaryRows(
    {
      prepare(sql) {
        statements.push(sql);
        return db.prepare(sql);
      },
      async batch<T>(queries: D1PreparedStatement[]) {
        const results = await db.batch<T>(queries);
        usage.push(...results.map(({ meta }) => ({ rowsRead: meta.rows_read, rowsWritten: meta.rows_written })));
        return results;
      },
    },
    '2026-10-13',
  );
  expect(summary.candidates).toHaveLength(50);
  expect(summary.candidates[0]).toMatchObject({ paidAt: oldPaidAt, bucket: 'ready' });
  expect(summary.candidates.filter(({ bucket }) => bucket === 'waiting')).toHaveLength(5);
  expect(summary).toMatchObject({ morePaid: true, needsReview: 50, moreNeedsReview: true });
  const plan = await Promise.all(
    statements.map(async (sql) => {
      const { results } = await db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .bind(...Array.from(sql.matchAll(/\?/g), () => null))
        .all<{ detail: string }>();
      return results.map(({ detail }) => detail);
    }),
  );
  expect(plan[0]?.join('\n')).toMatch(/CheckoutOrder_staff_todo_idx/);
  expect(plan[0]?.join('\n')).toMatch(/CheckoutOrderLine_orderId/);
  expect(plan[0]?.join('\n')).toMatch(/Stock_variantId_key/);
  expect(plan[1]?.join('\n')).toMatch(/CheckoutOrder_status_createdAt_idx/);
  expect(usage.reduce((total, { rowsRead }) => total + rowsRead, 0)).toBeLessThan(800);
  expect(usage.every(({ rowsWritten }) => rowsWritten === 0)).toBe(true);
  Object.assign(task.meta, {
    staffOrderSummary: { usage, plan, shippedHistory: 1199, paid: 53, needsReview: 53 },
    staffOrderMigration: migrated.map(({ meta }) => ({
      rowsRead: meta.rows_read,
      rowsWritten: meta.rows_written,
      changes: meta.changes,
    })),
  });
});

it('classifies a matching open cycle once and bounds unclassified legacy orders at Athens midnight', async () => {
  const prisma = createPrismaClient(env);
  const createdAt = new Date('2026-10-10T00:00:00.000Z');
  const cycle = createdAt.toISOString();
  const ids = ['legacy', 'month', 'rollover', 'stale'];
  try {
    await prisma.checkoutOrder.createMany({
      data: ids.map((id) => ({
        id,
        status: 'paid',
        statusUpdatedAt: createdAt,
        storeItemSlug: 'record',
        variantId: 'variant_current',
        checkoutExpiresAt: createdAt,
        paidAt: createdAt,
        createdAt,
      })),
    });
    await prisma.stock.createMany({
      data: [
        { id: 'exact-a', variantId: 'variant_exact_a', preorderShipDate: '2026-10-13' },
        { id: 'exact-b', variantId: 'variant_exact_b', preorderShipDate: '2026-10-13' },
        { id: 'month', variantId: 'variant_month', preorderShipMonth: '2025-01' },
      ].map((row) => ({ ...row, preorderStartedAt: cycle, onlineQuantity: 0, quantity: 0 })),
    });
    await env.COMMERCE_DB.prepare(
      `
      WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 102)
      INSERT INTO "CheckoutOrderLine" ("id", "orderId", "storeItemSlug", "variantId", "quantity", "createdAt")
      SELECT 'legacy-' || n, 'legacy', 'record', 'variant_legacy_' || n, 1, ? FROM seq
    `,
    )
      .bind(cycle)
      .run();
    await prisma.checkoutOrderLine.createMany({
      data: [
        { orderId: 'rollover', variantId: 'variant_exact_a', preorderStartedAt: cycle },
        { orderId: 'rollover', variantId: 'variant_exact_b', preorderStartedAt: cycle },
        { orderId: 'month', variantId: 'variant_month', preorderStartedAt: cycle },
        { orderId: 'stale', variantId: 'variant_month', preorderStartedAt: '2026-09-10T00:00:00.000Z' },
      ].map((row) => ({
        ...row,
        id: `${row.orderId}-${row.variantId}`,
        storeItemSlug: 'record',
        quantity: 1,
        createdAt,
      })),
    });
    const bucket = async (now: string) => {
      const { candidates } = await readStaffOrderSummaryRows(env.COMMERCE_DB, athensToday(new Date(now)));
      return candidates.map(({ bucket }) => bucket);
    };
    await expect(bucket('2026-10-12T20:59:59Z')).resolves.toEqual(['unclassified', 'waiting', 'waiting', 'ready']);
    await expect(bucket('2026-10-12T21:00:00Z')).resolves.toEqual(['unclassified', 'waiting', 'ready', 'ready']);
  } finally {
    await prisma.$disconnect();
  }
});

it('returns an empty awaiting page without querying orders when there are no open cycles', async () => {
  const prisma = createPrismaClient(env);
  const stocks = vi.spyOn(prisma.stock, 'findMany').mockResolvedValueOnce([]);
  const query = vi.spyOn(prisma.checkoutOrder, 'findMany');
  try {
    await expect(
      new PrismaOrderStateRepository(prisma).listRecent({ limit: 25, awaitingStock: true }),
    ).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
  } finally {
    stocks.mockRestore();
    query.mockRestore();
    await prisma.$disconnect();
  }
});

it('filters paid open-cycle lines before pagination and combines search and notification filters', async () => {
  const prisma = createPrismaClient(env);
  const orders = new PrismaOrderStateRepository(prisma);
  const stocks = new PrismaStockRepository(prisma);
  const createdAt = new Date('2026-09-17T00:00:00Z');
  const cycle = '2026-09-01T00:00:00.000Z';
  try {
    await prisma.stock.createMany({
      data: [
        {
          id: 'await-stock-month',
          variantId: 'variant_await_month',
          preorderStartedAt: cycle,
          preorderShipMonth: '2000-01',
        },
        {
          id: 'await-stock-date',
          variantId: 'variant_await_date',
          preorderStartedAt: cycle,
          preorderShipDate: '2099-11-20',
        },
        {
          id: 'await-stock-passed',
          variantId: 'variant_await_passed',
          preorderStartedAt: cycle,
          preorderShipDate: '2000-01-01',
        },
        {
          id: 'await-stock-today',
          variantId: 'variant_await_today',
          preorderStartedAt: cycle,
          preorderShipDate: athensToday(),
        },
        { id: 'await-stock-ended', variantId: 'variant_await_ended' },
      ].map((stock) => ({ ...stock, quantity: 0, onlineQuantity: 0 })),
    });
    const cases = [
      { suffix: 'a', variantId: 'variant_await_month', startedAt: cycle, status: 'paid' },
      { suffix: 'b', variantId: 'variant_await_month', startedAt: cycle, status: 'paid' },
      { suffix: 'c', variantId: 'variant_await_month', startedAt: cycle, status: 'paid' },
      { suffix: 'd', variantId: 'variant_await_month', startedAt: cycle, status: 'pending_payment' },
      { suffix: 'e', variantId: 'variant_await_month', startedAt: '2026-08-01T00:00:00.000Z', status: 'paid' },
      { suffix: 'f', variantId: 'variant_await_month', startedAt: null, status: 'paid' },
      { suffix: 'g', variantId: 'variant_await_passed', startedAt: cycle, status: 'paid' },
      { suffix: 'h', variantId: 'variant_await_ended', startedAt: cycle, status: 'paid' },
      { suffix: 'i', variantId: 'variant_await_date', startedAt: cycle, status: 'paid' },
      { suffix: 'j', variantId: 'variant_await_today', startedAt: cycle, status: 'paid' },
    ] as const;
    await prisma.checkoutOrder.createMany({
      data: cases.map((row) => ({
        id: `await-order-${row.suffix}`,
        storeItemSlug: 'await-title',
        variantId: 'variant_ordinary_primary',
        checkoutSessionId: `cs_test_await_${row.suffix}`,
        checkoutExpiresAt: createdAt,
        createdAt,
        status: row.status,
        statusUpdatedAt: createdAt,
        recipientName: 'Await Customer',
      })),
    });
    await prisma.checkoutOrderLine.createMany({
      data: cases.map((row) => ({
        id: `await-line-${row.suffix}`,
        orderId: `await-order-${row.suffix}`,
        storeItemSlug: 'await-title',
        variantId: row.variantId,
        preorderStartedAt: row.startedAt,
        quantity: 1,
        createdAt,
      })),
    });
    await prisma.paidOrderDelivery.create({
      data: {
        orderId: 'await-order-a',
        kind: 'shopper_confirmation',
        status: 'needs_review',
        needsReviewAt: createdAt,
      },
    });
    expect((await stocks.listOpenPreorders()).map((stock) => stock.variantId)).toEqual(
      expect.arrayContaining(['variant_await_month', 'variant_await_date']),
    );
    const openVariants = (await stocks.listOpenPreorders()).map((stock) => stock.variantId);
    for (const variant of ['variant_await_passed', 'variant_await_today', 'variant_await_ended']) {
      expect(openVariants).not.toContain(variant);
    }
    const first = await orders.listRecent({ limit: 2, awaitingStock: true, q: 'Await Customer' });
    expect(first.map((order) => order.id)).toEqual(['await-order-i', 'await-order-c']);
    const last = first.at(-1)!;
    expect(
      (
        await orders.listRecent({
          limit: 2,
          awaitingStock: true,
          q: 'Await Customer',
          cursor: { createdAt: last.createdAt, id: last.id },
        })
      ).map((order) => order.id),
    ).toEqual(['await-order-b', 'await-order-a']);
    expect(
      (
        await orders.listRecent({ limit: 1, awaitingStock: true, q: 'Await Customer', notification: 'needs_review' })
      ).map((order) => order.id),
    ).toEqual(['await-order-a']);
    await expect(orders.listRecent({ limit: 25, awaitingStock: true, status: 'pending_payment' })).resolves.toEqual([]);
    // A new cycle cannot flag lines from the previous pre-order.
    await prisma.stock.update({
      where: { variantId: 'variant_await_month' },
      data: { preorderStartedAt: '2026-10-01T00:00:00.000Z' },
    });
    expect(
      (await orders.listRecent({ limit: 25, awaitingStock: true, q: 'Await Customer' })).map((order) => order.id),
    ).toEqual(['await-order-i']);
    await prisma.stock.update({
      where: { variantId: 'variant_await_date' },
      data: { preorderStartedAt: null, preorderShipDate: null },
    });
    await expect(orders.listRecent({ limit: 25, awaitingStock: true, q: 'Await Customer' })).resolves.toEqual([]);
  } finally {
    await prisma.$disconnect();
  }
});

it('has the order pagination index', async () => {
  const { results } = await env.COMMERCE_DB.prepare('PRAGMA index_list("CheckoutOrder")').all<{ name: string }>();
  expect(results.map(({ name }) => name)).toContain('CheckoutOrder_createdAt_id_idx');
});

it('searches all matching orders before cursor pagination, including email filters and tied dates', async () => {
  const prisma = createPrismaClient(env);
  const orders = new PrismaOrderStateRepository(prisma);
  const createdAt = new Date('2026-09-17T00:00:00Z');
  try {
    await prisma.checkoutOrder.createMany({
      data: ['a', 'b', 'c'].map((suffix) => ({
        id: `search-order-${suffix}`,
        storeItemSlug: 'search-title',
        variantId: 'variant_search',
        checkoutSessionId: `cs_test_search_${suffix}`,
        checkoutExpiresAt: createdAt,
        createdAt,
        status: 'paid' as const,
        statusUpdatedAt: createdAt,
        recipientName: 'Search Customer',
        shopperEmail: `search-${suffix}@example.com`,
        stripePaymentIntentId: `pi_search_${suffix}`,
      })),
    });
    await prisma.paidOrderDelivery.create({
      data: {
        orderId: 'search-order-a',
        kind: 'shopper_confirmation',
        status: 'needs_review',
        needsReviewAt: createdAt,
      },
    });
    const first = await orders.listRecent({ limit: 2, status: 'paid', q: 'Search Customer' });
    expect(first.map(({ id }) => id)).toEqual(['search-order-c', 'search-order-b']);
    const last = first.at(-1)!;
    expect(
      (
        await orders.listRecent({
          limit: 2,
          status: 'paid',
          q: 'Search Customer',
          cursor: { createdAt: last.createdAt, id: last.id },
        })
      ).map(({ id }) => id),
    ).toEqual(['search-order-a']);
    expect(
      (await orders.listRecent({ limit: 1, status: 'paid', q: 'Search Customer', notification: 'needs_review' })).map(
        ({ id }) => id,
      ),
    ).toEqual(['search-order-a']);
    for (const q of ['search-a@example.com', 'pi_search_a', 'cs_test_search_a', 'search-order-a']) {
      expect((await orders.listRecent({ limit: 1, status: null, q }))[0]?.id).toBe('search-order-a');
    }
  } finally {
    await prisma.$disconnect();
  }
});

it('lists paid orders without a current shipped mark', async () => {
  const prisma = createPrismaClient(env);
  const orders = new PrismaOrderStateRepository(prisma);
  const dispatches = new D1OrderDispatchRepository(env.COMMERCE_DB);
  const createdAt = new Date('2026-10-13T00:00:00Z');
  try {
    await prisma.checkoutOrder.createMany({
      data: (['open', 'shipped', 'undone', 'unpaid'] as const).map((suffix) => ({
        id: `dispatch-order-${suffix}`,
        storeItemSlug: 'dispatch-title',
        variantId: 'variant_dispatch',
        checkoutExpiresAt: createdAt,
        createdAt,
        status: suffix === 'unpaid' ? ('not_paid' as const) : ('paid' as const),
        statusUpdatedAt: createdAt,
        recipientName: 'Dispatch Customer',
      })),
    });
    const mark = { shipped: true, expectedShipped: false, operatorEmail: 'a@example.com', at: createdAt };
    await dispatches.set({ ...mark, orderId: 'dispatch-order-shipped' });
    await dispatches.set({ ...mark, orderId: 'dispatch-order-undone' });
    await dispatches.set({ ...mark, orderId: 'dispatch-order-undone', shipped: false, expectedShipped: true });
    const ids = (await orders.listRecent({ limit: 25, q: 'Dispatch Customer', notShipped: true })).map(({ id }) => id);
    expect(ids.sort()).toEqual(['dispatch-order-open', 'dispatch-order-undone']);
    await expect(orders.listRecent({ limit: 25, notShipped: true, status: 'not_paid' })).resolves.toEqual([]);
  } finally {
    await prisma.$disconnect();
  }
});

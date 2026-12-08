import { env } from 'cloudflare:workers';
import { expect, it, vi } from 'vitest';
import { readStaffOrderSummary, readStaffRecentlyShipped } from './index';

it('distinguishes confirmed empty, unconfirmed, and the oldest shipping candidate', async () => {
  const db = env.COMMERCE_DB;
  const now = new Date('2026-10-14T06:00:00.000Z');
  const read = () => readStaffOrderSummary(env, now);
  const exact = (count: number) => ({ total: true, count });
  const lowerBound = (atLeast: number) => ({ total: false, atLeast });
  await expect(read()).resolves.toEqual({
    toShip: { kind: 'empty' },
    waitingForStock: exact(0),
    needsReview: exact(0),
  });

  const insert = db.prepare(`INSERT INTO "CheckoutOrder" ("id", "status", "variantId", "storeItemSlug",
    "checkoutExpiresAt", "statusUpdatedAt", "createdAt", "updatedAt", "paidAt")
    VALUES (?1, 'paid', 'variant_record', 'record', ?2, ?2, ?2, ?2, ?3)`);
  const unknownAt = '2026-10-10T00:00:00.000Z';
  const readyAt = '2026-10-11T00:00:00.000Z';
  await db.batch([
    insert.bind('legacy', unknownAt, unknownAt),
    db
      .prepare(
        `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 101)
      INSERT INTO "CheckoutOrderLine" ("id", "orderId", "storeItemSlug", "variantId", "quantity", "createdAt")
      SELECT 'line-' || n, 'legacy', 'record', 'variant_' || n, 1, ? FROM seq`,
      )
      .bind(unknownAt),
  ]);
  await expect(read()).resolves.toEqual({
    toShip: { kind: 'unconfirmed' },
    waitingForStock: lowerBound(0),
    needsReview: exact(0),
  });

  await insert.bind('ready', readyAt, readyAt).run();
  await expect(read()).resolves.toEqual({
    toShip: { kind: 'ready', count: lowerBound(1), oldest: { kind: 'unknown' } },
    waitingForStock: lowerBound(0),
    needsReview: exact(0),
  });

  await db.prepare('UPDATE "CheckoutOrder" SET "paidAt" = ? WHERE "id" = \'legacy\'').bind(now.toISOString()).run();
  await expect(read()).resolves.toEqual({
    toShip: { kind: 'ready', count: lowerBound(1), oldest: { kind: 'known', paidAt: readyAt } },
    waitingForStock: lowerBound(0),
    needsReview: exact(0),
  });

  await db.batch([
    insert.bind('no-paid-at', now.toISOString(), null),
    db
      .prepare(
        `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 51)
      INSERT INTO "CheckoutOrder" ("id", "status", "variantId", "storeItemSlug",
        "checkoutExpiresAt", "statusUpdatedAt", "createdAt", "updatedAt")
      SELECT 'review-' || n, 'needs_review', 'variant_record', 'record', ?1, ?1, ?1, ?1 FROM seq`,
      )
      .bind(readyAt),
  ]);
  await expect(read()).resolves.toEqual({
    toShip: { kind: 'ready', count: lowerBound(2), oldest: { kind: 'unknown' } },
    waitingForStock: lowerBound(0),
    needsReview: lowerBound(50),
  });
});

it('groups simultaneous shipment marks and caps the dispatch and email reads', async ({ task }) => {
  const db = env.COMMERCE_DB;
  const shippedAt = '2026-12-07T12:00:00.000Z';
  const older = '2026-12-07T11:00:00.000Z';
  await db.batch([
    db
      .prepare(
        `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 135)
      INSERT INTO "CheckoutOrder" ("id", "status", "variantId", "storeItemSlug",
        "checkoutExpiresAt", "statusUpdatedAt", "createdAt", "updatedAt", "paidAt")
      SELECT 'shipped-' || n, 'paid', 'variant_record', 'record', ?1, ?1, ?1, ?1, ?1 FROM seq`,
      )
      .bind(older),
    db
      .prepare(
        `INSERT INTO "OrderDispatch" ("orderId", "shippedAt", "updatedAt", "updatedBy")
      SELECT "id", CASE WHEN "id" IN ('shipped-1', 'shipped-2', 'shipped-3') THEN ?1
        WHEN "id" = 'shipped-4' THEN NULL ELSE ?2 END, ?1,
        CASE WHEN "id" = 'shipped-3' THEN 'other@example.com' ELSE 'label@example.com' END
      FROM "CheckoutOrder" WHERE "id" GLOB 'shipped-*'`,
      )
      .bind(shippedAt, older),
    db
      .prepare(
        `INSERT INTO "PaidOrderDelivery" ("id", "orderId", "kind", "status", "nextAttemptAt", "createdAt", "updatedAt", "deliveredAt")
      VALUES ('shipping-delivered', 'shipped-1', 'shopper_shipping', 'delivered', NULL, ?1, ?1, ?1),
        ('shipping-pending', 'shipped-2', 'shopper_shipping', 'pending', ?1, ?1, ?1, NULL),
        ('unrelated-email', 'shipped-3', 'shopper_confirmation', 'delivered', NULL, ?1, ?1, ?1)`,
      )
      .bind(shippedAt),
  ]);
  const rows: { rowsRead: number; rowsWritten: number }[] = [];
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, 'prepare').mockImplementation((sql) => {
    const statement = prepare(sql);
    const bind = statement.bind.bind(statement);
    vi.spyOn(statement, 'bind').mockImplementation((...values: unknown[]) => {
      const bound = bind(...values);
      const all = bound.all.bind(bound);
      vi.spyOn(bound, 'all').mockImplementation(async () => {
        const result = await all();
        rows.push({ rowsRead: result.meta.rows_read, rowsWritten: result.meta.rows_written });
        return result;
      });
      return bound;
    });
    return statement;
  });
  try {
    await expect(readStaffRecentlyShipped(env, 2)).resolves.toEqual([
      { kind: 'orders_shipped', finishedAt: shippedAt, orderCount: 2, shippingEmail: 'partly_delivered' },
      { kind: 'orders_shipped', finishedAt: shippedAt, orderCount: 1, shippingEmail: 'not_delivered' },
    ]);
    await expect(readStaffRecentlyShipped(env, 5)).rejects.toThrow('Shipment group exceeds the read limit.');
    expect(rows).toHaveLength(2);
    expect(rows.every(({ rowsRead, rowsWritten }) => rowsRead <= 54 && rowsWritten === 0)).toBe(true);
    Object.assign(task.meta, { staffOrderSummary: { read: 'recentlyShipped', usage: rows } });
  } finally {
    spy.mockRestore();
  }
});

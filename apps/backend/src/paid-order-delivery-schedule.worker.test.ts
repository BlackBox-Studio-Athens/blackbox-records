import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as orderDelivery from './application/commerce/orders';
import { runPaidOrderDeliverySchedule } from './application/commerce/orders/run-paid-order-delivery-schedule';
import { productEnvironmentProfiles, type AppBindings } from './platform/env';

const getBooleanValue: NonNullable<AppBindings['FLAGS']>['getBooleanValue'] = () => {
  throw new Error('Flagship unavailable');
};
const unavailableFlags = { getBooleanValue } as NonNullable<AppBindings['FLAGS']>;

const scheduledAt = new Date('2026-09-01T10:30:00.000Z');
const idleAlertSummary: orderDelivery.AvailabilityAlertDrainSummary = {
  budgetExhausted: false,
  deliveredCount: 0,
  droppedCount: 0,
  expiredCount: 0,
  leaseLostCount: 0,
  rescheduledCount: 0,
  unnamedCount: 0,
};

afterEach(() => vi.restoreAllMocks());

describe('paid order delivery schedule', () => {
  it('omits all four completion summaries on an empty tick', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await expect(runPaidOrderDeliverySchedule(env, scheduledAt)).resolves.toEqual([]);

    expect(info.mock.calls.map(([record]) => record.event)).not.toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^(paid_order_delivery|preorder_estimate_notice|withdrawal_delivery|availability_alert)_schedule_outcome$/,
        ),
      ]),
    );
  });

  it('logs a withdrawal delivery when one was processed', async () => {
    vi.spyOn(orderDelivery, 'drainWithdrawalDeliveries').mockResolvedValueOnce(1);
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await runPaidOrderDeliverySchedule(env, scheduledAt);

    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'withdrawal_delivery_schedule_outcome',
        processedCount: 1,
        status: 'completed',
      }),
    );
  });

  it.each([
    ['delivery', { deliveredCount: 1 }],
    ['drop', { droppedCount: 1 }],
    ['expiration', { expiredCount: 1 }],
    ['lost lease', { leaseLostCount: 1 }],
    ['retry', { rescheduledCount: 1 }],
    ['missing item name', { unnamedCount: 1 }],
    ['budget exhaustion', { budgetExhausted: true }],
  ] satisfies [string, Partial<orderDelivery.AvailabilityAlertDrainSummary>][])(
    'logs an alert summary for %s alone',
    async (_label, outcome) => {
      const alertSummary = { ...idleAlertSummary, ...outcome };
      vi.spyOn(orderDelivery, 'drainDueAvailabilityAlerts').mockResolvedValueOnce(alertSummary);
      const info = vi.spyOn(console, 'info').mockImplementation(() => {});
      await runPaidOrderDeliverySchedule(env, scheduledAt);

      expect(info).toHaveBeenCalledWith(
        expect.objectContaining({
          ...alertSummary,
          event: 'availability_alert_schedule_outcome',
          status: 'completed',
        }),
      );
    },
  );

  it('logs a safe error for the failing task and propagates the failure', async () => {
    const failure = new TypeError('delivery failed for buyer@example.com');
    vi.spyOn(orderDelivery, 'drainDueAvailabilityAlerts').mockRejectedValueOnce(failure);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(runPaidOrderDeliverySchedule(env, scheduledAt)).rejects.toBe(failure);

    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'availability_alert_schedule_outcome',
        safeReason: 'type_error',
        status: 'failed',
      }),
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain('buyer@example.com');
  });

  it.each([
    [0, 'LOCAL', false],
    [3, 'LOCAL', false],
    [6, 'LOCAL', false],
    [0, 'PRD', false],
    [3, 'PRD', false],
    [6, 'PRD', false],
    [3, 'PRD', true],
  ] as const)(
    'shares five rows with %i paid deliveries first in %s (flag failure: %s)',
    async (paidCount, productEnvironment, flagFailure) => {
      const timestamp = '2026-09-01T10:00:00.000Z';
      const statements: D1PreparedStatement[] = [];
      const prefix = crypto.randomUUID();
      for (const [kind, count] of [
        ['paid', paidCount],
        ['notice', 6],
      ] as const) {
        for (let index = 0; index < count; index += 1) {
          const id = `${prefix}-${kind}-${index}`;
          statements.push(
            env.COMMERCE_DB.prepare(
              `INSERT INTO "CheckoutOrder"
            ("id", "storeItemSlug", "variantId", "checkoutSessionId", "checkoutExpiresAt", "status", "statusUpdatedAt",
             "createdAt", "updatedAt", "paidAt", "amountTotalMinor", "currencyCode", "newsletterOptIn", "recipientName",
             "shopperEmail", "shippingAddressCity", "shippingAddressCountryCode", "shippingAddressLine1", "shippingAddressPostalCode")
            VALUES (?, 'schedule-item', 'variant_schedule', ?, ?, 'paid', ?, ?, ?, ?, 2500, 'EUR', 0,
                    'Schedule Buyer', 'buyer@example.com', 'Athens', 'GR', 'Test Street 1', '10558')`,
            ).bind(id, `cs_test_${id.replaceAll('-', '_')}`, timestamp, timestamp, timestamp, timestamp, timestamp),
            env.COMMERCE_DB.prepare(
              `INSERT INTO "CheckoutOrderLine"
            ("id", "orderId", "storeItemSlug", "variantId", "stripePriceId", "quantity", "displayName", "unitAmountMinor",
             "lineAmountMinor", "createdAt", "preorderStartedAt", "preorderShipMonth")
            VALUES (?, ?, 'schedule-item', 'variant_schedule', 'price_schedule', 1, 'Schedule Vinyl', 2500, 2500, ?, ?, '2026-10')`,
            ).bind(id, id, timestamp, timestamp),
            kind === 'paid'
              ? env.COMMERCE_DB.prepare(
                  `INSERT INTO "PaidOrderDelivery"
                ("id", "orderId", "kind", "status", "nextAttemptAt", "createdAt", "updatedAt")
                VALUES (?, ?, 'shopper_confirmation', 'pending', ?, ?, ?)`,
                ).bind(id, id, timestamp, timestamp, timestamp)
              : env.COMMERCE_DB.prepare(
                  `INSERT INTO "PreorderEstimateDelivery"
                ("id", "orderId", "variantId", "shipMonth", "status", "nextAttemptAt", "createdAt", "updatedAt")
                VALUES (?, ?, 'variant_schedule', '2026-11', 'pending', ?, ?, ?)`,
                ).bind(id, id, timestamp, timestamp, timestamp),
          );
        }
      }
      await env.COMMERCE_DB.batch(statements);
      const info = vi.spyOn(console, 'info').mockImplementation(() => {});
      const emailRequest = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => Response.json({ id: 'schedule' }));
      try {
        const paidProcessed = Math.min(5, paidCount);
        const results = await runPaidOrderDeliverySchedule(
          {
            ...env,
            PRODUCT_ENVIRONMENT: productEnvironment,
            EMAIL_BRAND_HOME_URL: productEnvironmentProfiles[productEnvironment].emailBrand.homeUrl,
            EMAIL_BRAND_LOGO_URL: productEnvironmentProfiles[productEnvironment].emailBrand.logoUrl,
            RESEND_API_KEY: 're_mock_blackbox_local',
            ...(flagFailure
              ? {
                  PRD_LAUNCH_APPROVED: 'true',
                  PRD_AVAILABILITY_ALERTS_APPROVED: 'true',
                  FLAGS: unavailableFlags,
                }
              : { NATIVE_CHECKOUT_ENABLED: 'false' }),
          },
          scheduledAt,
        );
        expect(results).toHaveLength(paidProcessed);
        expect(
          results.every((result) => result.kind === 'delivered' && result.deliveryId.startsWith(`${prefix}-paid-`)),
        ).toBe(true);
        const paidLog = info.mock.calls.find(
          ([record]) => record.event === 'paid_order_delivery_schedule_outcome',
        )?.[0];
        const noticeLog = info.mock.calls.find(
          ([record]) => record.event === 'preorder_estimate_notice_schedule_outcome',
        )?.[0];
        for (const [log, processedCount] of [
          [paidLog, paidProcessed],
          [noticeLog, 5 - paidProcessed],
        ] as const) {
          if (processedCount > 0) {
            expect(log).toMatchObject({ processedCount, deliveredCount: processedCount, status: 'completed' });
          } else {
            expect(log).toBeUndefined();
          }
        }
        expect(emailRequest).toHaveBeenCalledTimes(productEnvironment === 'LOCAL' ? 0 : 5);
        if (paidLog && noticeLog) {
          expect(info.mock.calls.findIndex(([record]) => record === paidLog)).toBeLessThan(
            info.mock.calls.findIndex(([record]) => record === noticeLog),
          );
        }
        for (const [table, expected] of [
          ['PaidOrderDelivery', paidProcessed],
          ['PreorderEstimateDelivery', 5 - paidProcessed],
        ] as const) {
          const rows = await env.COMMERCE_DB.prepare(
            `SELECT "status", "attemptCount", "leaseUntil" FROM "${table}" WHERE "id" LIKE ?`,
          )
            .bind(`${prefix}%`)
            .all<{ status: string; attemptCount: number; leaseUntil: string | null }>();
          expect(rows.results.filter((row) => row.status === 'delivered')).toHaveLength(expected);
          expect(
            rows.results
              .filter((row) => row.status === 'pending')
              .every((row) => row.attemptCount === 0 && row.leaseUntil === null),
          ).toBe(true);
        }
      } finally {
        info.mockRestore();
        emailRequest.mockRestore();
        await env.COMMERCE_DB.batch(
          ['PaidOrderDelivery', 'PreorderEstimateDelivery', 'CheckoutOrderLine', 'CheckoutOrder'].map((table) =>
            env.COMMERCE_DB.prepare(`DELETE FROM "${table}" WHERE "id" LIKE ?`).bind(`${prefix}%`),
          ),
        );
      }
    },
  );

  it.each<[string, Partial<AppBindings>, number]>([
    ['Local with checkout closed', { PRODUCT_ENVIRONMENT: 'LOCAL', NATIVE_CHECKOUT_ENABLED: 'false' }, 1],
    [
      'UAT with checkout closed',
      {
        PRODUCT_ENVIRONMENT: 'UAT',
        NATIVE_CHECKOUT_ENABLED: 'false',
        RESEND_UAT_RECIPIENT_OVERRIDE_EMAIL: 'uat-sink@ambkime.resend.app',
      },
      1,
    ],
    [
      'PRD without launch approval',
      { PRODUCT_ENVIRONMENT: 'PRD', PRD_AVAILABILITY_ALERTS_APPROVED: 'true', NATIVE_CHECKOUT_ENABLED: 'true' },
      0,
    ],
    [
      'PRD with checkout disabled',
      {
        PRODUCT_ENVIRONMENT: 'PRD',
        PRD_LAUNCH_APPROVED: 'true',
        PRD_AVAILABILITY_ALERTS_APPROVED: 'true',
        NATIVE_CHECKOUT_ENABLED: 'false',
      },
      0,
    ],
    [
      'PRD with the checkout default',
      { PRODUCT_ENVIRONMENT: 'PRD', PRD_LAUNCH_APPROVED: 'true', PRD_AVAILABILITY_ALERTS_APPROVED: 'true' },
      0,
    ],
    ...[undefined, 'false', 'invalid'].map((approval): [string, Partial<AppBindings>, number] => [
      `PRD beta with public-alert approval ${approval ?? 'absent'}`,
      {
        PRODUCT_ENVIRONMENT: 'PRD',
        PRD_LAUNCH_APPROVED: 'true',
        NATIVE_CHECKOUT_ENABLED: 'true',
        ...(approval === undefined ? {} : { PRD_AVAILABILITY_ALERTS_APPROVED: approval }),
      },
      0,
    ]),
    [
      'PRD approved public selling',
      {
        PRODUCT_ENVIRONMENT: 'PRD',
        PRD_LAUNCH_APPROVED: 'true',
        PRD_AVAILABILITY_ALERTS_APPROVED: 'true',
        NATIVE_CHECKOUT_ENABLED: 'true',
      },
      1,
    ],
    [
      'PRD with failed checkout flag evaluation',
      {
        PRODUCT_ENVIRONMENT: 'PRD',
        PRD_LAUNCH_APPROVED: 'true',
        PRD_AVAILABILITY_ALERTS_APPROVED: 'true',
        FLAGS: unavailableFlags,
      },
      0,
    ],
  ])('checks %s before claiming a due alert and preserves retention', async (_scenario, overrides, deliveredCount) => {
    const id = crypto.randomUUID().slice(0, 8);
    const variantId = `variant_schedule_alert_${id}`;
    const timestamp = '2026-09-01T09:00:00.000Z';
    const expiredId = `${variantId}-expired`;
    const profile = productEnvironmentProfiles[overrides.PRODUCT_ENVIRONMENT ?? 'LOCAL'];
    const bindings = {
      ...env,
      ...overrides,
      RESEND_API_KEY: 're_mock_blackbox_local',
      EMAIL_BRAND_HOME_URL: profile.emailBrand.homeUrl,
      EMAIL_BRAND_LOGO_URL: profile.emailBrand.logoUrl,
    };
    await env.COMMERCE_DB.batch([
      env.COMMERCE_DB.prepare(
        `INSERT INTO "StoreItemOption" ("id", "storeItemSlug", "sourceKind", "sourceId", "variantId", "productProjection",
           "catalogAvailability", "createdAt", "updatedAt") VALUES (?, ?, 'release', ?, ?, ?, 'published', ?, ?)`,
      ).bind(
        variantId,
        `schedule-alert-${id}`,
        variantId,
        variantId,
        '{"name":"Schedule Alert LP"}',
        timestamp,
        timestamp,
      ),
      env.COMMERCE_DB.prepare(
        `INSERT INTO "ItemAvailability" ("id", "variantId", "status", "canBuy", "updatedAt") VALUES (?, ?, 'available', 1, ?)`,
      ).bind(variantId, variantId, timestamp),
      env.COMMERCE_DB.prepare(
        `INSERT INTO "Stock" ("id", "variantId", "quantity", "onlineQuantity", "revision", "createdAt", "updatedAt")
         VALUES (?, ?, 2, 2, 0, ?, ?)`,
      ).bind(variantId, variantId, timestamp, timestamp),
      env.COMMERCE_DB.prepare(
        `INSERT INTO "AvailabilityAlert" ("id", "variantId", "email", "consentCopyVersion", "consentedAt", "nextAttemptAt",
           "createdAt", "updatedAt") VALUES (?, ?, 'waiting@example.com', 'v1', ?, ?, ?, ?),
           (?, ?, 'expired@example.com', 'v1', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z',
            '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z')`,
      ).bind(variantId, variantId, timestamp, timestamp, timestamp, timestamp, expiredId, variantId),
    ]);
    // Park alerts other tests left so this run can only claim the one seeded here.
    await env.COMMERCE_DB.prepare(
      `UPDATE "AvailabilityAlert" SET "nextAttemptAt" = '9999-01-01T00:00:00.000Z' WHERE "id" <> ?`,
    )
      .bind(variantId)
      .run();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const emailRequest = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ id: 'schedule' }));
    const itemNames = vi.fn(async (slug: string) =>
      slug === `schedule-alert-${id}` ? { title: 'Schedule Alert', artist: 'Tester' } : null,
    );
    try {
      const pendingBefore = await env.COMMERCE_DB.prepare('SELECT * FROM "AvailabilityAlert" WHERE "id" = ?')
        .bind(variantId)
        .first();
      const budgetBefore = await env.COMMERCE_DB.prepare('SELECT * FROM "AvailabilityAlertSendDay" WHERE "day" = ?')
        .bind('2026-09-01')
        .first();
      await runPaidOrderDeliverySchedule(bindings, scheduledAt, { itemNames });
      const outcome = info.mock.calls.find(([record]) => record.event === 'availability_alert_schedule_outcome')![0];
      expect(outcome).toMatchObject({ status: 'completed', expiredCount: 1 });
      expect(JSON.stringify(info.mock.calls)).not.toContain('waiting@example.com');
      const remaining = await env.COMMERCE_DB.prepare('SELECT * FROM "AvailabilityAlert" WHERE "id" = ?')
        .bind(variantId)
        .first();
      expect(outcome).toMatchObject({ deliveredCount, budgetExhausted: false });
      expect(remaining).toEqual(deliveredCount ? null : pendingBefore);
      expect(itemNames).toHaveBeenCalledTimes(deliveredCount);
      expect(emailRequest).toHaveBeenCalledTimes(bindings.PRODUCT_ENVIRONMENT === 'LOCAL' ? 0 : deliveredCount);
      if (deliveredCount && bindings.PRODUCT_ENVIRONMENT !== 'LOCAL') {
        const message = JSON.parse(String(emailRequest.mock.calls[0]![1]?.body));
        expect(message.to).toBe(
          bindings.PRODUCT_ENVIRONMENT === 'UAT' ? 'uat-sink@ambkime.resend.app' : 'waiting@example.com',
        );
      }
      if (!deliveredCount) {
        expect(
          await env.COMMERCE_DB.prepare('SELECT * FROM "AvailabilityAlertSendDay" WHERE "day" = ?')
            .bind('2026-09-01')
            .first(),
        ).toEqual(budgetBefore);
      }
      expect(
        await env.COMMERCE_DB.prepare('SELECT * FROM "AvailabilityAlert" WHERE "id" = ?').bind(expiredId).first(),
      ).toBeNull();
    } finally {
      info.mockRestore();
      emailRequest.mockRestore();
      await env.COMMERCE_DB.batch(
        ['AvailabilityAlert', 'Stock', 'ItemAvailability', 'StoreItemOption'].map((table) =>
          env.COMMERCE_DB.prepare(`DELETE FROM "${table}" WHERE "id" IN (?, ?)`).bind(variantId, expiredId),
        ),
      );
    }
  });
});

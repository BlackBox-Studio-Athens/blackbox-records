import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInternalOrderServices } from '../../../src/application/commerce/orders/internal-order-services';
import { runPaidOrderDeliverySchedule } from '../../../src/application/commerce/orders/run-paid-order-delivery-schedule';

const at = new Date('2026-10-17T10:00:00.000Z');
const bindings = {
  ...env,
  PRODUCT_ENVIRONMENT: 'UAT' as const,
  RESEND_UAT_RECIPIENT_OVERRIDE_EMAIL: 'uat-sink@ambkime.resend.app',
};
afterEach(() => vi.restoreAllMocks());

async function seedOrder() {
  const id = crypto.randomUUID();
  const checkoutSessionId = `cs_test_${id.replaceAll('-', '_')}`;
  const timestamp = at.toISOString();
  await env.COMMERCE_DB.batch([
    env.COMMERCE_DB.prepare(
      `INSERT INTO "CheckoutOrder"
      ("id", "storeItemSlug", "variantId", "checkoutSessionId", "checkoutExpiresAt", "status", "statusUpdatedAt",
       "createdAt", "updatedAt", "paidAt", "amountTotalMinor", "currencyCode", "newsletterOptIn", "recipientName",
       "shopperEmail", "shippingAddressCity", "shippingAddressCountryCode", "shippingAddressLine1", "shippingAddressPostalCode")
      VALUES (?, 'shipping-item', 'variant_shipping', ?, ?, 'paid', ?, ?, ?, ?, 2500, 'EUR', 0,
              'Shipping Buyer', 'buyer@example.com', 'Athens', 'GR', 'Test Street 1', '10558')`,
    ).bind(id, checkoutSessionId, timestamp, timestamp, timestamp, timestamp, timestamp),
    env.COMMERCE_DB.prepare(
      `INSERT INTO "CheckoutOrderLine"
      ("id", "orderId", "storeItemSlug", "variantId", "stripePriceId", "quantity", "displayName", "unitAmountMinor", "lineAmountMinor", "createdAt")
      VALUES (?, ?, 'shipping-item', 'variant_shipping', 'price_shipping', 1, 'Shipping LP', 2500, 2500, ?)`,
    ).bind(id, id, timestamp),
  ]);
  return { id, checkoutSessionId };
}

const mark = (shipped: boolean) => ({ shipped, expectedShipped: !shipped, operatorEmail: 'ops@example.com', at });
const retryAt = new Date(at.getTime() + 15 * 60 * 1000);

describe('shipping email from the dispatch service', () => {
  it('never sends or queues after an explicit skip, scheduled recovery, response retry or undo/re-mark', async () => {
    const { id, checkoutSessionId } = await seedOrder();
    const orderRow = env.COMMERCE_DB.prepare('SELECT * FROM "CheckoutOrder" WHERE "id" = ?').bind(id);
    const before = await orderRow.first();
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: 'must_not_send' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    try {
      expect(await services.setDispatch(checkoutSessionId, { ...mark(true), sendShippingEmail: false })).toMatchObject({
        kind: 'updated',
        read: { dispatch: { shippedAt: at.toISOString(), shippingEmailSuppressed: true }, deliveries: [] },
      });
      expect(await services.setDispatch(checkoutSessionId, mark(true))).toEqual({ kind: 'conflict' });
      await runPaidOrderDeliverySchedule(bindings, retryAt);
      await services.setDispatch(checkoutSessionId, mark(false));
      expect(await orderRow.first('dispatchShipped')).toBe(0);
      await services.setDispatch(checkoutSessionId, { ...mark(true), sendShippingEmail: true });
      await runPaidOrderDeliverySchedule(bindings, retryAt);
      expect(await services.readCheckoutOrder(checkoutSessionId)).toMatchObject({
        dispatch: { shippedAt: at.toISOString(), shippingEmailSuppressed: true },
        deliveries: [],
      });
      expect(send).not.toHaveBeenCalled();
      expect(await orderRow.first()).toEqual({ ...before, dispatchShipped: 1 });
    } finally {
      await services.disconnect();
    }
  });

  it('sends once after a mark, including response retries and undo/re-mark, without changing paid facts', async () => {
    const { id, checkoutSessionId } = await seedOrder();
    const orderRow = env.COMMERCE_DB.prepare('SELECT * FROM "CheckoutOrder" WHERE "id" = ?').bind(id);
    const before = await orderRow.first();
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ id: 'shipping_message' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    try {
      const result = await services.setDispatch(checkoutSessionId, mark(true));
      expect(result).toMatchObject({
        kind: 'updated',
        read: {
          dispatch: { shippedAt: at.toISOString() },
          deliveries: [{ kind: 'shopper_shipping', status: 'delivered', attemptCount: 1 }],
        },
      });
      expect(send).toHaveBeenCalledTimes(1);
      const message = JSON.parse(String(send.mock.calls[0]![1]?.body));
      expect(message.to).toBe('uat-sink@ambkime.resend.app');
      expect(message.subject).toMatch(/^Your order has been shipped · /);
      expect(await services.setDispatch(checkoutSessionId, mark(true))).toEqual({ kind: 'conflict' });
      expect(await services.setDispatch(checkoutSessionId, mark(false))).toMatchObject({ kind: 'updated' });
      expect(await orderRow.first('dispatchShipped')).toBe(0);
      expect(await services.setDispatch(checkoutSessionId, mark(true))).toMatchObject({ kind: 'updated' });
      expect(send).toHaveBeenCalledTimes(1);
      expect(await orderRow.first()).toEqual({ ...before, dispatchShipped: 1 });
    } finally {
      await services.disconnect();
    }
  });

  it('keeps a failed email pending and the shipment saved, then retries with the same provider identity', async () => {
    const { checkoutSessionId } = await seedOrder();
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ name: 'rate_limit_exceeded', message: 'Try later' }, { status: 429 }))
      .mockImplementation(async () => Response.json({ id: 'shipping_retry' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    try {
      expect(await services.setDispatch(checkoutSessionId, mark(true))).toMatchObject({
        kind: 'updated',
        read: {
          dispatch: { shippedAt: at.toISOString() },
          deliveries: [{ kind: 'shopper_shipping', status: 'pending', nextAttemptAt: retryAt }],
        },
      });
      await services.setDispatch(checkoutSessionId, mark(false));
      await services.setDispatch(checkoutSessionId, mark(true));
      expect(send).toHaveBeenCalledTimes(1);
      await runPaidOrderDeliverySchedule(bindings, retryAt);
      expect(send).toHaveBeenCalledTimes(2);
      const keys = send.mock.calls.map(([, init]) => new Headers(init?.headers).get('idempotency-key'));
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
      expect(await services.readCheckoutOrder(checkoutSessionId)).toMatchObject({
        dispatch: { shippedAt: at.toISOString() },
        deliveries: [{ kind: 'shopper_shipping', status: 'delivered', attemptCount: 2 }],
      });
    } finally {
      await services.disconnect();
    }
  });

  it('does not send a pending email after undo and does not reopen review on re-mark', async () => {
    const { checkoutSessionId } = await seedOrder();
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        Response.json({ name: 'rate_limit_exceeded', message: 'Try later' }, { status: 429 }),
      );
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    try {
      await services.setDispatch(checkoutSessionId, mark(true));
      await services.setDispatch(checkoutSessionId, mark(false));
      await runPaidOrderDeliverySchedule(bindings, retryAt);
      expect(await services.readCheckoutOrder(checkoutSessionId)).toMatchObject({
        dispatch: { shippedAt: null },
        deliveries: [{ kind: 'shopper_shipping', status: 'needs_review', safeReason: 'dispatch_undone' }],
      });
      await services.setDispatch(checkoutSessionId, mark(true));
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      await services.disconnect();
    }
  });

  it('sends the saved copy, then each correction once with its own identity', async () => {
    const { id, checkoutSessionId } = await seedOrder();
    await env.COMMERCE_DB.prepare(
      `UPDATE "CheckoutOrder" SET "shippingLockerId" = '867', "shippingLockerCountryCode" = 'GR',
       "shippingLockerNameOrLabel" = 'Fryni' WHERE "id" = ?`,
    )
      .bind(id)
      .run();
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ id: crypto.randomUUID() }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    const message = (call: number) => JSON.parse(String(send.mock.calls[call]![1]?.body));
    const facts = {
      lockerUsed: { lockerId: '12868', name: 'Empedokleous' },
      parcelNumbers: ['3985679754'],
      lockerChangeReason: 'locker_full' as const,
      note: 'Sorry for the change.',
    };
    try {
      expect(
        await services.previewShippingEmail(checkoutSessionId, { ...facts, correction: true }),
        'nothing is sent yet, so there is nothing to correct',
      ).toEqual({ kind: 'not_ready' });
      const preview = await services.previewShippingEmail(checkoutSessionId, { ...facts, correction: false });
      if (preview.kind !== 'ready') throw new Error('Expected a preview.');
      expect(preview.email.text).toContain('The locker you chose, Fryni, was full');
      expect(send).not.toHaveBeenCalled();
      expect(await services.listShippingEmails(checkoutSessionId)).toEqual([]);

      const marked = await services.setDispatch(checkoutSessionId, { ...mark(true), ...facts });
      expect(message(0)).toMatchObject({ subject: preview.email.subject, html: preview.email.html });
      expect(await services.listShippingEmails(checkoutSessionId)).toEqual([
        expect.objectContaining({
          ...preview.email,
          kind: 'shopper_shipping',
          status: 'sent',
          sentAt: at.toISOString(),
        }),
      ]);

      if (marked.kind !== 'updated') throw new Error('Expected a mark.');
      const correctedAt = new Date(at.getTime() + 60_000);
      const correction = {
        lockerUsed: facts.lockerUsed,
        parcelNumbers: ['3985679755'],
        expectedUpdatedAt: marked.read.dispatch!.updatedAt,
        operatorEmail: 'ops@example.com',
        at: correctedAt,
      };
      expect(
        await services.correctShipping(checkoutSessionId, { ...correction, parcelNumbers: ['3985679754'] }),
      ).toEqual({ kind: 'unchanged' });
      const results = await Promise.all([
        services.correctShipping(checkoutSessionId, correction),
        services.correctShipping(checkoutSessionId, { ...correction, at: new Date(correctedAt.getTime() + 1) }),
      ]);
      expect(results.map(({ kind }) => kind).sort()).toEqual(['conflict', 'updated']);
      expect(send).toHaveBeenCalledTimes(2);
      expect(message(1).subject).toMatch(/^Updated shipping details · /);
      expect(message(1).text).toContain('We have corrected the parcel number.');
      expect(message(1).text).toContain('3985679755');

      const current = await services.readCheckoutOrder(checkoutSessionId);
      await services.correctShipping(checkoutSessionId, {
        ...correction,
        note: 'The parcel arrives tomorrow.',
        expectedUpdatedAt: current!.dispatch!.updatedAt,
        at: new Date(at.getTime() + 120_000),
      });
      await runPaidOrderDeliverySchedule(bindings, retryAt);
      expect(send).toHaveBeenCalledTimes(3);
      const keys = send.mock.calls.map(([, init]) => new Headers(init?.headers).get('idempotency-key'));
      expect(new Set(keys).size).toBe(3);
      const copies = (await services.listShippingEmails(checkoutSessionId))!;
      expect(copies.map(({ kind, status }) => [kind, status])).toEqual([
        ['shopper_shipping', 'sent'],
        ['shopper_shipping_correction', 'sent'],
        ['shopper_shipping_correction', 'sent'],
      ]);
      expect(copies.map(({ html }) => html)).toEqual([0, 1, 2].map((call) => message(call).html));
    } finally {
      await services.disconnect();
    }
  });

  it('keeps a failed correction pending, refuses another one, and retries the same saved copy', async () => {
    const { checkoutSessionId } = await seedOrder();
    const limited = () => Response.json({ name: 'rate_limit_exceeded', message: 'Try later' }, { status: 429 });
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ id: 'first' }))
      .mockResolvedValueOnce(limited())
      .mockImplementation(async () => Response.json({ id: 'correction' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    try {
      await services.setDispatch(checkoutSessionId, mark(true));
      const correctedAt = new Date(at.getTime() + 60_000);
      const correct = (note: string, expectedUpdatedAt: Date, when: Date) =>
        services.correctShipping(checkoutSessionId, {
          note,
          expectedUpdatedAt: expectedUpdatedAt.toISOString(),
          operatorEmail: 'ops@example.com',
          at: when,
        });
      expect(await correct('First', at, correctedAt)).toMatchObject({ kind: 'updated' });
      expect(await correct('Second', correctedAt, new Date(correctedAt.getTime() + 1))).toEqual({ kind: 'conflict' });
      expect((await services.listShippingEmails(checkoutSessionId))!.at(-1)).toMatchObject({ status: 'pending' });
      await runPaidOrderDeliverySchedule(bindings, new Date(correctedAt.getTime() + 15 * 60_000));
      expect(send).toHaveBeenCalledTimes(3);
      const [failed, retried] = send.mock.calls.slice(1).map(([, init]) => ({
        body: String(init?.body),
        key: new Headers(init?.headers).get('idempotency-key'),
      }));
      expect(retried).toEqual(failed);
      expect((await services.listShippingEmails(checkoutSessionId))!.at(-1)).toMatchObject({ status: 'sent' });
    } finally {
      await services.disconnect();
    }
  });

  it('keeps the note and explanation when delivery is not configured, and sends them later', async () => {
    const { checkoutSessionId } = await seedOrder();
    const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ id: 'later' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = createInternalOrderServices({ ...bindings, RESEND_API_KEY: '' });
    try {
      const facts = { note: 'Kept for later.' };
      expect(await broken.previewShippingEmail(checkoutSessionId, { ...facts, correction: false })).toMatchObject({
        kind: 'ready',
      });
      expect(await broken.setDispatch(checkoutSessionId, { ...mark(true), ...facts })).toMatchObject({
        kind: 'updated',
        read: { deliveries: [{ status: 'pending', attemptCount: 0 }] },
      });
      expect(send).not.toHaveBeenCalled();
      await runPaidOrderDeliverySchedule(bindings, retryAt);
      expect(send).toHaveBeenCalledTimes(1);
      expect(String(send.mock.calls[0]![1]?.body)).toContain('Kept for later.');
      expect(await broken.listShippingEmails(checkoutSessionId)).toMatchObject([{ status: 'sent' }]);
    } finally {
      await broken.disconnect();
    }
  });

  it('sends a stopped correction again with the same saved copy and identity', async () => {
    const { id, checkoutSessionId } = await seedOrder();
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ id: 'first' }))
      .mockResolvedValueOnce(Response.json({ name: 'daily_quota_exceeded', message: 'Full' }, { status: 429 }))
      .mockImplementation(async () => Response.json({ id: 'correction' }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    try {
      await services.setDispatch(checkoutSessionId, mark(true));
      const correctedAt = new Date(at.getTime() + 60_000);
      const facts = { parcelNumbers: ['3985679755'], operatorEmail: 'ops@example.com' };
      await services.correctShipping(checkoutSessionId, {
        ...facts,
        expectedUpdatedAt: at.toISOString(),
        at: correctedAt,
      });
      const again = (when: Date) =>
        services.correctShipping(checkoutSessionId, {
          ...facts,
          expectedUpdatedAt: correctedAt.toISOString(),
          at: when,
        });
      const setReason = (reason: string) =>
        env.COMMERCE_DB.prepare(
          `UPDATE "PaidOrderDelivery" SET "safeReason" = ? WHERE "orderId" = ? AND "status" = 'needs_review'`,
        )
          .bind(reason, id)
          .run();
      const nextWeek = new Date(at.getTime() + 7 * 24 * 60 * 60_000);
      await setReason('provider_outcome_unknown');
      expect(
        await services.correctShipping(checkoutSessionId, {
          ...facts,
          note: 'Same message, new identity',
          expectedUpdatedAt: correctedAt.toISOString(),
          at: new Date(correctedAt.getTime() + 60_000),
        }),
        'the provider may have sent it, so only the same message may go again',
      ).toEqual({ kind: 'conflict' });
      expect(await again(nextWeek), 'the provider may have sent it and forgotten its identity').toEqual({
        kind: 'unchanged',
      });
      await setReason('quota_exceeded');
      const results = await Promise.all([again(nextWeek), again(nextWeek)]);
      expect(results.filter(({ kind }) => kind === 'updated')).toHaveLength(1);
      expect(send).toHaveBeenCalledTimes(3);
      const [stopped, retried] = send.mock.calls.slice(1).map(([, init]) => ({
        body: String(init?.body),
        key: new Headers(init?.headers).get('idempotency-key'),
      }));
      expect(retried).toEqual(stopped);
      expect(await services.listShippingEmails(checkoutSessionId)).toMatchObject([
        { status: 'sent' },
        { status: 'sent' },
      ]);
      expect(await again(nextWeek)).toEqual({ kind: 'unchanged' });
    } finally {
      await services.disconnect();
    }
  });

  it('keeps an uncertain retry inside the first delivery window', async () => {
    const { id, checkoutSessionId } = await seedOrder();
    const limited = () => Response.json({ name: 'rate_limit_exceeded', message: 'Try later' }, { status: 429 });
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ id: 'first' }))
      .mockImplementation(async () => limited());
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    const minutes = (count: number) => new Date(at.getTime() + count * 60_000);
    const correct = (when: Date, expected: Date, note?: string) =>
      services.correctShipping(checkoutSessionId, {
        ...(note ? { note } : {}),
        expectedUpdatedAt: expected.toISOString(),
        operatorEmail: 'ops@example.com',
        at: when,
      });
    try {
      await services.setDispatch(checkoutSessionId, mark(true));
      await correct(minutes(1), at, 'Hello');
      await env.COMMERCE_DB.prepare(
        `UPDATE "PaidOrderDelivery" SET "status" = 'needs_review', "safeReason" = 'provider_outcome_unknown',
         "needsReviewAt" = ?, "nextAttemptAt" = NULL WHERE "orderId" = ? AND "kind" = 'shopper_shipping_correction'`,
      )
        .bind(minutes(2).toISOString(), id)
        .run();
      expect(await correct(minutes(22 * 60 + 55), minutes(1))).toMatchObject({ kind: 'updated' });
      expect(send).toHaveBeenCalledTimes(3);
      expect(
        (await services.readCheckoutOrder(checkoutSessionId))!.deliveries.at(-1),
        'a refused retry does not prove that the first attempt failed',
      ).toMatchObject({ status: 'pending', safeReason: 'provider_outcome_unknown' });
      await runPaidOrderDeliverySchedule(bindings, minutes(23 * 60 + 10));
      expect(send, 'the provider no longer recognizes a repeat').toHaveBeenCalledTimes(3);
      expect(await correct(minutes(23 * 60 + 11), minutes(1))).toEqual({ kind: 'unchanged' });
    } finally {
      await services.disconnect();
    }
  });

  it('never sends a pending correction after undo and re-mark', async () => {
    const { checkoutSessionId } = await seedOrder();
    const send = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ id: 'first' }))
      .mockResolvedValueOnce(Response.json({ name: 'rate_limit_exceeded', message: 'Try later' }, { status: 429 }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const services = createInternalOrderServices(bindings);
    const minutes = (count: number) => new Date(at.getTime() + count * 60_000);
    try {
      await services.setDispatch(checkoutSessionId, mark(true));
      await services.correctShipping(checkoutSessionId, {
        parcelNumbers: ['3985679755'],
        expectedUpdatedAt: at.toISOString(),
        operatorEmail: 'ops@example.com',
        at: minutes(1),
      });
      await services.setDispatch(checkoutSessionId, { ...mark(false), at: minutes(2) });
      await services.setDispatch(checkoutSessionId, { ...mark(true), parcelNumbers: ['3985679756'], at: minutes(3) });
      await runPaidOrderDeliverySchedule(bindings, minutes(20));
      expect(send).toHaveBeenCalledTimes(2);
      expect((await services.listShippingEmails(checkoutSessionId))!.at(-1)).toMatchObject({ status: 'needs_review' });
    } finally {
      await services.disconnect();
    }
  });

  it('does not correct an order whose shipping email was skipped', async () => {
    const { checkoutSessionId } = await seedOrder();
    const send = vi.spyOn(globalThis, 'fetch');
    const services = createInternalOrderServices(bindings);
    try {
      await services.setDispatch(checkoutSessionId, { ...mark(true), sendShippingEmail: false });
      expect(await services.listShippingEmails(checkoutSessionId)).toEqual([]);
      expect(
        await services.correctShipping(checkoutSessionId, {
          note: 'Hello',
          expectedUpdatedAt: at.toISOString(),
          operatorEmail: 'ops@example.com',
          at: retryAt,
        }),
      ).toEqual({ kind: 'not_ready' });
      expect(send).not.toHaveBeenCalled();
    } finally {
      await services.disconnect();
    }
  });

  it('does not mark or queue an incomplete paid order', async () => {
    const { id, checkoutSessionId } = await seedOrder();
    await env.COMMERCE_DB.prepare('UPDATE "CheckoutOrder" SET "recipientName" = NULL WHERE "id" = ?').bind(id).run();
    const send = vi.spyOn(globalThis, 'fetch');
    const services = createInternalOrderServices(bindings);
    try {
      expect(await services.setDispatch(checkoutSessionId, mark(true))).toEqual({ kind: 'not_ready' });
      expect(
        (await env.COMMERCE_DB.prepare('SELECT "id" FROM "PaidOrderDelivery" WHERE "orderId" = ?').bind(id).all())
          .results,
      ).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await services.disconnect();
    }
  });
});

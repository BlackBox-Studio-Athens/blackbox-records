import {
  createPaidOrderDeliveryId,
  type OrderDispatch,
  type OrderDispatchRepository,
  type SavedShippingEmail,
} from '../../domain/commerce/repositories/spi';

export class D1OrderDispatchRepository implements OrderDispatchRepository {
  public constructor(private readonly db: D1Database) {}

  public async listRecentlyShipped(limit: number) {
    const { results } = await this.db
      .prepare(
        `SELECT dispatch."shippedAt", dispatch."updatedBy", EXISTS (
          SELECT 1 FROM "PaidOrderDelivery" AS delivery
          WHERE delivery."orderId" = dispatch."orderId" AND delivery."kind" = 'shopper_shipping'
            AND delivery."status" = 'delivered'
        ) AS "emailDelivered"
        FROM "OrderDispatch" AS dispatch INDEXED BY "OrderDispatch_staff_recent_shipped_idx"
        WHERE dispatch."shippedAt" IS NOT NULL
        ORDER BY dispatch."shippedAt" DESC, dispatch."updatedBy", dispatch."orderId" LIMIT ?`,
      )
      .bind(limit)
      .all<{ shippedAt: string; updatedBy: string; emailDelivered: 0 | 1 }>();
    return results;
  }

  public async listByOrderIds(orderIds: string[]): Promise<OrderDispatch[]> {
    if (!orderIds.length) return [];
    const { results } = await this.db
      .prepare(
        `SELECT "orderId", "shippedAt", "updatedAt", "updatedBy", "shippingEmailSuppressed", "lockerUsedId", "lockerUsedName", "parcelNumbers" FROM "OrderDispatch"
      WHERE "orderId" IN (${orderIds.map(() => '?').join(',')})`,
      )
      .bind(...orderIds)
      .all<
        Omit<OrderDispatch, 'shippingEmailSuppressed' | 'lockerUsed' | 'parcelNumbers'> & {
          shippingEmailSuppressed: number;
          lockerUsedId: string | null;
          lockerUsedName: string | null;
          parcelNumbers: string | null;
        }
      >();
    return results.map(({ lockerUsedId, lockerUsedName, parcelNumbers, ...row }) => ({
      ...row,
      shippingEmailSuppressed: row.shippingEmailSuppressed === 1,
      lockerUsed: lockerUsedId && lockerUsedName ? { lockerId: lockerUsedId, name: lockerUsedName } : null,
      parcelNumbers: parcelNumbers ? (JSON.parse(parcelNumbers) as string[]) : [],
    }));
  }

  public async set(input: Parameters<OrderDispatchRepository['set']>[0]): Promise<'updated' | 'conflict'> {
    const at = input.at.toISOString();
    // A missing row counts as not shipped; the same transaction queues only a successful first mark.
    const mark = this.db
      .prepare(
        `INSERT INTO "OrderDispatch" ("orderId", "shippedAt", "updatedAt", "updatedBy", "shippingEmailSuppressed", "lockerUsedId", "lockerUsedName", "parcelNumbers")
      SELECT ?, ?, ?, ?, ? AND NOT EXISTS (
        SELECT 1 FROM "PaidOrderDelivery" WHERE "orderId" = ? AND "kind" = 'shopper_shipping'
      ), ?, ?, ? WHERE ? = 0 OR EXISTS (SELECT 1 FROM "OrderDispatch" WHERE "orderId" = ?)
      ON CONFLICT ("orderId") DO UPDATE SET
        "shippedAt" = excluded."shippedAt", "updatedAt" = excluded."updatedAt", "updatedBy" = excluded."updatedBy",
        "shippingEmailSuppressed" = MAX("OrderDispatch"."shippingEmailSuppressed", excluded."shippingEmailSuppressed"),
        "lockerUsedId" = CASE WHEN excluded."shippedAt" IS NOT NULL THEN excluded."lockerUsedId" ELSE "OrderDispatch"."lockerUsedId" END,
        "lockerUsedName" = CASE WHEN excluded."shippedAt" IS NOT NULL THEN excluded."lockerUsedName" ELSE "OrderDispatch"."lockerUsedName" END,
        "parcelNumbers" = CASE WHEN excluded."shippedAt" IS NOT NULL THEN excluded."parcelNumbers" ELSE "OrderDispatch"."parcelNumbers" END
      WHERE ("OrderDispatch"."shippedAt" IS NOT NULL) = ?
      RETURNING "orderId"`,
      )
      .bind(
        input.orderId,
        input.shipped ? at : null,
        at,
        input.operatorEmail,
        input.shipped && input.sendShippingEmail === false ? 1 : 0,
        input.orderId,
        input.shipped ? (input.lockerUsed?.lockerId ?? null) : null,
        input.shipped ? (input.lockerUsed?.name ?? null) : null,
        input.shipped ? JSON.stringify(input.parcelNumbers ?? []) : null,
        input.expectedShipped ? 1 : 0,
        input.orderId,
        input.expectedShipped ? 1 : 0,
      );
    const statements = [mark];
    if (input.shipped && !input.expectedShipped) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO "PaidOrderDelivery" ("id", "orderId", "kind", "status", "nextAttemptAt", "createdAt", "updatedAt")
           SELECT ?, ?, 'shopper_shipping', 'pending', ?, ?, ? WHERE changes() = 1
             AND EXISTS (SELECT 1 FROM "OrderDispatch" WHERE "orderId" = ? AND "shippingEmailSuppressed" = 0)
           ON CONFLICT ("orderId", "kind") DO NOTHING`,
          )
          .bind(createPaidOrderDeliveryId(input.orderId, 'shopper_shipping'), input.orderId, at, at, at, input.orderId),
      );
      if (input.shippingEmail) {
        // Only this mark may write the copy, and only while no attempt is sending the earlier one.
        statements.push(
          this.db
            .prepare(
              `INSERT INTO "OrderShippingEmail" ("id", "orderId", "sequence", "kind", "recipient", "subject", "html", "text", "createdAt", "createdBy")
             SELECT ?, ?, 1, 'shopper_shipping', ?, ?, ?, ?, ?, ?
             WHERE EXISTS (SELECT 1 FROM "OrderDispatch" WHERE "orderId" = ? AND "shippedAt" = ? AND "updatedBy" = ?)
               AND EXISTS (SELECT 1 FROM "PaidOrderDelivery" WHERE "orderId" = ? AND "kind" = 'shopper_shipping' AND "status" = 'pending'
                 AND ("leaseUntil" IS NULL OR "leaseUntil" <= ?))
             ON CONFLICT ("orderId", "sequence") DO UPDATE SET
               "recipient" = excluded."recipient", "subject" = excluded."subject", "html" = excluded."html",
               "text" = excluded."text", "createdAt" = excluded."createdAt", "createdBy" = excluded."createdBy"
             WHERE "OrderShippingEmail"."sentAt" IS NULL`,
            )
            .bind(
              crypto.randomUUID(),
              input.orderId,
              input.shippingEmail.recipient,
              input.shippingEmail.subject,
              input.shippingEmail.html,
              input.shippingEmail.text,
              at,
              input.operatorEmail,
              input.orderId,
              at,
              input.operatorEmail,
              input.orderId,
              at,
            ),
        );
      }
    }
    const [result] = await this.db.batch(statements);
    return result!.results.length === 1 ? 'updated' : 'conflict';
  }

  public async correct(input: Parameters<OrderDispatchRepository['correct']>[0]): Promise<'updated' | 'conflict'> {
    const at = input.at.toISOString();
    const { email, orderId } = input;
    const [result] = await this.db.batch([
      this.db
        .prepare(
          `UPDATE "OrderDispatch"
         SET "lockerUsedId" = ?, "lockerUsedName" = ?, "parcelNumbers" = ?, "updatedAt" = ?, "updatedBy" = ?
         WHERE "orderId" = ? AND "shippedAt" IS NOT NULL AND "updatedAt" = ? AND "updatedAt" <> ?
           AND EXISTS (SELECT 1 FROM "PaidOrderDelivery" WHERE "orderId" = ? AND "kind" = 'shopper_shipping' AND "status" = 'delivered')
           AND NOT EXISTS (SELECT 1 FROM "PaidOrderDelivery" WHERE "orderId" = ? AND "kind" = 'shopper_shipping_correction' AND "status" = 'pending')
           AND (SELECT "updatedAt" FROM "PaidOrderDelivery" WHERE "orderId" = ? AND "kind" = 'shopper_shipping_correction') IS ?
         RETURNING "orderId"`,
        )
        .bind(
          input.lockerUsed?.lockerId ?? null,
          input.lockerUsed?.name ?? null,
          JSON.stringify(input.parcelNumbers),
          at,
          input.operatorEmail,
          orderId,
          input.expectedUpdatedAt,
          at,
          orderId,
          orderId,
          orderId,
          input.expectedCorrectionAt,
        ),
      // One delivery row carries the latest correction; each message keeps its own saved copy below.
      this.db
        .prepare(
          `INSERT INTO "PaidOrderDelivery" ("id", "orderId", "kind", "status", "nextAttemptAt", "createdAt", "updatedAt")
         SELECT ?, ?, 'shopper_shipping_correction', 'pending', ?, ?, ? WHERE changes() = 1
         ON CONFLICT ("orderId", "kind") DO UPDATE SET
           "status" = 'pending', "attemptCount" = 0, "nextAttemptAt" = excluded."nextAttemptAt", "leaseUntil" = NULL,
           "providerMessageId" = NULL, "safeReason" = NULL, "deliveredAt" = NULL, "needsReviewAt" = NULL,
           "createdAt" = excluded."createdAt", "updatedAt" = excluded."updatedAt"`,
        )
        .bind(createPaidOrderDeliveryId(orderId, 'shopper_shipping_correction'), orderId, at, at, at),
      this.db
        .prepare(
          `INSERT INTO "OrderShippingEmail" ("id", "orderId", "sequence", "kind", "recipient", "subject", "html", "text", "createdAt", "createdBy")
         SELECT ?, ?, (SELECT MAX(1, COALESCE(MAX("sequence"), 0)) + 1 FROM "OrderShippingEmail" WHERE "orderId" = ?),
           'shopper_shipping_correction', ?, ?, ?, ?, ?, ? WHERE changes() = 1`,
        )
        .bind(
          crypto.randomUUID(),
          orderId,
          orderId,
          email.recipient,
          email.subject,
          email.html,
          email.text,
          at,
          input.operatorEmail,
        ),
    ]);
    return result!.results.length === 1 ? 'updated' : 'conflict';
  }

  public async retryCorrection({
    orderId,
    expectedUpdatedAt,
    expectedCorrectionAt,
    uncertain,
    at,
  }: Parameters<OrderDispatchRepository['retryCorrection']>[0]): Promise<'updated' | 'conflict'> {
    const now = at.toISOString();
    const result = await this.db
      .prepare(
        `UPDATE "PaidOrderDelivery" SET "status" = 'pending', "attemptCount" = ?, "nextAttemptAt" = ?, "leaseUntil" = NULL,
         "safeReason" = CASE WHEN ? THEN 'provider_outcome_unknown' END, "needsReviewAt" = NULL, "createdAt" = CASE WHEN ? THEN "createdAt" ELSE ? END, "updatedAt" = ?
       WHERE "orderId" = ? AND "kind" = 'shopper_shipping_correction' AND "status" = 'needs_review' AND "updatedAt" = ?
         AND EXISTS (SELECT 1 FROM "OrderDispatch" WHERE "orderId" = ? AND "shippedAt" IS NOT NULL AND "updatedAt" = ?)`,
      )
      .bind(
        uncertain ? 1 : 0,
        now,
        uncertain ? 1 : 0,
        uncertain ? 1 : 0,
        now,
        now,
        orderId,
        expectedCorrectionAt,
        orderId,
        expectedUpdatedAt,
      )
      .run();
    return Number(result.meta.changes ?? 0) === 1 ? 'updated' : 'conflict';
  }

  public async listShippingEmails(orderId: string): Promise<SavedShippingEmail[]> {
    const { results } = await this.db
      .prepare(
        `SELECT "id", "kind", "recipient", "subject", "html", "text", "createdAt", "createdBy", "sentAt"
       FROM "OrderShippingEmail" WHERE "orderId" = ? ORDER BY "sequence"`,
      )
      .bind(orderId)
      .all<SavedShippingEmail>();
    return results;
  }
}

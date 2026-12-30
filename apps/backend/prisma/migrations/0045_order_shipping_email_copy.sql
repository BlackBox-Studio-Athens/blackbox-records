-- Extend the closed delivery kinds with corrections while preserving every existing delivery and its retry history.
CREATE TABLE "new_PaidOrderDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('shopper_confirmation', 'ops_fulfillment', 'newsletter_registration', 'shopper_shipping', 'shopper_shipping_correction')),
    "status" TEXT NOT NULL CHECK ("status" IN ('pending', 'delivered', 'needs_review')),
    "attemptCount" INTEGER NOT NULL DEFAULT 0 CHECK ("attemptCount" BETWEEN 0 AND 5),
    "nextAttemptAt" DATETIME,
    "leaseUntil" DATETIME,
    "providerMessageId" TEXT,
    "safeReason" TEXT,
    "deliveredAt" DATETIME,
    "needsReviewAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PaidOrderDelivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CheckoutOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CHECK (
        ("status" = 'pending' AND "deliveredAt" IS NULL AND "needsReviewAt" IS NULL) OR
        ("status" = 'delivered' AND "deliveredAt" IS NOT NULL AND "needsReviewAt" IS NULL AND "nextAttemptAt" IS NULL AND "leaseUntil" IS NULL) OR
        ("status" = 'needs_review' AND "deliveredAt" IS NULL AND "needsReviewAt" IS NOT NULL AND "nextAttemptAt" IS NULL AND "leaseUntil" IS NULL)
    )
);

INSERT INTO "new_PaidOrderDelivery" (
    "id", "orderId", "kind", "status", "attemptCount", "nextAttemptAt", "leaseUntil", "providerMessageId",
    "safeReason", "deliveredAt", "needsReviewAt", "createdAt", "updatedAt"
)
SELECT
    "id", "orderId", "kind", "status", "attemptCount", "nextAttemptAt", "leaseUntil", "providerMessageId",
    "safeReason", "deliveredAt", "needsReviewAt", "createdAt", "updatedAt"
FROM "PaidOrderDelivery";

DROP TABLE "PaidOrderDelivery";
ALTER TABLE "new_PaidOrderDelivery" RENAME TO "PaidOrderDelivery";

CREATE UNIQUE INDEX "PaidOrderDelivery_orderId_kind_key" ON "PaidOrderDelivery"("orderId", "kind");
CREATE INDEX "PaidOrderDelivery_status_nextAttemptAt_createdAt_idx" ON "PaidOrderDelivery"("status", "nextAttemptAt", "createdAt");

-- The exact shipping messages staff approved. Sequence 1 is the shipping email; later ones are corrections.
CREATE TABLE "OrderShippingEmail" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL CHECK ("sequence" >= 1),
    "kind" TEXT NOT NULL CHECK ("kind" IN ('shopper_shipping', 'shopper_shipping_correction')),
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    "createdBy" TEXT NOT NULL,
    "sentAt" DATETIME,
    CONSTRAINT "OrderShippingEmail_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CheckoutOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrderShippingEmail_orderId_sequence_key" ON "OrderShippingEmail"("orderId", "sequence");

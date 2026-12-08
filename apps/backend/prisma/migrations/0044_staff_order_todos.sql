-- OrderDispatch owns shipment state. This marker keeps the active queue index bounded.
ALTER TABLE "CheckoutOrder" ADD COLUMN "dispatchShipped" INTEGER NOT NULL DEFAULT 0
  CHECK ("dispatchShipped" IN (0, 1));

UPDATE "CheckoutOrder" SET "dispatchShipped" = 1
WHERE "id" IN (SELECT "orderId" FROM "OrderDispatch" WHERE "shippedAt" IS NOT NULL);

CREATE INDEX "CheckoutOrder_staff_todo_idx" ON "CheckoutOrder" ("paidAt", "id")
WHERE "status" = 'paid' AND "dispatchShipped" = 0;

CREATE TRIGGER "OrderDispatch_sync_shipped_insert" AFTER INSERT ON "OrderDispatch"
BEGIN
  UPDATE "CheckoutOrder" SET "dispatchShipped" = (NEW."shippedAt" IS NOT NULL)
  WHERE "id" = NEW."orderId" AND "dispatchShipped" <> (NEW."shippedAt" IS NOT NULL);
END;

CREATE TRIGGER "OrderDispatch_sync_shipped_update" AFTER UPDATE OF "shippedAt", "orderId" ON "OrderDispatch"
BEGIN
  UPDATE "CheckoutOrder" SET "dispatchShipped" = 0
  WHERE "id" = OLD."orderId" AND OLD."orderId" <> NEW."orderId" AND OLD."shippedAt" IS NOT NULL;
  UPDATE "CheckoutOrder" SET "dispatchShipped" = (NEW."shippedAt" IS NOT NULL)
  WHERE "id" = NEW."orderId" AND "dispatchShipped" <> (NEW."shippedAt" IS NOT NULL);
END;

CREATE TRIGGER "OrderDispatch_sync_shipped_delete" AFTER DELETE ON "OrderDispatch"
WHEN OLD."shippedAt" IS NOT NULL
BEGIN
  UPDATE "CheckoutOrder" SET "dispatchShipped" = 0 WHERE "id" = OLD."orderId";
END;

CREATE INDEX "OrderDispatch_staff_recent_shipped_idx" ON "OrderDispatch" ("shippedAt" DESC, "updatedBy", "orderId")
WHERE "shippedAt" IS NOT NULL;

CREATE INDEX "CatalogOperation_staff_recent_item_checks_idx" ON "CatalogOperation" ("updatedAt" DESC, "id" DESC)
WHERE "kind" = 'item_publish' AND "status" = 'completed';

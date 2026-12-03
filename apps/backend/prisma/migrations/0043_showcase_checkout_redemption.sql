CREATE TABLE "CheckoutShowcaseRedemption" (
  "orderId" TEXT NOT NULL PRIMARY KEY REFERENCES "CheckoutOrder" ("id") ON DELETE CASCADE,
  "code" TEXT NOT NULL
);

CREATE INDEX "CheckoutShowcaseRedemption_code_idx" ON "CheckoutShowcaseRedemption" ("code");

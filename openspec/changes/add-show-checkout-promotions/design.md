## Context

Stripe Checkout currently disables promotion entry. The Worker accepts only paid orders without discounts. It validates Stripe's delivery and line amounts before finalizing stock and fulfillment in D1.

## Decisions

- Use one approved 15% promotion policy. Accept a discounted order only when the verified Checkout Session carries the authorized promotion, the discount matches the eligible merchandise, and the delivery amount still matches the accepted order.
- Preserve pre-discount unit prices for price validation. Reconcile actual paid line amounts and the sum of allocated discounts in integer cents. A discounted line total can be indivisible by its quantity.
- The Worker owns typed code validation. Native Checkout prevented a second paid redemption and preserved a code after an unpaid expiry, but six attempts did not show a bound on guessing. The Worker limits code attempts before lookup, then reserves a valid code in the same D1 batch as the stock hold. A reservation blocks reuse while the order remains payable, paid, or in manual review. A terminal unpaid order releases it. Stripe applies a server-attached campaign coupon.
- Keep code issuance separate from the deployment. Supply the actual codes only through a private print list. Use a disposable code for live verification before activating the two batches.

## Risks / Trade-offs

- Three-character codes offer a small amount of variation. Use mixed characters and verify controls on repeated invalid attempts before public activation.
- During rollback, preserve the ability to reconcile discounted Sessions that already exist. Stop offering new promotions before removing their reconciliation support.
- Stripe rejected discounts on custom-unit prices in the sandbox. The current live listing had 101 fixed-euro offers and no pay-what-you-want item. The Worker preserves ordinary checkout for any future custom-price item and cannot apply this coupon to that item. Check the listing again before activation and before adding any custom-price item during the promotion.

## Migration Plan

Validate the paid path and the regular checkout in UAT. Deploy through the existing release workflow. Activate and check all 40 attendee codes after the live smoke, then release the private print list.

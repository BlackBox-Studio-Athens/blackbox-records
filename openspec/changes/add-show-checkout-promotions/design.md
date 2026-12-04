## Context

The original checkout disabled promotion entry. Release #693 added Worker-owned code acceptance and paid reconciliation. The follow-up puts the approved showcase reveal between acceptance of a code and navigation to Stripe.

## Decisions

- Use one approved 15% promotion policy. Accept a discounted order only when the verified Checkout Session carries the authorized promotion, the discount matches the eligible merchandise, and the delivery amount still matches the accepted order.
- Preserve pre-discount unit prices for price validation. Reconcile actual paid line amounts and the sum of allocated discounts in integer cents. A discounted line total can be indivisible by its quantity.
- The Worker owns typed code validation. Native Checkout prevented a second paid redemption and preserved a code after an unpaid expiry, but six attempts did not show a bound on guessing. The Worker limits code attempts before lookup, then reserves a valid code in the same D1 batch as the stock hold. A reservation blocks reuse while the order remains payable, paid, or in manual review. A terminal unpaid order releases it. Stripe applies a server-attached campaign coupon.
- Keep code issuance separate from the deployment. Supply the actual codes only through a private print list. Use a disposable code for an unpaid PRD checkout check before activating the two batches.
- Resolve the two private groups of 40 codes on the Worker. The private group mapping must cover the existing allowlist exactly and assign each code once. Keep the existing valid codes, one-use policy and shared expiry. Give the browser only the accepted showcase identity, display amounts and the prepared checkout handoff. Keep the private group lists and entered ticket code out of the reveal, browser URLs and public assets.
- Read the savings and total including delivery from the prepared Stripe Checkout Session. Continue to that same Session when the shopper chooses the payment action. Keep ordinary checkout direct and keep the standard Stripe handoff available if the optional reveal cannot be shown.
- Use the accepted Cabin composition and restrained entry motion. Keep “Discount code applied” on one line at 320 and 390 px, and use “Thank you for being part of this and supporting the scene” as written. Include the volume artwork, one Bandcamp track, the order figures and the payment action. Disable decorative motion when the shopper requests reduced motion.
- Use the approved two-track Vol. I pool and three-track Vol. II pool. Hylas is excluded. Select once for the accepted reveal and keep the selection if the reveal reopens or rerenders. Playback requires shopper action. Music unavailability leaves the order figures and payment action usable.

## Risks / Trade-offs

- Three-character codes offer a small amount of variation. Use mixed characters and verify controls on repeated invalid attempts before public activation.
- During rollback, preserve the ability to reconcile discounted Sessions that already exist. Stop offering new promotions before removing their reconciliation support.
- Stripe rejected discounts on custom-unit prices in the sandbox. The current live listing had 101 fixed-euro offers and no pay-what-you-want item. The Worker preserves ordinary checkout for any future custom-price item and cannot apply this coupon to that item. Check the listing again before activation and before adding any custom-price item during the promotion.

## Migration Plan

The initial release verified the paid path and the regular checkout in UAT, then activated all 80 attendee codes after the unpaid PRD check. Validate the integrated Cabin reveal on the normal checkout route in UAT before promoting its exact Software Release to PRD. Keep deployment and campaign activation separate.

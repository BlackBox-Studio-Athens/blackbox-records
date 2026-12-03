## Why

BlackBox needs 20 web-store discount cards for each December showcase. A completed discounted payment must reach the same order and fulfillment flow as a regular payment.

## What Changes

- Let shoppers enter one `BBR-***` code for 15% off all merchandise in one paid order. Charge delivery at the standard rate.
- Issue 40 distinct codes in two batches of 20. Both batches share an expiry one year after activation, in Athens time.
- Verify unpaid retry, concurrent redemption, repeated invalid entries and completion through the regular order flow before handing out the cards.

## Capabilities

### New Capabilities

### Modified Capabilities

- `commerce-checkout`: Accept and reconcile approved one-use merchandise discounts.

## Impact

Checkout Session creation, paid order reconciliation, the private campaign batch, and Stripe sandbox and hosted release checks.

## 1. Checkout

- [x] 1.1 Probe a disposable Stripe sandbox promotion for unpaid retry, concurrent payment, paid reuse and control of repeated invalid entries. Record results and the chosen authority.
- [x] 1.2 Implement checkout entry and paid reconciliation. Verify the approved campaign, allocated merchandise discount, standard delivery and paid amount with focused tests, including an odd-cent line total and an unexpected discount.
- [x] 1.3 Run local validation and a paid UAT order with stock, fulfillment, regular checkout and mobile entry checks.

## 2. Live campaign

- [x] 2.1 Release the checkout software through the existing UAT and PRD workflows and verify the hosted release identity.
- [x] 2.2 Verify a separately approved test code through unpaid PRD checkout. Expire the test session and confirm its stock hold has released before activating the attendee batches.
- [x] 2.3 Activate and verify 80 distinct codes in two sets of 40 with the same one-year expiry. Verify the private print PDF and prepare the operator handoff for the owner.

## 3. Cabin checkout reveal

- [ ] 3.1 Resolve private volume membership and Stripe totals in the existing checkout flow. Check group isolation, unchanged one-use and expiry rules, and the same Session handoff.
- [ ] 3.2 Integrate the approved Cabin reveal. Check both volumes, mobile layout at 320 and 390 px, reduced motion, stable opt-in music, and the fallback and ordinary checkout paths.
- [ ] 3.3 Run local validation and the release web build. Verify the integrated UAT checkout and CI release gates, then promote the exact SHA and verify production identity and behavior.

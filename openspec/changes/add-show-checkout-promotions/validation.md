# Checkout promotion verification

## Stripe sandbox probe

On 3 December 2026 a disposable Stripe sandbox using API version `2026-09-30.endive` showed that an expired unpaid Session left a one-use code active. In two competing Sessions, one paid the discounted €17 and the other stayed open and unpaid without charging the undiscounted €20. Six invalid-entry actions produced five invalid-code messages and one unobserved result, with no visible slowdown or challenge. The accepted plan requires a rate limit, so the Worker owns typed redemption.

A paid mixed basket of €12.36 × 2 and €3.37 returned €4.21 in discounts, split into €3.70 and €0.51. A single discounted quantity-two line of €24.72 returned €21.01. Stripe rejected native entry and a server-applied coupon for a custom-unit Price. The live store listing on 3 December returned 101 offers, each displayed with a fixed EUR price.

## Release status

The probe used disposable provider objects. It did not pay a live order, approve a release, or activate attendee codes.

The focused D1 test passed with competing orders, reuse after a terminal unpaid hold, and a code still unavailable after an order enters review. The focused public commerce route tests passed with a restricted code attempt, a rejected code, and a normalized accepted input. OpenSpec strict validation also passed.

The first whole-tree local run stopped in the release workflow Bash tests because Windows resolved `bash` to its WSL launcher. With Git Bash, the release tests and backend type check passed. The converged run passed 60 tasks and failed the Staff type check in the pre-existing working edit at `apps/staff/src/components/content/BandcampField.tsx:99`. `BandcampLookup` does not expose `recording` for every status. The checkout work did not edit Staff.

The converged local evidence is `.codex-artifacts/validation/2026-12-03T13-58-33-251Z-32252-cefa6d/summary.json`. Its source SHA was `5fef49f2c742494371fd3f5d1cbb212a74cc3e31`, with identical before and after fingerprints `5a3d79c71d3bf0545ccfbf90d004d56188515da74d5864b37cfbf9674d86b9b6`. Status was failed. This records the earlier Local checkout and repository checks. The release candidate excludes the Staff working edit.

Final local Chromium checkout checks passed at 320, 390, 768 and 1440 px. They covered promo disclosure, typed entry and removal, and the checkout request. The Playwright report is `.codex-artifacts/e2e/summary.json`. The focused `pnpm test commerce-persistence` run passed. The canonical UAT CMS build produced the UAT rate-limit binding and left campaign values outside the build artifact.

A disposable test code and coupon are configured for UAT. The paid UAT order, PRD verification and attendee activation remain pending. The draft print CSV exists only under ignored artifacts. It contains 40 distinct codes split evenly between the shows and is inactive.

## Activation inputs

Create the fixed-ID coupon `bbr-december-2026-showcase` separately in each provider environment. It applies 15% to merchandise for a single payment. Store the env-specific comma-delimited list in `SHOWCASE_PROMOTION_CODES` and its expiry instant in `SHOWCASE_PROMOTION_EXPIRES_AT`. The Worker exposes the shopper capability only when both settings are active and the rate limiter is bound. Configure a separate code for the test order. Activate the attendee list after the approved live check and verify the batch count and expiry before releasing the print list.

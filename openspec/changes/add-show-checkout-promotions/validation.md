# Checkout promotion verification

## Stripe sandbox probe

On 3 December 2026 a disposable Stripe sandbox using API version `2026-09-30.endive` showed that an expired unpaid Session left a one-use code active. In two competing Sessions, one paid the discounted €17 and the other stayed open and unpaid without charging the undiscounted €20. Six invalid-entry actions produced five invalid-code messages and one unobserved result, with no visible slowdown or challenge. The accepted plan requires a rate limit, so the Worker owns typed redemption.

A paid mixed basket of €12.36 × 2 and €3.37 returned €4.21 in discounts, split into €3.70 and €0.51. A single discounted quantity-two line of €24.72 returned €21.01. Stripe rejected native entry and a server-applied coupon for a custom-unit Price. The live store listing on 3 December returned 101 offers, each displayed with a fixed EUR price.

## Release status

The probe used disposable provider objects. It did not pay a live order, approve a release, or activate attendee codes.

The focused D1 test passed with competing orders, reuse after a terminal unpaid hold, and a code still unavailable after an order enters review. The focused public commerce route tests passed with a restricted code attempt, a rejected code, and a normalized accepted input. OpenSpec strict validation also passed.

The first whole-tree local run stopped in the release workflow Bash tests because Windows resolved `bash` to its WSL launcher. With Git Bash, the release tests and backend type check passed. The converged run passed 60 tasks and failed the Staff type check in the pre-existing working edit at `apps/staff/src/components/content/BandcampField.tsx:99`. `BandcampLookup` does not expose `recording` for every status. The checkout work did not edit Staff.

The converged local evidence is `.codex-artifacts/validation/2026-12-03T13-58-33-251Z-32252-cefa6d/summary.json`. Its source SHA was `5fef49f2c742494371fd3f5d1cbb212a74cc3e31`, with identical before and after fingerprints `5a3d79c71d3bf0545ccfbf90d004d56188515da74d5864b37cfbf9674d86b9b6`. Status was failed. This records the earlier Local checkout and repository checks. The release candidate excludes the Staff working edit.

Final local Chromium checkout checks passed at 320, 390, 768 and 1440 px. They covered promo disclosure, typed entry and removal, and the checkout request. The Playwright report is `.codex-artifacts/e2e/summary.json`. The focused `pnpm test commerce-persistence` run passed. The canonical UAT CMS build produced the UAT rate-limit binding and left campaign values outside the build artifact. The final `pnpm build:web` passed with `BLACKBOX_PREORDER_PROJECTION` set to the absolute path of `e2e/preorder-projection.json`.

## UAT and PRD software release

Release #693 used source SHA `b5f76c08040e539a82ef45c8d9d1ea6bfcb731da`. The initial push failed one web lint rule. The checkout follow-up passed lint, typecheck, repository tests, journey browser checks, Staff previews and the UAT build. UAT applied migration `0043_showcase_checkout_redemption.sql`. Worker and Pages identity checks and hosted static smoke passed. [Initial CI run](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47211823478), [successful UAT run](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47213163330), [UAT static smoke artifact](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47213163330/artifacts/15778397552).

A UAT Stripe sandbox order on release #693 paid €26.80 with a €4.20 merchandise discount and the accepted €3.00 delivery charge. D1 recorded the paid order. Stock finalized once, both outbox jobs delivered, and another attempt to use the same code returned HTTP 409. The isolated browser encountered Cloudflare Access on the payment return page. Stripe and the signed Worker and D1 checks verified the paid state and fulfillment. Evidence is in `.codex-artifacts/showcase-promotions/uat-paid-run-693.json`.

PRD promotion applied the same migration. The PRD Worker, store Durable Object and hosted site verified the same SHA and release number. The apex `/release.json` returned run `47213163330` and retained the previous publication ID. [PRD promotion run](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47216324035).

The separate unpaid PRD checkout check on release #693 showed €10.00 in merchandise, the campaign discount of €1.50 and standard delivery of €3.00, for €11.50 EUR. Stripe confirmed the session stayed unpaid and expired without a PaymentIntent or shopper details. D1 moved the order to `not_paid`, cleared the pending unit and reservation, and recorded no stock decrement or fulfillment outbox rows. Stock remained 5/5 at revision 1.

## Campaign activation

PRD activated both batches together on 4 December 2026 at 00:27:40 Athens time. All codes share an expiry of 4 December 2027 at 00:27:40 Athens time (`2027-12-03T22:27:40Z`). The validated private CSV contains 80 distinct codes, 40 per show, and preserves the original 40 codes. Its SHA-256 is `8f29a5a646f1d9b93eb8eb84fef276fc1db426ffa024e9bc38ed481b02b4bc62`.

The two campaign secret bindings were applied together. Readback on PRD release #693 showed checkout and promo entry enabled. The retired test code returned HTTP 409 without creating a new Stripe Session. No attendee code was submitted. The private print PDF was checked against all 80 codes and the shared expiry and is ready for owner handoff with the operator notes. Evidence is in `.codex-artifacts/showcase-promotions/prd-live-unpaid-and-activation-run-693.json`.

## Activation inputs

Create the fixed-ID coupon `bbr-december-2026-showcase` separately in each provider environment. It applies 15% to merchandise for a single payment. Store the env-specific comma-delimited list in `SHOWCASE_PROMOTION_CODES` and its expiry instant in `SHOWCASE_PROMOTION_EXPIRES_AT`. The Worker exposes the shopper capability only when both settings are active and the rate limiter is bound. Configure a separate code for the unpaid PRD checkout check. Activate the attendee list after that check and verify both batch counts and the expiry before releasing the private print list.

## Cabin checkout reveal

The owner accepted the Cabin visual check on the integrated Local checkout. Firefox previews at 320 and 390 px covered both volumes with controlled checkout responses. The confirmation and thank-you note stayed on one line, focus moved to the showcase heading, and the payment action stayed 44 px high without horizontal overflow. Bandcamp loaded paused. Focused Chromium checkout cases, backend checkout and Stripe tests, and the environment marker check passed.

The first local `pnpm validate` run observed the final mobile layout, copy and test fixture edits during its two passes. It recorded `invalidated` in `.codex-artifacts/validation/2026-12-04T10-46-54-176Z-6428-f25991/summary.json`. The final `pnpm validate --scope web` passed 19 affected tasks with `mode: partial`, status `partial` and exit 0. Its source SHA was `b5f76c08040e539a82ef45c8d9d1ea6bfcb731da`, with matching before and after fingerprints `207e031288738991674a7c682c43bdd8485a287674ebe77da4f6f1641d8b2e21`. The summary is `.codex-artifacts/validation/2026-12-04T10-58-45-413Z-30504-e7815b/summary.json`. The final web build and strict OpenSpec check also passed.

UAT release #694 serves `aefebd54f90c6612d100156454e4b60384d9ef86`. CI lint, typecheck, repository tests, Staff previews, journey browser checks, the UAT build and hosted static smoke passed. The deploy job verified Worker, store Durable Object and hosted identity. A direct UAT Worker read on the same SHA returned checkout, promotion and reveal capability enabled. [UAT release](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47321303222), [UAT static smoke artifact](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47321303222/artifacts/15834258514).

The UAT browser showed both volume artworks at phone width. Music played after the shopper selected Play. The Vol. I Stripe sandbox checkout completed an order for €26.80. Stripe reported €28.00 merchandise, €4.20 savings, €3.00 delivery, one completed event and no pending webhooks. The checkout return screen confirmed the order. The Worker and D1 recorded payment, one stock unit finalized, and both fulfillment jobs delivered. Trying the paid code again returned HTTP 409 and kept the reveal closed. The separate Vol. II Session expired unpaid and released its stock hold, returning stock to 77/77.

PRD received the private mapping as one separate encrypted Worker secret. Its two groups matched the existing 80-code campaign, with 40 codes per volume and zero overlap. The write preserved the established allowlist and expiry of `2027-12-03T22:27:40Z`. Promotion #61 rebuilt and released the accepted UAT source. The PRD apex and Pages endpoint reported release #694, exact SHA `aefebd54f90c6612d100156454e4b60384d9ef86` and UAT run `47321303222`. The existing publication ID `65f02401-66e6-4a4a-9b1d-68d09a20afda` remained in use. The PRD checkout API returned the same release identity with checkout, promotion and reveal enabled. PRD checkout verification used read-only release and capability requests, and paid behavior was verified in UAT. [PRD promotion](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/47324602074).

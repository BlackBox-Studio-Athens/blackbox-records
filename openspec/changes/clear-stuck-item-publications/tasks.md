# Tasks

## 1. Worker (non-UI)

- [x] 1.1 Verify a parked `item_publish` operation.
  - Compares the accepted snapshot, live receipt, D1 catalog and Stripe before a guarded journal-only close.
  - Inputs: the accepted snapshot revision, the commerce catalog row, and a read-only Stripe Product and Price readback, compared with the operation results.
  - When they match: close the journal row only, with outcome `verified`, the original `safeReason`, the resolution time and the proof IDs. Use one D1 update guarded by status, step and identity.
  - Otherwise: return a closed difference code.
- [x] 1.2 Add a member-started verify endpoint for "Check again" on a `needs_review` item. GET reads stay read-only.
  - The same-origin Staff POST returns a verified outcome or a closed difference code.
- [x] 1.3 Publish again with an explicit `supersede` of the parked operation.
  - A D1 batch preserves the parked attempt and starts an idempotent replacement.
  - The superseded row keeps its history.
  - The new operation starts in the same transaction.
  - Only a member request can do this.
- [x] 1.4 The scheduled reconcile verifies parked `revision_conflict` operations at `publication_requested`.
  - Scheduled maintenance uses the same verifier for up to five parked operations per pass.
- [x] 1.5 Recently done reports `verified` and `published_again` correctly. Add Worker tests for each path, including the existing pause regression.
  - To do carries the parked operation ID and safe reason, and Worker tests cover resolution, the read-only paths and the pause regression.

## 2. Staff (UI)

- [x] 2.1 For a `needs_review` item check, "Check again" calls the verify endpoint. The row clears on `verified`.
  - Done in Staff: Check again verifies, a difference shows one member sentence with Publish again (Check again for Stripe unreachable or a changed update), and the click-only code loads lazily (Overview 129,514 of 130,048 Brotli bytes); rendered states await owner review.
  - Otherwise it shows the safe reason in member words and one action, Publish again, which asks for confirmation.
  - Use existing components; owner review of the rendered states.
  - The owner approved the seven rendered states (1440 and 390) on 9 December 2026.
- [x] 2.2 The New menu opens on the first click: hover only loads its code, and the click swaps and opens it. This fixes a Firefox journey failure at the New menu step. Loops passed 30/30 in Firefox and Chromium; the owner approved it on 9 December 2026.

## 3. Release

- [x] 3.1 `pnpm validate`, `pnpm validate:editor`, UAT release, PRD promotion on the owner's request.
  - 9 December 2026: `pnpm validate` passed 62/62 (`.codex-artifacts/validation/2026-12-09T15-19-09-392Z-42608-43aa84`); `pnpm validate:editor` passed in Chromium and Firefox (`2026-12-09T15-08-47-973Z-56212-01f740`). UAT and PRD releases are pending.
- [x] 3.2 The owner presses Check again on Resurrection in PRD, and the outcome is recorded here.
  - 9 December 2026: UAT release run 48336016140 (green on attempt 2; one Chromium focus check in staff previews flaked) and PRD promotion run 48342304537 (PRD serves `7db32b41`, run #696). The owner pressed Check again on Resurrection and reported that it worked.
  - Log and D1 check (10 December 2026, read-only token): at 16:09:24 UTC `POST …/variant_vcb131c36c3c5c89ae60c82d69bece9e7/publication/verify` returned 200 with a difference, so nothing closed. At 16:09:37 the owner's Publish again (`POST …/publication`) marked parked operation `7a768a58` (`identity_conflict`) `superseded` at 16:09:33 and its replacement `9e7e8c85` reached `completed` at 16:09:41. No `item_publication*` failure event exists in the previous 3 days. The fix was Publish again, not a verified close.

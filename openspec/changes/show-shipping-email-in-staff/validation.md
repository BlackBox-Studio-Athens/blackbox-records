# Validation

## Local, 30 December 2026

- Base `345f2063` with this change uncommitted. `pnpm validate` passed all 65 tasks. Summary: `.codex-artifacts/validation/2026-12-30T00-44-58-612Z-3976-ee9437/summary.json`. sourceBefore.fingerprint `462e24e9cd651b039680e04986603c690a74e4af41a5095d9780736d1f420efb`, sourceAfter.fingerprint `462e24e9cd651b039680e04986603c690a74e4af41a5095d9780736d1f420efb`. The evidence and task files were written after this run.
- The dispatch service tests run against a local D1 database with a mocked provider. They cover the saved copy, one email per correction for two operators, retries with the same body and identity, an uncertain outcome, undo and re-mark before a correction leaves, a skipped email and missing provider configuration. The migration test keeps every earlier delivery row and creates no copies.
- `scripts/test-content-workspace.mjs --orders-shipping` passed in Chromium on the final Staff code at 320, 390 and 1280 px. Firefox passed before the review repairs to the correction states. The flow uses the real email template and fixture orders.
- Astra read the change in three reviews. All findings but one were repaired; that one was left on purpose, as recorded in the design limits. Astra did not read the repairs from its third review.

## UAT, 30 December 2026

- Push run `52658304040` deployed `aa4a7159` to UAT, including migration 0045, and passed the UAT smoke. The run as a whole failed: `staff-previews` starts the browser script with plain Node, which could not resolve the new email template import. The script now loads that template through `tsImport`. The shipping flow passed in Chromium when started with plain Node.
- Signed-in Staff API check on the disposable order `BBR-2026-12-04-UNDERGROUND-MAILORDER-FOLD`. The preview saved nothing. Mark shipped sent one email on the first attempt and its saved copy matched the preview. Of two identical corrections sent together, one was accepted and one got HTTP 409. The order then had two sent copies. UAT routes the messages to the managed sink. The provider accepted them; the sink inbox was not opened.
- Push run `52661373318` for `2ade1446` passed every job. The local Firefox shipping flow then passed too; earlier timeouts happened while another build used the whole processor.

## PRD, 30 December 2026

- The owner chose the live release. Promotion run `52663109482` applied migration 0045 and deployed `2ade1446`.
- Signed-in reads returned 16 orders with their delivery records. The order that started this change keeps its sent shipping email and has no saved copy, as designed. The public home and store pages returned HTTP 200. No email was sent and no order was changed.

## Not verified

- A preview, send or correction on PRD. The first real shipment or correction will exercise them.
- The BOX NOW map inside the changed form. The browser flow presets the changed locker.

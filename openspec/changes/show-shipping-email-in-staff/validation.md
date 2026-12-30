# Validation

## Local, 30 December 2026

- Base `345f2063` with this change uncommitted. `pnpm validate` passed all 65 tasks. Summary: `.codex-artifacts/validation/2026-12-30T00-44-58-612Z-3976-ee9437/summary.json`. sourceBefore.fingerprint `462e24e9cd651b039680e04986603c690a74e4af41a5095d9780736d1f420efb`, sourceAfter.fingerprint `462e24e9cd651b039680e04986603c690a74e4af41a5095d9780736d1f420efb`. The evidence and task files were written after this run.
- The dispatch service tests run against a local D1 database with a mocked provider. They cover the saved copy, one email per correction for two operators, retries with the same body and identity, an uncertain outcome, undo and re-mark before a correction leaves, a skipped email and missing provider configuration. The migration test keeps every earlier delivery row and creates no copies.
- `scripts/test-content-workspace.mjs --orders-shipping` passed in Chromium on the final Staff code at 320, 390 and 1280 px. Firefox passed before the review repairs to the correction states. The flow uses the real email template and fixture orders.
- Astra read the change in three reviews. All findings but one were repaired; that one was left on purpose, as recorded in the design limits. Astra did not read the repairs from its third review.

## UAT, 30 December 2026

- Push run `52658304040` deployed `aa4a7159` to UAT, including migration 0045, and passed the UAT smoke. The run as a whole failed: `staff-previews` starts the browser script with plain Node, which could not resolve the new email template import. The script now loads that template through `tsImport`. The shipping flow passed in Chromium when started with plain Node.
- Signed-in Staff API check on the disposable order `BBR-2026-12-04-UNDERGROUND-MAILORDER-FOLD`. The preview saved nothing. Mark shipped sent one email on the first attempt and its saved copy matched the preview. Of two identical corrections sent together, one was accepted and one got HTTP 409. The order then had two sent copies. UAT routes the messages to the managed sink. The provider accepted them; the sink inbox was not opened.
- Local Firefox runs of the shipping flow timed out at changing steps while another build used the whole processor. They prove nothing in either direction.

## Not verified

- PRD Access, provider delivery and migration 0045.
- The BOX NOW map inside the changed form. The browser flow presets the changed locker.

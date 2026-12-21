# Proposal

## Why

The Backend Worker records idle delivery ticks and unchanged preorder refreshes in the same Cloudflare account that stores Checkout, Stripe webhook and Content Publication diagnostics. In the 5–9 December 2026 PRD telemetry sample, Cloudflare estimated 1,490 paid-order delivery completions with zero items processed and 1,610 unchanged preorder pushes.

The retired sandbox Worker also still runs old catalog verification. All observed legacy Worker invocation buckets were cron exceptions, and the old database's 4,080 read queries aligned with the trigger minute or the minute after it. Current UAT runs on a separate Worker and database.

## What Changes

- Omit a scheduled delivery completion record when that task handled no work, encountered no degraded outcome and reached no budget limit.
- Omit successful preorder projection push records when the renderer reports no change. Keep changed pushes and every failed push visible.
- Preserve existing structured failure records, severity, redaction and request correlation. Retain summaries when scheduled delivery does work or needs operator attention.
- Remove the redundant `17 */6 * * *` trigger from `blackbox-records-backend-sandbox` as part of this change. Verify the removal by reading back the deployed schedules and checking for recurrence after the former trigger times.

## Capabilities

### New Capabilities

### Modified Capabilities

- `worker-observability` gains requirements for filtering no-op scheduled outcomes, preserving failure evidence, and removing the redundant sandbox trigger that produces obsolete exceptions.

## Impact

- Backend delivery schedule, preorder projection push and their focused tests.
- Worker Observability runbook and release evidence for the affected event names.
- Application changes affect emission of the specified records. The Cloudflare operation targets the single legacy Cron Trigger. Retain the sandbox Worker and database for recovery and verify the current UAT and PRD schedules.

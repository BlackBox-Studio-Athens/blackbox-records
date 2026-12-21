# Design

## Context

The combined Backend Worker runs scheduled delivery through `CommerceRuntime`. `runPaidOrderDeliverySchedule` emits four completion summaries after the drains return. `pushPreorderProjection` logs a success outcome after calling the public renderer and logs a warning if the call fails. The two paths already have the outcome data needed to identify idle work. See the [proposal](proposal.md) and [behavior contract](specs/worker-observability/spec.md).

The June environment migration moved UAT to `blackbox-records-backend-uat` and `blackbox-records-commerce-uat`. A tracked search found the old script and database identifiers only in archived design prose. Current UAT catalog verification is an explicit runbook command. Read-only Cloudflare inspection confirmed the old script's `COMMERCE_DB` binding to `blackbox-records-commerce-sandbox` and its live six-hour trigger. The timestamp and event-type evidence is recorded in `.codex-artifacts/resource-review/legacy-sandbox-follow-up.md`. [Migration](https://github.com/BlackBox-Studio-Athens/blackbox-records/commit/f5764857) · [Catalog runbook](../../../docs/catalog-promotion.md#changing-a-price)

## Goals / Non-Goals

- Make the log decision at the existing emission sites, where the outcome and failure context are available.
- Keep the current logger, event names, safe fields and sampling settings. Preserve request lifecycle logging, active delivery cadence, and preorder recovery.
- Stop the retired sandbox catalog verification at its source by removing its specific Cloudflare Cron Trigger. Keep the Worker and its D1 binding and database available for recovery.

## Decisions

1. **Filter completion records using the existing delivery outcomes.** For paid-order delivery, preorder estimate notices and withdrawals, emit the summary when the task handled results. For availability alerts, retain the summary if any of the delivered, dropped, expired, lease-lost, rescheduled or unnamed counts is positive, or if `budgetExhausted` is true. Keep per-item warnings and the existing catch-and-rethrow behavior. A logger-wide threshold would also affect unrelated event families. Worker head sampling can drop the entire request context, including its failures.
2. **Use the renderer acknowledgement.** Suppress a preorder success record only when the successful response explicitly reports `changed: false`. Use the same rule for scheduled and request-triggered callers. Preserve existing behavior for changed or unrecognized responses and for failures. The sender does not need a second projection identity cache, and the renderer can still recover on a later tick.
3. **Verify emission and retention separately.** Use the existing Worker tests to prove which records the app emits and whether it preserves failure handling. In an authorized UAT release, use the same event names to confirm stored changed and failed outcomes and absence of idle summaries across an observed tick. Compare billed ingestion only when provider usage and activity windows are comparable.
4. **Remove only the verified legacy trigger.** At apply time, read back the legacy script's schedule and binding, confirm the active UAT and PRD targets, and record the schedules for all three scripts. Remove only `17 */6 * * *` on `blackbox-records-backend-sandbox` using the Cloudflare dashboard control for that trigger. If the trigger is already absent, verify that state and continue with the same evidence checks. If the target or binding has drifted or an active dependency surfaces, record it before changing the schedule.

## Risks / Trade-offs

- Idle completion records served as an indirect heartbeat. Use platform scheduled invocation records and outcomes when diagnosing whether a tick ran.
- A filter based only on delivered counts could hide retries, expirations, unnamed items or budget exhaustion. Tests cover each non-idle counter and flag.
- Provider sampling, ingestion limits and retention affect visibility after emission. Verify application emission locally and describe any gap in hosted evidence.
- Cron changes can take up to 15 minutes to propagate. After propagation, inspect a full 24-hour UTC window once analytics are available. Cover all four former trigger times. Use the schedule readback as proof of removal and analytics to check for recurrence. [Cron Trigger propagation](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- The old verifier could write UAT catalog state when its apply policy was enabled. The observed legacy database series showed zero writes. Treat re-enabling the old trigger as a rollback with that historical behavior in mind.

## Migration Plan

Apply the trigger removal in the same change as the application filters. The removal is independent of the application release. Read back the three schedule lists and record the removal time before starting the observation window. If an active dependency is confirmed after removal and rollback is needed, use the saved expression to restore only the original trigger on the legacy Worker. Reverting the application change restores the prior log volume separately. Verify the application filters in UAT through the existing release workflow before PRD promotion.

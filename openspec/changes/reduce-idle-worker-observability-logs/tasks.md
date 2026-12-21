# Tasks

## 1. Scheduled delivery logs

- [x] 1.1 Filter only the four idle completion summaries in `apps/backend/src/application/commerce/orders/run-paid-order-delivery-schedule.ts`. Extend the schedule Worker test to verify an empty tick runs quietly, handled work still logs, each actionable alert counter and budget exhaustion still retains the summary, and an injected task failure retains its structured error and propagates. Run `pnpm test apps/backend/src/paid-order-delivery-schedule.worker.test.ts`.
- [x] 1.2 Document the scheduled-summary rule and how to identify a tick in `docs/worker-observability.md`, preserving existing edits. Check that the runbook names the affected tasks and the platform heartbeat signal.

## 2. Preorder projection logs

- [x] 2.1 Omit the projection push success event only for explicit `changed: false` in `apps/backend/src/interfaces/http/routes/preorder-projection-push.ts`. Extend the existing integration tests to verify both scheduled and request-triggered paths preserve changed outcomes and safe warning behavior, including request ID when available. Run `pnpm test apps/backend/test/integration/stock/preorder-projection-push.worker.test.ts`.
- [x] 2.2 Document the projection event rule in the same runbook. Check that the changed and failed outcome names still match the emitted records.

## 3. Legacy sandbox trigger removal

- [x] 3.1 Confirm the live `blackbox-records-backend-sandbox` script, its `COMMERCE_DB` binding to `blackbox-records-commerce-sandbox`, and the current UAT and PRD targets. Save the before-state schedule lists for all three Workers and verify that current catalog verification and release workflows use the replacement UAT target.
- [x] 3.2 Remove `17 */6 * * *` from the exact legacy Worker during apply. Read back the legacy, UAT and PRD schedule lists and record the change time. Verify that only the target expression was removed. Retain the legacy script, binding and database.
- [x] 3.3 After Cloudflare propagation and analytics settlement, record a full 24-hour UTC observation window covering each former tick. Use read-only Workers invocation and D1 query aggregates to verify no recurring legacy cron invocations or sandbox reads in the former minute-17 and minute-18 windows. Record any other traffic or coverage gap separately and investigate any recurrence before closing the task.

## 4. Integration evidence

- [x] 4.1 Run `pnpm validate` under the repository feedback policy and record the result for the final source fingerprint. Check the resulting diff for delivery behavior, projection recovery and request or platform logging changes outside the specified filters.
- [ ] 4.2 After an authorized UAT release, use bounded evidence to verify that a known idle tick lacks the filtered records and that representative changed and failed outcomes are still queryable. Record the UTC window, release, event counts and any sampling or billing visibility limits. Compare daily ingestion only where the provider supplies it for comparable activity.

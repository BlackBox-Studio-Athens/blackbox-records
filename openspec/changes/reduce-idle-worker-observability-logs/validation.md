# Validation

## Local checks

`pnpm test apps/backend/test/integration/stock/preorder-projection-push.worker.test.ts` passed. The focused integration coverage exercises unchanged, changed, and failed pushes through the scheduled and request-triggered paths.

All 27 cases in `apps/backend/src/paid-order-delivery-schedule.worker.test.ts` passed in the isolated run and in the affected suite after the Orders import fix. They cover a quiet empty tick, completion summaries for handled work, each actionable alert outcome, and a redacted failure that still propagates.

The Local acceptance checks cover the scheduled delivery and preorder projection logs. The diff review confirmed that delivery order, failure propagation, projection recovery, and request and platform logging retain their existing behavior. Browser and shopper journeys fall outside these log changes. UAT log acceptance remains task 4.2.

The first `pnpm validate` run detected a private Orders import in the test. The test and scheduler now use the existing Orders export. The next run reached the backend tests and passed the delivery cases, but the native commerce RPC test timed out at 60 seconds. The D1 setup hooks also timed out in `editorial-request-rewrite.worker.test.ts` and `internal-stock-ui-boundary.worker.test.ts`. The run used `mode: local` and recorded status `failed` at source SHA `7db32b41793591b6d15b2d518a21f98bb45b786c`, with matching fingerprints `72ab20a3a8ff7b9c6de98b063cfb0ddf1a3e3e8982820440069cd521ec7e435c`. Its summary is `.codex-artifacts/validation/2026-12-10T11-33-14-755Z-32668-17df15/summary.json`.

The final local validation pointer is `.codex-artifacts/validation/reduce-idle-worker-observability-logs-final.json`. It records the run summary path, mode, result, source SHA and before and after fingerprints.

## Legacy sandbox schedule

Cloudflare acknowledged removal of `17 */6 * * *` from `blackbox-records-backend-sandbox` on 2026-12-10 at 11:05:21.501 UTC. The dashboard connection timed out, so the operation used the [Cloudflare Worker Script Schedules API](https://developers.cloudflare.com/api/workers/scripts/schedules/methods/update/). A fresh read confirmed the target expression was the sole legacy schedule before the single schedule update. Three independent schedule reads completed at 11:05:24.069 UTC.

| Worker                             | Before         | After          |
| ---------------------------------- | -------------- | -------------- |
| `blackbox-records-backend-sandbox` | `17 */6 * * *` | Empty          |
| `blackbox-records-backend-uat`     | `*/15 * * * *` | `*/15 * * * *` |
| `blackbox-records-backend-prd`     | `*/5 * * * *`  | `*/5 * * * *`  |

The UAT and PRD schedule metadata matched the pre-change values. The retired Worker remained available with the same `COMMERCE_DB` D1 binding to `blackbox-records-commerce-sandbox` (`d8971b93-5db5-4583-9c06-7edf33e78cde`). The active Workers use separate commerce databases. The current [catalog runbook](../../../docs/catalog-promotion.md#changing-a-price) verifies with `pnpm stripe:catalog:verify --env uat`. The [release workflow](../../../.github/workflows/pages.yml#L152) builds the UAT Worker with `--env uat`, then deploys and verifies that release. The [Worker configuration](../../../apps/backend/wrangler.jsonc#L139) names its target `blackbox-records-backend-uat`.

## Legacy sandbox observation

The pre-removal control used the read-only Cloudflare token and GraphQL aggregates for 2026-12-09 00:00 UTC through 2026-12-10 00:00 UTC. Workers analytics returned four `cron` invocations with `status: scriptThrewException`, one at each former trigger time. D1 analytics returned 132 read queries and 244 rows read across the eight minute-17 and minute-18 buckets, with zero write queries.

The final read-only query ran on 2026-12-11 at 11:59:32 UTC, more than 38 minutes after the window ended. It covered 2026-12-10 11:21 UTC through 2026-12-11 11:21 UTC, with an exclusive end. The start allows the [Cloudflare propagation period](https://developers.cloudflare.com/workers/configuration/cron-triggers/). The former trigger times were 12:17 and 18:17 UTC on December 10 and 00:17 and 06:17 UTC on December 11. The query covers each of these scheduled times and the following minute.

Both datasets returned successfully. Cloudflare returned zero Worker invocation groups, zero cron requests or errors, and zero D1 query groups, read queries, rows read, or write queries. The four checkpoint queries also returned zero groups. No other activity or query gaps appeared in the cumulative result. The counts describe Cloudflare's returned adaptive aggregates, which remain subject to sampling and ingestion delays.

The cumulative result and four checkpoint results are in `.codex-artifacts/resource-review/legacy-sandbox-monitor/`. The cumulative file is `2026-12-11T1121Z-full-day.json`.

Use the read-only token for `workersInvocationsAdaptive`, filtered by exact `scriptName`, and `d1AnalyticsAdaptiveGroups`, filtered by exact `databaseId`. Use `datetime_geq` for the start and `datetime_lt` for the end on both datasets. Group Worker records by `datetimeMinute`, `eventType`, and `status`, and sum `requests` and `errors`. Group D1 records by `datetimeMinute` and sum `readQueries`, `rowsRead`, and `writeQueries`. Check for any legacy `cron` records and for D1 reads in the former windows. Record other traffic and any sampling or lag that limits coverage. Record a successful empty response as zero returned groups.

## Repository validation (21 December 2026)

`pnpm validate` passed on source SHA `eed9fb4b92c28751e5db6948d4fe16cbe00ef13b` with matching before and after fingerprints `981bab9329c39ed3493a05ac48eb5ed3610287b3b8f787644ae4dd1e59966f34` over 68 changed files. Summary: `.codex-artifacts/validation/2026-12-21T17-23-22-880Z-8128-99d5b0/summary.json`. The tree also held the operator CLI changes. A diff review found only the four idle summary filters, the `changed: false` projection filter and a moved `drainWithdrawalDeliveries` import; delivery behavior, projection recovery and request or platform logging are unchanged.

# Worker Observability

Backend observability uses Cloudflare Workers Logs, Workers Traces, and structured `console.info` / `console.warn` / `console.error` records. No Pino, Winston, Sentry, Datadog, Tail Worker, Logpush, or OpenTelemetry export destination is part of this slice.

Custom spans use `ctx.tracing` from the Worker `ExecutionContext`, which Cloudflare documents as the same custom-spans API exposed by `import { tracing } from "cloudflare:workers"`.

## Runtime Targets

| Product Environment | Worker target            | Logs sampling | Traces sampling |
| ------------------- | ------------------------ | ------------: | --------------: |
| Local               | base, `mock`, `mock-api` |           `1` |             `1` |
| UAT                 | `uat`                    |           `1` |           `0.1` |
| PRD                 | `prd`                    |           `1` |          `0.01` |

Logs stay at full sampling before PRD checkout opens so rare commerce failures remain diagnosable. Traces are lower in deployed targets to control volume. Raise trace sampling during a short diagnostic window, then return it in the same config file.

## Structured Events

Runtime events use stable `event` names and safe context fields: `productEnvironment`, `workerDeploymentTarget`, `requestId`, `method`, normalized `path`, `status`, `durationMs`, `outcome`, `safeReason`, `retryable`, `orderReference`, `storeItemSlug`, `variantId`, and safe provider surrogates such as `checkoutSessionIdHash`.

Do not log raw request bodies, cookies, authorization headers, Cloudflare Access tokens, Stripe signatures, raw provider payloads, email addresses, phone numbers, postal addresses, message HTML, D1 binding details, or full error stacks. Use the logger helper in `apps/backend/src/platform/observability/index.ts`; it omits `undefined` fields and redacts representative unsafe values.

Every `/api/*` response includes `X-Request-Id`. Support can ask a shopper/operator for that value and correlate it with `http_request_completed`, `http_request_error`, and domain outcome events.

Current runtime `console.*` inventory:

- Migrated: HTTP error handler raw error logging.
- Migrated: paid-order email and checkout newsletter outcome logs.
- Migrated: Stripe webhook service warnings.
- Migrated: scheduled catalog verification warning string.
- Availability alerts log counts and safe reasons only, never an address or alert identifier: `availability_alert_request_outcome` (`outcome` requested, not_found, ineligible or cap_reached, with `storeItemSlug`); `availability_alert_schedule_outcome` (delivered, rescheduled, dropped, expired, unnamed and lease-lost counts, `budgetExhausted`); `availability_alert_budget_exhausted` (Athens `day`, `budget`); `availability_alert_delivery_failed` (`attemptCount`, `outcome` rescheduled or deleted, `safeReason`); `availability_alert_item_unnamed` (`storeItemSlug`; the accepted publication does not name the item yet, so the alert waits).
- New: request completion, checkout capability/start, Stripe webhook receipt/reconciliation, internal stock, feature-gate failure, scheduled catalog start/success/failure events.
- Interrupted item publications emit `item_publication_failed` with the error category and, for a refused CMS request, its numeric `upstreamStatus`.
- Bandcamp lookup failures emit `bandcamp_resolution_failed` with the endpoint path, status and safe error category. `provider_challenge` identifies Bandcamp's HTTP 200 browser-check page; no page content, URL, credentials or raw exception message is logged.
- Analytics reads emit `analytics_read_failed` with a fixed `safeReason`: `upstream_http`, `upstream_graphql`, `upstream_invalid_json`, `upstream_body_too_large`, `upstream_invalid_shape`, `upstream_network` or `upstream_timeout`. Numeric `upstreamStatus` is included when a response was received. `analytics_cache_unavailable` retains `read_failed` / `write_failed`. The existing request logger supplies the request ID; no analytics credentials, account/site identifiers, raw GraphQL bodies or arbitrary exception messages are logged.
- Script-only logs under `apps/backend/scripts/**` remain outside Worker runtime logging.
- Store figures emit `store_stats_read_failed` with `database_read_failed`; order rows, amounts and arbitrary database errors are omitted. Search Console emits `search_stats_read_failed` with `upstream_auth`, `upstream_http`, `upstream_timeout` or `upstream_invalid_shape`, plus numeric `upstreamStatus` when available. Invalid JSON and bodies over 128 KiB use `upstream_invalid_shape`. `search_stats_cache_unavailable` retains `read_failed` / `write_failed`. The request logger supplies the request ID; service-account JSON, private keys, JWT assertions, access tokens, search terms, site identifiers and provider bodies never enter these records.

## Scheduled Delivery and Preorder Projection

Scheduled delivery omits completion summaries for idle tasks. The filtered events are `paid_order_delivery_schedule_outcome`, `preorder_estimate_notice_schedule_outcome`, `withdrawal_delivery_schedule_outcome`, and `availability_alert_schedule_outcome`. A task that handles work keeps its summary. The alert summary also records rescheduled, dropped, expired, unnamed, and lease-lost counts and exhausted budgets. Failures still emit the task event with `status: failed` and a safe reason.

To confirm that an idle tick ran, select the Worker and time window in Cloudflare Workers invocation analytics. Use the platform `eventType: cron` and its `status` as the heartbeat.

The `preorder_projection_push` event applies to both scheduled and request-triggered pushes. A successful response with `changed: false` suppresses the event. A changed push records `outcome: changed`, a safe projection identity, and the item count. A failed push records a warning with `outcome: failed`, a safe reason, retryability, and the request ID when available.

## Deployed Inspection

From `apps/backend`:

```sh
pnpm exec wrangler tail --env uat --format json
pnpm exec wrangler tail --env prd --format json
```

Use Cloudflare dashboard → Workers & Pages → selected Worker → Logs / Observability Query Builder for stored logs. Select `blackbox-records-backend-uat` or `blackbox-records-backend-prd`.

### Agent read access

Agents query stored logs and D1 with `CLOUDFLARE_READ_TOKEN` in the git-ignored `.env.launch`. It is the account token `blackbox-agent-read-only`: Observability Read, Workers Observability Read, D1 Read and Workers Tail Read, expiring 10 March 2027. It cannot deploy or write. Revoke or renew it in the dashboard under Manage account → Account API tokens. Never print its value.

Stored logs (times in Unix milliseconds; `needle` is a free-text match):

```sh
set -a && . ./.env.launch && set +a
curl -s -X POST -H "Authorization: Bearer $CLOUDFLARE_READ_TOKEN" -H "Content-Type: application/json" \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/observability/telemetry/query" \
  -d '{"queryId":"adhoc","view":"events","limit":50,"timeframe":{"from":FROM_MS,"to":TO_MS},
       "parameters":{"filters":[{"key":"$metadata.service","operation":"eq","type":"string","value":"blackbox-records-backend-prd"}],
                     "needle":{"value":"publication/verify"}}}'
```

D1 reads use `POST …/accounts/$CLOUDFLARE_ACCOUNT_ID/d1/database/<uuid>/query` with `{"sql":"SELECT …","params":[…]}`; list the UUIDs with `GET …/d1/database`. PRD commerce is `blackbox-records-commerce-prd`. Run only narrow `SELECT` statements: rows read count toward the Free-tier D1 quota.

Deployed UAT verification completed on 2026-06-24: a GET to `https://blackbox-records-backend-uat.blackboxrecordsathens.workers.dev/api/store/capabilities` returned `200` with `X-Request-Id: e45a7bb3-7dc7-423d-81f4-f6cc02cfcec4`, and `pnpm exec wrangler tail --env uat --format json` showed matching `checkout_capability_evaluated` and `http_request_completed` records with `productEnvironment: UAT`, `workerDeploymentTarget: uat`, `method: GET`, `path: /api/store/capabilities`, `status: 200`, and `outcome: ok`. Local validation also completed: `pnpm openspec -- validate adopt-workers-observability --type change --strict`, focused backend observability tests, `pnpm test:unit`, `pnpm check`, and `pnpm build`.

Frontend browser RUM, client-side errors, and Core Web Vitals are separate scope. Do not route browser telemetry through Workers Logs without a later OpenSpec change.

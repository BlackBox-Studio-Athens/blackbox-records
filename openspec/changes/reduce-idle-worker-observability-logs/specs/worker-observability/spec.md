# Worker Observability delta

## ADDED Requirements

### Requirement: Scheduled commerce logs exclude idle completions

The Backend Worker SHALL omit idle completion records for scheduled paid-order delivery, preorder estimate notices, withdrawal delivery and availability alerts. It SHALL retain structured records for handled work, degraded outcomes and failures.

#### Scenario: Scheduled delivery task completes without work

- **WHEN** a scheduled delivery task completes with no processed items, state changes, degraded outcomes or budget exhaustion
- **THEN** the Worker emits no completion summary for that task
- **AND** the task still runs its existing processing and cleanup.

#### Scenario: Scheduled delivery task records work or a degraded outcome

- **WHEN** a scheduled delivery task processes an item, expires or drops an alert, encounters a retry, lost lease or missing accepted item name, or exhausts a delivery budget
- **THEN** the applicable task summary retains its existing structured event name and safe outcome counts
- **AND** existing warning and error records retain their severity and safe context.

#### Scenario: Scheduled delivery task fails

- **WHEN** a scheduled delivery task throws
- **THEN** the Worker emits its existing structured error with the task event name and safe failure reason
- **AND** the scheduled failure propagates as before.

### Requirement: Preorder projection logs retain changes and failures

The Backend Worker SHALL omit successful preorder projection records that the renderer confirms were unchanged. It SHALL retain structured change and failure records for both scheduled and request-triggered pushes.

#### Scenario: Renderer confirms an unchanged projection

- **WHEN** a preorder projection push succeeds and the renderer confirms no change
- **THEN** the Worker emits no preorder projection success record
- **AND** the call completes with its existing behavior.

#### Scenario: Renderer applies a changed projection

- **WHEN** the renderer accepts a changed preorder projection
- **THEN** the Worker emits the existing structured change record with the safe projection identity and item count.

#### Scenario: Projection push fails

- **WHEN** transport, renderer rejection, or response handling causes the projection push to fail
- **THEN** the Worker emits its existing structured warning with a safe reason and retryability
- **AND** the warning retains the originating request ID when one exists
- **AND** the failure leaves the commerce response and scheduled recovery behavior intact.

### Requirement: Redundant sandbox catalog verification stops running

The system SHALL remove the retired sandbox catalog verification trigger from Cloudflare while preserving the active UAT and PRD schedules.

#### Scenario: Legacy trigger removal is verified

- **WHEN** Cloudflare schedules are read after the change
- **THEN** `17 */6 * * *` is absent from `blackbox-records-backend-sandbox`
- **AND** the UAT and PRD Worker schedules match their pre-change records.

#### Scenario: Former trigger windows are observed after propagation

- **WHEN** Cloudflare analytics cover 24 hours after propagation, including all four former scheduled times
- **THEN** the verification record shows no returned recurring legacy cron invocations and no recurrence of database reads at minute 17 or 18 of hours 00, 06, 12 and 18 UTC
- **AND** the record reports any observed traffic that the measurements cannot attribute to the retired schedule.

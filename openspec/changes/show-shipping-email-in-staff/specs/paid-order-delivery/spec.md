# Paid order delivery changes

## MODIFIED Requirements

### Requirement: Paid delivery kinds and states are closed

The system SHALL represent secondary paid-order work only as shopper_confirmation, ops_fulfillment, newsletter_registration, shopper_shipping, or shopper_shipping_correction, with status only pending, delivered, or needs_review.

#### Scenario: Paid order has no newsletter consent

- **WHEN** first paid reconciliation commits without complete consent
- **THEN** one shopper-confirmation row and one ops-fulfillment row exist
- **AND** no newsletter-registration or shipping-notification row exists.

#### Scenario: Paid order has newsletter consent

- **WHEN** first paid reconciliation commits complete consent
- **THEN** exactly one newsletter-registration row also exists
- **AND** payment alone creates no shipping notification.

#### Scenario: Delivery is actively processed

- **WHEN** a Worker claims a due pending delivery
- **THEN** the row remains pending with an active lease and incremented attempt count
- **AND** no separate processing or failed status is created.

### Requirement: A successful dispatch queues one customer shipping email

The system MUST durably queue at most one automatic shipping email per order with a successful protected change from Not shipped to Shipped. The dispatch mark and notification intent SHALL commit together before a provider call. Reads, payment reconciliation, failed or conflicting writes, and deployment SHALL NOT queue this email.

#### Scenario: Staff mark a complete paid order shipped

- **WHEN** an authenticated operator successfully marks a complete paid order shipped
- **THEN** its saved shopper contact receives the shipping notification through the existing transactional email routing
- **AND** the notification intent exists durably before delivery is attempted.

#### Scenario: A request is repeated or two operators act together

- **WHEN** a dispatch request is repeated, its response is lost, or concurrent operators submit the same earlier state
- **THEN** the existing conflict protection remains and at most one shipping notification is queued
- **AND** any provider retry uses that notification's same idempotency identity.

#### Scenario: A provider attempt fails

- **WHEN** the provider rejects or cannot complete a shipping email attempt
- **THEN** the successful dispatch mark remains Shipped
- **AND** its separate notification follows the existing leased, bounded retry and needs-review rules.

#### Scenario: A mistaken mark is undone

- **WHEN** staff undo a shipped mark
- **THEN** the existing dispatch correction succeeds without a correction email
- **AND** an already accepted message cannot be recalled
- **AND** a shipping notification selected for a later attempt while the order is Not shipped goes to needs review without a provider call.

#### Scenario: A corrected order is marked shipped again

- **WHEN** an order with an existing shipping notification is marked shipped again
- **THEN** no second notification is created and no delivered or needs-review notification is automatically resent
- **AND** an existing pending notification retains its original retry identity and bounds, and sends the details of the new mark.

#### Scenario: The change is deployed with historical shipped orders

- **WHEN** the new code is deployed, historical orders are read, or a payment webhook is replayed
- **THEN** no shipping emails are created for existing shipped marks.

### Requirement: Shipping email follows the approved shopper draft

Shipping HTML and plain text SHALL use the approved shopper frame, wordmark, typography, order reference, short dispatch copy and existing reply address. The subject SHALL identify shipment and the order reference. When recorded, the email SHALL show the locker used and each BOX NOW parcel number with a tracking link, and SHALL explain the pickup code and full-locker redirection. It SHALL NOT promise arrival timing, a reserved compartment or a new payment obligation.

#### Scenario: Shipping update is rendered

- **WHEN** an eligible shipping notification is rendered
- **THEN** it presents Shipping update, Your order has been shipped, the saved order reference, the approved short BOX NOW copy and Reply to BlackBox Records
- **AND** HTML and plain text agree, dynamic values are escaped, and the configured sender and reply address are retained
- **AND** browser preview and provider/email-client acceptance remain separate checks.

#### Scenario: Order contains pre-orders or non-record items

- **WHEN** an already dispatched order originally included a pre-order or merchandise
- **THEN** the email describes the order as shipped without old waiting estimates or an invented format
- **AND** it adds no price table, marketing or promised delivery date.

#### Scenario: One parcel number is recorded

- **WHEN** the dispatch record has one parcel number
- **THEN** the email shows Locker and Parcel number rows and a Track your parcel action to `https://boxnow.gr/en?track=` followed by the number
- **AND** it says the parcel waits at least 24 hours and BOX NOW's tracking page can add 24 more.

#### Scenario: Several parcel numbers are recorded

- **WHEN** the dispatch record has two or more parcel numbers
- **THEN** the email shows one numbered Parcel row and one Track parcel action per number
- **AND** it says each parcel gets its own pickup code.

#### Scenario: No parcel number is recorded

- **WHEN** the dispatch record has no parcel number
- **THEN** the email shows the locker used, when known, without a tracking action; when it is the shopper's locker, the row keeps its postcode, and when Staff cleared it, the email has no Locker row
- **AND** it still explains the pickup code and full-locker redirection.

#### Scenario: Staff used another locker than the shopper chose

- **WHEN** the locker used differs from the shopper's locker and staff give the reason
- **THEN** the email names the chosen locker and says it was full, or that another locker was used, and points to the locker shown
- **AND** without a reason, or when both lockers are the same, the email has no such line.

#### Scenario: Staff add a note

- **WHEN** staff add a note of at most 500 characters
- **THEN** HTML and plain text show it as separate paragraphs, with HTML escaped.

## ADDED Requirements

### Requirement: Each shipping email keeps the exact copy that was sent

The system SHALL save the recipient, subject, HTML and plain text of a shipping email with the dispatch mark, together with the operator and time. Every delivery attempt SHALL send that saved copy. A sent copy MUST NOT change. Emails queued before copies existed SHALL still send from the order facts, and no copy SHALL be invented for emails already sent.

#### Scenario: Attempt fails and is retried

- **WHEN** the first provider attempt fails and scheduled recovery tries again
- **THEN** the retry sends the same saved copy with the same idempotency identity
- **AND** the copy gets its sent time only after the provider accepts it.

#### Scenario: Unsent email is replaced

- **WHEN** staff undo a mark before its email is sent and mark the order shipped with other details
- **THEN** the unsent copy is replaced by the new one
- **AND** a copy that was already sent stays unchanged.

### Requirement: Staff can correct a sent shipping email

The system SHALL let staff send a correction for a shipped order whose shipping email was sent. The correction SHALL save the new locker, parcel numbers and copy, and queue its email, in one step. Each correction SHALL be a separate message with its own provider identity, and earlier copies SHALL stay on the order.

#### Scenario: Staff correct a parcel number

- **WHEN** an operator sends a correction with another parcel number
- **THEN** the shopper receives one email with the subject Updated shipping details and the order reference
- **AND** it asks them to use these details instead of the earlier email and says what was corrected.

#### Scenario: Correction is repeated or stale

- **WHEN** the same correction is submitted twice, or the dispatch record changed after the operator opened it
- **THEN** the later request is refused with a conflict and no other email is queued.

#### Scenario: Correction is not possible

- **WHEN** the order is not shipped, its shipping email was skipped or not sent, or an earlier correction is still pending
- **THEN** the correction is refused and nothing changes.

#### Scenario: Stopped correction is tried again

- **WHEN** the latest correction needs review, the dispatch record has not changed since, and staff try it again
- **THEN** the same saved copy is queued once with the same provider identity
- **AND** after an uncertain outcome only this retry is accepted, and only within 23 hours of the first attempt.

#### Scenario: Order is undone before the correction leaves

- **WHEN** staff undo or re-mark the order while a correction is pending
- **THEN** the obsolete correction goes to needs review without a provider call.

#### Scenario: Correction changes nothing

- **WHEN** locker and parcel numbers are unchanged, there is no note and no stopped correction can be tried again
- **THEN** the correction is refused and no email is queued.

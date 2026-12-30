# Staff order workspace changes

## MODIFIED Requirements

### Requirement: Staff record dispatch in Orders

Orders SHALL be the dispatch record. Staff SHALL mark a paid order with complete fulfillment as shipped, and MAY undo the mark after confirming. Each change SHALL record the operator and time, and the system MUST refuse a change based on a stale mark so an order cannot be marked shipped twice. A successful shipment mark SHALL durably queue at most one customer shipping email per order. Only the locker used and BOX NOW parcel numbers are stored as carrier data.

#### Scenario: Operator marks an order shipped

- **WHEN** an operator checks the email and chooses Mark shipped and send on a paid order with complete fulfillment
- **THEN** the order shows Shipped with the operator and time
- **AND** it leaves the Not shipped list
- **AND** the control says that this action sends the email
- **AND** the shipping email appears in Notifications with its actual delivery status, independently of Shipped.

#### Scenario: Two operators mark the same order

- **WHEN** a second operator submits a mark based on the order's earlier state
- **THEN** the write is refused with a conflict, the order is reloaded and the first mark stays
- **AND** no duplicate shipping email is queued.

#### Scenario: Operator undoes a mistaken mark

- **WHEN** an operator chooses Mark not shipped and confirms
- **THEN** the order shows Not shipped with that operator and time and returns to the Not shipped list
- **AND** the existing confirmation explains that an already sent shipping email cannot be recalled
- **AND** undo sends no correction email and re-marking does not create a second shipping notification.

#### Scenario: Order is not ready to ship

- **WHEN** an order is not paid or its fulfillment is incomplete or unavailable
- **THEN** no dispatch control is offered and the protected write refuses a change
- **AND** no shipping email is queued.

#### Scenario: Write lacks same-origin proof

- **WHEN** a dispatch write lacks verified operator Access, a same-origin Origin or `X-Blackbox-Request: 1`
- **THEN** it is refused without reading or changing the order
- **AND** no shipping email is queued.

#### Scenario: Operator filters unshipped orders

- **WHEN** the operator turns on Not shipped
- **THEN** the protected query returns only paid orders without a current shipped mark before pagination
- **AND** search, the other filters, Next and Previous keep working, and the filter is kept in the address.

#### Scenario: Shipping email delivery fails

- **WHEN** a shipping notification is pending or needs review
- **THEN** Staff shows that state under Shipping email without undoing the successful dispatch mark
- **AND** refreshes, searches and notification filters remain reads and never trigger another message.

### Requirement: Staff can skip the shipping email when recording dispatch

Eligible order detail SHALL show a default-checked Send shipping email checkbox before the primary action when no shipping-email delivery or saved opt-out exists. The workspace SHALL preserve the choice during refresh and failure, reset it between orders, and show a saved opt-out as neutral Shipping email skipped information.

#### Scenario: Staff records an already-shipped order

- **WHEN** staff unchecks Send shipping email and chooses Mark shipped
- **THEN** the protected dispatch request explicitly disables the email
- **AND** successful feedback confirms the shipment was recorded without queuing an email
- **AND** Notifications shows Shipping email skipped after reopening the order.

#### Scenario: Staff revisits a previous decision

- **WHEN** an unshipped order has a saved opt-out or an existing shipping-email delivery
- **THEN** its saved outcome appears instead of a new checkbox
- **AND** undo/re-mark neither removes an opt-out nor cancels or duplicates existing email work.

#### Scenario: Refresh, submission failure and order switching

- **WHEN** an eligible order refreshes or its dispatch submission fails
- **THEN** the entered checkbox selection remains
- **AND** selecting another eligible order starts with Send shipping email checked.

#### Scenario: Keyboard and narrow-screen use

- **WHEN** staff records dispatch using a keyboard or a phone-width viewport
- **THEN** the checkbox has a visible associated label and helper text, visible focus and a reachable target
- **AND** controls wrap without horizontal overflow.

### Requirement: Dispatch records the locker used and BOX NOW parcel numbers

Dispatch SHALL show Locker used, prefilled with the customer's locker and changeable, and one BOX NOW parcel number field with Add parcel for more. Each entered number SHALL be exactly 10 digits. Numbers and the locker used SHALL save with the Mark shipped change and be read back with the order. A Check the number on BOX NOW link SHALL open the tracking page for the first number.

#### Scenario: Operator ships one parcel

- **WHEN** the operator enters one 10-digit number and marks the order shipped
- **THEN** the number and locker used are saved with the shipped mark
- **AND** the queued shipping email uses them.

#### Scenario: Operator ships several parcels

- **WHEN** the operator adds a second number and marks the order shipped
- **THEN** both numbers are saved in entry order.

#### Scenario: Operator changes the locker used

- **WHEN** Send parcel would not take the customer's locker and the operator chooses Change and enters another locker
- **THEN** the new locker is saved as the locker used and the customer's original choice stays on the order.

#### Scenario: Number is invalid or missing

- **WHEN** a number is not exactly 10 digits
- **THEN** the step is refused with an inline error and nothing is saved
- **AND** leaving every number empty is allowed and sends the shipping email without tracking.

## ADDED Requirements

### Requirement: Staff check the shipping email before it is sent

When marking shipped sends an email, Staff SHALL show the exact email with its subject and recipient before anything is saved. The primary action SHALL be Review email, then Mark shipped and send. Staff SHALL ask why the locker differs from the customer's choice and offer an optional note. Without an email, the primary action SHALL be Mark shipped and the note and reason SHALL be absent.

#### Scenario: Staff review and send

- **WHEN** staff choose Review email
- **THEN** the whole email shows with status Not sent yet, and nothing is saved or sent
- **AND** Mark shipped and send records the shipment and sends that email.

#### Scenario: Staff go back

- **WHEN** staff choose Back to edit
- **THEN** every entered value remains.

#### Scenario: Email cannot be prepared

- **WHEN** the preview fails
- **THEN** staff see an error, the entries remain and the order is not marked shipped.

### Requirement: Staff can read and correct the sent shipping email

A shipped order SHALL show the locker used, the customer's locker, the parcel numbers and when the email was sent. View sent email SHALL show each saved copy with recipient, time, operator and status. Send correction SHALL use the same steps and SHALL appear only when the shipping email was sent and no correction is pending. Staff SHALL label an accepted notification Sent.

#### Scenario: Customer asks what they received

- **WHEN** staff choose View sent email
- **THEN** the saved copy shows in place, newest first when there are corrections
- **AND** it stays readable after staff undo the mark.

#### Scenario: Email is older than saved copies

- **WHEN** the shipping email was sent before copies were kept
- **THEN** Staff say that its text is not stored, and a correction remains possible.

#### Scenario: Staff send a correction

- **WHEN** staff change the locker or parcel number, or add a note, check the email and choose Send correction
- **THEN** one second email is sent and both copies show on the order
- **AND** the order shows who corrected it and when.

#### Scenario: Correction stopped

- **WHEN** a correction needs review
- **THEN** Staff say that it is not confirmed as sent, and offer Try the correction again when that cannot send it twice.

#### Scenario: Order changes during a correction

- **WHEN** another operator changes the dispatch record while a correction is open
- **THEN** the correction closes, the current details show and staff are asked to check them.

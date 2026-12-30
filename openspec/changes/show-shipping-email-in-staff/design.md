# Design

## Approved direction

The owner chose layout B, "Check, then send", in Loupe on 30 December 2026 (task `staff-shipping-email-round-1`, receipt `e84eb2f63d6bc81fb551ad5abdbbb424`). The approval covers the layout and the email wording. It does not cover a release.

## Decisions

- **The saved copy is the email.** Mark shipped renders the message once and stores it in the same batch as the mark. The first attempt and each retry send that copy, so Staff see what the provider received. An email queued before this change has no copy and is rendered as before.
- **One delivery row per correction kind.** A correction resets the `shopper_shipping_correction` row to pending. The table keeps its unique order and kind rule, and the existing lease, retry and review rules apply. Each correction keeps its own copy.
- **Separate provider identity.** A correction uses its copy ID as idempotency entity. The first email keeps the Checkout Session. A retry therefore repeats one message and never drops a new one.
- **Corrections need a sent email.** The order must be shipped, its first shipping email delivered and no correction pending. The request carries the `updatedAt` that staff opened. A second click or another operator's change gets a conflict.
- **An unsent email can still change.** When staff undo a mark before the email leaves, the next mark replaces the unsent copy. The replacement waits for an attempt that holds the lease. A sent copy never changes.
- **Missing provider configuration does not block a shipment.** Preparing the message needs only the public brand links and reply address. The mark and its copy are saved, and the pending email goes out when delivery works again.
- **A stopped correction can go again.** Staff resend the same saved copy with the same identity. After an uncertain outcome this is possible for 23 hours. The provider remembers the identity for 24 hours, and the spare hour covers a late scheduled run. A later refusal does not end the uncertainty, and no other correction is accepted in that time. Later, staff can send a new correction.
- **A correction belongs to one dispatch record.** If staff undo or re-mark the order first, the queued correction stops without a provider call.
- **The email shows in a sandboxed frame.** Scripts cannot run. Staff read the frame's height so the email is never cut.

## Limits

- If staff undo and re-mark an order after an uncertain correction, they can send a new correction at once. Blocking it could keep new parcel details from the customer.
- `OrderDispatch.updatedBy` names the last operator, so a correction replaces the name of the operator who marked the order. The copies keep both names.
- Sent means that the provider accepted the message. It does not prove that the message arrived.

## Release and rollback

Apply migration 0045 before the Worker. The migration rebuilds `PaidOrderDelivery` and keeps every row and index. Older code ignores the new table, but it cannot process a pending correction. Before a rollback, check that no `shopper_shipping_correction` row is pending.

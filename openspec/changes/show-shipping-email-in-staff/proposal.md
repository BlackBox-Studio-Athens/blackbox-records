# Proposal

## Why

A buyer chose a BOX NOW locker that was full, so staff sent the parcel to another one. The shipping email named the new locker without explaining the change. Staff could not see what the customer received, and could not send a correction.

## What Changes

- Staff check the exact shipping email before it is sent, and can add a short note.
- The email explains a locker that differs from the customer's choice.
- Each shipping email is saved with its order. Staff can read it at any time after sending.
- Staff can send a correction with a new locker, parcel number or note. It goes out as a separate email and the earlier one stays on the order.
- Notifications say Sent instead of delivered, because the system knows only that the provider accepted the email.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `paid-order-delivery` gains the saved copy, the changed-locker line, the staff note and the correction delivery kind.
- `staff-order-workspace` gains the review step, the sent copy and the correction.

## Impact

Migration `0045_order_shipping_email_copy.sql` adds the delivery kind and the `OrderShippingEmail` table. The internal Orders API gains three protected routes. The Worker, Staff order detail and the commerce runbook change. Shipping emails sent before this change have no saved copy.

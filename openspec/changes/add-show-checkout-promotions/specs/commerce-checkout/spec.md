## ADDED Requirements

### Requirement: Showcase merchandise promotion

The system SHALL accept an active showcase code for 15% off merchandise in one paid web-store order. Delivery SHALL retain the accepted charge.

#### Scenario: An attendee applies a code

- **GIVEN** the attendee has one active `BBR-***` code
- **WHEN** they enter the code at checkout
- **THEN** the payment total reflects 15% off all merchandise in that order
- **AND** the delivery charge and normal paid order fulfillment follow the existing checkout policy.

#### Scenario: The code is used for payment

- **WHEN** payment for a discounted order succeeds
- **THEN** that code cannot discount another paid order, including when another session is open or the paid order enters manual review.

#### Scenario: A checkout ends without payment

- **WHEN** a checkout using a code has a terminal unpaid result
- **THEN** the attendee can use the code on a later payment attempt before the campaign expires.

#### Scenario: A checkout discount is unexpected

- **WHEN** the Worker cannot verify the promotion or reconcile the original prices, delivered discount and amount paid
- **THEN** the order follows the existing manual review path.

### Requirement: Showcase promotion card batch

The showcase promotion SHALL have 40 distinct codes split into two sets of 20, with a shared activation and expiry one year later in Athens time.

#### Scenario: The card batch is ready for print

- **WHEN** the live discounted order smoke succeeds and the attendee codes are activated
- **THEN** the designer receives the private code list, the batch assignments and the common expiry date.

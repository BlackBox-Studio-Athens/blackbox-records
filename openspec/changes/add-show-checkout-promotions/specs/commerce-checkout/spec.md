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

The showcase promotion SHALL have 80 distinct codes split into two sets of 40, with a shared activation and expiry one year later in Athens time.

#### Scenario: The card batch is ready for print

- **WHEN** an unpaid PRD checkout confirms the discount with a separate test code and the attendee codes are activated
- **THEN** the designer receives the private code list, the batch assignments and the common expiry date.

### Requirement: Showcase checkout reveal

The system SHALL offer the accepted Cabin reveal after a showcase code is validated and before navigating to the prepared Stripe Checkout Session.

#### Scenario: An accepted code identifies a showcase

- **GIVEN** the accepted code belongs to one of the two private groups of 40
- **WHEN** the Worker prepares the Checkout Session
- **THEN** the reveal shows that showcase and the savings and total including delivery from the Session
- **AND** the browser receives no group membership list or ticket code in the reveal response, URL or assets
- **AND** the shopper can continue to the same Session with the payment action.

#### Scenario: The reveal offers a Bandcamp track

- **WHEN** the reveal shows music for the accepted showcase
- **THEN** it offers one track from its approved pool of two tracks for Vol. I or three for Vol. II, with Hylas excluded
- **AND** the selected track stays the same when the same reveal renders again
- **AND** playback requires shopper action.

#### Scenario: The optional reveal is unavailable

- **WHEN** the system can prepare checkout and the optional reveal is unavailable
- **THEN** the shopper can continue to the prepared Stripe Checkout Session by the standard handoff.

#### Scenario: Music is unavailable

- **WHEN** the selected track or the music embed is unavailable
- **THEN** the order figures and payment action remain usable.

#### Scenario: A shopper checks out without a showcase code

- **WHEN** the shopper starts checkout without a showcase code
- **THEN** the ordinary payment handoff applies.

#### Scenario: Checkout rejects a showcase code

- **WHEN** the Worker rejects a submitted showcase code
- **THEN** checkout keeps its existing error handling and the reveal stays closed.

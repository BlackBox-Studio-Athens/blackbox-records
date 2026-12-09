## ADDED Requirements

### Requirement: Parked item publications can be resolved

A shop update that stopped for review SHALL have a way forward. Check again SHALL verify it read-only against the live website, the commerce catalog and Stripe, and close it with an audit record only when all three already match. Otherwise Staff SHALL show the reason and offer Publish again, which supersedes the stopped update only on the member's confirmation.

#### Scenario: The shop and website already match

- **WHEN** a member presses Check again on an item whose stopped shop update already matches the live website, the catalog and Stripe
- **THEN** the To do row clears, Recently done shows the item as verified, and no publish, price, stock or checkout change happens.

#### Scenario: Something differs

- **WHEN** a member presses Check again and the live state does not match
- **THEN** the row stays with the reason in member words and a Publish again action, and nothing changes until the member confirms Publish again.

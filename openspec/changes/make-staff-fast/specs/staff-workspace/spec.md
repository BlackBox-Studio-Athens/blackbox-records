## ADDED Requirements

### Requirement: Fast Staff screens

Staff SHALL keep its shell and loaded code when a member moves between Staff screens, without a full page load. Each Staff URL SHALL still open directly, on reload and in a new tab. A screen SHALL make at most one data read when it opens, apart from images and member-started reads. A screen seen before SHALL show its last data at once and read again. Data shown from the cache SHALL NOT allow a write to stock, prices, orders or the website until the new read finishes.

#### Scenario: Moving back to a screen seen before

- **WHEN** a member opens Stock, then Orders, then Stock again
- **THEN** Stock shows its last rows within 0.1 seconds on the Local stack, shows that it is reading, and enables stock changes only after the new read finishes.

#### Scenario: Opening Review changes

- **WHEN** a member opens Review changes with more than 25 changes waiting
- **THEN** Staff makes one read for the first 25 changes and shows them, and reads more only when the member asks for the next page.

#### Scenario: Opening a URL directly

- **WHEN** a member opens a record URL in a new tab
- **THEN** the record page loads without reading the list it belongs to, and Back returns to the list URL as before.

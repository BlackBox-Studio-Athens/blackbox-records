## ADDED Requirements

### Requirement: A Show carries the facts shoppers need

A published Show SHALL have a title, a calendar date, a venue name, a doors time, an HTTPS ticket link and a poster image with alt text. It SHALL list at least one Headliner. It MAY have up to four ticket prices as positive integer euro cents in display order, an HTTPS Facebook event link, a short billing line, and Opening acts. Each lineup entry SHALL be either a published Artist reference or a plain name, never both. A Headliner MAY link one published Release by that Artist.

#### Scenario: Showcase Vol. I is complete

- **WHEN** the Show has title BlackBox Showcase Vol. I, date 2026-12-05, venue AN Club, Athens, doors 20:00, prices €10 / €12 / €15, the More.com link, the 4:5 poster with alt text, Sidus (linked to LOTUS) and Afterwise (linked to Disintegration) as Headliners, and Hylas as an Opening act by plain name
- **THEN** publication completeness reports no issues

#### Scenario: A required fact is missing

- **WHEN** the date, venue, doors time, ticket link, poster, poster alt text or every Headliner is absent
- **THEN** publication is blocked with a field-scoped message naming the missing fact
- **AND** the private draft remains saveable.

#### Scenario: A link is not HTTPS

- **WHEN** the ticket or Facebook link is not an absolute HTTPS URL
- **THEN** draft saving and publication reject the field with a field-scoped message.

### Requirement: The site selects upcoming shows by date

A published Show SHALL be upcoming from render time until its date passes in Europe/Athens; upcoming Shows order by date, then title. The header strip, Home and News SHALL present all of them. Artist and Release placements SHALL use the soonest one that includes them. With none upcoming, no placement SHALL render or reserve space.

#### Scenario: Two shows are upcoming

- **WHEN** Vol. I (5 December) and Vol. II (19 December) are published and today is 30 November in Athens
- **THEN** the header strip loops Vol. I, then Vol. II
- **AND** Home and News show Vol. I, then Vol. II below it.

#### Scenario: The show day ends

- **WHEN** a page is requested on 6 December 2026 in Athens, with no new publication or release since 5 December
- **THEN** Vol. I appears in no placement
- **AND** the header strip stands still with Vol. II alone, and Vol. II is the only show on Home and News.

#### Scenario: An Artist plays only the later show

- **WHEN** an Artist is in the Vol. II lineup but not in Vol. I
- **THEN** that Artist's page shows the Vol. II Next show box while Vol. I is still upcoming.

#### Scenario: No show is upcoming

- **WHEN** no published Show is dated today or later
- **THEN** the header strip, Home and News Live sections, Next show box and release-show line are absent.

### Requirement: A one-line strip announces the shows above the header

The persistent header SHALL show a single-line strip. Each upcoming Show SHALL be one link to its ticket link, containing, in order: Live with the weekday and date, the lineup (Headliners, then + Opening acts), the venue name, and Tickets. Below 40rem the lineup SHALL be omitted. The strip SHALL never wrap to a second line. Each link's accessible name SHALL include the show title, date and that it opens the ticket seller.

#### Scenario: Desktop strip

- **WHEN** Vol. I is upcoming on a 1440px viewport
- **THEN** the strip reads Live · Sat 05 Dec, Sidus / Afterwise + Hylas, AN Club, Tickets on one line.

#### Scenario: Phone strip

- **WHEN** the viewport is 390px wide
- **THEN** the strip reads Live · Sat 05 Dec, AN Club, Tickets on one line with no lineup.

### Requirement: Several shows loop in the strip

With one upcoming Show, the strip SHALL stand still and the whole strip SHALL be its link. With two or more (owner choice D, 1 December 2026), the Shows SHALL loop right to left, soonest first, divided by a star, and the loop SHALL pause under the pointer or keyboard focus. Repeats that keep the loop continuous SHALL be hidden from assistive technology and the tab order.

#### Scenario: Two shows loop

- **WHEN** Vol. I and Vol. II are upcoming
- **THEN** the strip moves Vol. I, then Vol. II, then Vol. I again from right to left without a gap
- **AND** the movement stops while the pointer is over the strip or a strip link has keyboard focus
- **AND** a screen reader announces two links, one per Show.

### Requirement: The strip stands still for reduced motion

When the visitor prefers reduced motion, several Shows SHALL stand still side by side without lineups. Below 40rem they SHALL also drop Live and the venue, so the strip stays on one line.

#### Scenario: Reduced motion with two shows

- **WHEN** the visitor prefers reduced motion on a 390px viewport
- **THEN** the strip stands still and reads Sat 05 Dec, Tickets, then Sat 19 Dec, Tickets on one line.

### Requirement: Home presents the show with its full poster

Home SHALL show a Live section directly before News. For each upcoming Show it SHALL contain the poster, uncropped at its own aspect ratio, and beside it:

- the date and billing line
- the Show title
- the lineup, with each Headliner's linked Release title and Opening acts marked Opening
- the venue, doors and prices
- Get tickets, as the primary action, to the ticket link
- the Facebook event as a quiet link, when present

Below 48rem the poster SHALL stack above the facts.

#### Scenario: Desktop Home section

- **WHEN** Home renders at 1440px with Vol. I upcoming
- **THEN** the full poster sits left of the facts, and Get tickets opens the More.com link.

#### Scenario: Phone Home section

- **WHEN** Home renders at 390px
- **THEN** the full poster spans the content width above the facts, and the actions take full width.

#### Scenario: Lineup entries link to their Artists

- **WHEN** a lineup entry references a published Artist
- **THEN** its name links to that Artist's page
- **AND** a plain-name entry renders as text without a link.

### Requirement: Several shows stack as poster rows

When two or more Shows are upcoming, each Live section SHALL give every Show its own row with a 300px static poster, soonest first, divided by a hairline (owner choice A, 30 November 2026). One upcoming Show SHALL keep the 420px poster column.

#### Scenario: Two shows on Home

- **WHEN** Home renders at 1440px with Vol. I and Vol. II upcoming
- **THEN** Vol. I's row comes first and Vol. II's row follows below it, each with its own Get tickets link.

#### Scenario: Two shows on a phone

- **WHEN** Home or News renders at 390px with both shows upcoming
- **THEN** each poster spans the content width above its own facts.

### Requirement: News opens with the upcoming shows

The News page SHALL show the same Live section as Home after the page title and before the news cards, with every upcoming Show. When the Live section is present, the news cards SHALL follow under a Latest heading. Without an upcoming Show the News page SHALL show only its cards, as before. The first news card keeps the page's high-priority image.

#### Scenario: News with two shows

- **WHEN** the News page renders with Vol. I and Vol. II upcoming
- **THEN** it shows Live with Vol. I, then Vol. II, then Latest with the news cards.

#### Scenario: News without shows

- **WHEN** no Show is upcoming
- **THEN** the News page shows no Live section and no Latest heading.

### Requirement: Artist pages show the Artist's next show

Each lineup Artist's page SHALL show a Next show box after the profile, before the latest release. It SHALL show the date, "<title> release show" when the entry links a Release, the Show title, venue, other lineup entries with Opening acts marked, and doors. Its action SHALL be Tickets from <lowest price> (Get tickets without prices), plus the Facebook event as a quiet link when present. Artists outside the lineup SHALL show no box.

#### Scenario: Sidus page

- **WHEN** the Sidus page renders with Vol. I upcoming
- **THEN** it shows LOTUS release show, BlackBox Showcase Vol. I, AN Club, Athens · with Afterwise · Hylas opens · Doors 20:00, and Tickets from €10.

#### Scenario: An Artist outside the lineup

- **WHEN** the Ouranopithecus page renders
- **THEN** it shows no Next show box.

### Requirement: Linked Releases mention their release show

A Release linked by a Headliner of the upcoming Show SHALL show the line "Release show · <Sat 05 Dec>, <venue>" with a calendar icon, linking to the ticket link. It SHALL appear on its Releases listing entry, after the description. Purchase actions, price and availability presentation SHALL remain unchanged.

#### Scenario: LOTUS on Releases

- **WHEN** the Releases page renders with Vol. I upcoming
- **THEN** the LOTUS entry shows Release show · Sat 05 Dec, AN Club after its description
- **AND** its Pre-order vinyl action and price are unchanged.

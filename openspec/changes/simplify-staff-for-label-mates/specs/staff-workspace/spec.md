## ADDED Requirements

### Requirement: Actionable publication rejections

The publication review and submission endpoints SHALL return private problem responses with a member-readable detail and a code from the closed publication rejection contract. Invalid submission JSON SHALL return HTTP 400 with `invalid_publication_request`. An authorization refusal SHALL tell the member to sign in again. A missing baseline SHALL return `publication_baseline_missing` and tell the member that an administrator must set up the website.

#### Scenario: A reviewed draft or website changes

- **WHEN** a selected draft or its accepted website baseline changes before review or submission
- **THEN** the response uses `selected_draft_changed` or `website_changed` and tells the member to review the current changes.

#### Scenario: A selection cannot be published

- **WHEN** submission finds blocked fields, missing dependencies, no changes, an entry already updating, or an incompatible retained request
- **THEN** the response uses `incomplete_drafts`, `publication_dependency_required`, `no_publishable_changes`, `entry_already_updating`, or `publication_request_conflict` with the corresponding reason.

### Requirement: Bounded publication queue drain

The CMS Worker SHALL process up to two pending jobs per invocation. It SHALL start no new job at or after 10 seconds, or after a job that withdraws content, processes multiple entries, adds more than two new images, or spends at least two seconds validating templates. Pending work SHALL retain an alarm. A retry deadline SHALL apply only while its job is at the head of the queue. Staff status and edit guards SHALL treat pending receipts as active only when the runtime runner can process them.

#### Scenario: Two requests are ready

- **WHEN** the first request settles while another is pending and the invocation has capacity
- **THEN** the second starts in that invocation and performs its own baseline and activation checks.

#### Scenario: An item publication has only a native revision receipt

- **WHEN** a pending receipt identifies an entry through its native revision
- **THEN** workspace status and the edit and link-order guards use the same entry identity as for a retained batch request.

### Requirement: Protected Staff collection lists with website states

`GET /_emdash/api/blackbox/workspace?collection=<collection>` SHALL require Staff access and return `items`, `total` and an optional opaque `nextCursor` with `Cache-Control: private, no-store`. Each row SHALL have one `publicationState` from `draft`, `changes`, `pending`, `checkNeeded`, `checkUnknown` and `published`. The query SHALL reject `status`.

#### Scenario: An entry has saved changes or a publication check

- **WHEN** Staff reads Releases, Distro, Artists, News, Shows, Navigation or Social links
- **THEN** the list classifies only the returned rows, using the saved-changes comparison from Review changes and the named checks used by To do
- **AND** a failed or uncertain active check yields `checkNeeded`, a remaining active pending check yields `pending`, and other entries yield `draft`, `changes` or `published` against the accepted snapshot.

#### Scenario: Staff filters and continues a page

- **WHEN** Staff combines `q`, `sort`, `cursor` and, for Distro, `area` or `format`
- **THEN** the page and its continuation contain only matching rows in the selected order
- **AND** the non-trashed collection total remains exact and independent of all page filters
- **AND** the list can continue when the collection contains more than 1,000 entries.

#### Scenario: The publication check source cannot confirm the page

- **WHEN** the source for publication checks fails or is incomplete for the page
- **THEN** the workspace returns the page, total and any continuation with `publicationState: 'checkUnknown'` on every returned row
- **AND** Staff displays “Status unavailable” for that state.

### Requirement: Protected Staff picker pages

`GET /_emdash/api/blackbox/workspace?view=picker&collection=<collection>` SHALL require Staff access and return at most 50 saved choices with an optional `nextCursor` and `Cache-Control: private, no-store`. The picker SHALL read one bounded ID range per request and SHALL continue across empty search pages when more records remain.

#### Scenario: A publication check is unavailable during editing

- **WHEN** Staff opens or searches the picker during a publication-check outage or within a large collection
- **THEN** the picker continues to return saved choices without reading publication checks, classifying website states or calculating counts.

### Requirement: Private batch order for Navigation and Social links

The Staff workspace SHALL protect `PUT /_emdash/api/blackbox/link-order` with Staff identity and the same-origin editorial request check. The body SHALL select `navigation` or `socials` and send every non-trashed entry once, in the desired order, as `{ id, expectedRevision }`, using the opaque `orderRevision` from each list row. The write SHALL accept at most 100 entries. It SHALL return `{ changedIds }` inside the success reply.

#### Scenario: Staff saves a new link order

- **WHEN** a request gives the complete current set of entries and matching revisions
- **THEN** one transaction stages new private revisions only for changed zero-based positions and preserves other saved fields
- **AND** Review changes sees those drafts while Content Publication and the accepted website snapshot remain separate.

#### Scenario: Another operation changes the collection or a link

- **WHEN** the submitted entry set or revision is stale
- **THEN** the write returns HTTP 409 `order_conflict` and stages no revisions.

#### Scenario: Content Publication is pending

- **WHEN** the submitted set and revisions are current and a pending Content Publication touches a submitted link, or pending receipts exceed the guard's read bound
- **THEN** the write returns HTTP 409 `publication_in_progress` and stages no revisions.

In Local D1, moving two links read 53 rows and wrote 16 for each collection. A stale revision read four rows and wrote zero.

### Requirement: Protected read of saved changes for one catalog entry

The Staff workspace SHALL serve `GET /_emdash/api/blackbox/workspace?view=entry-changes&collection=<releases|distro>&id=<entryId>` under its existing Staff access check with `Cache-Control: private, no-store`. The view SHALL accept exactly one ID and one collection and use the accepted public snapshot as its baseline. It SHALL read one entry, at most one saved revision with its required Artist reference, and the exact Price Draft key.

#### Scenario: An accepted entry has saved changes

- **WHEN** Staff requests an entry in the accepted snapshot
- **THEN** the ready result has kind `published`, the changed keys from that collection's content schema, and whether a Price Draft exists
- **AND** field differences use the same normalized comparison as Review changes.

#### Scenario: An entry has a Price Draft only

- **WHEN** the saved content agrees with the accepted snapshot and a Price Draft exists
- **THEN** the ready result has an empty changed-fields array and a true Price Draft flag.

#### Scenario: A draft has no accepted public record

- **WHEN** the saved entry exists and the accepted snapshot has no record for it
- **THEN** the ready result has kind `draft` and reports whether a Price Draft exists.

#### Scenario: The workspace cannot report the entry

- **WHEN** the exact entry ID does not exist in that collection or has been moved to trash
- **THEN** the read returns 404.
- **WHEN** a required source is unavailable
- **THEN** the read reports it as unavailable.

### Requirement: Retained item publication timestamps

The protected `GET /api/internal/variants/{variantId}/publication` read SHALL include the retained operation's start time as Unix milliseconds, or null when no operation is retained.

#### Scenario: A publication attempt failed

- **WHEN** the linked website receipt reports `failed`
- **THEN** the read includes its failure time as Unix milliseconds, or null for a legacy receipt without a recorded time.
- **WHEN** the receipt has another status or has not been created
- **THEN** the response omits the failure time.

### Requirement: Protected Staff to-do and review count reads

The protected Staff workspace SHALL serve the `todo` and `review-count` views of `GET /_emdash/api/blackbox/workspace` with `Cache-Control: private, no-store`. Each view SHALL accept only one `view` parameter. Review count and To do SHALL use the same saved-changes calculation.

#### Scenario: An independent To do source fails

- **WHEN** saved changes, orders or named publication checks are unavailable
- **THEN** To do reports that source as unavailable and returns the other sources
- **AND** capped results distinguish lower bounds or partial lists from complete results.

#### Scenario: The saved-changes scan reaches its cap

- **WHEN** more native content entries remain after the scan reaches its bound
- **THEN** both views return a lower bound using the Review changes predicate
- **AND** an editorial draft and a price draft for the same entry contribute one change.

#### Scenario: An item publication remains unresolved after its website receipt goes live

- **WHEN** To do reads the unresolved item operation and its linked website receipt
- **THEN** it shows one named item check that can be reread through the item publication status route
- **AND** a website attempt proven settled or superseded by an accepted revision or newer live receipt is omitted.

#### Scenario: The active order queue follows dispatch state

- **WHEN** Staff reads To do after an OrderDispatch is shipped, corrected or removed
- **THEN** the paid queue reflects the authoritative dispatch state and current Athens pre-order date
- **AND** shipped history is excluded before the active queue's read cap.

### Requirement: Staff shell with one grouped sidebar

The Staff shell SHALL show one grouped sidebar (Overview; Catalog; Website; Shop; Images and Stats), a top bar with Search or jump to and New, a breadcrumb only on record pages and on pages without their own sidebar entry, and a sidebar footer with Review changes, History and View website. Staff SHALL use the dark theme only. At most one shell overlay (menu, history, palette or New) SHALL be open at a time.

#### Scenario: A short desktop window

- **WHEN** a desktop window is under 860 px tall
- **THEN** the Catalog, Website and Shop groups fold, except the group of the current page
- **AND** sidebar rows keep 44 px targets.

#### Scenario: Review changes cannot confirm a count

- **WHEN** the review count is a lower bound of zero or cannot be read
- **THEN** Review changes stays a link and says the count is unconfirmed.

### Requirement: Overview To do and quiet state

The Overview SHALL derive its mode from the To do read and SHALL show the quiet state only when every source confirms that nothing is waiting.

#### Scenario: A source reports a lower bound of zero

- **WHEN** a To do count is a lower bound of zero and no other row is waiting
- **THEN** the Overview shows Count unconfirmed instead of the quiet state.

#### Scenario: A To do row is chosen

- **WHEN** Staff chooses a To do row
- **THEN** its destination opens directly: the entry for Check needed, Orders for order rows, Review changes for unpublished changes
- **AND** Check needed keeps Check again in the row.

#### Scenario: Nothing is waiting

- **WHEN** every To do source confirms that nothing is waiting
- **THEN** the Overview shows "Nothing needs you right now.", the period choice, the four figures and Recently done.

### Requirement: Review changes page

Review changes SHALL show saved changes in Needs a decision, Ready and Not ready groups beside a detail pane with before and after values and an on-demand preview. Ready changes SHALL start ticked, at most 20, and SHALL publish with one Publish action that never waits for the preview.

#### Scenario: Ready changes publish together

- **WHEN** Staff opens Review changes with ready changes and chooses Publish N changes
- **THEN** ordinary entries go in one content publication and each selling item then runs its price, website and shop steps on its own row
- **AND** the bar shows the publication stages and says that the member can leave only while the remaining work runs on the server.

#### Scenario: A change needs a decision

- **WHEN** the review names a required draft that is not ticked, or a selling item requires live-shop confirmation
- **THEN** the change stays out of Publish until Staff chooses Include for that draft or confirms the live shop.

#### Scenario: The server refuses or queues the publication

- **WHEN** submission returns a rejection code, or another publication is still pending
- **THEN** one line shows the code's reason and its one action, or "Another update is finishing. This one starts right after it." with Check status.

### Requirement: Publication status cadence

A pending publication's status SHALL be read every 500 ms for the first 10 seconds, every 2 seconds until 60 seconds, then every 30 seconds, with one read in flight, no reads while hidden or offline, an immediate read on return, and a pause with Check status after 30 minutes. The Overview To do read SHALL have no interval; it reads on entry, on confirmed changes and at most once a minute on return.

#### Scenario: A short publication settles

- **WHEN** a publication goes live within a second of submission
- **THEN** Staff shows On the website at the next 500 ms read.

### Requirement: Release and distro record page

Staff SHALL open Releases and Distro & merch entries as a record page with section rows and a Website card. A section row SHALL show a state word only when it asks for something: Changed or Needs attention. Changed SHALL come from the protected read of saved changes. The Website card SHALL show one state: Draft, Unpublished changes, Updating, Check needed or On the website.

#### Scenario: Saved changes are not on the website

- **WHEN** the entry is published and the saved-changes read names changed fields
- **THEN** the sections that own those fields show Changed
- **AND** the Website card shows Unpublished changes and names those sections.

#### Scenario: A blank required section before Publish

- **WHEN** a required section is blank and Publish has not been pressed
- **THEN** the section shows a muted Needs attention
- **AND** after Publish is pressed the Website card shows one validation message.

#### Scenario: A shop update failed

- **WHEN** the retained shop update for the entry failed
- **THEN** the Website card keeps Unpublished changes with one failure line and Retry.

### Requirement: Content lists

Releases, Distro & merch, Artists, News, Shows, Navigation and Social links SHALL open as a table with a total line, search and Sort, and no Status filter or per-state count. Each row SHALL show its website state word; a row whose check could not be read SHALL say "Status unavailable". A row SHALL open the record page. The page position SHALL read "1–25 of 135" when the size is known and "1–25" when search or a catalog filter narrows the list.

#### Scenario: Staff returns to a list tab

- **WHEN** the browser tab becomes visible again or the window regains focus on a shown list
- **THEN** the list reads again at most once a minute and keeps its rows on screen while it reads
- **AND** the list never polls.

#### Scenario: Staff searches a list

- **WHEN** Staff searches Releases
- **THEN** the URL keeps `q`, Reset filters appears and the page position reads "1–25" without a size
- **AND** the total line stays that of the whole collection.

#### Scenario: The list cannot be read

- **WHEN** the list read fails, is denied or the collection exceeds the scan bound
- **THEN** the page shows one sentence with its reason and Retry
- **AND** no rows from an earlier read stay on screen.

#### Scenario: Staff moves a link

- **WHEN** Staff moves a Navigation or Social link with Move up or Move down
- **THEN** the complete order is saved in one write and no other move starts until it ends
- **AND** a 409 reloads the list, says that the order was not saved and offers Retry.

### Requirement: Images library

Images SHALL show "N images shown", a grid of images, search by filename and an upload panel with one row per file and its own progress.

#### Scenario: One upload fails

- **WHEN** Staff uploads several images and one upload fails
- **THEN** that row shows its reason and Retry while the other files continue one at a time.

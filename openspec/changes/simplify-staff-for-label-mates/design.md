# Design

## Evidence

Map of the Local Staff site on 26 November 2026, rendered from the repository fixture server with Playwright at 1440x900 and 390x844. [jobs.md](jobs.md) lists 18 jobs with click counts and stuck points. [ledger.csv](ledger.csv) lists every datum and action per screen with its source of truth; it is the "lose no information" baseline. The owner's overview page: Staff Map artifact (private, 26 November 2026).

Not inspected: Stats with data, Show editor, Add item steps 2 and 3, Copies arrived and Mark not shipped dialogs, keyboard and screen-reader walkthroughs.

## Top problems

1. A blank new entry shows "Changes saved · Not live yet" and an enabled "Publish changes 1" (`ContentApp.tsx`).
2. One stock number has several names: the finder's "copies on hand" is the item panel's "For sale"; "Online", "Allocated online" and "Available to buy online" name one other number (`StockOperationsApp.tsx`).
3. The Price and stock tab uses four save models; instant-save success is announced only to screen readers.
4. Creation is split and mislabelled: "Add to the catalog" opens a list; the wizard and the artist path ask for different release fields.
5. Add item: empty Continue shows only browser bubbles; required markers are missing; "Keep as draft" still creates the live store item (`ItemSetupApp.tsx`).
6. "Publish changes" publishes directly or opens a review, depending on the entry.
7. Four look-alike discard and trash labels; destructive confirmations use the primary colour.
8. Screens contradict each other about price timing and refunds.
9. Messages stack (Overview with Stats down: four "Not available" rows, three alerts, three Retry buttons).
10. Impossible combinations can be entered (Remove stock with reason New delivery; Not shipped with Not paid).
11. Technical identifiers on member screens.
12. Outward effects without confirmation (Mark shipped emails the customer).
13. One thing, several names (Label details and Footer text; Formats, Format and Physical format).
14. Misleading empties and counts (list count is the page size).
15. Product safety's legal fields sit in Add item step 1.

## Step 0: vocabulary (owner decisions, 26 November 2026)

Stock quantities, with the code value each name shows:

| Name            | Meaning                                                                        | Code                            | Replaces                                                                             |
| --------------- | ------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------ |
| On hand         | Copies (or units) physically in the office, including paid copies not yet sent | `stock.quantity + owedQuantity` | We have                                                                              |
| Sold, not sent  | Copies in paid orders that still need sending                                  | `owedQuantity`                  | —                                                                                    |
| For sale        | Copies that people can still buy, anywhere                                     | `stock.quantity`                | the finder's "copies on hand"                                                        |
| For sale online | The part of For sale that the website may sell                                 | `stock.onlineQuantity`          | Online, Allocated online, Available online, Available to buy online, Online quantity |
| In checkouts    | Copies held by open website checkouts                                          | `heldQuantity`                  | Held for checkouts                                                                   |

On hand = For sale + Sold, not sent. For sale online ≤ For sale.

Website state of one entry:

| Name                | Meaning                                                                  | Replaces                                                                    |
| ------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Draft               | Never published                                                          | —                                                                           |
| Unpublished changes | Saved private changes to a published entry                               | Not live yet, Saved changes not on the website                              |
| Updating website…   | A publication is running                                                 | Publishing…, Updating the website and shop checkout…                        |
| Check needed        | Staff cannot tell whether a publication finished; one Check again action | Update not confirmed, Publication interrupted, Website update not confirmed |
| On the website      | The accepted public revision                                             | —                                                                           |

The website includes the shop. Text, photos and price of a sellable item share one website state; rows such as "Website and shop checkout" become "Website". Price remains a separate step inside the item.

Save state of the current edits: nothing to save, Saving…, Saved, Not saved (with Retry). A blank new entry has nothing to save and shows no "saved" text.

Verbs, one meaning each: Save keeps private changes; Publish puts saved changes on the website; Discard throws away changes and keeps the entry; Move to trash removes an entry from the website and lists. Delete is not used.

Deferred to its screen: order "Needs review" (used for payment and email), Formats/Format/Physical format, Label details/Footer text.

## Order of screens

0 vocabulary; 1 shell and Overview; 2 content editor frame; 3 Add item wizard; 4 Stock; 5 Orders; 6 Review and publish; 7 lists and Images; 8 website page editors; 9 Stats and Calendar. Shared patterns (status words, editor frame, finder, messages, confirmations, read panel with retry, stepper, shell and Back) are designed in the first step that uses them and reused after.

## States to close

| Where              | Today                                                                                | Becomes                    |
| ------------------ | ------------------------------------------------------------------------------------ | -------------------------- |
| Content workspace  | landing, media, document, reviewing                                                  | `WorkspaceView`            |
| Content editor     | dirty, busy, conflict, preparingPublication, pendingNew, upload and Bandcamp pending | `EditorPhase`              |
| Editor dialogs     | three confirm booleans                                                               | `EditorDialog`             |
| Autosave           | saving flags                                                                         | `SaveState`                |
| Add item           | step, mode, pending, draftPending, completed, draftSaved, needsReview                | `SetupPhase` + `SetupMode` |
| Stock entry        | direction and reason chosen apart                                                    | `StockEntry`               |
| Stock messages     | error and status strings                                                             | `StockOutcome`             |
| Pre-order close    | arrival flags                                                                        | `PreorderClose`            |
| Orders filters     | independent checkboxes                                                               | `OrderView`                |
| Locker choice      | separate fields                                                                      | `LockerChoice`             |
| Publication review | phase flags, preview readiness                                                       | `ReviewPhase`              |
| Read panels        | per-panel loading and error                                                          | `Read<T>`                  |
| Shell overlays     | menuOpen, historyOpen                                                                | `ShellOverlay`             |

## Acceptance per step

- Every `ledger.csv` row for the step's screens maps to a control or display.
- The step's jobs need fewer clicks or decisions than in `jobs.md`.
- Existing workspace scenarios and Worker contract tests still pass; new tests are few and focused.
- axe finds no serious issues on the changed screens.
- The owner reviews the rendered result.

## Step 1: shell and Overview (owner decision, 26 November 2026)

The owner rejected r1 (O1, O2) as too busy and chose **r2 C1, quiet list**. The brief is [step-1-brief.md](step-1-brief.md); the preview ran from fixture data with every capture stamped `S1 · r2 · C1 · <state> · <width> · fixture`.

- Header from 1440 px: logo, seven settled area tiles, quiet Add (Catalog: Release, Distro, Merch, Artist; Website: News, Show), outline Review changes with its count (plain text when idle or checking), and a Publishing menu (View website, Publication history, Calendar). Below 1440 px: logo, area name, Add, Review changes, Menu. Below 768 px: Add moves into Menu; idle Review changes shows only its icon.
- Overview adapts. With anything pending: To do as whole-row links ordered Check needed, Paid orders to ship (oldest age), Orders need review, Orders waiting for stock, Unpublished changes (first names); one sentence per row with the count inline; no buttons, numbers column or badges; Check needed is the only coloured row and runs Check again in place. Then one muted figures line with Open Stats. With nothing pending: "Nothing needs you right now.", the period toggles and the four figures with signed change.
- No filled element on the Overview. One line with one Retry for unavailable figures; one line with one Retry for unreadable to-do sources.
- Moved, not lost: quick actions to header Add and the Website and Stock areas; recent drafts to Review changes; period choice, read-time line, signed change and Google clicks stay on Stats while anything is pending.
- One Back pattern: a quiet "Back to <place>" strip above the title on task pages only.

**Superseded (26 November 2026):** the owner withdrew r2 C1 before implementation ("when I said overhaul I meant it") and asked for a reference-led overhaul of the whole Staff app using the design library and shadcn sources. The shell decisions of 17 September 2026 are reopened. Nothing from C1 was implemented.

Constraints found in the real code for any direction: the Overview reads seven sources with separate retry; "Check needed" today is only a failure flag (naming the entry and checking in place needs a publication or item read); order counts cap at 50 and unpublished changes are a five-per-collection sample; Review changes knows only whether changes exist, not how many, and its click is part of save interception (`staff:review-changes`); the Add menu and utilities render twice from one function; the shell module may depend only on staff-ui, staff-platform and staff-publication. Counts and named checks are non-UI contract work.

## Overhaul direction (owner decision, 7 December 2026)

After a reference board (20 existing works, four directions) and a Claude Design canvas ("Staff Redesign", artboards S1 r3, dark by default with a light tweak), the owner chose **C, recommended mix**: A Workbench's frame (one grouped collapsible sidebar, slim top bar with breadcrumb, ⌘K search and New; data-table lists with one Status column and faceted counts; side sheets for quick work; record pages with a summary column for website state, price and stock) plus B Desk's inbox-style To do on Overview with a stepping sheet, a check page before Publish and before Mark shipped, and inline count cells for a counting round only. Dark stays the default theme. Same jobs and fields as today; technical identifiers move behind a collapsed Technical details section.

This settles the concept. Each slice gets a project-rendered preview built from the real Staff components for design approval before product edits.

Slices: 1 shell and Overview; 2 release and distro record (includes the held Bandcamp field and item publication panel fixes); 3 lists (Releases, Distro and merch, Artists, News, Shows, Navigation, Social links, Images); 4 Stock with counting round; 5 Orders with check and mark shipped; 6 Review changes with check and publish; 7 Website pages, Stats, History (Calendar merged), Add item.

Non-UI contract work (Codex): a review count for Review changes; named Check needed entries with an in-place check; uncapped to-do counts or honest "N+" with a total read.

## Slice 1 design approval (owner, 7 December 2026)

The owner approved the S1 r4 project-rendered preview of C (shell and Overview, built on the real Staff CSS tokens and shadcn primitives; captures `s1-r4-c-*`) "as shown", with three decisions: **dark mode only** (no light theme or theme switch in Staff); **keep "Recently done"** on the quiet Overview (recent publications that reached the website, resolved checks, orders marked shipped), which needs a bounded read added to the To do data contract; and on windows under 860 px tall the sidebar **folds its Catalog, Website and Shop groups** so rows keep the 44 px target. Build adds the shadcn `sidebar`, `breadcrumb`, `kbd`, `tooltip` and full `command`/`dialog` registry components.

## Slice 1 result (owner, 7 December 2026)

The owner approved the built slice 1 (`S1 · impl r3 · C` captures from the Local app). Deviations from the preview, accepted with it: sidebar rows are 44 px; the paid-orders step shows count, oldest age and Open Orders but no customer list or "Start with", because the order search cannot list the oldest paid orders that are ready to ship (restore when it can); figures on the busy Overview link to Stats; New → News and New → Show open a blank editor; the New menu loads on first hover or focus. `tooltip` was removed again as unused. "Open Review changes to see them." is the fallback detail when changes have no names.

## Slice 2 design approval (owner, 7 December 2026)

The owner approved the S2 r1 preview of the release and distro record ([step-2-brief.md](step-2-brief.md); captures `s2-r1-c-*`) as shown, with three decisions:

- **On hand for a pre-order** whose copies have not arrived reads "Not here yet". This is a stated exception to On hand = For sale + Sold, not sent; For sale and Sold, not sent stay visible.
- The **Edit price** side panel ends with **Check and publish**, not Done.
- Per-section **Changed** words need a bounded read of what changed between the saved entry and the accepted public revision. Codex adds it (non-UI contract) before the build, together with start and failure times on the item publication status.

Preview guesses accepted with it: blank sections show a muted "Needs attention" until Publish is pressed; Move to trash on a published release is shown disabled with its reason; a failed shop update keeps the word Unpublished changes with one red line and Retry; Technical details has no state word. The build adds the entry name to the breadcrumb.

## Slice 2 result (owner, 7 December 2026)

The owner approved the built slice 2 (`S2 · impl r3 · C` captures from the Local app) after one adversarial review (18 findings) and two fix rounds. Deviations from the preview, accepted with it: the meta line reads artist · catalog number without a Back link (the breadcrumb returns to the list); stock is edited on Stock through Open; Discard saved changes is disabled with its reason for an item on sale, because the Worker refuses it; the Price card carries the shop status line (In the shop, Retired, Not on sale yet); incomplete drafts keep autosaving, so a release with missing required details can read "Saved".

## Slice 3 design approval (owner, 7 December 2026)

The owner approved the S3 r1 preview of the content lists and Images ([step-3-brief.md](step-3-brief.md); captures `s3-r1-c-*`) as shown, including two non-UI contract items for Codex before the build:

- The workspace list read gains the collection total, a count per Step 0 website state, a status filter and a row-level Check needed signal. The title line always shows the whole-collection total; only the pager shows the filtered range.
- Navigation and Social links save a new order with one batch write instead of one write per moved link.

Preview choices accepted with it: Status is a row of tabs with counts (zero states hidden; on phones inside one Filters sheet); releases show the catalog number under the title; Shows show date and venue and sort by date; Navigation and Social links sort by position with drag handles and Move up / Move down and no Sort control; Images keeps the grid with the upload panel and shows "N images shown" until the media read has a total; "Return to draft (phone)" is replaced by the record page breadcrumb. The build adds the shadcn `TableHeader` and `TableHead` parts and per-file upload progress.

## Simplification pass (owner, 8 December 2026)

A "less is more" review of slices 1 to 3 (Fable 5.2) ranked twelve cuts. Quick wins that change no recorded decision are adopted: one place for publication facts on the record page (Publication history leaves the More menu; Last publication folds into the Website card; no "Everything here is on the website." or "Same on the website."), one sentence per message (one Not saved line with Retry; the Edit price sheet keeps its badge and one sentence), fewer repeated words and links on Overview ("Most urgent first" and redundant area words go; one Stats link that keeps the chosen range), Basics shows only the date in its summary, no number on the "All" tab, and no second Add button inside an empty list.

The owner also chose these, replacing earlier decisions:

- Overview To do rows open their destination directly; the stepping sheet is removed.
- Record page sections show a word only when it asks for something (Changed, Needs attention); Done and Optional go. The title line drops "N sections need attention".
- The breadcrumb shows only on record pages and on pages without their own sidebar entry; elsewhere the title and sidebar highlight name the place.
- Navigation and Social links reorder with Move up / Move down only; the drag handles go. Search stays.
- Images shows the grid only. Waiver: the ledger rows "Grid / List view" lose their control; no datum is lost (the details sheet shows full filenames).
- Lists drop the Status tabs and their counts; each row keeps its Status word, and the title keeps the collection total. The list read no longer needs per-state counts or a status filter.

Kept: Recently done on the quiet Overview.

## Slice 3 and simplification result (owner, 8 December 2026)

The owner approved the built slice 3 and the simplification pass across slices 1 to 3 (`S1 · impl r5`, `S2 · impl r5`, `S3 · impl r4` captures from the Local app) after one adversarial review (no major findings) and one fix round. Accepted with it: a list read started by returning to the tab is quiet and keeps the shown rows if it fails; rows the publication check cannot confirm read "Status unavailable"; the price sheet confirms a draft with "Saved."; the Overview stepping sheet and the Status-filtered Releases states no longer exist. The owner also chose "Recently edited" as the first sort of content lists, as the S3 r1 preview showed; the build had started in title order.

## Delegated decisions (8 December 2026, about 03:40 to 11:40 Athens)

The owner, away for eight hours, delegated every choice they would otherwise be asked for: design options, visual review selections and Codex for non-UI work. The task: make changing, reviewing and publishing content far faster and easier, functionally first and then in the UI. The delegation does not cover commits, pushes, hosted or PRD calls, bundle budget changes or the maintainer's full-run grant. Each delegated choice below names the rejected options; none of them is owner-reviewed until the owner says so. A restorable baseline of the approved slices 1 to 3 tree is in `.codex-artifacts/staff-overhaul-baseline-2026-12-08/`.

- Slice 3 first sort: the owner reviewed `S3 · impl r4` and chose Recently edited. `S3 · impl r5` applies only that change (Reset filters stays hidden until something is set). The owner approved the full `S3 · impl r5` set on 8 December 2026.

### Review and publish: functional pass (delegated, 8 December 2026)

Evidence: a facts-only map of every change and publish path, with Local timings (one News entry: review 62 ms, submit to live 562 ms, journal 448 ms; two entries 765 ms). The backend is already fast. The member's wait and effort come from the Staff side and from unclear failures:

| Measure (Local)                                       | Before                                                                             | Target                                                                     |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Publish to "On the website" shown                     | ≈2.3 s (2 s status ticks over a 0.5 s job), plus preview readiness on wide screens | under 1 s; preview never holds Publish                                     |
| Clicks to publish k ready entries from Review changes | 3 + k                                                                              | 2                                                                          |
| Overview background D1 rows per open tab per hour     | 48,300 (805-row To do read every 60 s)                                             | at most 4,830 (no interval; events, focus and a once-a-minute return read) |
| Rejection reasons the member can read                 | none (every 409 says "The publication request conflicts with another request.")    | every reason, by a closed code                                             |
| Back-to-back publications (item with dependencies)    | second job waits for the +1 s/+5 s alarm                                           | next job starts when the first settles                                     |

Chosen backend changes (Codex): a closed rejection code with its reason on submit; drain the queue in one invocation (bounded); the edit guard also sees item-publication journal rows; the Local publication smoke runs again and reports per-stage times. Chosen Staff changes: a fast-then-slow status read (first seconds sub-second), Publish independent of preview readiness, Review changes publishes every ready change by default, and the Overview interval poll replaced by event and return reads.

Rejected: a long-poll or push status channel (adds Worker duration and a new transport for a 0.5 s job); skipping the server's repeat review on submit (it is the baseline safety check); shortening the hosted HTML cache window (hosted-only, cannot be verified Locally and needs a hosted pilot); including required drafts automatically (the spec keeps that an explicit staff action); an exact unbounded review count (cost grows with the catalog).

Unchanged invariants: journal before native publish, baseline identity, compare-and-swap pointer, request-ID idempotency, withdrawal pauses checkout, drafts never public, explicit dependency inclusion, preview never substitutes drafts.

Backend result (Codex): closed `PublicationRejectionCode` with a readable reason on review and submit; one invocation drains up to five jobs within 25 s; the edit guard, pending read and link-order guard now see item-publication journal rows (a real gap); the Local publication smoke runs again. No invariant-test assertion changed. Local journal times stayed at 0.5–0.8 s from queued to live. After an adversarial review (no major finding), a second pass bounded each drain to two jobs started within 10 s (stopping after heavy jobs), tied the retry deadline to its job, gave the 403 and a missing baseline readable reasons (`publication_baseline_missing`), returned 400 for malformed JSON, and limited the edit and pending guards to rows the runner can process. Staff status and workspace reads write no session rows, so the faster status cadence costs D1 reads only.

### Review and publish: design choice (delegated, 8 December 2026)

Three project-rendered options (`S6 · r1`, captures `s6-r1-*`): A, a Publish tray over any page; B, the full Review changes page with the list, a detail pane and a fixed publish bar; C, publish where you are, with Publish on each row. Chosen: **B**. It keeps every datum the current review shows (search, area filter, before/after values, image comparison, preview, discard) and still publishes k ready changes in two clicks. A was rejected because the tray drops search, the area filter and Discard all; C because the list loses before/after values and preview, and a row button per entry invites one publication per row. From C, the record page keeps its one-click Publish for a ready entry.

Build rules for B: ready changes are pre-selected; blocked entries sit apart with their reason and one fix; a needed Artist is included only by its explicit button; a selling item needs its live-shop confirmation and then joins the same Publish, which runs one content publication for the ordinary entries and each selling item's existing price, website and shop plan in turn, with steps shown on its row; Publish never waits for the preview; the bar shows the stage track and "You can leave this page. Publishing continues."; every refusal shows its code's reason with one action. The owner typed "Build B" on 8 December 2026. The build (`S6 · impl r1`) then passed an adversarial review with 7 major and 12 minor findings, all fixed in `S6 · impl r2` except one part: during a run, unticked ready changes stay hidden until "Review remaining changes". The fixes: a fresh baseline before each selling item's website step; Discard all changes restored; comparison and price shown before the live-shop tick; a dependency on an entry outside the batch blocks with its reason; dependencies matched by title and record reference; row runs carried inside the review phase, so a refusal cannot show success; a shared publication hook for both review screens. Not owner-reviewed. A preview conflict recorded during the choice phase could not be recovered: the build added `review-changes.css`, the guard extended its scope automatically, and the recorded snapshot no longer had the same files. On the owner's instruction ("you do everything for me") the slice 6 guard task was suspended with the B selection intact, and a new result task now binds the evidence to the current source. A read-only verification of r2 found three new major defects: rows on another page or hidden by search were blocked, a show was blocked by an already-live selling release, and a reload after a failed batch could run selling steps without a click. It also found tests that passed on the old code. `S6 · impl r3` fixes these. The capture run then found that the record editor's Publish crashed on first render (an initializer read a value declared later); it is fixed, with a first-render test for both review screens. The owner approved the `S6 · impl r3` result as shown on 8 December 2026 (11 registered states). Open details: after a publish the header count and badge update only on reload in the fixture; the not-published state keeps the group label "Publishing".

## Owner design approval (8 December 2026)

The owner reviewed the Local stack after the editor journey passed and approved the design in full ("Design fully approved"). In the same review the owner reported slow loading, even on the Local stack. Load times are measured and planned as separate work.

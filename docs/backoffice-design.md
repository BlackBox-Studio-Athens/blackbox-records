# Backoffice design reference

The staff interface is built on EmDash's APIs, not a second CMS or a replacement admin backend. EmDash owns content, private drafts, revision conflict checks, references, media, and the reused Portable Text editor. Label-specific forms and publication review coordinate these APIs with the existing commerce services. The native full admin screens are not the staff navigation foundation.

Living document · reviewed 2026-09-17 · audience: content editors and label members.

This is the design reference for the **staff workspace**. The public site's expressive music identity remains in [DESIGN.md](../DESIGN.md); staff work needs quieter typography, predictable actions, and accurate operational state. Update this document in the same change as a backoffice behavior or pattern change.

## Decision states and maintenance

- **Proposed**: researched recommendation, not implementation authority.
- **Accepted**: explicitly approved behavior awaiting delivery.
- **Implemented**: verified behavior, with evidence linked below.

For each change record the date, affected task, before/after screenshot, rationale, acceptance evidence, and any remaining limitation. Use browser screenshots of the real implementation, not generated mockups. Keep private customer/order information out of committed evidence.

## Review and publish, slice 6 (B) — implemented 2026-12-08, delegated, not owner-reviewed

Option B of the S6 r1 preview, chosen under the owner's delegation ([design](../openspec/changes/simplify-staff-for-label-mates/design.md)). `/review/` is one page: a list, a detail pane and a fixed publish bar. The old Select, Review and Publish screens are gone.

**List.** Rows sit in three groups. Needs a decision holds an entry whose review names a required draft ("Include <title>", explicit) and a selling item that needs its live-shop confirmation. Ready changes are ticked on arrival, at most 20, except the ones the member unticked. Not ready shows each reason and one fix link; an entry whose ticked, never-published Artist or lineup entry cannot publish in the same batch reads "Needs <title>, which is not ready yet". A required draft belongs to an entry only when that entry references it. Search, the area filter, the pager, the 20-change cap and the price-drafts-could-not-be-checked warning stay. Changes ticked on other pages stay in the selection and in the list; a ticked Release or Distro item on another page, or hidden by search, is read by ID so it publishes with its selling details; only when that read fails does it ask to be opened. The review covers exactly the ticked changes and is read again when they change; a ticked change that cannot publish leaves the selection with its reason, so it never holds one of the 20 places.

**Detail pane.** What changed shows the field-by-field before and after values, images included, plus the price for a selling item, for any change, ticked or not, so a live-shop confirmation is never given blind. Preview creates the private preview only when its tab opens, renders the publishable selection together and names its destination page. Open entry leaves for the editor. On a phone the pane opens as a bottom sheet. Each row's menu keeps Discard saved changes; the bar keeps Discard selected, which reads every ticked change afresh and names each one it keeps with its reason; the tools row keeps Discard all changes across pages.

**Publish.** Publish N changes sends the ticked ready changes at once (two clicks for k ready changes) and never waits for the preview. Ordinary entries go in one content publication; then each selling item runs its existing price, website and shop plan in turn, with its steps on its row and Retry on a failed step. The bar shows Preparing, Checking website, Confirming and On the website. It says "You can leave this page. Publishing continues." only while the remaining work runs on the server; while a selling item still has browser-run steps it says "Keep this page open until the shop steps finish." Before each selling item's website step the page reads that entry's current website baseline, because the batch has moved it; the reviewed revision stays fixed. Selling steps are kept in this browser, so a reload resumes them instead of claiming success. The end state reads "N changes are on the website" with View website and Review remaining changes. The bar is a live region, and after Publish focus moves to the bar's action or the title.

**Refusals and queue.** A refused review or publication shows its code's reason in one full-width line with one action (Review again, Include the dependency, Open entry to fix, Check status, Retry, Sign in again); a missing website baseline names the administrator and offers no action. A job waiting behind another pending publication shows "Another update is finishing. This one starts right after it." with Check status. The editor's own review uses the same codes, phase reducer and retained request; the record page keeps one-click Publish for a ready entry.

## Content lists and Images, slice 3 of C — implemented 2026-12-07, owner result review pending

The owner approved the S3 r1 preview on 7 December 2026 ([change](../openspec/changes/simplify-staff-for-label-mates/design.md)). Releases, Distro & merch, Artists, News, Shows, Navigation and Social links open as one list page; a row opens the record page or editor as before.

**List page.** The title, a quiet total line ("135 releases") and the add actions sit above the toolbar; there is no Status row and no per-state count. The toolbar holds search (300 ms), Sort (Recently edited, the default, or Title A–Z; Shows read by date) and, for Distro & merch, area and format. Reset filters appears only when a filter or Title A–Z is set; it clears them all, returns to the first page and reads the list again. Below 768 px Sort, the catalog filters and Reset filters move into a Filters sheet. The table shows a 40 px thumbnail, the catalog number under the title, collection columns, a selling summary ("LP · €26.00 · For sale online 12" or "Not for sale") and the state word; Check needed is the only coloured word, and a row whose check could not be read says "Status unavailable" in muted text. An empty list says "No news items yet." with no second Add button (the title bar has it). A shown list reads again when the member returns to the tab or window, at most once a minute; it does not poll. One "Pages" nav below the rows reads "1–25 of 135"; with search or a catalog filter the size is unknown and it reads "1–25". A later page that comes back empty reads the first page again; a repeated cursor turns Next off and says "This page did not advance. Return to the first page to continue."

**Link order.** Navigation and Social links show rows in position order with Move up and Move down; there is no drag handle. A move saves the complete order once with the revisions of the rows shown; links on other pages are read first. While a save runs, no other move starts and focus stays on the moved row. "Order saved. Publish from Review changes." confirms it. A conflict, or a moved link that is gone, reloads the list and says the order was not saved. A running publication shows "The website is updating. Try again when it finishes." with Retry. Moves are off, with one line that says why, while a search narrows the list or above 100 links. These two lists have no Status row and show the pager only past 25 links.

**Messages.** Empty ("No news items yet." with the add action), no results ("No news items match “vol. iii”." with Reset filters) and read failed ("The releases could not be read." with a one-line reason and Retry). A list over 1,000 entries, or states that cannot be confirmed, is a read failure, never a silent empty list.

**Images.** The title line reads "N images shown" (the media read has no total). Upload images opens the upload panel and the file chooser. A file that is not JPG, PNG or WebP, or is over 20 MB, lists at once as "Not added. reason" with no Retry. Other files upload one at a time with their own progress (XMLHttpRequest upload events), Uploaded, or "Not uploaded. reason" with Retry. Screen readers hear one summary line when files finish or fail. Hide collapses the drop zone and finished rows; waiting, running and failed rows stay. Leaving the page stops the upload, and the browser asks before a reload or close during an upload. An upload joins the grid unless an active search does not match it. Search by filename, the image grid and Show more images follow; there is no list view, and a tile opens the image details sheet, which shows the full filename.

**State types.** `ListRead` and `StatusFilter` (`list-model.ts`), `OrderEdit` (`ContentList.tsx`), `UploadItem` (`upload-items.ts`) and `MediaRead` (`ImagesPage.tsx`). Default sort is Recently edited; the URL carries `sort` only for Title A–Z.

**Known limits.** Singleton pages (Label details and the page editors) keep the old workspace read. `scripts/test-content-workspace.mjs` was updated for the new selectors and wire shape but only dry-run against `--serve`; its repeated-cursor check was removed because the Worker cursor is a position. Type check, Firefox and axe were not run locally.

Evidence: Local fixture captures `s3-impl-c-*` (1440, 1280 and 390 px) in the session scratchpad; `pnpm build:staff` and `pnpm performance:bundles --scope=staff` pass every route budget without a budget change.

## Release and distro record page, slice 2 of C — implemented 2026-12-07, owner result review pending

The owner approved the S2 r1 preview on 7 December 2026 ([change](../openspec/changes/simplify-staff-for-label-mates/design.md)). Releases and Distro & merch entries open as a record page; other collections keep the tabbed editor.

**Page.** The title (a blank entry reads New release or New item), a meta line (artist · catalog number; distro adds format) and a More actions menu (Preview, Discard saved changes, Move to trash) sit above two columns. Unavailable menu items stay focusable and name their reason; Discard saved changes is unavailable for an item on sale. The save line reads Saving…, Saved or one "Not saved: …" line; after a failed save it names the error and offers Retry, and a conflict, a failed Bandcamp check or a running website update names its reason instead. The title line does not count sections that need attention. The left column lists the sections (`EditorCards`) as rows with a summary and a state word only when the section asks for something: Changed or Needs attention. The Basics summary adds only what the title line does not show: the release date, or the distro condition. Changed comes from the protected entry-changes read. A blank required section, and every problem on a blank new entry, shows a muted Needs attention until Publish is pressed. Listening reads Needs attention when the Bandcamp check fails. Technical details has no state word. The right column holds the Website card, whose last line is the last publication (its date; Updating or Failed only when it did not finish) with the Publication history link, the Price card and the Stock card. Publication history is not in the More menu. The breadcrumb shows the entry name (Catalog / Releases / Lotus) and returns to the list.

**Website card.** One `WebsiteState` value: a loading placeholder, Draft, Unpublished changes (names the changed sections), Updating, Check needed or On the website (no further sentence). Publish waits until validation has loaded, and validation shows as one message in this card. A failed shop update keeps Unpublished changes with one red line and Retry. A shop update that waits for an administrator review, or an item never sent to the shop, keeps Publish. A pending publication is checked again automatically. Move to trash on a published entry is shown disabled with its reason.

**Price and stock.** The Price card shows the live price, any draft price and a shop status line: In the shop, Retired or Not on sale yet. An item on sale with no price draft has no further note. Edit price opens a sheet with the Unpublished change badge and one sentence; it ends with Check and publish. The Stock card reads the stock detail; On hand shows "Not here yet" for an un-arrived pre-order. Stock is edited on the Stock page (Open).

**State types.** `SaveState`, `WebsiteState`, `SectionState`, `ShopUpdate` and `EntryPublication` (`record-state.ts`); `WorkspaceView`, `EditorPhase` and `EditorDialog` (`editor-state.ts`); `ItemPublicationStatus` (`ItemPublication.tsx`). Each has an exhaustive switch.

**Known limits.** `scripts/test-content-workspace.mjs --selling --mobile-preorders` and the default journey still drive the old Price & stock tab. The recovery journey stops at the body editor's slash menu after the EmDash 1.7.1 upgrade. Type check, Firefox and axe were not run locally.

Evidence: Local fixture captures `s2-impl-c-*` (1440, 1280 and 390 px) in the session scratchpad; `pnpm build:staff` passes every route budget.

## Staff shell and Overview, slice 1 of C — implemented 2026-12-07, owner result review pending

The owner approved the S1 r4 preview of direction C on 7 December 2026 ([change](../openspec/changes/simplify-staff-for-label-mates/design.md)). This section supersedes the Overview paragraph below and "Staff navigation and identity, approved 2026-09-17".

**Theme.** Staff is dark only. There is no light theme and no theme switch. The sidebar uses a darker layer (`--sidebar`); `--warn`, `--ok` and `--link` name the status colours.

**Shell.** One grouped sidebar (shadcn `Sidebar`, 248 px): Overview; Catalog (Releases, Distro & merch, Artists); Website (Pages, News, Shows, Navigation & footer, Label details); Shop (Stock, Orders); then Images and Stats. The footer holds Review changes (count chip, `N+` for a lower bound; a zero lower bound or failed read stays a link with "count unconfirmed"), History (opens the Publication history panel) and View website (Local, UAT or PRD). Rows are 44 px. From 1024 px the sidebar collapses to a 64 px icon rail; the choice is stored as `staff-navigation:sidebar`, and a member who had hidden either old contextual sidebar starts collapsed. From 768 to 1023 px only the rail shows. Below 768 px the same sidebar opens as a drawer from Menu. On desktop windows under 860 px tall the Catalog, Website and Shop groups fold; the group of the current page starts open. The slim top bar has a breadcrumb only on record pages and on pages without their own sidebar entry (such as Social links or Calendar); elsewhere the page title and the sidebar highlight name the place. It also holds Search or jump to (Ctrl K or ⌘K; a lazily loaded shadcn `CommandDialog` with Go to and Do groups) and New (Catalog: Release, Distro, Merch, Artist; Website: News, Show). One `ShellOverlay` value holds the open surface: menu, history, palette or New. The palette follows links by clicking a real anchor, so editor save interception still applies.

**Overview.** The page mode is derived from the protected To do read: loading, busy, quiet or unconfirmed. Busy shows To do rows in urgency order (Check needed, paid orders to ship, orders that need review, orders waiting for stock, unpublished changes). Each row opens its destination directly: the entry, Orders (filtered for review or waiting stock) or Review changes. Only Check needed names its collection at the right; it is the only coloured row and keeps Check again in the row. One muted figures line follows with Open Stats. Quiet ("Nothing needs you right now.") needs every source to confirm nothing is waiting; it shows the period choice (`?range=`) with one More link to Stats that keeps the chosen range, the four figures with signed change, the read-time line and Recently done. A lower bound of zero shows "Count unconfirmed", never an empty inbox. One To do Retry line covers failed sources; one figures line with Retry covers failed Stats sources.

**Known limits.** The To do contract carries no ages, buyer names or waiting item names, so rows have no age column; the paid-orders step reads the first five orders only when it opens. The sidebar shows no Orders count on other pages, because the shell reads only the review count there. Calendar is reached from the palette and `/calendar/`; the History panel has no Calendar link yet. New News and New Show open their lists until the editor accepts `new=1` for them. Eager JavaScript grew by about 14 KB Brotli per Staff route (20 KB on Overview) on top of a baseline that already exceeded the route budgets.

Evidence: Local fixture captures `s1-impl-c-*` (1440×900, 1440×820, 1280×800, 390×844) in the session scratchpad; browser acceptance at the other widths and in Firefox is not yet run.

## Record-label workspace — accepted 2026-09-17, implementation under verification

This decision supersedes the Content landing dashboard, persistent staging queue, manual refresh controls, separate Items navigation, and closed-by-default desktop preview described in the historical research below. The accepted implementation plan is tracked in [the change checklist](../openspec/changes/archive/2026-09-22-redesign-staff-workspace/tasks.md). Do not treat old research screenshots as evidence for the redesign.

Use one dark workspace: **Overview**; **Catalog** (Artists, Releases, Distro & merch); **Website** (Pages, News, Navigation & footer, Label details); **Images**; **Stock**; **Orders**. The root and logo open Overview. Existing content and variant links remain supported. Navigation describes members' work, while editorial, price, stock and publication authorities remain separate.

Overview is stats-led (option A, "Brief, then to-do", chosen by the owner on 27 October 2026; [change](../openspec/changes/redesign-staff-around-stats/design.md)). A Today / 7 days / 30 days control (stored as `?range=` on `/`) and More (Stats) sit under the heading. One sentence of actual figures follows, then four ruled rows: Visits, Paid orders, Paid total and Google clicks, each with a signed change against the previous period in text and a link to its Stats comparison. Not connected, failed and missing figures are worded, never shown as zero; each source retries on its own. A read-time line states UTC days and the Google data date. **To do** lists only non-zero rows: paid orders to ship (with the oldest payment age), orders waiting for stock, orders that need review, an unconfirmed website update and saved changes not on the website. Counts come from bounded reads: 50 paid unshipped orders and five unpublished entries per collection; a capped count shows "N+". Add to the catalog, Edit a page and Update stock follow as outline buttons, then five recent drafts. No fabricated totals or workflow tutorial. Website Pages opens Home, About, Services, Distro introduction and Buying & delivery directly. Buying & delivery retains its wording approval.

Editors save private drafts after 1.5 seconds without typing. Unfinished fields may be saved; structural, size, security and supplied-reference checks still apply. Publication completeness is checked separately. One save runs at a time; newer typing survives older responses. Failure and conflict retain local input. Navigation must finish saving or offer recovery. Closing a browser is never a save guarantee.

Publish changes reviews an exact saved version and its destination. New typing remains private. Optional list selection uses the existing twenty-entry limit; the old persistent staging step is removed, and old retained selections are recovered for explicit review. Per-entry website state comes from the accepted snapshot, not the latest global publication. An item's Publish changes also carries its price draft: typed prices save as EmDash drafts (`blackbox-editorial` plugin) and go live only through that item's single review, which applies the existing price command and, for items on sale, item publication. Stock changes stay immediate and separately confirmed.

Releases and distro/merch use Details, Selling and Stock. Creation follows Details → Price & starting stock → Review; a website-only release skips selling. A sold-out title is a valid state. The stock workspace offers Add or remove copies and Count stock, preserves entered quantities when background reads change, and requires reassessment of a changed count baseline. Orders searches the complete server result set with cursor pagination. It opens on **To ship** (paid, not shipped; 27 October 2026, `redesign-staff-around-stats` slice 3); **All orders** writes `?view=all` so the unfiltered list survives reload. Rows show the customer name and total for paid orders and "No customer yet" with an eight-character reference for unpaid checkouts. Below 768 px the filter panel opens from a **Filters** button that counts active filters. Previous and Next sit below the list. Email delivery never means parcel dispatch.

At 320, 390 and 430 px, keep Menu and Review changes fully inside the phone header with 44 px targets and the existing Staff stamp scaled to fit. The current area remains identified in Menu. Editor status gets its own row; publication, draft and retry actions wrap within the available width and stay in the sticky toolbar. The editor owns scrolling; the outer CMS frame must not scroll when focus moves. Selling settings and stock operations form one full-width column; only the compact stock metrics share a row. Stock mode controls wrap when needed. Native month/date inputs retain readable values, labels and focus outlines, and Save pre-order and Copies arrived use full-width phone actions. Desktop layout and the existing draft, publication and stock authorities remain unchanged.

The focused rendering check is `node --import tsx scripts/test-content-workspace.mjs --selling --mobile-preorders`. It uses disposable Local fixtures and checks control bounds, touch targets, keyboard reachability, month/date previews, validation, stock conflict/recovery, Menu, editor autosave recovery, Stock and Orders. Before/after captures and source-bound results belong in `.codex-artifacts/preorders/followup/staff-mobile/`; document overflow alone does not establish that a control is reachable.

Every area title uses the shared `staff-page-title` scale: 28 px, weight 600, 24 px below 768 px (27 October 2026, `redesign-staff-around-stats` slice 2). List and area pages omit a Back link that would only lead to Overview, which the header and logo already open; task returns (editor to list, order to Orders, or an explicit origin) remain. On desktop, Overview, Stats, Orders and Images keep centred reading columns (owner decision, 27 October 2026); other areas start at the content inset. Below 1440 px the header names the current area beside the logo, using Changes and Calendar for the review and calendar pages; below 360 px the logo shrinks to 96 px so the name fits at 320 px.

Use sans-serif text, 16 px inputs, 44 px targets, restrained headings, blue actions, and semantic states with text. At 1280 px and above, editors start beside a resizable preview; visibility preference is remembered. Smaller widths use Edit/Preview tabs. Public components retain their own design. Images stays flat, with contextual selection, placement-owned alt text, search and a grid (the picker keeps its grid/list choice).

### Staff navigation and identity, approved 2026-09-17

The selected A direction supersedes the all-in-one global sidebar. At widths of at least 1440 px, use a 72 px dark header with seven equally prominent labeled icons: Overview, Catalog, Website, Images, Stock, Orders and Stats. Muted gray, violet, blue, sage, copper, teal and straw-yellow icon backgrounds identify these areas; filled backgrounds and stronger text identify the active area. Blue remains the primary action color. Navigation adds no reads or counters. Between 1440 and 1919 px the header utilities (Publication history, Calendar, Add, View website) stay in the Menu drawer so nothing is cut off; from 1920 px they sit in the header.

Catalog opens Releases and shows Artists, Releases and Distro & merch in a 256 px contextual sidebar. Website opens Pages and shows Pages, News, Navigation & footer and Label details. Sidebars stay visible while editing, with an optional hide control remembered per area. Other areas use the full content width. Below 1440 px, a compact header names the current area and opens a labeled Menu drawer containing the same destinations and contextual links. Existing draft-save interception protects navigation; menus do not dismiss a failed save.

Add opens existing Artist, Release, Distro and Merch creation flows. View website opens the matching Local, UAT or PRD public homepage in a new tab. Preserve the UAT indicator and existing URLs, Back behavior and editor state.

The user selected logo C, Office stamp, after three image-generated concepts using the original logo as reference. The available built-in image model was explicitly approved instead of an unverifiable GPT Image 2.5 selection. Following the user's fidelity correction, production uses the selected C artwork extracted directly from the approved concept image, with its dark background removed and edge transparency reconstructed. Do not substitute an HTML badge or regenerate the lettering. The transparent 686 × 162 PNG preserves the selected composition and replaces only the staff logo asset. The accessible logo name is BlackBox Records Staff and it links to Overview. Public branding is unchanged. The reference image remains in the local generated-image evidence, not the shipped assets.

Verify the shell at 390, 768, 1280, 1439, 1440 and 1600 px in Chromium and Firefox, including menu focus, pending saves, selection, contextual visibility, logo readability and overflow. Browser evidence remains under ignored validation artifacts.

### Stats, accepted 2026-10-12

Stats normally reads automatic Cloudflare Web Analytics (RUM). For ranges containing 16 October 2026, the backend also adds a frozen estimate of 50 visits and 50 conservative page views for the launch gap, from 10:38:02.269 UTC until the first RUM minute at 12:19 UTC. The estimate comes from aggregate edge HTTP requests, includes cache hits, and excludes identified automation and unconfirmed same-site/prefetch views. Pages, countries and devices are supported; referrer attribution is unavailable and remains unchanged. Existing RUM records are preserved. The [backfill evidence](../openspec/changes/backfill-launch-gap-analytics/validation.md) records capture queries, exclusions, sampling and release status.

The owner chose canvas option C, Traffic and rail, built with Recharts through the shadcn/ui Chart component. Desktop puts traffic (visit columns with page-view dots) and Top pages beside a rail with a devices split bar, Referrers and Countries; phones stack the same order. It shows only what label members need: no Worker or environment details. The approved readability pass (12 October 2026) adds a summary sentence under the heading, page names and source names instead of paths and hosts (variants merged, brand marks in currentColor), one visits figure with its share per row (page views on hover and in the daily table), visits-only bars with the busiest day labelled and a dashed daily average, and a devices sentence above a donut. A 7 days / 30 days control sits under the heading with the snapshot's read time. The chart code is a dynamic import, so other staff routes never load Recharts. Read failure keeps the last snapshot with its read time, reference and Retry; `not_configured` reads "Stats aren't available here yet"; a set-up site without visits says counting starts when the live site opens. Evidence: [add-site-analytics validation](../openspec/changes/archive/2026-10-14-add-site-analytics/validation.md).

On 2026-10-13 the owner chose "Visits first" for Store and Google search. The summary sentence adds paid orders, the paid total and checkouts started, plus paid orders per 100 visits when both exist. Store opens the rail: a lead sentence against the period before, two neutral bars for the paid total, and orders paid, items sold and checkouts started with a trend icon and signed change ("new" or "same" where a number would mislead). Google search sits under the visits chart with clicks, appearances, average position and a terms table. Visits, Store and Search load and fail separately, each with its own reference and Retry; search without credentials reads "Search figures aren't available here yet". Evidence: [add-store-and-search-stats](../openspec/changes/add-store-and-search-stats/validation.md).

### Automatic updates

| View                              | Policy                                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Catalog, pages, images            | Entry, confirmed changes, stale return/reconnect; search after 300 ms                                |
| Visible orders and selected stock | 60 seconds, plus entry and stale return/reconnect                                                    |
| Overview To do                    | Entry, confirmed changes, focus/visible/online at most once a minute; no interval                    |
| Pending publication               | 500 ms for 10 seconds, 2 seconds until 60 seconds, then 30 seconds; stop at settlement or 30 minutes |
| Open preview                      | Existing 750 ms typing debounce; immediate opening/context change                                    |

Pause hidden/offline background reads, deduplicate simultaneous reads, retain useful results, and offer contextual Retry. A publication timeout says Update not confirmed and offers Check status. Editor buffers are never query-cache state.

### Evidence and rollout

Run repository and editor gates against the final tree, browser acceptance at 390/768/1280/1600 px in Chromium and Firefox, and the real shared-template preview smoke. The fixture preview is intentionally simplified and cannot establish public-template fidelity. Screenshots and logs remain under ignored `.codex-artifacts/`. Measure request/database-read costs locally before the bounded UAT pilot required by [the Free-tier rule](cloudflare-free-tier.md). This redesign does not authorize payment launch, public-site redesign or fulfillment automation.

## Current Stats brief

The approved Daily brief (19 October 2026) supersedes the earlier Stats chart arrangements. Design from 320 px upward: one period control and a sentence of reported figures, then separate Visits, Store and Google Search reports with restrained violet, sage and warm neutral bars. Explore opens source detail with draft filters, removable selections, metric choices, day/week/month grouping, tap/keyboard inspection and an optional date table. Keep 44 px targets, honest missing-data gaps and source-specific timezone/coverage notes. Blue denotes actions.

The eight date choices are Today, Yesterday, 7 days, 30 days, 90 days, This month, 12 months and Custom. Only Custom renders Start date and End date. Dates and filters apply explicitly and survive Back/Forward; Cancel preserves the applied selection. The [Daily brief requirements](../openspec/changes/implement-staff-daily-brief/specs/site-analytics/spec.md) own date validation and report semantics.

The 27 October 2026 Stats refinement keeps previous-period comparison on by default; `compare=false` turns it off. The opening sentence states only reported figures. Brief charts name their highest value and label every bar up to seven, otherwise first, middle and last. Unreported days are hatched with a note; an all-zero period is stated in words rather than drawn. Preserve the distinction between missing data and zero. [Slice 4 evidence](../openspec/changes/redesign-staff-around-stats/validation.md) records these accepted details.

## Structured editors — accepted 2026-11-10, Show editor implemented

The owner chose direction B, grouped task cards, for every Staff editor ([change](../openspec/changes/staff-structured-editors/design.md)). The Show editor is the first implemented slice; the other editors follow in later slices.

**Cards.** An editor is a list of task cards, for example Title, When, Where, Tickets, Lineup, Poster and Links for a Show. Each card is a native `<details>` in one named group, so only one card is open at a time. A closed card shows its title and a one-line summary of the stored values, such as "Sat 05 Dec 2026 · doors 20:00" or "€10 / €12 / €15 · More.com". Each card has one of four states, with an icon and screen-reader text:

- **Done**: every field in the card is filled and valid.
- **Optional**: the card is empty and nothing in it is required.
- **Required, missing**: a required field is empty. The summary uses the warning colour.
- **Needs attention**: a stored value is invalid, or a field holds a draft that cannot be stored. The summary shows the message in the destructive colour.

Enter or Space opens a card from its summary. Escape closes the open card and returns focus to its summary; an Escape inside a field's own popover or inline input does not close the card. Publish and Review changes open the card of the first blocking field through the existing focus-first-invalid step. On wide editors a card body uses two columns; phones use one.

**Field kit** (`apps/staff/src/components/fields/`). Fields store typed values from `packages/content-model` and never free text where a known shape exists:

| Field            | Stores                         | Behaviour                                                                                  |
| ---------------- | ------------------------------ | ------------------------------------------------------------------------------------------ |
| MoneyInput       | Euro cents                     | € input; a draft that is not an amount stays visible with its message and is not stored.   |
| DateField        | ISO date                       | Native date input, a Today button and a readable day-date readback.                        |
| TimeOfDayField   | 24-hour `HH:MM`                | Hour and minute steppers (minutes in 5-minute steps); independent of the browser locale.   |
| DurationField    | Seconds                        | Minutes and seconds inputs.                                                                |
| ProviderUrlField | HTTPS link for a known service | Adds `https://`, names the recognised service, and rejects a link for a different service. |
| ChoiceChips      | One or more known choices      | Chips for values already in use; Other adds a new value inline.                            |
| SegmentedChoice  | One option from a short list   | Equal-width segmented buttons instead of a select.                                         |
| CountStepper     | A bounded whole number         | −/+ buttons around a numeric input; announces when it reaches a limit.                     |
| Switch           | On or off                      | Labelled switch with visible On/Off text, shared by Content and Stock.                     |

All targets are at least 44 px. Inputs stay 16 px. A field that cannot store its draft reports it to its card, so the card shows Needs attention until the draft is fixed or cleared.

Evidence: [structured editors validation](../openspec/changes/staff-structured-editors/validation.md). The owner approved the Show editor result on 10 November 2026 from Local captures at 390 and 1440 px.

## Research ledger

Reviewed official documentation and product UI examples on 2026-09-16. This is a reference study, not authenticated usability testing of all twelve products. Ghost's publishing example also received direct browser visual review. Adopt the task pattern, not a product's branding or its larger feature set.

| Reference                                                                                                          | Useful observation                                                     | Application / boundary                                                                |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [Sanity preview and page building](https://www.sanity.io/docs/user-guides/preview-and-page-building)               | Editing benefits from clear visual context.                            | Locate the edited section in preview; keep our iframe non-interactive.                |
| [Contentful live preview](https://www.contentful.com/help/content-preview/live-preview/)                           | Side-by-side content and appearance reduce context switching.          | Preserve our optional editor/preview split.                                           |
| [Payload live preview](https://payloadcms.com/docs/live-preview/overview)                                          | Preview widths support reviewing actual layouts.                       | Keep real Desktop/Mobile iframe widths.                                               |
| [Strapi Content Manager](https://docs.strapi.io/cms/features/content-manager)                                      | Collection records and singleton settings are different editing tasks. | Singleton settings should open directly; collections retain selection.                |
| [Ghost publishing](https://ghost.org/help/publishing-content/)                                                     | Preview and publish have clear positions and deliberate steps.         | Stable sticky actions and distinct draft/publication states.                          |
| [Directus file library](https://docs.directus.io/user-guide/file-library/files)                                    | Central asset management connects to field-level selection.            | One image library, with the calling field's context preserved.                        |
| [Shopify product views](https://help.shopify.com/en/manual/products/searching-filtering)                           | Search, filters and views organize operational lists.                  | Start with existing fields and truthful result coverage, not a new query platform.    |
| [Medusa Admin](https://medusajs.com/admin)                                                                         | Product, inventory and order tasks share an admin vocabulary.          | Make cross-workspace handoffs consistent; do not import unsupported commerce actions. |
| [Stripe Dashboard search](https://docs.stripe.com/dashboard/search)                                                | Search leads to identifiable operational records.                      | Keep useful order identifiers searchable/copyable, with details grouped by task.      |
| [Linear views](https://linear.app/docs/custom-views)                                                               | Repeated list patterns reduce relearning.                              | Shared toolbar, selection and status hierarchy across staff workspaces.               |
| [Notion views, filters and sorts](https://www.notion.com/help/views-filters-and-sorts)                             | Different representations can use the same underlying records.         | Image grid/list density can change without changing asset authority.                  |
| [Airtable interface designer](https://www.airtable.com/guides/collaborate/getting-started-with-interface-designer) | Interfaces can prioritize the operator's task over raw fields.         | Group relevant details and reduce persistent implementation copy.                     |

Operational detail references: [Shopify stock adjustments](https://help.shopify.com/en/manual/products/inventory/adjusting-inventory/adjusting-inventory-quantities) and [order details](https://help.shopify.com/en/manual/fulfillment/managing-orders/managing-order-details).

## Historical proposals — superseded where they conflict with the accepted redesign

Effort is relative: Small uses existing data and components; Medium changes a multi-step interaction. These are recommendations for the next UI slices, not permission to add commerce capabilities.

| Workspace | Proposal                                               | Benefit                                                                  | Effort / acceptance                                                                                            |
| --------- | ------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Content   | Open singleton settings directly.                      | Removes a one-record list and extra selection.                           | Small: direct entry, deep links and unsaved-change protection still work.                                      |
| Content   | Consistent field sections and sticky actions.          | Long forms use the same hierarchy and action position.                   | Medium: required fields/errors remain visible; only optional groups collapse.                                  |
| Content   | “Show section in preview” action.                      | Makes an edited footer/newsletter/page section easy to find.             | Medium: parent scrolls to a known section; no links/scripts enabled in iframe.                                 |
| Images    | Compact grid/list view choice.                         | Grid supports recognition; list supports comparing dimensions and names. | Small: same records/search/selection; no duplicate fetch pipeline.                                             |
| Images    | Consistent metadata and crop inspector.                | Dimensions and suitability are visible together.                         | Medium: reuse existing metadata and crop guidance, no invented crop editor.                                    |
| Images    | Preserve picker return context.                        | Members return to the same field and library position.                   | Medium: retain search, selected image, scroll and focus; no extra confirmation step.                           |
| Items     | Align headings, field groups and actions with Content. | Item creation feels like part of the same app.                           | Small: existing creation locks/recovery remain intact.                                                         |
| Items     | Actionable readiness summary.                          | Shows what still prevents setup/publication.                             | Medium: derived only from current authoritative fields, with links to fix each blocker.                        |
| Items     | Clear related-content and stock handoffs.              | Members move to the next task without searching again.                   | Small: preserve selected item and back destination; retain ownership boundaries.                               |
| Stock     | Explicit Adjust stock / Count stock tabs.              | Separates a known movement from a physical recount.                      | Small: both existing operations retain validation and confirmations.                                           |
| Stock     | Before/after quantity beside submission.               | Makes the intended stock effect easier to check.                         | Small: advisory calculation only; server freshness/revision guards remain authoritative.                       |
| Stock     | Compact movement history.                              | Quantity, reason and time can be scanned together.                       | Small: use existing history, loading and failure states; do not imply complete data beyond its limit.          |
| Orders    | Compact filter toolbar.                                | Active filters and reset are easy to understand.                         | Small: use current statuses and preserve the existing latest-record coverage warning.                          |
| Orders    | Prioritize order identity, items and state in rows.    | Common triage needs fewer detail opens.                                  | Medium: payment and fulfillment remain separate; no invented status.                                           |
| Orders    | Group payment, delivery and notification details.      | Members can find the next operational fact quickly.                      | Medium: retain copyable IDs and chronological facts from actual timestamps; no new refund/shipping automation. |

## Historical reliability decisions — subject to the accepted redesign

- Publication requests start the existing dispatcher immediately; scheduled dispatch is recovery.
- Register workflow identity before release validation. Failed/cancelled runs must not remain Pending indefinitely. A deployment receipt still requires verification before Live.
- Refresh publication status directly from the top bar. Poll only while visible: 15 seconds initially, 30 seconds after two minutes, stop automatic polling after thirty minutes or settlement. Returning to the tab checks immediately; manual refresh remains available.
- Preview starts closed on desktop, remembers that preference, and renders current unsaved input when opened. Narrow screens start in Edit.
- “Preview up to date” belongs only to the current displayed generation. Failed updates retain a visibly outdated previous rendering.
- Respect the public site's optional-font fallback. A browser choosing its fallback after an optional font's display deadline is valid rendering; required font, stylesheet and image failures remain actionable errors. See [font-display behavior](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@font-face/font-display).
- Diagnostics contain correlation IDs, numeric generations and failure stages, never draft text or credentials. An unconfirmed browser bug stays documented as unconfirmed.

## Review checklist and evidence

Review Content, Images, Items, Stock and Orders at 390, 768, 1280 and 1600 px. Exercise keyboard navigation, focus return, touch targets, reduced motion, contrast, empty/loading/error states, and unsaved-change protection. Check cross-workspace terminology before adding a new component.

Current evidence and unresolved hosted acceptance are recorded in [preview validation](../openspec/changes/archive/2026-10-12-improve-content-workspace-previews/validation.md) and the [publication status refresh validation](../openspec/changes/archive/2026-09-22-publication-status-and-backoffice-refresh/validation.md). Fixture screenshots are local under `.codex-artifacts/content-workspace/`; they are not proof of hosted production behavior.

## Second research round — 2026-09-16

This round focused on safe editing and the existing Content / Images slice. The sources below describe patterns that fit the current app; they do not authorize new permissions, autosave, or a new component library.

| Reference                                                                                             | Useful observation                                                                                                              | Application now                                                                                                             |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [Sanity validation](https://www.sanity.io/docs/studio/validation)                                     | Validation belongs to the field or object that can be corrected, while document-level rules cover relationships between fields. | Keep Zod as the shared source of truth, return paths for nested issues, and render the message beside the affected control. |
| [Contentful live preview](https://www.contentful.com/developers/docs/tutorials/preview/live-preview/) | Side-by-side preview keeps the draft and its visual result in one working context.                                              | Keep preview optional, preserve the last good frame, and block requests when the draft cannot render validly.               |
| [Payload live preview](https://payloadcms.com/docs/live-preview/overview)                             | Breakpoint-aware preview controls are useful when they change the viewport being reviewed.                                      | Keep Fit, Desktop, and Mobile controls tied to real iframe widths.                                                          |
| [shadcn Field](https://ui.shadcn.com/docs/components/base/field)                                      | Labels, descriptions, controls, and errors form one accessible field unit.                                                      | Use `Field`, `FieldSet`, `FieldGroup`, and `FieldError` for Content sections and inline errors.                             |
| [shadcn Combobox](https://ui.shadcn.com/docs/components/base/combobox)                                | Searchable selection works best when the trigger, search field, current choice, and empty state are explicit.                   | Keep the installed Command / Popover relationship picker and attach external schema errors to its trigger.                  |
| [shadcn Sheet](https://ui.shadcn.com/docs/components/aria/sheet)                                      | A sheet supports a focused mobile selection task without losing the parent form.                                                | Keep image selection in the existing Sheet and return focus to the calling field.                                           |
| [shadcn Alert Dialog](https://ui.shadcn.com/docs/components/base/alert-dialog)                        | Destructive or irreversible actions need a deliberate confirmation step.                                                        | Use the existing AlertDialog for visible discard recovery and restore focus to its trigger.                                 |

### Selected for this commit

| Workspace | Idea | State | Why |
| --- | --- | --- |
| Content | Inline schema validation beside each field, including nested rows. | Implemented | Editors can correct the value before Save, Publish, or Preview is attempted. |
| Content | A visible discard action with confirmation and saved-version recovery. | Implemented | Recovery is discoverable and protects unsaved work across navigation. |
| Content | Grouped fieldsets with sticky editing actions. | Implemented | Long forms keep a clear hierarchy while the primary actions remain available. |
| Images | Field-aware picker errors with image suitability metadata. | Implemented | A failed or unsuitable selection is actionable at the field that owns it. |

### Three ideas per workspace after the second round

The three Content ideas, the first two Images ideas, the first two Items ideas, and all three Stock and Orders ideas are selected for the current refresh. The remaining ideas stay proposed for later slices.

| Workspace | Idea 1                                                                     | Idea 2                                                               | Idea 3                                                              |
| --------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Content   | Inline field validation and focus to the first invalid value. **Selected** | Visible discard recovery with confirmation. **Selected**             | Grouped fieldsets and sticky actions. **Selected**                  |
| Images    | Field-aware picker errors and suitability metadata. **Selected**           | Compact grid / list view for recognition or comparison. **Selected** | Preserve search, scroll, and calling-field return context. Proposed |
| Items     | Readiness checklist linked to the fields that block handoff. **Selected**  | Field-level commercial validation before publication. **Selected**   | Related-content handoff that preserves the selected item. Proposed  |
| Stock     | Explicit adjustment and recount modes. **Selected**                        | Before-and-after quantities beside submission. **Selected**          | Compact history for quantity, reason, and time. **Selected**        |
| Orders    | Quick filters for common operational states. **Selected**                  | Clearer status identity in each order row. **Selected**              | Grouped payment, delivery, and notification details. **Selected**   |

### Publication status truth and visual refresh — 2026-09-16

The top-right publication indicator represents the current request, not the most alarming retained history row. The summarizer uses this order:

1. `Publishing…` while the current request is being submitted.
2. `Publishing · N pending` when the newest journal entry is pending.
3. `Publication failed` when the newest journal entry failed.
4. `Latest publication live` when the newest journal entry is live.
5. `Publication status unavailable` when the current state cannot be trusted.

History is an audit trail. Keep every row, label the newest row **Current**, and label older failures as historical. A status-read error is separate from the publication message, so a failed refresh cannot reinterpret an old row or claim Live. The refresh action stays visible beside the status and pending polling continues only while the page is visible and inside its existing bound.

The second research round selected the following visual work for the current refresh:

| Workspace | Implemented visual treatment                                                                                                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content   | Clear current publication hierarchy, staged queue with responsive Popover/Sheet controls, compact empty dashboard, compact history rows, current-request marker, tighter toolbar, and consistent status alerts. |
| Images    | Grid/list density switch, selected and focused states, dimensions, crop-suitability guidance, and field-aware error treatment.                                                                                  |
| Items     | Grouped setup sections, a compact readiness checklist, explicit publication ownership, read-only stock summary, and clearer next-step context.                                                                  |
| Stock     | Compact operator header, Adjust/Count modes, before/after quantities, explicit mutation ownership, and denser history.                                                                                          |
| Orders    | Compact filter toolbar, status pills, stronger order-row hierarchy, and grouped detail facts.                                                                                                                   |

These changes use the installed Lucide and shadcn/Radix primitives, Inter/system typography, existing API data, and existing permission/recovery boundaries. They do not add a component library, commerce action, publication endpoint, or interactive preview behavior. The remaining research ideas in the tables above stay proposed until a separate slice selects them.

### Decision history

- 2026-09-16: created a staff-specific reference following research across twelve products. Shared consistency and reliability rules accepted; the initial workspace ideas remained Proposed until the second research round. Public branding and commerce permissions unchanged.
- 2026-09-16: selected Content inline validation, discard recovery, grouped fieldsets, and field-aware Images errors for the editor safety slice. Items, Stock, and Orders remain proposed for later work.
- 2026-09-16: selected and implemented the publication-status priority rule and the visual refresh for Content, Images, Items, Stock, and Orders. Retained publication history remains unchanged; current-state status is derived separately.
- 2026-09-16: implemented direct entry for the true singleton Content sections (`home`, `about`, `services`, `distro_page`, `purchase_information`, `newsletter`, `settings`). Collection sections retain list-first selection; direct links and unsaved-change protection remain unchanged. Local acceptance is covered by `scripts/test-content-workspace.mjs`.
- 2026-09-17: implemented the staged Content publication queue, responsive Popover/Sheet queue UI, compact empty dashboard, populated More draft actions, explicit Releases/Distro Items handoff, and the Items/Stock ownership boundary. Chromium browser regression passed; Firefox and repository gates remain the final acceptance checks for this change.

## Growing catalog and stocktakes

Distro & merch uses EmDash field filtering and cursor pagination: All, Distro, Merch and existing format groups, with title/recently edited sorting and 25-entry pages. Filters apply before pagination. No new taxonomy or public category is created.

Use the shared catalog pager above and below results, with distinct accessible region labels, side-by-side Previous/Next actions and 44 px targets. Position text states entries on this page and a page ordinal only when the visited trail establishes one. Copied cursor URLs expose First page without fabricating a predecessor. Successful page changes focus the results heading and reset the results scroll container; failed reads and automatic refresh preserve position.

Each task has one visible `Back to <destination>` action near its heading. Prefer the captured originating task, including filtered list position or Review changes; direct links use the named collection, Pages, Navigation & footer, Inventory or Orders parent. Roots fall back to Overview. Page Previous, task Back, panel Close and a setup previous-step action have distinct meanings. Native history and one optional full-document handoff carry navigation metadata only. All leave paths retain autosave, conflict, unfinished-input and operation-recovery protections.

Stock uses the available width for thumbnail rows and quantities. Selection opens a 420 px task panel at 1280 px and above; smaller screens open a focused task with Back to inventory. Search and filters operate on the complete operational result set. Legacy CD/Tape labels remain stored unchanged and match CDs/Tapes filters.

**When sold out online, show** replaces the old Restock planned switch in stock detail and Item Setup: a three-option segmented choice, Coming Soon, Repressing or Sold Out (default Sold Out), with the help text "Shown only while no copies are available online." Coming Soon and Repressing add an optional native month input, Expected month; Sold Out hides and clears it. In stock detail a choice saves at once with the fresh stock revision, a changed month saves with Save month, a stale revision or passed month is rejected and the item refreshes, and "N shoppers waiting for an email" shows the pending Notify me count (never an address) when it is above zero. Item Setup saves the choice and month on the opening stock row.

Pre-order sits below When sold out online, show and Show copies left in the stock controls, including the item's Selling tab. Staff enter expected copies as ordinary stock, enable Pre-order, choose About a month (optionally Early, Mid or Late) or Exact date, and press Save pre-order. Native month selects offer the current Athens month and the next seventeen; a stored passed month stays selected with a warning until it is updated. What shoppers see previews the badge wording and withholds a passed month. Copies arrived or switching Pre-order off ends it; an exact date ends it automatically whether or not copies arrived. Writes use the fresh stock revision and refresh after success or failure. A conflict asks staff to review the current item before retrying. Controls disable while saving or without fresh stock. Count stock again when copies arrive.

Show on Home is a release content switch, off by default, beside Releases order in the release's Details. It keeps the release as a Home chapter after its pre-order closes; open pre-orders appear on Home automatically, and while one is open the switch shows on and locked. A chapter shows only while the item is in stock or sold out. Like other content it is private until published.

Start stocktake captures a fixed sequence from the selected group using bounded inventory pages. Record count and next confirms one existing revision-protected stock count at a time. Previous, Skip for now and Finish stocktake retain explicit control. Same-tab session storage remembers progress, not authoritative stock. Unconfirmed counts preserve their baseline and entered values for recovery; a changed baseline requires reassessment. New arrivals enter the next stocktake.

EmDash's exported ContentRepository resolves editorial links in batches. Stock remains authoritative in the commerce repository. Artwork enrichment failure must not hide inventory. Browsing adds no schema writes: an administrator-only, same-origin POST to `/_emdash/api/blackbox/catalog-schema` prepares optional Distro Bandcamp/Tidal URL fields, the Distro group index, and title sorting through EmDash SchemaRegistry. Local startup performs this idempotent setup; UAT and PRD releases run the same setup with `cms:catalog-schema` after EmDash core migrations and before deploying the CMS. New databases receive the fields through the seed schema.

Acceptance includes 250+ entries, real Local EmDash reads and Chromium/Firefox checks. Hosted validation and rollout remain separate.

Local read-cost evidence: the real D1 integration test with 250 inventory items measured one SQL statement and 375 rows read for a filtered 25-item page. The browser regression observes one inventory request plus one batched artwork request per settled page; image-file requests are separate. This excludes authentication/session costs and is not a hosted quota measurement. Measure the complete UAT request path under the Free-tier preflight before rollout.

## Website changes review (September 2026 refinement)

Staff utilities and Overview open `/review/`. This supersedes the list-checkbox publication queue. Review discovers saved unpublished Website and Catalog entries through the EmDash workspace adapter, with search, area filters and up to 25 entries per page. Selection persists in the same tab, up to 20 entries across pages. Incomplete drafts remain visible with editing links. A final review checks saved versions; a changed version requires renewed review. The editor's Review changes shortcut finishes autosave and opens an individual review without replacing grouped selection. One selected entry uses Publish change; several use Publish N changes.

Batch publication includes selling-linked entries but does not activate the shop, apply price drafts, or change stock. Entries with a price draft show it and link to the item, whose own publish review applies the price, the checkout presentation and a first sale. Pending request identities survive response loss; failed operations require a fresh review. The batch service accepts all reviewed entries in one website update.

Count stock and Finish counting replace visible Stocktake wording; internal storage identities remain compatible. Quantities read Available to buy online, with copies for music and units for merchandise. The online quantity is how many customers may buy through the website.

Review discovery uses bounded native EmDash cursor reads and existing accepted-snapshot comparisons, never private CMS table queries. The client follows sparse continuations until its page fills or reaches the end, cancelling stale searches. It does not load the entire library into browser memory or poll a global draft count. Hosted rollout still requires a Free-tier cost preflight.

## Guided publication review

The approved B direction uses Select → Review → Publish. Individual Review changes finishes autosave and stays inside the editor; Back to editing preserves its buffer and the separate grouped selection. Group selection at `/review/` retains search, area filters, pagination and the twenty-entry limit. Incomplete entries keep editing links and validation messages.

Expandable entry comparisons label On the website and After publishing, with readable text, formatted content, images, descriptions, links and ordered lists. New entries say Not yet published. Explicitly include required unpublished references and review again. Already-published references use accepted website content even when newer drafts exist.

At 1280px and above, comparisons sit beside the private, non-interactive public-template preview. Opening one comparison entry controls the preview target; the preview selector is removed. Shared website changes preview the homepage. Smaller widths use keyboard-accessible Changes/Preview tabs. The existing staff header, branding, tokens and shadcn controls remain; a blue Review changes action with an icon and 44px targets identify the primary path. Publication history opens from the staff menu in a right-side panel with readable status badges, requested time and expandable details. A sticky action bar shows destination, count and Publish change/Publish N changes without another confirmation dialog.

Preparing, Checking website and Confirming publication reflect backend stages. Only confirmed public content says On the website. Check status recovers uncertain outcomes; terminal preparation failures return to review. A failed visual preview can be retried or explicitly bypassed, while mandatory server checks remain. Read-only history supports older pages and entry filtering, with unavailable legacy details labeled honestly.

Price, stock, shop activation and launch approvals keep their existing ownership. There is no scheduling, undo, restoration or approval-role workflow. Hosted rollout requires the existing Cloudflare Free-tier preflight and separately authorized bounded UAT acceptance.

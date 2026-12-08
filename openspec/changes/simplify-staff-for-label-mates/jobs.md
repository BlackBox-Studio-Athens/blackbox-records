# Label-mate jobs in Staff (current paths)

Counts are the shortest happy path from Overview at 1440 px, read from source and confirmed on Local fixture captures. "Clicks" count clicks and Enter presses, not typing. "Fields" are inputs the member must fill or decide. Screen ids refer to `screens.json`.

## 1. Add a new release for sale

- **Path:** Overview → (1440 to 1919 px: Menu →) Add → Release → `item-setup-details` → Continue → `item-setup-price-stock` → Continue → `item-setup-review` → tick confirm → Create and publish → `ItemPublication` result (live-shop confirm box when required) → later: open editor for formats, tracklist, credits, listening links → Publish changes.
- **Clicks:** 8 to 10 to a live item; 15+ with editor follow-up (9 cards).
- **Fields:** step 1 has 10 (title, artist, catalog number, release date, short description, artwork, artwork description, format, condition, sell switch) + optional product safety (~15); step 2 has 3 to 5 (price kind, price or min/suggested/max, copies, sold-out wording, expected month).
- **Decisions:** sell in shop or website only; fixed or buyers-choose price; New/Used; sold-out wording; Create and publish vs Keep as draft.
- **Stuck points:** Overview "Add to the catalog" lands on the Releases list, not a form; Add is hidden in Menu at 1440 to 1919 px; empty Continue shows only native "Please fill out this field." bubbles; no Release stage, so an announced release without a date cannot be set up here; "Keep as draft" still creates the live store item with price and stock; pre-order is mentioned but not settable here.

## 2. Announce an upcoming release (website only)

- **Path A:** Catalog → Artists → artist → Basics card → Add upcoming release → `release-editor-details` (stage Upcoming, no date needed) → fill cards → Publish changes. **Path B:** Add → Release → switch "No, website only" (date still required) → Continue (skips step 2) → Publish release.
- **Clicks:** A 6 to 8; B 5 to 6. **Fields:** A title, artist (prefilled), catalog number, cover, description; B same as job 1 step 1.
- **Decisions:** which path (no guidance); Upcoming vs Released.
- **Stuck points:** the two paths have different required fields and different screens; Path A cannot add a price later without "Set up selling" on the Price & stock tab (`item-selling-tab`).

## 3. Add a distro or merch item

- **Path:** Catalog → Distro & merch → Add distro / Add merch (or Add menu) → same 3 steps as job 1.
- **Clicks:** 7 to 9. **Fields:** title, artist or label, short description, artwork + description, format (merch fixed Clothes), condition, price, copies, sold-out wording.
- **Stuck points:** as job 1; later changing "Physical format" in the editor does not change the store item type.

## 4. Add an artist

- **Path:** Add → Artist (or Artists → Add artist) → `artist-editor` cards Basics, Photo, Links, Videos, Story → Publish changes.
- **Clicks:** 6 to 10 (one per card opened). **Fields:** name, genre, photo + description, short biography (required); active, countries, links, videos, full text (optional).
- **Stuck points:** the new form already reads "Changes saved · Not live yet: Saved changes" with "Publish changes 1" before anything is typed; ~25 genre chips with near-duplicates; an inline artist created from release setup still needs its own publication.

## 5. Edit and publish one piece of content (for example a News typo)

- **Path:** Website → News → row → open card → edit → wait for "Changes saved" → Publish changes (→ review screen for selling items) → done state.
- **Clicks:** 4 to 5 (website-only), 6 to 7 for an item with selling (Publish opens review, then Publish change).
- **Fields:** 1. **Decisions:** none, unless the review lists required drafts ("Include …").
- **Stuck points:** status line mixes save state and website state; "Publish changes" sometimes publishes and sometimes opens a review; on phones the review button reads "Publish without preview"; validation opens the first invalid card but other errors can stack (status, alert, message, field).

## 6. Publish several saved changes together

- **Path:** header Review changes (or Overview to-do) → `review-select` tick rows → Review selected changes → `review-compare` → Publish N changes.
- **Clicks:** 3 + one per row. **Decisions:** which rows; include required drafts.
- **Stuck points:** "Discard all changes" and per-row "Discard saved changes" sit beside selection controls; checkboxes are unlabeled squares; price drafts are listed but not applied here (they need the item's own review).

## 7. Schedule publication

- **Path:** none. `calendar` is a read-only history of accepted updates; there is no scheduling (docs/backoffice-design.md:283).
- **Stuck point:** the header "Calendar" utility suggests planning; the member finds only past updates.

## 8. Change a selling price

- **Path:** Catalog → Releases or Distro & merch → item → Price & stock tab → type price (draft autosaves) → Publish changes → `review-compare` (price old/new, live-shop checkbox) → Publish change.
- **Clicks:** 6 to 7. **Fields:** 1 (3 for buyers-choose). **Decisions:** put on sale (only first time); live-shop confirmation.
- **Stuck points:** the tab says "Price, text and photos go live together with Publish changes" while the shop-publication panel says "Price and stock are separate"; the € 0.00 placeholder looks like a real price; blocked states show operation ids.

## 9. Record a stock movement (new delivery, show sale, gift)

- **Path:** Stock → search → row → Add or remove copies → What changed? → How many? → Reason → (Notes) → Update stock now.
- **Clicks:** 6 to 7. **Fields:** 3 + optional notes. **Decisions:** direction, reason.
- **Stuck points:** list column "On hand" equals the detail's "For sale", while "We have" is a different number; direction and reason are independent ("Remove stock · New delivery" is accepted); immediate write with no confirmation; success message is screen-reader only.

## 10. Count stock (single item or a round)

- **Path (single):** Stock → row → Count stock → How many copies do we have? → Online → Save count. **Round:** Stock → filters → Count stock (toolbar) → per item: enter, Record count and next / Skip for now → Finish counting.
- **Clicks:** 5 single; 2 + 2 per item for a round. **Fields:** 2 per item.
- **Stuck points:** the same label "Count stock" starts a round (finder) or switches mode (item); "Online" must not exceed "For sale" and the rule appears only as a stepper limit; "I have reassessed this count" after a concurrent change.

## 11. Run a pre-order and close it

- **Path:** item (Stock or Price & stock tab) → Pre-order switch → When it ships → Month or Exact date → Save pre-order; later Copies arrived → How many → Save and end pre-order (or The records did not come → Stop pre-order).
- **Clicks:** 4 to open, 3 to close. **Fields:** 2 to open, 1 to close.
- **Stuck points:** pre-order help text mixes Release stage; "Save anyway" when short has no confirmation; "refund them in Orders" but Orders has no refund.

## 12. Ship a paid order

- **Path:** Overview "Paid orders to ship" → Orders (To ship) → row → `order-detail` Copy all / Open Send parcel (external BOX NOW) → back → parcel number → (locker check) → Mark shipped.
- **Clicks:** 6 to 8 plus BOX NOW work. **Fields:** 1 to 3 (parcel numbers, locker if missing). **Decisions:** send shipping email or not; change locker.
- **Stuck points:** four status cards precede the task; Mark shipped emails the customer with no confirmation; technical timeline facts share the page; filter checkboxes can form impossible sets (Not shipped + Not paid).

## 13. Handle an order that needs review

- **Path:** Overview "Orders need review" → Orders (status=needs_review) → row → read guidance.
- **Stuck points:** guidance refers to "manual exception procedure" and the runbook; Staff has no action for it.

## 14. Read how the label is doing

- **Path:** Overview figures (Today / 7 days / 30 days) → row or More → `stats` → period panel (8 presets) → Explore <source> → filters, metric, grain.
- **Clicks:** 1 to 6. **Stuck points:** each failing source repeats its own error and Retry (Overview shows 4 "Not available" + 3 alerts); Stats with data was not rendered locally.

## 15. Edit website pages, footer, navigation and social links

- **Path:** Website → Pages card or Navigation & footer card → singleton editor → cards → Publish changes. Navigation order: Navigation list → Move up/down (writes drafts for every moved link) → Review changes.
- **Stuck points:** Home asks for required "News (hidden on the website)" fields; Label details is also called "Footer text"; "Logo path" asks for a file path; Navigation has no add or delete.

## 16. Manage images

- **Path:** Images → Upload → choose files; or any image field → Choose → Upload/choose.
- **Stuck points:** no delete or description editing in the library; the library description silently becomes each field's description.

## 17. Undo a mistake

- **Unsaved typing:** ... → Discard unsaved changes → confirm. **Saved draft of a published entry:** ... → Discard saved changes → confirm, or Review → row Discard saved changes. **Never-published Artist/Release draft:** only from Review (row discard moves it to trash). **News/Shows/Social links:** ... → Move to trash.
- **Stuck points:** four look-alike labels with different effects; destructive confirm buttons use the primary blue.

## 18. Check whether a publication went live

- **Path:** status line under the Pages and Navigation & footer cards / Publication history panel (header or editor ... menu) / Overview "Website update not confirmed" / Calendar.
- **Stuck points:** four places, none with a single "what is live now" answer; the Overview to-do opens Pages with the history panel on top.

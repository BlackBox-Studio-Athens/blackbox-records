# Slice 2 brief: release and distro record

Applies the approved direction C (design.md, "Overhaul direction") to the editor of one Release or one Distro & merch item. The slice 1 shell (sidebar, top bar with breadcrumb, Ctrl K, New) is fixed and reused. Dark only.

## Jobs this slice serves

From [jobs.md](jobs.md): 5 (edit and publish one entry), 8 (change a selling price), 17 (undo a mistake), 18 (check whether a publication went live), and the editor follow-up of 1, 2 and 3. Target: fewer clicks and no screen where a member asks "is this live?" or "did that save?".

## Screens and information

Every row of these `ledger.csv` screens maps to a control or display, or to a named new place: `editor-toolbar`, `release-editor-details`, `distro-editor-details`, `item-selling-tab`, `product-safety-card`, `preview-pane`. Technical identifiers (operation and request ids, diagnostic details) move into a collapsed **Technical details** section; they are not dropped.

## Layout (from the canvas artboard C-Release)

- **Title row:** title, then one quiet line: artist · catalog number · save state · how many sections need attention.
- **Sections column:** one summary row per section (Basics; Artwork & photos; Text; Listening; Tracklist; Credits; Formats & selling; Home & ordering; Product safety; Technical details). Each row shows its summary and one state word: **Done**, **Changed** (saved, not on the website), **Needs attention** (required detail missing or a check failed), **Optional**. One section open at a time; opening one scrolls it into view.
- **Summary column (right, sticky):**
  - **Website** card: one website state from Step 0 (Draft, Unpublished changes with what changed, Updating website…, Check needed with Check again, On the website) and one primary action (**Publish** or **Check and publish** when the item sells, which opens the existing review for this entry until slice 6 replaces it).
  - **Preview** opens the preview in a wide side sheet (width Fit/Desktop/Mobile, Detail/Listing, Retry, outdated notice).
  - **Price** card: price shoppers see now, an unpublished price draft beside it, pre-order wording; **Edit price** opens a side sheet (fixed or buyers choose, Undo price change, first-time **Set up selling**).
  - **Stock** card: On hand, Sold not sent, For sale, For sale online, In checkouts, and **Open** (to the Stock record, slice 4).
  - **Last publication** line and **Publishing history**.
- **More (…) menu:** Discard unsaved changes, Discard saved changes, Move to trash; Publication history. Destructive confirmations use the destructive colour and name exactly what is lost.

## Closed states (build closes these; the preview shows each)

- `SaveState`: nothing to save | Saving… | Saved <time> | Not saved (Retry). A blank new entry shows no save text.
- `WebsiteState` per Step 0, the only status words on the page.
- `EditorPhase` and `EditorDialog` (one dialog at a time), `WorkspaceView`.
- `BandcampResolution` in Listening: checking | player found (Revert, Clear) | not found | provider blocked with a suggested link ("Bandcamp did not let us check this link. A similar release exists at <url>." + **Use this link**) | invalid input.
- `ItemPublicationStatus` in the Website card of a selling item: running | live | failed (Retry) | needs review | unknown (Check again). No loose booleans.
- Validation: Publish with missing required details opens the first such section, marks each section **Needs attention**, and shows one message in the Website card. No stacked alerts.

## States to render (stamp `S2 · r1 · C · <state> · <width> · fixture`)

1. `unpublished` 1440: Lotus, Listening open, Text and Tracklist changed (the canvas state).
2. `on-website` 1440: nothing pending.
3. `new-blank` 1440: blank new release; required markers; Publish disabled with its reason.
4. `validation` 1440: Publish pressed with two required details missing.
5. `updating` and `check-needed` 1440: Website card in each state.
6. `bandcamp-blocked` 1440: Listening open, provider blocked with suggestion.
7. `price-sheet` 1440: Edit price sheet with a price draft against the live price.
8. `shop-failed` 1440: selling item whose shop update failed (Retry) with Technical details open.
9. `distro` 1440: a Distro & merch item (format fixed to the item, no Credits).
10. `more-menu` and `discard-confirm` 1440.
11. `preview-sheet` 1440.
12. `unpublished` at 1280 and 390; `not-saved` 1440.

## Constraints

- Same fields and jobs as today. No new backend contract in this slice; list any datum the preview needs that no current read provides.
- Reuse the real Staff tokens, `components/ui` primitives and slice 1 shell. Build must keep the Staff `website` route within its JavaScript budget (176,128 Brotli bytes; 197,872 today): load the editor's menus, sheets and form schemas on demand.
- Pragmatic tests only for non-trivial logic (state derivation, section state words).

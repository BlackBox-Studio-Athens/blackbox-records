# Tasks

## 1. Speed check

- [x] 1.1 Add `scripts/measure-staff-speed.mjs`: Playwright against the Local stack; per screen, content time, settled time and data read count; cold and warm, three runs each; moving between screens inside Staff; JSON output under `.codex-artifacts/`; exits non-zero above the design targets when run with `--enforce`. Record the baseline output for commit `7e180092`.
  - The Local direct baseline is in `.codex-artifacts/staff-speed/2026-12-08T19-26-18.242Z.json`. HEAD was `7e180092` with concurrent working-tree edits. The enforcement run exited 1, and the final click sequence measured all 11 transitions.

## 2. Worker reads (non-UI)

- [x] 2.1 `view=changes` returns a full page in one response; a cursor only when more changes exist. Worker test for a page whose first section rows are filtered out.
  - The Worker regression reproduced the empty page and passed with two full pages after 250 unchanged records and no cursor after the last page.
- [ ] 2.2 One combined read per screen where a screen needs several sources (record page first; then Overview, Review changes, Stock). Same authorization, no D1 session writes on GET. Worker tests.
  - [x] The record page read uses `view=record` to return the editor and linked commerce state. Worker tests passed for authorization, one native record read, zero D1 writes, and no session cookie.
  - [x] Round 3 adds the saved Artist title, catalog numbers, and cover media to the record read, and authorized selling detail to linked Review rows. Worker tests cover independent failures, zero D1 writes, and no session cookie. The Artist picker remains a separate read.
  - [x] Round 4 adds the selected record's recent website publication summary to the combined record read and internal API contract. The Worker test covers matching, exclusion and empty history.
- [x] 2.3 Measure read cost under parallel load on the Local stack and remove serialization that is not needed for correctness.
  - Independent reads now overlap. The Local curl replay measured 388→50 ms single and 1099→256 ms median slowest-of-five for review count. Entry changes also improved under the lighter host load.
  - Round 4 measured Review at 469→281 ms and the record at 312→222 ms in the paired Local replay. The 120 ms and 100 ms targets remain open.

## 3. Persistent Staff (UI)

- [x] 3.1 One app with a client router across Staff pages; same URLs, Back and Forward, reload and new tab; leave guards and focus rules on client navigation. Route eager graphs stay inside their budgets.
  - `StaffApp` keeps the page's own screen island, then a lazy `staff-router` swaps screens by History API; 53 fixture checks passed, all six route budgets pass, nine of ten 1440/390 pairs are pixel-identical (Stock differs only by its page-load focus ring).
- [x] 3.2 One shared data cache with closed fresh and cached types; writes accept only fresh data; existing status lines show a running read.
  - `ScreenData` (fresh | cached) in `staff-query.ts`; stock, price, order, publish and discard writes go through `writeFromFresh`; Stock shows cached rows and stock at once and enables changes after the new read (fixture checks and a `@ts-expect-error` unit test).
- [ ] 3.3 Each screen uses its one combined read, started on route change; no duplicate or chained reads; the record page opened directly does not read the list.
  - Partial: the record uses `view=record` with route-change prefetch (16 to 6 reads, no list), Stock prefetches its page, Review changes has one read function; Overview, Orders, Stats and Calendar wait for their Worker combined reads (task 2.2).
- [x] 3.4 Heavy editor field code loads on demand.
  - The rich text editor (the 9.7 MB EmDash admin bundle with its full icon set) now loads when its section opens.

## 4. Acceptance

- [ ] 4.1 Speed check meets the targets on the Local stack; before and after recorded in design.md.
  - Partly met (design.md "Round 4 result"): screens seen before open in 54–313 ms (3–16×); first open, the record and Releases revisits, and the server read targets are not met. The owner approved this result on 9 December 2026.
- [x] 4.2 `pnpm validate`, `pnpm validate:editor` (Chromium and Firefox) and owner review of the Local stack.
  - 9 December 2026: `pnpm validate` passed 70/70 (`.codex-artifacts/validation/2026-12-09T08-48-09-423Z-31392-58f647`); `pnpm validate:editor` passed in Chromium and Firefox (`2026-12-09T08-40-30-421Z-20456-73969a`). The journey found two speed-work regressions, both fixed and owner-approved: a false "needs a retry" after a lost publication response (an earlier failed selling run now stays on its own row) and a router reload that cancelled the next navigation. An intermittent Chromium "Pages" click from Images (journey line 3419) did not reproduce in 140 loop runs and did not recur.
- [ ] 4.3 Hosted UAT measurement under the Free-tier rule.

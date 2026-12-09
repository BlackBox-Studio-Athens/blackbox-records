# Design

## Baseline (Local stack, 8 December 2026)

Chromium through Playwright CLI, 1280×720, commit `7e180092`. "Content" is the first row or heading the member needs; "settled" is the last data read finished. The figures are the median of warm runs 2 and 3; the first run after a stack restart took 1 to 3 seconds. Raw output: the session scratchpad `perf/out.json`, `perf/out2.json` and `perf/bd.json` (to be replaced by the committed speed check's output).

| Screen         | Content   | Settled   | Data reads         |
| -------------- | --------- | --------- | ------------------ |
| Overview       | 0.94 s    | 1.0 s     | 4                  |
| Releases list  | 1.0 s     | 1.1 s     | 3 (+5 thumbnails)  |
| Record page    | 0.95 s    | 2.1 s     | 18 (+5 thumbnails) |
| Review changes | 0.4–1.1 s | 3.0–3.4 s | 31                 |
| Stock          | 1.0 s     | 1.2 s     | 3 (+19 thumbnails) |
| Orders         | 0.38 s    | 1.2 s     | 2                  |

Breakdown: the document arrives in 20 to 80 ms. Scripts and start-up take until 0.3 to 1.4 s, when the first read starts. The record page decodes about 10 MB of script. Reads then take 0.13 to 1.5 s each under contention.

## Target

- **Moving between screens** (Staff already open, screen seen before): content within one tenth of the baseline, that is at most 0.1 s, from cached data; settled within 0.3 s.
- **Moving to a screen not seen before**: content within 0.3 s and settled within 0.5 s.
- **First open of Staff** (full page load): content within 0.5 s and settled within 1 s. This is about 2 to 3 times faster, not 10 times: the document, the authenticated script fetches and start-up set a floor that only a persistent app avoids.
- **Reads**: at most one data read per screen when it opens, plus thumbnails and member-started reads. Review changes uses one read per page of 25 changes.

## Decisions

1. **One app, the same URLs.** Each Staff page document mounts the same app with a client router. Links inside Staff change the screen through the History API. Full page loads still work for every URL, reload and a new tab. Each screen's code stays a lazy chunk, so each route document's eager graph stays inside its current budget.
2. **Fresh and cached data are different types.** A screen's data is `{ kind: 'fresh', value, readAt }` or `{ kind: 'cached', value, readAt }` while a read runs. Actions that write take only the fresh variant, so a stock update, price change, order change or publication cannot start from cached data. The existing busy and status lines show that a read is running; no new visual is added.
3. **One read per screen.** The Worker answers one combined read per screen (for example the record, its workspace state, its changes and its selling state). The client starts it when the route changes, before the screen's code finishes loading.
4. **Review changes fills its page on the server.** `view=changes` returns up to the requested number of changes in one response, with a cursor only when more exist.
5. **Editor code on demand.** Rich text and other heavy field code load when that field opens, not with the record page.

6. **Leave warning (owner, 9 December 2026: "Browser box is fine").** Inside the persistent app, leaving a screen during a running upload, a price save or unsaved item setup asks with the browser's own `confirm()` box. Screen-owned dialogs (Stock, editor) still run first.
7. **Script cache policy unchanged (owner, 9 December 2026: "Keep today's policy").** Hashed Staff assets keep `private, no-cache, must-revalidate`. Full page loads instead gain speed by starting the screen's data read from the eager entry, before lazy screen code loads, and by faster Worker reads.

## Interim result (Local stack, 9 December 2026)

`pnpm performance:staff`, output `.codex-artifacts/staff-speed/2026-12-08T23-32-57.381Z.json`; the machine was at about 54% CPU from other apps.

| Screen         | Baseline warm content         | Back to a screen seen before | First visit inside Staff | Full page load (warm) |
| -------------- | ----------------------------- | ---------------------------- | ------------------------ | --------------------- |
| Overview       | 0.94 s                        | 71 ms                        | —                        | 1.4 s                 |
| Releases list  | 1.0 s                         | 158 ms                       | 236 ms                   | 0.89 s                |
| Record page    | 0.95 s                        | 417 ms                       | 719 ms                   | 1.9 s                 |
| Review changes | 0.4–1.1 s (settled 3.0–3.4 s) | 62 ms (settled 0.87 s)       | 1.9 s                    | 2.4 s                 |
| Stock          | 1.0 s                         | 92 ms                        | 286 ms                   | 0.91 s                |
| Orders         | 0.38 s                        | 98 ms                        | 247 ms                   | 0.93 s                |

Server reads (curl, single): `view=changes` 340–460 ms, `view=record` 240 ms, `view=todo` 55 ms. Full page loads wait for 72–98 script chunks (each revalidated through the authenticated Worker) before the first read; Review changes starts its reads at 1.5 s and the record page at 0.8 s.

Round 4 curl medians of five on paired Local Worker builds with the same copied data were 469→281 ms for `view=changes` and 312→222 ms for `view=record`. The running stack on port 8787 was left in place. Review candidate classification fell from 237 to 134 ms, and the seven overlapping selling reads fell from 140 to 110 ms wall time. Record catalog-number reads fell from 85 to 39 ms, and commerce now overlaps the pending-publication, Artist and pre-order reads. Timings are under `.codex-artifacts/staff-speed/round4-before.json` and `round4-after.json`.

## Round 4 result (Local stack, 9 December 2026)

`pnpm performance:staff`, output `.codex-artifacts/staff-speed/2026-12-09T00-42-31.686Z.json`, stack restarted with all changes; CPU was near full load from other apps at the start of the run. Content time in ms; baseline is the warm full page load from the table above.

| Screen         | Baseline                    | Back to a screen seen before | First visit inside Staff | Full page load (warm) |
| -------------- | --------------------------- | ---------------------------- | ------------------------ | --------------------- |
| Overview       | 940                         | 77 (12×)                     | —                        | 865                   |
| Releases list  | 1000                        | 130 (7.7×)                   | 224                      | 857                   |
| Record page    | 950                         | 313 (3×)                     | 636                      | 856                   |
| Review changes | 400–1100, settled 3000–3400 | 54, settled 552 (6×)         | 837                      | 1371, settled 993     |
| Stock          | 1000                        | 62 (16×)                     | 228                      | 851                   |
| Orders         | 380                         | 77 (5×)                      | 138                      | 871                   |

Server reads (curl, median of 5): `view=changes` 305 ms, `view=record` 237 ms. Reads on open: record 1, Review changes 2, Orders 1, Stock 2, Releases 2, Overview 4 (Overview kept apart so each panel shows when ready). Not met: the 0.1 s target for every screen seen before (record 313 ms, Releases 130 ms), the 0.5 s first-open target (about 0.85 s floor from authenticated script revalidation, kept by owner decision 7), and the server read targets (120/100 ms).

## Risks

- A persistent app keeps state between screens: unsaved edits, upload guards and focus rules must still apply when the route changes. The existing leave guards run on client navigation as they do on page unload.
- Cached data can be out of date. Decision 2 keeps writes safe; the member sees the refresh status until the read finishes.
- Combined reads cross the CMS and commerce Durable Objects. Each combined read must keep current authorization and must not write D1 session rows on GET.

## Verification

- The committed speed check (`scripts/measure-staff-speed.mjs`, Local stack) reports content, settled and read counts per screen, three runs, cold and warm, and fails above the target.
- `pnpm validate` and `pnpm validate:editor` in Chromium and Firefox; the owner reviews the Local stack.
- A hosted UAT measurement follows the Free-tier rule.

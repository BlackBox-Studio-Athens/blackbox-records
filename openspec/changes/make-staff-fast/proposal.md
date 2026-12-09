# Proposal

## Why

The owner approved the simplified Staff design on 8 December 2026 and reported that Staff is slow, even on the Local stack. The owner asked for a tenfold speed increase and chose the "persistent Staff" approach on 8 December 2026.

Measurements on the Local stack (Playwright, Chromium, warm runs) show three causes:

- Every Staff screen is a full page load. Each load fetches 50 to 100 script files through the authenticated Worker, and the first data read starts 0.3 to 1.4 seconds after navigation.
- Screens read too often, and reads wait for each other. Review changes makes 31 reads, because the server returns short or empty pages with a cursor and Staff asks again up to 18 times in sequence. A record page makes 23 reads in four chained stages, and two reads run twice.
- Parallel reads queue on the Local stack: one read takes 40 to 100 ms alone, and five in parallel take up to 550 ms.

## What Changes

- Staff becomes one persistent app. Moving between Overview, Website, Review changes, Stock, Orders, Stats and Calendar keeps the shell and loaded code. URLs, Back and Forward, and reload behaviour stay the same.
- One shared data cache. A screen seen before shows its last data at once and reads again in the background. Data shown from the cache is typed apart from fresh data, and actions that change stock, prices, orders or the website accept only fresh data.
- Each screen makes one combined read, started as soon as the screen is chosen. No read runs twice, and no read waits for another without a data dependency.
- Review changes gets a full page of changes in one read.
- Heavy editor code loads only when a field needs it.
- A committed speed check measures each screen against this change's baseline.

## Out of scope

- No visual change. Existing loading and status lines are reused.
- No Staff bundle budget change. No asset caching policy change: hashed assets keep `private, no-cache, must-revalidate`.
- Hosted measurement is a separate, Free-tier-checked step.

## Impact

- `apps/staff`: pages, shell, navigation, data reads and screens.
- `apps/backend`: workspace reads (`view=changes`, record and screen reads) and their tests.
- `scripts`: the speed check.
- Specs: `staff-workspace` gains a performance requirement.

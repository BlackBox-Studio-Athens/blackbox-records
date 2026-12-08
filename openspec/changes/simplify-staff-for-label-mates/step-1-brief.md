# Staff step 1 brief (draft r2): shell and Overview

Status: draft. r1 (O1, O2) rejected by the owner as too busy; the adaptive rule stays. Owner picks C1 or C2.
Preview: http://127.0.0.1:4390/ (defaults to r2 C1; r1 stays in the variant select). Captures: r2/ folder.
Every capture carries the iteration stamp `S1 · r2 · C1 · busy · 1440 · fixture`; file names use the same order.

## r2: what changed and why

- One filled element at most. Review changes is outline with its count, plain text when idle or checking.
  Add is a quiet text+icon button. Only C2's "Next up" action is filled blue. (r1 had two competing blues.)
- To-do rows are whole-row links: one sentence, count inline, muted chevron. No number column, no per-row
  buttons, no badges. Check needed is the only coloured row (amber text and icon); "Check again" is in the text.
- Removed the quick actions (they repeated header Add and the Website and Stock areas) and "Recently edited"
  (its rows live in Review changes; Check needed is already in To do). Both moved, not lost.
- Figures while busy: one muted line with Open Stats; unavailable: one muted line with an inline Retry.
  Quiet: "Nothing needs you right now.", then four figures with signed change, period as text toggles.
- More air: 48 px under the title, 56 px before the figures line, one hairline between rows, no outer rules.
- New iteration stamp module (`iteration-stamp.tsx`) for this and later steps.

## 1. Summary

Label mates open Staff to find the next job and to know what is live. Overview adapts: to-do first when
anything is pending, figures when not. The shell gives areas, creation and publication one fixed place each.

## 2. Primary action

Busy: open the most urgent row (C2 makes it one filled button). Quiet: read how the label is doing.

## 3. Direction

- Scene: a label mate at a 14-27 inch desktop in the shop office or at home in the evening, between other
  jobs; they glance, act on one thing, leave. Dark Staff surface is settled and kept.
- Colour: Restrained. Tinted dark neutrals; blue only for C2's single action; amber only for Check needed;
  sage and coral only for signed changes; area colours only in the settled header tiles.
- Anchors: Linear inbox (one line per item), Things "Today" (calm list, generous spacing), today's Staff header.

## 4. Scope

Mid-to-high fidelity probe: shell, Overview, one Back strip sample. Desktop 1280-1600 first; 390 px checked.

## 5. Layout

- Header from 1440 px: logo, seven area tiles (settled), Add, Review changes, Publishing menu
  (View website, Publication history, Calendar). Below 1440 px: logo, area name, Add, Review changes, Menu.
  Below 768 px: Add moves into Menu; Review changes keeps icon and count.
- Overview in the centred 48 rem column. C1: title, To do list, figures line. C2: title, Next up (sentence +
  one button), Also (smaller list), figures line. Quiet (both): title, all-clear line, period, figures.

## 6. Key states

Busy, quiet, busy with figures unavailable, loading (skeleton lines; header says "Checking changes…").

## 7. Interaction

A row opens its filtered destination; the Check needed row runs Check again. Figures open Stats comparisons.
Add groups Catalog (Release, Distro, Merch, Artist) and Website (News, Show). Save interception unchanged.

## 8. Content

Approved words: Check needed, Check again, Unpublished changes, Updating website…, On the website.
Rows: "Resurrection: check needed. Check again", "3 paid orders to ship · oldest paid 2 days ago".

## 9. References for build

impeccable product.md, layout.md, quieter.md, clarify.md; comprehension.md (cognitive load).

## 10. Open questions

1. C1 or C2.
2. Busy hides the period choice, lead sentence, read-time line and Google clicks; Stats keeps them. Acceptable?
3. Recent work and website state now live only in Review changes: does the owner want any trace on Overview?
4. "Publishing" as the menu name; Check again from Overview acting in place.
5. Phone: idle Review changes shows only its icon.

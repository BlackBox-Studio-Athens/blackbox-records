# Proposal

## Why

The owner asked for a screen-by-screen overhaul that makes Staff as simple as possible for label mates without losing any information. A 26 November 2026 map of the Local Staff site found 61 screens, panels and dialogs, 18 label-mate jobs and 651 data and action rows. Its top problems are false status ("Changes saved" on a blank entry), several names for one stock number, four save models on one tab, split creation paths and impossible state combinations that the code can represent. Evidence: [jobs.md](jobs.md), [ledger.csv](ledger.csv) and the ranked findings in [design.md](design.md).

This change continues the open slices of `redesign-staff-around-stats`, whose stats-led Overview and page header are done.

## What Changes

- Step 0: one Staff vocabulary for stock numbers, save state and website state, recorded in `UBIQUITOUS_LANGUAGE.md` and the project-language spec. Copy changes land with each screen.
- Steps 1 to 9, one screen group at a time, in the order in [design.md](design.md): shell and Overview, content editor frame, Add item wizard, Stock, Orders, Review and publish, lists and Images, website page editors, Stats and Calendar.
- Each step: a shape brief, two or three mockups rendered with real Staff components, the owner's choice, implementation, an adversarial review and the owner's review of the result.
- Where a screen state is a set of loose flags that allows impossible combinations, it becomes one closed type (listed in design.md).

## Capabilities

### Modified Capabilities

- `project-language`: Staff stock, save and website-state terms.
- `staff-workspace`: added per step as each screen design is approved.

## Impact

Staff UI copy and presentation state in `apps/staff`. Wire names, stored values and API contracts stay unchanged unless a step records a reason. Non-UI changes found during a step go to their owner under the implementation-ownership rule. Every row in `ledger.csv` must still map to a control or display after each step. Local implementation only; commits, deployment and hosted checks need separate authorization.

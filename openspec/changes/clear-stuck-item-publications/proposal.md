# Proposal

## Why

On PRD, the Staff Overview has shown "Check needed: Resurrection — The shop update needs a look." for a long time. The owner reported it as outstanding for no reason on 9 December 2026.

A read-only code trace found the cause. An `item_publish` catalog operation in `needs_review` has no exit:

- The reconciler, the publication processor and "Check again" only handle pending operations. "Check again" only re-reads the item.
- The parked operation also holds the item's unique operation lock. Every later publish of that item fails with `USE_ITEM_PUBLICATION`.

The likely origin is an older PRD publish of Resurrection that stopped on a null Distro group. That bug is fixed, but the parked operation remains. The PRD data could not be read during diagnosis: the available tokens lack PRD D1 access.

## What Changes

- **Check again verifies a parked item publication.** It compares, read-only, the accepted website snapshot (the item's accepted revision is live), the commerce catalog row (source, projection, availability, catalog revision) and the Stripe Product and Price. If they already match the operation's intended result, the Worker closes only the journal row. It keeps the original reason, the resolution time and the proof IDs. No catalog revision change, publish, price, stock or checkout change happens.
- **Otherwise Staff shows the reason in member words and one action, Publish again.** Publish again explicitly supersedes the parked operation in an audited step and starts a normal item publication. It runs only when the member presses it.
- **The scheduled reconcile also verifies parked `revision_conflict` operations at `publication_requested`.**
- **Recently done reports the actual outcome:** verified or published again.

## Impact

- `apps/backend`: catalog operation journal, item publication recovery, the internal publication routes and the Staff publication checks.
- `apps/staff`: the Overview To do check row and the item publication state.
- Specs: `staff-item-management`.

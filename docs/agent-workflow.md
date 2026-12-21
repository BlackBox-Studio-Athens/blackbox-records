# Blackbox task acceptance

Use this document to choose project checks and record evidence. [Project references](agent-reference.md) supply task-specific edit points and runtime constraints.

## Task state

For a substantive change, use its existing OpenSpec proposal, tasks and delta specs. Record the outcome, observable acceptance criteria, affected modules, material decisions and remaining work there. A validation note in the same change links the evidence. Do not create a parallel planning directory or task database.

Domain specs describe intended behavior; the module-boundary manifest is executable policy. Source and runtime observations establish current behavior. Resolve disagreements before recording acceptance.

## Iteration and local completion

- While editing, run `pnpm test <module|file>` or keep `pnpm test:watch <module>` running; results are partial. Public frontend work reuses this checkout's site and hot updates; `pnpm test:e2e e2e/<spec>.spec.ts` checks the feature under work in the browser. CMS, checkout and publication acceptance use the normal Local stack. See [local runtime](agent-reference.md#local-runtime).
- At completion, run `pnpm validate`. It formats changed files, runs affected module tests, package lint and type checks and the required architecture checks through Nx, and records source-bound evidence. `pnpm validate --plan` prints the task graph without running tasks. Boundary manifest/enforcement changes select `pnpm check:boundaries`; executable OpenSpec policy is not prose.
- [feedback-policy.json](../feedback-policy.json) decides what may run locally. Whole-project commands and an unfiltered `pnpm test:e2e` are refused without a maintainer grant, and agent hooks deny raw runners that bypass the refusal; both name the scoped command. CI is unaffected. [Validation feedback](validation-feedback.md) owns slots, formatting, cache inputs and recovery.
- Use the installed `act` tool only for a requested workflow rehearsal or CI-only diagnosis. [Local Actions rehearsal](validation-feedback.md#local-actions-rehearsal) documents manual commands and known limits; keep `pnpm test` and `pnpm validate` as the ordinary feedback loop.
- `pnpm agent:check` checks local links, root package command names and the entry-point line budget in the agent entry points (`AGENTS.md`, `CLAUDE.md`) and these two agent documents, including `@import` targets. It does not crawl linked documents, check heading anchors, interpret shell programs or execute examples. Review semantic freshness when behavior changes.

## Acceptance matrix

Read the [behavior acceptance matrix](agent-acceptance.md) for affected behavior. Select by behavior, not filename; tooling-only work may exclude product rows with a reason.

## Completion evidence

Read `.codex-artifacts/validation/<run>/summary.json` first, then the reported log for a failing phase. Smoke suites retain `.codex-artifacts/smoke/<environment>/<suite>/<run>/summary.json`, scenario `evidence.json` and screenshots. `pnpm test:e2e` writes `.codex-artifacts/e2e/summary.json` and keeps a trace, screenshot and `error-context.md` per failed test under `.codex-artifacts/e2e/test-results/`. Keep ignored artifacts in these existing locations.

In the change's validation note, record:

- Source SHA, matching before/after fingerprint, final summary path, `mode` and status.
- Product Environment and selected acceptance rows, including reasons for exclusions.
- Commands/checks and observed results, required behavior still unverified, and unresolved failures.
- Artifact paths, browser observations/screenshots, relevant snapshot/release identities and safe request IDs.

[Worker observability](worker-observability.md) connects `X-Request-Id` to structured events and defines redaction. Link compact evidence instead of copying successful logs or provider payloads.

Evidence covers only the source identity it recorded. A passed `mode: local` summary proves only selected repository checks; unrun browser/provider/release checks stay unverified. Documentation and OpenSpec change edits leave cached code tasks valid (an agent guidance edit also reruns the architecture check), so rerunning `pnpm validate` after writing the validation note is cheap; keep the final run pointer in ignored artifacts.

## Recurring friction

For repeated failures, update the existing command, instruction or fixture owner and add the smallest regression check that detects the problem. Use current timing/reporting and the scheduled unused-code audit to assess recurrence. Add a recurring job only for an observed maintenance need.

## Operator CLI

Run `pnpm ops login uat` or `pnpm ops login prd` with cloudflared installed. Complete Access sign-in in the browser it opens. Cloudflared manages the Access session. Use `pnpm ops whoami --env uat` (or `--env prd`) to check the verified Staff identity.

Use `pnpm ops --help` to list commands and `pnpm ops distro create --help` to see the options for a command.

```powershell
pnpm ops distro create --env uat --title "Example record" --artist "Example artist" --format "Vinyl 12-inch" --price 25.00 --copies 4 --image ".\cover.webp" --alt "Front cover" --summary "Vinyl edition." --condition new
pnpm ops distro setup --env uat --id CMS_RECORD_ID --price 25.00 --copies 4
pnpm ops stock set --env uat --variant variant_example_standard --copies 4
pnpm ops show create uat --file ".\show.json" --poster ".\poster.webp" --publish
pnpm ops item find --env uat --q "Anarchotribal"
pnpm ops item show --env uat --variant variant_anarchotribal-vinyl_standard
pnpm ops preorder end --env uat --variant variant_anarchotribal-vinyl_standard
pnpm ops price set --env uat --variant variant_anarchotribal-vinyl_standard --price 20.00
pnpm ops item publish --env uat --variant variant_anarchotribal-vinyl_standard --clear-coming-soon
pnpm ops release gallery add --env uat --id CMS_RELEASE_ID --image ".\lotus.webp" --alt "LOTUS release photo" --publish
```

The CLI prints a JSON plan before each write. Add `--apply` and type `UAT` or `PRD` exactly in an interactive terminal. Add `--yes` with `--apply` to skip the prompt and terminal requirement. All PRD writes also require `--confirm-live`. The plan reports `"confirmation": "typed"` or `"confirmation": "--yes"`. A command without `--apply` stays a dry run, even with `--yes`.

`item find` shows up to 25 inventory matches, including the variant and linked CMS IDs. Refine the query if the result reports more matches. `item show` reads current stock, price, publication status and up to 25 recent stock entries. Both commands use GET and require only an Access session for the selected environment.

`preorder end` closes the pre-order at the current stock revision. Review the stock history and use `stock set --copies <physical-count>` to count separately. `price set` reads Selling and item publication state even in a dry run so the plan shows both prices. It sets a fixed EUR price on an existing priced item and submits checkout and website publication if the item is already on sale. Resolve any private item draft before changing and publishing its price.

`item publish` requests shop and website publication of the saved CMS revision for a priced item. Add `--clear-coming-soon` after closing the pre-order and counting stock to change Coming Soon to Sold Out when online stock runs out. This flag requires copies available to buy online and clears the expected month. The CLI reports the stock change separately from publication.

`release gallery add` accepts a CMS Release ID or `--slug <release-slug>`. Use a local JPG, PNG or WebP of up to 20 MiB and 100 megapixels. The command keeps the existing cover and gallery and refuses a Release with a private revision. Add `--publish` to review and submit the saved gallery revision through Content Publication. If the review finds other website changes, the gallery revision stays private. Use the reported operation ID to check a pending or unconfirmed website update in Staff publication history.

Add `--publish` to Distro create or setup to request shop publication after setup completes. The usual publication checks still apply. Stock counts deduct copies owed from the physical count when setting the online quantity.

For `show create`, use `uat` or `prd` as the positional environment. The JSON file contains `title`, `date` (`YYYY-MM-DD`), `doors` (`HH:MM`), `venue`, `prices` (up to four positive integers in euro cents), `ticketUrl` (HTTPS), `posterAlt`, and `lineup`. `facebookUrl` (HTTPS) and `billing` are optional. Each lineup act uses `role` (`headliner` or `opening`) and either an `artist` CMS ID or a plain `name`. An Artist Headliner may link a `release` CMS ID. Include at least one Headliner. Pass the local JPG, PNG or WebP file separately with `--poster`.

With `--apply`, Show create saves a private draft. Add `--publish` to review and publish that draft through Content Publication. Linked Artists and Releases must already be on the website. `status live` confirms snapshot acceptance. For `pending` or an unconfirmed publication, check the reported operation ID in Staff publication history. A Show with the same title and date is reported before poster upload. A retry can resume a private draft created by the CLI using its saved fields and poster. Open other matching drafts in Staff to finish them.

The CLI retries replayable transient writes once with the same request identity. If Distro setup, pricing or publication remains unconfirmed, use the reported operation ID to check the item. For an unconfirmed recount, check the variant's stock history. For an unconfirmed stock state or gallery save, read the current Stock or Release before starting another operation. Each invocation has a new operation ID.

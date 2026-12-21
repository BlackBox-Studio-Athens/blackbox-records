# Design

## Context

Hosted Staff builds clear `PUBLIC_BACKEND_BASE_URL`. Both internal commerce and EmDash requests use the selected Staff origin. The Worker remains responsible for verifying the Access JWT and authorizing mutations.

## Goals

Run an operator's existing Staff operations from one local command. Preserve the HTTP contracts, including stock revisions, catalog operation identities and publication gates.

## Decisions

- Pin UAT and PRD to their HTTPS Staff origins. Acquire a human Access token from cloudflared for each request. Capture subprocess output and reject redirects before reading any response body. For `whoami`, ask the Worker to authorize a one-variant read and then display the verified JWT email. This avoids EmDash user provisioning during identity checks.
- Use Commander for command routing, generated help and environment choices. Retain the domain validators and reject repeated options.
- Print the JSON plan before any write and include the confirmation mode. The price plan uses GET requests to show the current price and catalog revision. Other write plans require no remote requests. Applying requires typed confirmation in an interactive terminal or explicit `--yes`. PRD requires `--confirm-live` in both cases. Use the same-origin and request marker headers for each API.
- Create Distro artwork through EmDash's multipart media route with the original and a bounded PNG thumbnail. Use the media identity for create-mode setup. Read the saved Distro title and format for existing-mode setup.
- During Distro create and replay, the CMS source gateway accepts the empty legacy `group` EmDash adds when the request omits it. The gateway compares all other fields using the existing normalization and retains the stored source data.
- After completed setup, use the variant publication detail and POST its reviewed catalog and CMS revisions. For stock, read the current revision and subtract copies owed from the requested physical count to get the online quantity.
- Validate Show JSON with the shared content schema before Access. Use the Staff workspace to find matching titles and dates and derive a stable slug for native create and retry. Upload the poster and materialize the private revision through the same save sequence as the Staff editor.
- For Show publication, review the saved revision against the accepted baseline. Submit only that record and baseline to Content Publication. Use the journal to confirm website acceptance.
- Retry a transient, replayable request once with the same body and identity. Deduplicate uploads using the existing media option. Report the relevant operation ID and status without printing raw service responses or stock idempotency keys.
- Inventory search and item detail use selected Staff GET routes. The transport validates query fields on an explicit GET path allowlist and rejects URL-supplied queries.
- Price changes use the reviewed Selling revision. For published items, publish the checkout and website presentation with the reviewed CMS revision after verifying the price change advanced the catalog revision. Use the separate item publish command to activate withheld items. Its optional Coming Soon change uses the stock revision and clears the expected month. Pre-order closure uses the Staff pre-order PATCH and leaves the count to the operator.
- Resolve a Release by native CMS ID or slug and read its saved revision before upload. Append the media identity and alt text, keeping the other saved fields. Refuse an existing private revision and use the native save precondition. With publication requested, require the review to match the saved revision and contain no other website changes before submitting it with the baseline.

## Risks and Trade-offs

- A timeout can leave an operation in progress. Report an unconfirmed outcome and preserve the operation ID for reconciliation before a new invocation. Publication has its own journal identity.
- Required editorial details can block publication after setup completes. Report setup and publication separately so the operator can review the saved item.
- The authorized coordinator will verify the first hosted run. Local checks mock both cloudflared and HTTP.

## Access token and rejection reasons

One invocation reads the cloudflared Access token once and keeps it in memory only. A failed read is not cached, so the next request reads again. Starting cloudflared for every request intermittently exceeded its timeout on Windows between the steps of one write.

For HTTP 400, 409 and 422 the CLI reports Staff's own reason, as the Staff editor does. It reads `detail` only from a local `/problems/` type, adds the nested error message and field errors, removes control and bidi characters and keeps at most 500 characters. Other failures keep the status-only message.

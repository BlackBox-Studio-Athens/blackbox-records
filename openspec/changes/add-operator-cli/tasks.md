# Tasks

## 1. Operator access

- [x] 1.1 Add the local entry point, validated inputs, interactive write gates and allowlisted Access transport. Check with mocked identity and safety tests.

## 2. Staff operations

- [x] 2.1 Implement Distro create, existing setup, publication and stock count. Check API bodies, retry identity and results with mocked requests.
- [x] 2.2 Add the operator usage and recovery instructions. Run the focused CLI tests and `pnpm agent:check`.

## 3. Distro create recovery and CLI confirmation

- [x] 3.1 Accept the omitted empty legacy Distro `group` during create and keep the content comparison strict for other values. Check source reuse and same-operation replay.
- [x] 3.2 Migrate CLI parsing and help to pinned Commander. Add and document `--yes` for writes. Check both environments, dry runs, usage errors and the PRD live gate.
- [x] 3.3 Run the focused checks, strict OpenSpec validation and local completion checks. Record evidence in [validation.md](validation.md).

## 4. Show create and publication

- [x] 4.1 Add Show create with shared JSON validation, the existing confirmation gates and poster upload. Save the private revision and recover matching Shows without creating a duplicate.
- [x] 4.2 Review and publish the exact saved Show revision through Content Publication. Report the operation ID and website status.
- [x] 4.3 Document Show create and verify it with mocked CLI tests, changed-file lint and format, and strict OpenSpec validation. Record evidence in [validation.md](validation.md).

## 5. Existing items and release gallery

- [x] 5.1 Add GET-only inventory search and item detail, including stock history, price and publication status.
- [x] 5.2 Add revision-checked price changes, pre-order closure and item publication, with the existing write gates.
- [x] 5.3 Append a gallery image to a saved Release and optionally publish the reviewed revision through Content Publication.
- [x] 5.4 Document the commands and verify the HTTP contracts, confirmation gates and conflicts with mocked tests. Record results in [validation.md](validation.md).
- [x] 5.5 Fix the issues found in the first PRD use. Read the Access token once per invocation. Report Staff's bounded validation reason for rejected writes. Convert stored typed values and 0/1 flags to the editor form before a gallery save. Accept system actors such as `stripe-webhook` in stock history. Cover each fix with a mocked test.

## Workflow follow-up

- The coordinator runs the first hosted UAT check. See [local verification](validation.md).

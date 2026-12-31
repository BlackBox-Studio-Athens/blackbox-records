# Local security and dependency review

Reviewed the tracked checkout on main at `c1d76376` plus this change on 30 December 2026 UTC. This record covers dependency advisories, version compatibility and existing defensive controls. The review did not probe deployed systems or access production data.

## Security results

| Scope                            | Before                                   | After                                                          |
| -------------------------------- | ---------------------------------------- | -------------------------------------------------------------- |
| pnpm workspace                   | 3 critical, 26 high, 38 moderate, 10 low | 0                                                              |
| pnpm production dependency graph | 3 critical, 24 high, 34 moderate, 9 low  | 0                                                              |
| Python artwork tool              | No historical environment assumed        | 1 moderate advisory, no published patched version in the audit |

Counts are registry results for dependency graphs. Multiple paths and versions can refer to the same advisory. The production graph includes build tools. It does not show which code a deployed Worker or browser actually executes.

The original critical reports covered [pnpm](https://github.com/advisories/GHSA-jg5c-8mvg-5wph), [Vite](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) and [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). A subsequent production scan identified [ws](https://github.com/advisories/GHSA-rx28-c24h-x234) after the initial clean scan. Both scans were repeated after pinning 8.23.4. No advisory was suppressed.

**Open Python finding.** [CVE-2026-137940](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) applies to Pillow 13.0.0, the latest stable release checked. The affected ImageMath operations can crash a process. No direct ImageMath or _imagingmath use was found in the tracked artwork tool. Keep the finding open and update Pillow when a patched release is available. The private local project itself has no PyPI advisory record.

## Controls checked

| Area                    | Local evidence                                                                                                                                                                                                                                   | Scope limit                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Operator identity       | `operator-auth` covers hosted JWT checks for configured issuer, audience, expiry and verified identity, plus loopback-only local access. Internal order and stock tests check denied requests before protected work.                             | No review of live Access policies or identity assignments.                                                                      |
| Content and publication | `cms-runtime` covers private previews, role and origin checks, revision matching, redaction and private draft media. The gateway contract tests check allowed routes and headers.                                                                | No hosted publication or media access exercise.                                                                                 |
| Payments and data       | `public-commerce-http` and `stripe-integration` cover browser-safe responses, checkout return origins, idempotency, webhook verification and acknowledgement. Local current-version fixtures match Stripe 23.4.0. The legacy event test remains. | Check webhook endpoint compatibility on UAT before release. No provider settings changed.                                       |
| Observability           | `backend-platform` includes representative log redaction tests.                                                                                                                                                                                  | Live logs and log retention were outside scope.                                                                                 |
| Workflow security       | 41 external action references use six upstream commit hashes. Five browser jobs pin the Noble image by digest. Release tests cover main-ref enforcement, PRD secret isolation and successful pushed UAT candidate selection.                     | Repository settings, secret values, runner images and hosted environment enforcement were not independently inspected.          |
| Repository hygiene      | The tracked filename check for local env files, keys, certificates and database files returned only the backend example vars file. Local .dev.vars and .env.local are ignored.                                                                   | This was not a history-wide secret scan. The existing untracked test-db.sqlite was left unopened and excluded from this commit. |

## Compatibility decisions

47 of 80 distinct direct external npm packages changed across 72 declarations. The project still uses Node 24, now 24.24.0, and pnpm 12.31.0. The private widget registry reported 0.1.0. The dependency build allowlist remains restricted. The MSW interceptors patch was regenerated for 0.45.16.

Ten direct dependencies remain behind latest tags for compatibility.

- The [second push](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/52866481368) passed the size checks, then stopped because the Cloudflare adapter 15.0.1 no longer reads Wrangler configuration. Use 14.4.11 until both Worker builds migrate. The revised lockfile has 17 package-manager records and 1,597 workspace records, all with SHA-512 integrity values. Both repeat audits in adapter-all.json and adapter-prod.json report zero findings.
- EmDash, its Cloudflare integration and admin stay together at 1.7.1. The revision-checked delete and staff media/editor patches failed to apply to 1.8.0. Port and verify them before moving the trio. Lingui core and React stay on 5.9.5 and React Query on 5.90.21 for the shared provider instances.
- TypeScript stays at 5.9.3 for openapi-typescript 7.13.0. Node types stay on 24.19.5 for the runtime. Prisma CLI stays at 7.10.1 to match the available client and D1 adapter.
- The workspace release-age policy still applies. Newly published versions inside that window were excluded. The [upstream Firefox fix](https://github.com/microsoft/playwright/pull/43378) allowed Playwright and its image to move together to 1.66.1.

The advisory overrides cover effect and mysql2 under Prisma, minimatch under Nx, parse5 under the EmDash converter, CSS and DOM parsers under SVGO, css-select and htmlparser2, and affected ws 8 releases. Recheck these overrides when updating their parents. The parser overrides cross major versions. A local smoke check verified SVG descendant selector optimization, HTML text extraction and a CMS parse/serialize round trip. Ten deprecated transitive package versions remain, mainly under EmDash. Deprecations are distinct from security advisories.

## Release size limits

The [first push](https://github.com/BlackBox-Studio-Athens/blackbox-records/actions/runs/52865292114) stopped before deployment. The owner approved increasing the affected budgets. Home measured 108,807 Brotli bytes in CI, Overview 136,256 and Stock 165,131. Their initial JavaScript limits rise from 106 to 108 KiB, 127 to 135 KiB and 160 to 163 KiB respectively. All six staff documents exceeded 24 KiB. Orders was largest at 27,468 bytes in UAT CI and 27,472 locally. The shared HTML limit rises to 28 KiB. The measurement method and other route limits stay unchanged.

## Local verification

The second CI run passed the public journeys and staff previews. Its CMS test recorded D1 reads on completion but assumed the publication lookup always finished last. The test now waits for all required reads while the pointer remains blocked. It keeps the original query counts and deadline. All 159 CMS runtime tests passed locally.

After selecting the Wrangler-compatible adapter, the Node and Worker runtime tests tried to load virtual Astro modules despite mocking the external imports. A fresh Vitest cache reproduced both failures. The CMS entry now gets the same exports from a local module. Tests mock that module before the real adapter loads. The focused backend runtime suite passed.

The local `pnpm validate` run on Node 24.24.0 and pnpm 12.31.0 passed 70 of 70 tasks, with 67 cached. The evidence is in `.codex-artifacts/validation/2026-12-30T23-38-48-541Z-16788-0e83d0/summary.json`. Both source fingerprints were `786f2d9310d7561b408472b669f0de96619fe1051fa1e9b84115dc863c07490c` at base `c1d7637671b921ccf9c6b058e0b6aebceb038dfe`, before this receipt was appended. Final repeat checks in verify-all.json and verify-prod.json confirmed zero npm findings.

Nx marked backend-runtime, backend-tooling and cms-integration flaky. The runtime retry passed. Tooling and CMS setup had timeouts under load and passed when run separately. No test deadline or assertion was relaxed. Strict Renovate validation passed after moving the dashboard title and enabled flag into the version 45 configuration format.

An isolated Playwright CLI using Playwright 1.66.1 verified two viewport changes on a blank Firefox 162 page at 1.25 device scale. The page reported 391 × 801 and 320 × 687. The older global CLI was incompatible with this Firefox build. This check covers the resize regression only. CI builds, full browser journeys, hosted UAT and PRD remain unverified.

Strict peer installation, frozen lockfile resolution, the scoped tests above, 43 workflow contracts, 51 gateway and release tests, project guidance and strict OpenSpec validation passed. Bash-dependent fixtures used Git for Windows Bash. Python 3.14 passed pip check and 73 artwork unit tests. Synthetic album tests now stub metadata research to avoid provider traffic after the original lookup stalled with HTTP 503.

Local machine evidence is under `.codex-artifacts/deps-dec30/`, including before.json, prod-before.json, after.json, prod-after.json, final-outdated.json, py-audit.json, py-retest.log, release-git.log and deprecations.json. No hosted release or content publication was attempted.

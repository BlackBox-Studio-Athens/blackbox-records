# Validation

Local release tooling checks passed on `main` at `1418f0124cb83fa04daca4c8721a9f2af2674dd9` with the changes in this working tree. The release/environment acceptance row applies. Product browser and provider checks were outside this workflow change.

- `pnpm test scripts/pages-workflow-contract.test.ts` passed. `pnpm test:release` confirmed 43 Vitest and 51 Node tests passed, including the main ref guard, the UAT lock and order checks, and the push-only PRD candidate gate.
- Changed-file Prettier, ESLint, actionlint 1.7.12 on `pages.yml`, and strict OpenSpec validation passed.
- `graphify update .` completed and reported partial extraction of `scripts/pages-workflow-contract.test.ts`.

SHA-256 of the tested workflow is `f724926c43b4805ac7a4418b99f1ca659d8069e13f5d62971223a383b1ff5a48`. SHA-256 of the tested contract is `94e663d60dd5b0e338afdb1f3055eb770284336751cafb15bc9a4199f82d0c0f`.

Hosted acceptance remains open. Once the workflow is on GitHub `main`, a manual run can establish UAT acceptance by completing all jobs and serving that run's SHA and run ID in `release.json`.

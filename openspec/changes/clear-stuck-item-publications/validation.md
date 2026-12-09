# Worker validation

- Source base `f240d1b97ef8f7b63b4918e188946486c5ca795d` on `main`. The backend-scoped run recorded matching before and after fingerprints `f6dd7748ac13aa58623f264199e3cb0e006e08caf163a1921904d00c8ad98cb6` before this evidence note update.
- Product Environment is Local. The Worker suites cover journal-only verification, difference codes, bounded scheduled reconciliation, the paused purchase regression, Recently done, and a replacement resumed from its read-only GET. Stripe readback uses a controlled gateway.
- `pnpm validate --scope backend` passed all 26 targets with exit 0. The runner reports mode and status `partial` for the scoped selection. [Backend validation summary](../../../.codex-artifacts/validation/2026-12-09T12-50-20-799Z-24320-f0a106/summary.json)
- API generation, changed-file ESLint and Prettier, strict OpenSpec validation, and backend typecheck passed. The scoped suites `cms-runtime`, `cms-integration`, `catalog-sync`, `catalog-sync-integration`, `commerce-domain`, `commerce-persistence`, `operator-stock` and `public-commerce-http` passed.
- All 62 targets passed on the first pass of the repository-wide validation. Concurrent Staff changes invalidated its source fingerprint, and the automatic rerun stopped at Staff typecheck. The log included an optional `supersede` argument mismatch in the in-progress UI. [Repository validation summary](../../../.codex-artifacts/validation/2026-12-09T12-28-50-655Z-20124-96d6fd/summary.json)
- The backend-scoped runner automatically formatted `apps/staff/src/components/StaffOverview.tsx` and `apps/staff/src/components/overview-item-check.test.ts` before selecting its targets.
- Staff browser acceptance and hosted publication acceptance remain open in tasks 2 and 3.

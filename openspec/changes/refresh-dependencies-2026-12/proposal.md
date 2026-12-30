# Dependency and security review

## Why

The workspace lockfile includes known security advisories. Update the applications, tooling and CI together while retaining compatible peer versions and the existing product contracts.

## What Changes

- Refresh stable npm releases allowed by the workspace release-age policy, Node 24, pnpm, the Python artwork tool, workflow actions and browser images.
- Keep the editor's provider identities and revision and upload patches intact. Keep the Prisma CLI aligned with the client and D1 adapter. Preserve the OpenAPI compiler peer.
- Update Stripe SDK requests and local current-version fixtures together. Keep the legacy event case.
- Verify public advisory results, package integrity and local controls for operator access, publication, commerce and privacy. Record the checks and gaps in validation.md.

## Impact

The change affects workspace installation, the Worker, staff and public apps, shared packages, artwork tools and CI. It changes no baseline product requirements. Hosted identity, payment, release and publication settings stay outside this local change.

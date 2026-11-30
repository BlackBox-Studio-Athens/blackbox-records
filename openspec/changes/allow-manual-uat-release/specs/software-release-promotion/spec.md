## ADDED Requirements

### Requirement: Operators can start a UAT release manually

**Release BlackBox** SHALL accept manual dispatch without inputs and SHALL deploy on manual dispatch only from `refs/heads/main`. A manual run on `main` SHALL use the same jobs, UAT deployment lock and monotonic run-order verification as a push run. Software Release promotion SHALL continue to require a successful push run of `main`.

#### Scenario: An ignored-path fix reaches main

- **GIVEN** a fix on `main` touched only paths ignored by the push trigger
- **WHEN** an operator dispatches **Release BlackBox** on `main`
- **THEN** the workflow runs its normal checks, browser suites and UAT build
- **AND** deployment waits for the checks and build, takes the `release-uat` lock and verifies run order before mutation.

#### Scenario: An operator selects another ref

- **WHEN** an operator dispatches **Release BlackBox** from another branch or a tag
- **THEN** the workflow performs no UAT deployment.

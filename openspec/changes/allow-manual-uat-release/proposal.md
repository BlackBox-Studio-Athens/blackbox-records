## Why

A fix that touches only paths ignored by **Release BlackBox** leaves UAT on its previous release because no new push run starts.

## What Changes

Allow an operator to run **Release BlackBox** manually on `main` with no inputs. Use the same UAT jobs, deployment lock and run-order checks as a push run. PRD promotion still requires a successful push run.

## Capabilities

### Modified Capabilities

- `software-release-promotion`: add a manual trigger for UAT releases from `main`.

## Impact

The UAT workflow, its contract test and the release runbooks change.

# Upgrade EmDash to 1.7.1

## Why

Take the fixes in the four EmDash releases after 1.4.0 and verify their effect on CMS startup, Staff editing, and Content Publication.

## What Changes

- Pin EmDash core, Cloudflare and Admin to 1.7.1. Retain the local patch behavior that BlackBox still needs.
- Rehearse the CMS D1 migration and verify the CMS build's KV exclusion and protected request behavior.

## Capabilities

Existing CMS and Staff behavior stays under the current specs. The Slice 2 reads are specified in the Staff workspace change.

## Impact

The dependency changes affect the CMS Worker, D1 core schema, native CMS callers, and the Staff editor's embedded Admin controls.

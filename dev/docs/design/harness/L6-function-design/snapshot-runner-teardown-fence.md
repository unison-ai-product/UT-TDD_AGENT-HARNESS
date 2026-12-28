---
title: "snapshot runner teardown fence failure contract"
layer: L6
artifact_type: function_design
status: draft
updated: 2026-12-28
issue: 3015
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md
---

# snapshot runner teardown fence failure contract (#3015)

## 1. Scope

The snapshot runner must report a Vitest `globalSetup` teardown failure to its
own caller. This contract covers a workspace-fence violation raised during
teardown, which Vitest may log while leaving the child process status at zero.
It does not prescribe how the runner captures or propagates the teardown error.

## 2. Observable contract

- A nested runner whose test succeeds and whose disposable fence root remains
  unchanged exits with status `0`.
- A nested runner whose teardown detects a changed `UT_TDD_TEST_FENCE_ROOT`
  exits nonzero. Its output includes `test workspace fence violation` from the
  fence assertion, so another setup or fixture failure cannot satisfy this
  oracle.
- The runner still performs its existing reference verification and temporary
  root cleanup after either outcome. The fence probe runs only with a nested
  runner rooted in the outer runner's disposable execution snapshot; it must
  not mutate the shared checkout.

## 3. Repair boundary

The change belongs at the boundary that turns the Vitest child outcome into the
snapshot runner outcome. Preserve existing cleanup and error aggregation. The
implementation may choose its error/status propagation mechanism, provided the
observable contract above holds when the outer caller observes the process.

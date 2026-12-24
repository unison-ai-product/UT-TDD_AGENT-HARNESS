---
title: "L7 merge gate の check entry 型ごとの green 判定のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/merge-gate-check-run-selection.md
parent_doc: dev/docs/design/harness/L6-function-design/merge-gate-check-run-selection.md
status: draft
owner: PM
updated: 2026-12-14
issue: 2598
---

# merge gate の check entry 型ごとの green 判定のテスト設計 (issue #2598)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/merge-gate-check-run-selection.md` §4 post-1。`evaluateChecksGreen` は、`CheckRun` を `conclusion`、`StatusContext` (commit status) を `state` で判定し、どちらでもない `__typename` は非 green (fail-close) とする。実テストは `dev/tests/review-merge-gate-entry-green.test.ts`。

## 2. oracle

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-RVMGSC-001 | `__typename: "StatusContext"` の entry。(i) `state: SUCCESS` 単独。(ii) CheckRun (SUCCESS) との混在。(iii) CheckRun (SUCCESS) と `state` が PENDING / FAILURE / ERROR / EXPECTED の StatusContext。(iv) `state` 欠落。(v) `state` 無しで `conclusion: SUCCESS` だけ | (i)(ii) は `checksGreen=true`。(iii)(iv)(v) は `false` (StatusContext は `conclusion` を見ない) |
| CANDIDATE-U-RVMGSC-002 | `__typename` が未知 (`Other`) で `conclusion` と `state` が SUCCESS の entry。(i) 単独。(ii) CheckRun (SUCCESS) との混在。(iii) `__typename` 欠落で `conclusion: SUCCESS` | いずれも `checksGreen=false` (CheckRun と StatusContext 以外は fail-close) |
| CANDIDATE-U-RVMGSC-003 | 判定字段を型ごとに固定する負例。(i) `__typename: "CheckRun"` で `conclusion: FAILURE` かつ `state: SUCCESS`。(ii) `CheckRun` で `conclusion` 欠落かつ `state: SUCCESS`。(iii) `StatusContext` で `state: FAILURE` かつ `conclusion: SUCCESS`。(iv) (i) を CheckRun (SUCCESS) と混在 | いずれも `checksGreen=false` (CheckRun は `conclusion` だけ、StatusContext は `state` だけを見る。もう一方の字段が SUCCESS でも green にならない) |

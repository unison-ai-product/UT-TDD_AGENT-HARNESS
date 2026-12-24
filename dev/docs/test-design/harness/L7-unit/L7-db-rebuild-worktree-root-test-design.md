---
title: "L7 db rebuild worktree root test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/db-rebuild-worktree-root.md
status: confirmed
owner: PM
updated: 2026-12-18
issue: 2483
---

# linked worktree からの `db rebuild` の書き込み先テスト設計 (issue #2483)

[L6 db-rebuild-worktree-root](../../../design/harness/L6-function-design/db-rebuild-worktree-root.md) を検証する。

## 1. fixture

実 git の一時 repo (primary) とその linked worktree を `mkdtemp` に作る。`ut-tdd.project.json` と project identity は既存の `dev/tests/memory-clean-cut-non-read.test.ts` の fixture と同じ。primary の `.ut-tdd/harness.db` には、中身が分かる sentinel の bytes を置く (実 DB は使わない。本番の DB には一切触れない)。

## 2. oracle

| Candidate | Stimulus | Oracle |
|---|---|---|
| CANDIDATE-U-DBROOT-001 | primary に sentinel の harness.db を置き、linked worktree の cwd から `db rebuild --json` を実行する | primary の harness.db の bytes が実行前と一致し、primary の `harness.db-journal` が無い。linked worktree の `.ut-tdd/harness.db` が作られる |
| CANDIDATE-U-DBROOT-002 | 001 の `--json` の `path` | linked worktree の harness.db を指す |
| CANDIDATE-U-DBROOT-003 | linked worktree だけに legacy memory corpus を置いて rebuild する | worktree の DB の `memory_entries` は canonical corpus と一致し、legacy の token が 0 (P-MEMCUT-006 の維持) |
| CANDIDATE-U-DBROOT-004 | primary の cwd から rebuild する | primary の harness.db が作られ、linked worktree に DB が無い (従来どおり) |
| CANDIDATE-U-DBROOT-005 | linked worktree の project identity を drift させて rebuild する | exit 1 で拒否し、どちらの harness.db も新規に作られない |
| CANDIDATE-U-DBROOT-006 | primary と linked worktree に、memory 以外の入力 (relation graph が読む `docs/` 配下の文書) をそれぞれ別の path で置き (primary だけの文書 P、linked だけの文書 W)、linked worktree から rebuild する | worktree の DB の `graph_nodes` に W の path があり、P の path が無い (memory 以外の入力は `currentWorktreeRoot` から読む。DB の path だけを worktree へ移し、入力を canonical に残す実装を殺す) |

殺す mutant: 001/002 は `rebuildHarnessDb` に `canonicalProjectRoot` を渡す旧実装、003 は memory の root を worktree にする実装、004 は常に `currentWorktreeRoot` を使い primary の挙動を変える実装、006 は DB の path だけを worktree にして memory 以外の入力を `canonicalProjectRoot` に残す実装。

正式 oracle ID への昇格は、実装 PR が main に入った後の docs PR で行う。

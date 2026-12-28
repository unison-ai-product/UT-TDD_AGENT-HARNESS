---
title: "L7 Pack 実行可能ファイル mode 保持 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/pack-exec-mode.md
status: confirmed
updated: 2026-12-25
issue: 821
---

# Pack の実行可能ファイル mode の保持 テスト設計 (issue #821)

対の設計は `dev/docs/design/harness/L6-function-design/pack-exec-mode.md`。試験は `dev/tests/pack-exec-mode.test.ts`。
期待値も観測も Git object の mode を使い、ファイルシステムの実行 bit は使わない。

| ID | 入力 | 期待 |
| --- | --- | --- |
| `U-PACKMODE-001` | この repo の `HEAD` を sync-pack で `core.filemode=false` の Pack に copy し、出力の手順で commit する | 出力は `git add` の後・`commit` の前に `update-index --chmod=+x` を持ち、sync-pack は Pack の index を変えない。できた commit の `100755` の集合が source の tree と一致する |
| `U-PACKMODE-002` | staged だけ `100755` の file と、commit 済みの `100755` の file を持つ source | 手順に出るのは commit 済みの file だけ |

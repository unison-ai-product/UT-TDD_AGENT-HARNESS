---
title: "L7 vmodel root dual candidate test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/vmodel-root-dual-candidate.md
status: confirmed
owner: PM
updated: 2026-12-17
issue: 2237
---

# V-model root の新旧両配置対応 テスト設計 (issue #2237)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/vmodel-root-dual-candidate.md` である (未実装の目標契約)。本書はその §2 候補列、§3 harness 分岐の判定、§4 path の正規化、§5 実 repo の非空保証、§6 不変条件を検証する oracle を定義する。

この pair-freeze では候補 ID (`CANDIDATE-U-VROOT-*`) だけを宣言する。正式 ID への昇格は、引用する test が `main` に入った後の docs PR で行う。test は既存の `tests/design-root.test.ts` に足す。

## 2. fixture

- 001〜003 は temp directory を repo root として使う。実 repo の file は読まない。
- 004 だけが実 repo を読む。`tests/design-root.test.ts` の既存の読み取り契約 (`src/doctor/test-repository-isolation.ts` の `head_snapshot`) の範囲で、HEAD の snapshot root を読む。読み取りの回数を増やす場合は、同じ PR で契約の回数を実測値に合わせる。

## 3. oracle

| ID | 対象 (L6 の節) | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- | --- |
| CANDIDATE-U-VROOT-001 | 候補列 (§2) | temp repo に (a) `docs/design/harness`・`docs/test-design/harness` だけ、(b) (a) に加えて `dev/docs/design/harness`・`dev/docs/test-design/harness`、(c) `docs/design`・`docs/test-design` だけ、(d) `dev/docs/...` と consumer の `docs/design`・`docs/test-design` を置く | `resolveVModelRoots` が (a) 旧 harness root、(b) 新 harness root (`dev/docs/design/harness`・`dev/docs/test-design/harness`)、(c) consumer root、(d) 新 harness root を返す | 新 root を候補に入れない。新 root を旧 root の後に置く ((b) で旧 root を返す)。design と test-design の片方だけを直す |
| CANDIDATE-U-VROOT-002 | harness 分岐 (§3) | (1) `isHarnessDesignRoot` に `dev/docs/design/harness`、`docs/design/harness`、`docs/design`、`dev/docs/design`、`docs/design/harness/L1-requirements` を渡す。(2) 中身の無い 3 つの temp repo を作る。O は `docs/design/harness`・`docs/test-design/harness` だけ (移動前の harness)、N は `dev/docs/design/harness`・`dev/docs/test-design/harness` だけ (移動後の harness)、C は `docs/design`・`docs/test-design` だけ (consumer)。各 repo で public gate の `evaluateStaticGate` を G1・G3・G9・G10 の 4 つについて別々に評価する。比較の前に、各 gate の `messages` を正規化する。区切りの `\\` を `/` にそろえ、fixture の絶対 path を `<root>` に、`dev/docs/` を `docs/` に置き換える (この順で行う) | (1) は前 2 つだけ真。(2) は G1・G3・G9・G10 の各 gate で、N の `passed` と正規化した `messages` が O と一致し、C とは一致しない (N が harness 分岐をとったことを、移動前の harness と同じ結果で識別する)。4 つの gate の判定はそれぞれ独立した assertion にし、1 つの gate の結果で他を代替しない | 述語が文字列の前方一致で判定する。4 か所の呼び出し側 (`src/gate/static.ts` の G9 分岐・G10 分岐、`src/lint/g1-trace.ts` の `lintG1Trace`、`src/lint/g3-trace.ts` の `lintG3Trace`) のどれか 1 か所だけに、旧来の `=== "docs/design/harness"` を残す。N でその gate だけが consumer 分岐になり、C と一致して O と一致しない |
| CANDIDATE-U-VROOT-003 | path の正規化 (§4) | `canonicalizeVModelPath` に `dev/docs/design/harness/L1-x/y.md`、`dev/docs/test-design/harness/L7-unit/z.md`、`docs/design/harness/L1-x/y.md`、`docs/design/L1-x/y.md`、`dev/docs/governance/a.md`、`dev\\docs\\design\\harness\\L1-x\\y.md` を渡す | 順に `docs/design/L1-x/y.md`、`docs/test-design/L7-unit/z.md`、`docs/design/L1-x/y.md`、`docs/design/L1-x/y.md`、`dev/docs/governance/a.md` (不変)、`docs/design/L1-x/y.md` | `dev/` を受け付けない。`dev/` を無条件に外す (governance の path が変わる) |
| CANDIDATE-U-VROOT-004 | 実 repo の非空保証 (§5) | 実 repo の HEAD snapshot root で `resolveVModelRoots` を呼ぶ | 返った 2 つの root がどちらも directory として実在し、配下 (再帰) の `.md` がそれぞれ 150 件以上ある。test の中に root の文字列を書かない | root の候補列を壊して存在しない root や、残り file だけの旧 root を選ばせる (件数が下限を割る)。走査を再帰でなく直下だけにする |
| CANDIDATE-U-VROOT-005 | 不変条件 (§6) | 001 (a) と (c) の temp repo で `resolveDesignRoot`、`resolveAuthoringSourcePath(root, "docs/design/harness/L6/x.md")`、`resolveAuthoringSourcePath(root, "docs/test-design/harness/L7/x.md")` を呼ぶ | (a) は `docs/design/harness`、`docs/design/harness/L6/x.md`、`docs/test-design/harness/L7/x.md`。(c) は `docs/design`、`docs/design/L6/x.md`、`docs/test-design/L7/x.md` (現在の結果と同じ) | 候補列の変更で旧配置や consumer の結果を変える |

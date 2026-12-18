---
title: "L7 vmodel root dual candidate test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/vmodel-root-dual-candidate.md
status: confirmed
owner: PM
updated: 2026-12-18
issue: 2237
---

# V-model root の新旧両配置対応 テスト設計 (issue #2237)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/vmodel-root-dual-candidate.md` である (未実装の目標契約)。本書はその §2 候補列、§3 harness 分岐の判定、§4 path の正規化、§4.1 catalog の path の写し、§5 実 repo の非空保証、§6 不変条件を検証する oracle を定義する。

この pair-freeze では候補 ID (`CANDIDATE-U-VROOT-*`) だけを宣言する。正式 ID への昇格は、引用する test が `main` に入った後の docs PR で行う。test は既存の `tests/design-root.test.ts` に足す。

## 2. fixture

- 001〜003 は temp directory を repo root として使う。実 repo の file は読まない。
- 004 と 009 だけが実 repo を読む。`tests/design-root.test.ts` の既存の読み取り契約 (`src/doctor/test-repository-isolation.ts` の `head_snapshot`) の範囲で、HEAD の snapshot root を読む。読み取りの回数を増やす場合は、同じ PR で契約の回数を実測値に合わせる。

## 3. oracle

| ID | 対象 (L6 の節) | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- | --- |
| CANDIDATE-U-VROOT-001 | 候補列 (§2) | temp repo に (a) `docs/design/harness`・`docs/test-design/harness` だけ、(b) (a) に加えて `dev/docs/design/harness`・`dev/docs/test-design/harness`、(c) `docs/design`・`docs/test-design` だけ、(d) `dev/docs/...` と consumer の `docs/design`・`docs/test-design` を置く | `resolveVModelRoots` が (a) 旧 harness root、(b) 新 harness root (`dev/docs/design/harness`・`dev/docs/test-design/harness`)、(c) consumer root、(d) 新 harness root を返す | 新 root を候補に入れない。新 root を旧 root の後に置く ((b) で旧 root を返す)。design と test-design の片方だけを直す |
| CANDIDATE-U-VROOT-002 | harness 分岐 (§3) | (1) `isHarnessDesignRoot` に `dev/docs/design/harness`、`docs/design/harness`、`docs/design`、`dev/docs/design`、`docs/design/harness/L1-requirements` を渡す。(2) 中身の無い 3 つの temp repo を作る。O は `docs/design/harness`・`docs/test-design/harness` だけ (移動前の harness)、N は `dev/docs/design/harness`・`dev/docs/test-design/harness` だけ (移動後の harness)、C は `docs/design`・`docs/test-design` だけ (consumer)。各 repo で public gate の `evaluateStaticGate` を G1・G3・G9・G10 の 4 つについて別々に評価する。比較の前に、各 gate の `messages` を正規化する。区切りの `\\` を `/` にそろえ、fixture の絶対 path を `<root>` に、`dev/docs/` を `docs/` に置き換える (この順で行う) | (1) は前 2 つだけ真。(2) は G1・G3・G9・G10 の各 gate で、N の `passed` と正規化した `messages` が O と一致し、C とは一致しない (N が harness 分岐をとったことを、移動前の harness と同じ結果で識別する)。4 つの gate の判定はそれぞれ独立した assertion にし、1 つの gate の結果で他を代替しない | 述語が文字列の前方一致で判定する。4 か所の呼び出し側 (`src/gate/static.ts` の G9 分岐・G10 分岐、`src/lint/g1-trace.ts` の `lintG1Trace`、`src/lint/g3-trace.ts` の `lintG3Trace`) のどれか 1 か所だけに、旧来の `=== "docs/design/harness"` を残す。N でその gate だけが consumer 分岐になり、C と一致して O と一致しない |
| CANDIDATE-U-VROOT-003 | path の正規化 (§4) | `canonicalizeVModelPath` に `dev/docs/design/harness/L1-x/y.md`、`dev/docs/test-design/harness/L7-unit/z.md`、`docs/design/harness/L1-x/y.md`、`docs/design/L1-x/y.md`、`dev/docs/governance/a.md`、`dev\\docs\\design\\harness\\L1-x\\y.md` を渡す | 順に `docs/design/L1-x/y.md`、`docs/test-design/L7-unit/z.md`、`docs/design/L1-x/y.md`、`docs/design/L1-x/y.md`、`dev/docs/governance/a.md` (不変)、`docs/design/L1-x/y.md` | `dev/` を受け付けない。`dev/` を無条件に外す (governance の path が変わる) |
| CANDIDATE-U-VROOT-004 | 実 repo の非空保証 (§5) | 実 repo の HEAD snapshot root で `resolveVModelRoots` を呼ぶ | 返った 2 つの root がどちらも directory として実在し、配下 (再帰) の `.md` がそれぞれ 150 件以上ある。test の中に root の文字列を書かない | root の候補列を壊して存在しない root や、残り file だけの旧 root を選ばせる (件数が下限を割る)。走査を再帰でなく直下だけにする |
| CANDIDATE-U-VROOT-005 | 不変条件 (§6) | 001 (a) と (c) の temp repo で `resolveDesignRoot`、`resolveAuthoringSourcePath(root, "docs/design/harness/L6/x.md")`、`resolveAuthoringSourcePath(root, "docs/test-design/harness/L7/x.md")` を呼ぶ | (a) は `docs/design/harness`、`docs/design/harness/L6/x.md`、`docs/test-design/harness/L7/x.md`。(c) は `docs/design`、`docs/design/L6/x.md`、`docs/test-design/L7/x.md` (現在の結果と同じ) | 候補列の変更で旧配置や consumer の結果を変える |
| CANDIDATE-U-VROOT-006 | catalog の写し (§4.1) | `placedAuthoringSourcePath` に `docs/design/harness/L0-planning/charter.md`、`docs/test-design/harness/L8-integration-test-design.md`、`docs/test-design/harness/L10-ux-validation-test-design.md`、`docs/test-design/harness/L14-operational-test-design.md`、`docs/governance/document-system-map.md#1b`、`docs/adr/ADR-001-ut-tdd-harness-redesign-and-language.md`、`docs/process/evidence/g11-uat-review-design.md`、`dev/docs/process/evidence/g11-uat-review-design.md`、`dev/docs/design/harness/L0-planning/charter.md` を渡す | 順に `dev/docs/design/harness/L0-planning/charter.md`、`dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md`、`dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md`、`dev/docs/test-design/harness/L14-operational/L14-operational-test-design.md`、`dev/docs/governance/document-system-map.md#1b` (anchor を保持)、`null` (移動先のない経過措置 path)、`dev/docs/process/evidence/g11-uat-review-design.md` (TPR-079 採用後)、`null` (既に目標位置)、`null` (既に目標位置) | 接頭辞だけを付け替える (L8 の行が `dev/docs/test-design/harness/L8-…` になる)。層番号を順に置き換える (L10 の行が L12 まで進む)。anchor を落とす。TPR-079 採用後も G11 の移動先を `null` のままにする、移動先のない path に path を作る、既に目標位置の path を再写しする、候補が 0 または複数のとき一つを勝手に選ぶ |
| CANDIDATE-U-VROOT-007 | catalog の解決 (§4.1) | 001 (b) の temp repo で `resolveAuthoringSourcePath(root, "docs/test-design/harness/L8-integration-test-design.md")`、`resolveAuthoringSourcePath(root, "docs/design/harness/L6/x.md")`、`resolveAuthoringSourcePath(root, "docs/process/evidence/g11-uat-review-design.md")` を呼ぶ。001 (a)・(c) でも3つの入力を呼ぶ | (b) は `dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md`、`dev/docs/design/harness/L6/x.md`、`dev/docs/process/evidence/g11-uat-review-design.md`。(a) は3入力ともそのまま。(c) は `docs/test-design/L8-integration-test-design.md`、`docs/design/L6/x.md`、process path は入力のまま (現在と同じ) | 新 root で接頭辞だけを付け替える。旧 harness root や consumer root でも registry の写しを適用する ((a)・(c) の process path が変わる) |
| CANDIDATE-U-VROOT-008 | 完全一致の照合 (§4.1) | (1) `analyzeDesignDocCrossIntegrity` に、catalog の行 `docs/test-design/harness/L8-integration-test-design.md` と、def 2 件 (`dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md` と、catalog に無い `dev/docs/design/harness/L6-function-design/other.md`) を渡す。(2) temp の git repo に catalog と `dev/docs/design/harness/L0-planning/charter.md` だけを追跡させて `buildTrackedTargetRegistry` を作り、`resolveCanonicalTarget({ kind: "artifact_path", ref: "docs/design/harness/L0-planning/charter.md" })` を呼ぶ(3) 旧 path 照合: (1) の def に catalog の旧 path `docs/test-design/harness/L8-integration-test-design.md` の def を 1 件足して呼ぶ。(4) 移動前の不変: 写した path の def を持たず、旧 path の def (catalog の行と一致するもの 1 件、catalog に無いもの 1 件) だけを渡して呼ぶ。(5) 移動前の不変: temp の git repo に catalog と旧 path `docs/design/harness/L0-planning/charter.md` だけを追跡させ、(2) と同じ入力で `resolveCanonicalTarget` を呼ぶ | (1) `checked_docs` が 1 (写した path の def だけが対象に入る)。(2) `dev/docs/design/harness/L0-planning/charter.md` に解決する。(3) `checked_docs` が 2 (旧 path の def も対象に数える)。(4) `checked_docs` が 1 (旧 path の def が従来どおり数えられ、結果が変わらない)。(5) 旧 path `docs/design/harness/L0-planning/charter.md` のまま解決する (写した path への別名にならない) | 照合を catalog の path だけで行う ((1) の対象が 0 件で通る、(2) が `target-existence-missing`)。写した path だけで照合し旧 path を削る ((3)・(4) の `checked_docs` が減る)。移動前でも常に写した path へ別名を張る ((5) が `dev/` 付きに解決する) |
| CANDIDATE-U-VROOT-009 | 実 repo の catalog (§5) | 実 repo の HEAD snapshot root で catalog の全行を読み、`resolveAuthoringSourceAbsolutePath` の `#` より前を確かめる | 全行が file として実在する。行数は 1 以上 | 写しが実 file に届かない行を作る (移動後に catalog の行が黙って外れる)。行を 0 件しか読まない |

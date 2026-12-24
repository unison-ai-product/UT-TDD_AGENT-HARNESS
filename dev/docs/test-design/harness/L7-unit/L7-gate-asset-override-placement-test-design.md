---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: QA
sub_doc: unit-test-design
artifact_role: topic_gate_asset_override_placement_test_design
pair_artifact: dev/docs/design/harness/L6-function-design/gate-asset-override-placement.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
created: 2026-12-22
issue: 2868
---

# gate 文書の上書きと本体の source を分けて読む テスト設計 (Issue #2868)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/gate-asset-override-placement.md` である。候補 ID (`CANDIDATE-U-GAOVR-*`) だけを宣言する。正式 ID への昇格は、引用する test が `main` に入った後の docs PR で行う。

同梱の build が埋め込みを読むことと、導入先の上書きがそれに優先することは、`U-RCDEV-026` と `U-RCDEV-029` の既存の oracle が bundle の実行で固定している。本書では重ねない。

## 2. fixture

- test は `dev/tests/gate-asset-override-placement.test.ts` に置く。一時 directory だけを使い、実 repo の文書は読まない。
- **本体**は、`package.json` の `utTdd.artifactProfile` を `source` にした directory とする。**導入先**は、その印を持たない directory とする。
- **移動後の code** は、`src/` と `package.json` を一時 directory に写し、gate asset を移動先だけに置いたものとする。写した code を Node の子プロセスで起動し、`readGateAssetText` の結果を受け取る。
- gate asset の本文は、置き場所ごとに違う目印の文字列にする。`vmodel-contract.yaml` を compile する行だけは、最小の contract を test の中で組む。

## 3. Candidate oracle matrix

「落とす mutation」は、その行の規則を 1 本だけ壊した変異である。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-GAOVR-001` | 3 つの gate asset のそれぞれで、本体の (a) 配布名だけ、(b) 移動先だけに file を置き、`readGateAssetText` を呼ぶ | 置いた file の本文を返す | 配布名だけを探す。移動先だけを探す |
| `CANDIDATE-U-GAOVR-002` | 3 つの gate asset のそれぞれで、本体の両方に (a) 同じ内容、(b) 違う内容を置く | どちらも `dual_root_file_ambiguous` で始まる例外になる | 先に見つかった方を返す。内容が同じなら許す |
| `CANDIDATE-U-GAOVR-003` | 移動後の code を起動し、導入先の配布名に 3 つの gate asset を置く。`dev/docs/` にも違う内容を置く | 3 つとも配布名の本文を返す。例外にならない | path の定数を移動先に書き換える。導入先でも両方を候補にする |
| `CANDIDATE-U-GAOVR-004` | 移動後の code を起動し、(a) 何も置かない導入先、(b) `dev/docs/` にだけ置いた導入先を渡す | どちらも、code が属する repo の移動先にある本文を返す | 導入先の `dev/docs/` を上書きと扱う。source を配布名だけで探す |
| `CANDIDATE-U-GAOVR-005` | 移動後の code が属する repo の配布名にも file を足し、何も置かない導入先を渡す | `dual_root_file_ambiguous` で始まる例外になる | source の読み取りだけ、先に見つかった方を返す |
| `CANDIDATE-U-GAOVR-006` | `canLoadRightLungDocGovernanceInput` と `loadCompiledRightArmRegistry` (本文なし) に、contract を (a) 移動先だけに置いた本体、(b) 両方に置いた本体、(c) `dev/docs/` にだけ置いた導入先を渡す | (a) は真で、compile した revision が置いた contract と一致する。(b) は両方とも `dual_root_file_ambiguous` で始まる例外。(c) は偽と ENOENT | contract を配布名だけで探す。例外を偽に変える |

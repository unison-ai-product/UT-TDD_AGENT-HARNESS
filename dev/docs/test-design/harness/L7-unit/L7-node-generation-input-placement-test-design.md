---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: QA
sub_doc: unit-test-design
artifact_role: topic_node_generation_input_placement_test_design
pair_artifact: dev/docs/design/harness/L6-function-design/node-generation-input-placement.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
created: 2026-12-22
issue: 2868
---

# Node generation の入力の配置 テスト設計 (Issue #2868)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/node-generation-input-placement.md` である。候補 ID (`CANDIDATE-U-NGINP-*`) だけを宣言する。正式 ID への昇格は、引用する test が `main` に入った後の docs PR で行う。

## 2. fixture

- test は `dev/tests/node-generation-inputs.test.ts` に置く。
- 001 と 002 は一時 directory だけを使う。
- 003〜006 は一時の git repo を作る。`package.json`、`package-lock.json`、`tsconfig.node.json`、`src/cli.ts` は root の同じ位置に置き、`provenance` と `builder` を旧配置または新配置に置いて commit する。provenance には、実行中の Node / npm の照合に通る実 repo の file を使う。003〜005 の compile は注入の fake とし、呼ばれた回数を記録する。
- 006 は compile を注入しない。`builder` の位置に小さな fixture builder を置き、実際の builder と同じ起動経路 (Node の子プロセス) で動かす。fixture builder は、自分の実体の path (`import.meta.url`) を repo 相対にして出力 file に書き、metafile の `inputs` には `src/cli.ts` だけを書く。
- 配置 O は 2 つの入力とも旧配置、配置 N は 2 つとも新配置、配置 M は `builder` だけ新配置とする。

## 3. Candidate oracle matrix

「落とす mutation」は、その行の規則を 1 本だけ壊した変異である。

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-NGINP-001` | O、N、M のそれぞれで、`selectGenerationInput` に 2 つの入力名を渡す | 実在する方の repo 相対 path を返す。M では `builder` が新配置、`provenance` が旧配置 | 固定の path だけを探す。片方の入力の配置を、もう片方にも使う |
| `CANDIDATE-U-NGINP-002` | 入力ごとに、(a) 両方の配置に同じ内容、(b) 両方の配置に違う内容、(c) どちらにも無い、を作る | (a)・(b) は `ambiguous`、(c) は `missing` | 先に見つかった方を返す。内容が同じなら許す |
| `CANDIDATE-U-NGINP-003` | O、N、M のそれぞれで generation を作り、続けて `verifyNodeGeneration` で再検査する | どれも通る。receipt の `builder.path` は選んだ path、`builder.sha256` と `toolchain_provenance_sha256` はその配置の file の digest、`tsconfig_node.path` は `tsconfig.node.json` | receipt に固定の path を書く。作成と再検査で違う選び方をする |
| `CANDIDATE-U-NGINP-004` | 負例 (作成): O に、入力ごとに (a) もう一方の配置の copy を足す、(b) file を消す | (a) は `node-bootstrap-<入力名>-ambiguous`、(b) は `node-bootstrap-<入力名>-missing` で失敗する。compile は 0 回で、generation も lease も残らない | 一方を優先して続ける。compile の後で選ぶ |
| `CANDIDATE-U-NGINP-005` | 負例 (再検査): O で作った generation に対し、作成の後で、入力ごとに (a) もう一方の配置の copy を足す、(b) file を消す。(c) `builder` を内容を変えずに新配置へ移す | (a) は `node-bootstrap-<入力名>-ambiguous`、(b) は `node-bootstrap-<入力名>-missing`、(c) は `node-bootstrap-builder-path-mismatch` で失敗する | 再検査で receipt の path だけを読み、配置を選び直さない |
| `CANDIDATE-U-NGINP-006` | O と N のそれぞれで、compile を注入せずに generation を作り、続けて再検査する | どちらも通る。作られた CLI の file に記録された path は、O では `dev/scripts/build-node.mjs`、N では `dev/scripts/build-node.mjs` で、receipt の `builder.path` と一致する | 選択・receipt・再検査は正しいまま、builder の起動引数だけを旧配置または新配置の path に固定する |

## 4. 既存 oracle との関係

`dev/tests/node-self-host-bootstrap.test.ts` の `CAND-NODEBOOT-*` の期待は変えない。旧配置の repo での作成と再検査の結果が同じであることを、これらの test が確かめる。

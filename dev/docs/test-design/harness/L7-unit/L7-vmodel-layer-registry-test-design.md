---
title: "L7 v4 の層の registry と対の検査テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/vmodel-layer-registry.md
status: confirmed
updated: 2026-12-07
issue: 2338
---

# v4 の層の registry と対の検査テスト設計 (issue #2338)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/vmodel-layer-registry.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない (shared file の直列化規律)。本書が oracle の正本であり、`U-LRG-001`〜`023` を正式な oracle ID として宣言する。`CANDIDATE-U-LRG-024`〜`030` は追加候補であり、正式 oracle ではない。対応する test の label は Green PR (#2366) で同じ ID にそろえる。この昇格は実装の Green 確認を意味しない。Red は `it.fails` で先に入れ、Green で `it` に戻した (設計書保護 gate)。

## 2. UTV4-AC-079 の合格条件との対応

| 合格条件 (`ut-tdd-concept-v4-acceptance.md:149`) | oracle |
| --- | --- |
| L7〜L14 が UTV4-FR-066 のとおり並ぶ (順序・名称・各 1 件・v3.1 からの対応) | 001〜007、018 |
| 対は L5 ↔ L9、L4 ↔ L10、L8 ↔ L4〜L6 (欠落・誤り・片側宣言・凍結外の対) | 008〜012 |
| L11 総合レビューは無く、各層の gate に分かれている | 013〜016 |
| 検査が正本を増やさず、doctor で fail-close に報告される | 017、019〜023 |
| v1 / path-only v2 / 最終 v2 の source 選択、fail-close と gate 対応が正しい | CANDIDATE-U-LRG-024〜030 |

## 3. fixtures

すべてメモリ上の `{ registry, contract }` (YAML を parse した値) で作る使い捨ての入力で、実 repo を対象にしない (023 だけが実 file を読む)。`lrg-ok` は全ての検査を同時に満たす基準の入力で、各 oracle は `lrg-ok` に**1 つだけ**変更を加えた入力を使う。

| 項目 | 内容 |
| --- | --- |
| `registry.layers` | L7 単体テスト [v31 L7]、L8 仕様書作成 (as-built) [v31 なし]、L9 結合テスト [L8]、L10 システムテスト [L9]、L11 UX 検証 [L10]、L12 受入 (UAT を含む) [L11, L12]、L13 デプロイ後検証 [L13]、L14 運用検証 [L14] を、この順に並べる。`pairs` は L8 が [L4, L5, L6]、L9 が [L5]、L10 が [L4]、他は [] |
| `registry.left_arm_pairs` | L4 が [L10, L8]、L5 が [L9, L8]、L6 が [L8] |
| `registry.retired_layers` | v3.1 L11 総合レビュー。`split_into` は L1・L3・L4・L5・L6・L7 で、`review_gate` は G1・G3・G4・G5・G6・G7 |
| `contract` | v3.1 の L0〜L14 の層と gate (`G0.5`、`G1`〜`G14`)。L11 の `pair_layers` は [L1, L3, L4, L5, L6, L7] |

版ごとの fixture は、v1 の基準 `lrg-ok` を変えずに拡張する。`lrg-path-only-v2` は旧 L11 topology を保った schema v2 の path 移動を表す。`lrg-final-v2` は最終 layer topology と、L12 の legacy obligation `{source_gate: G11, source_layer: L11}` ちょうど 1 件、および `forward_workflow.pair_reciprocity_exception_contracts` 内の L12 exception ちょうど 1 件 (`allowed_pair_layers: [L1,L3,L4,L5,L6,L7]`) を持つ。path-only の exception discriminator は `[L11,L13]`、final v2 は `[L12,L13]` とする。いずれの v2 fixture でも split gate は対象契約層の `gate` から取る。L12 exception set は formal L12 `pair_layers` ではない (`layer-gate-transition.md` §3、`contract-compiler-v2.ts`)。

## 4. oracle

以下は契約からの転記であり、実行済み・Green を主張しない。`findings` は辞書順の配列である。

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `U-LRG-001` | `lrg-ok` | `ok` は true、`findings` は空 | 正しい入力で finding を出す / 空の registry を ok にする |
| `U-LRG-002` | `layers` の L8 と L9 の並びを入れ替える | `lr.order_mismatch` を含む。`ok` は false | 層の集合だけを見て並びを見ない |
| `U-LRG-003` | L13 の行を除く | `lr.layer_missing:L13` を含む | 8 層未満を許す |
| `U-LRG-004` | L10 の行を 2 件にする | `lr.duplicate_layer:L10` を含む | 重複を黙って後勝ちにする |
| `U-LRG-005` | `layers` に L15 の行を足す | `lr.unknown_layer:L15` を含む | L7〜L14 の範囲を見ない |
| `U-LRG-006` | L10 の `name` を `総合テスト` にする | `lr.name_mismatch:L10` を含み、メッセージに actual と expected の両方がある | 名称を検査しない / 部分一致で通す |
| `U-LRG-007` | v3.1 の対応を持ち込む。L8 の名称を `結合テスト`、L9 を `総合テスト` にする | `lr.name_mismatch:L8` と `lr.name_mismatch:L9` を含む | v3.1 の番号と v4 の番号を取り違えても通す |
| `U-LRG-008` | L9 の `pairs` から L5 を除く | `lr.pair_missing:L5-L9` を含む | L5 ↔ L9 を検査しない |
| `U-LRG-009` | L10 の `pairs` を [L5] にする (L4 ↔ L10 を L5 ↔ L10 に取り違える) | `lr.pair_missing:L4-L10` と `lr.pair_unexpected:L5-L10` を含む | 対の相手の層を見ず、対の件数だけを数える |
| `U-LRG-010` | `left_arm_pairs` の L5 から L9 を除く (右腕の L9 は L5 を宣言したまま) | `lr.pair_not_reciprocal:L5-L9` を含む | 片側の宣言だけで通す |
| `U-LRG-011` | L8 の `pairs` を [L4, L5] にする (L6 を除く) | `lr.pair_missing:L6-L8` を含む。L4・L5 は finding にならない | L8 を L4〜L6 の 1 つとだけ対にして通す |
| `U-LRG-012` | (a) L6 と L7 の対 (`L7.pairs = [L6]`、`left_arm_pairs` の L6 に L7 を足す) を宣言する。(b) L7・L11・L12・L13・L14 の `pairs` を空にした `lrg-ok` | (a) `lr.pair_unexpected:L6-L7` を含む。(b) finding なし | 凍結外の対 (凍結表で工程 ⑥ に残した) を作って通す / 対の無い層を欠落にする |
| `U-LRG-013` | `layers` の L11 の `name` を `総合レビュー` にする | `lr.general_review_remains:L11` と `lr.name_mismatch:L11` を含む | v3.1 の総合レビューを層として残して通す |
| `U-LRG-014` | `retired_layers` から v3.1 L11 の記載を除く | `lr.general_review_remains:L11` を含む | 総合レビューの分割先を記録しないまま、無くなったことにする |
| `U-LRG-015` | `split_into` から L5 を除く | `lr.review_gate_missing:L5` を含む | 契約の L11 の `pair_layers` の一部だけを分割して通す |
| `U-LRG-016` | (a) `split_into` に L2 を足す。(b) L6 の `review_gate` を `G99` にする | (a) `lr.review_gate_unknown:L2`。(b) `lr.review_gate_mismatch:L6` | 契約の対象外の層に gate を作る / 新しい gate id を作る |
| `U-LRG-017` | L9 の `v31_layers` を [L88] にする (契約に無い層) | `lr.contract_drift:L9` を含む | 契約と registry が食い違っても検査しない |
| `U-LRG-018` | L9 の `v31_layers` を [L9] にする (凍結表は L8) | `lr.v31_mapping_mismatch:L9` を含む。L8 の `v31_layers` が [] でも finding にならない | 新設の L8 に旧層を対応させる / 凍結表と違う対応を許す |
| `U-LRG-019` | (a) `schema_version` を別の値にする。(b) `layers` を配列でなく文字列にする。(c) 層の行から `name` を除く | どれも `lr.schema_invalid` を含み、他の検査の finding は出ない。例外を投げない | 不正な入力で例外を投げる / schema の不正を他の finding に混ぜて原因を隠す |
| `U-LRG-020` | doctor check `layer-registry` を、(a) 正しい repo、(b) finding が出る registry、(c) registry の file が無い repo、(d) YAML として不正な registry で実行する | (a) `ok: true` で `layer-registry - ok:` の 1 行。(b) finding ごとに `layer-registry - violation:` で `ok: false`。(c)(d) `layer-registry - violation: registry could not be read` で `ok: false` | 読めないのに pass する (silent green) / 例外で doctor を落とす / check を登録しない (`check-definition-groups` の full group に `layer-registry` が無い) |
| `U-LRG-021` | `lrg-ok` と各 oracle の入力を、`layers` の key の順序を変えた入力でも実行し、実行の前後で入力を深く比べる | 出力は同一で、入力は不変。`findings` は辞書順 | 入力を書き換える (sort など) / key の順序で結果が変わる |
| `U-LRG-022` | (a) registry の層の行に `gate` と `required_artifacts`、`pair_layers` を足す。(b) `contract-compiler.ts` の `RIGHT_ARM_LAYERS` と `compileRightArmContract` の出力を、本機能の追加の前後で比べる | (a) `lr.schema_invalid` を含む (正本の複製を拒否する)。(b) `RIGHT_ARM_LAYERS` は v3.1 の番号 (L8〜L14) のまま、compile の出力は不変 | registry に gate・証跡を複製して第 2 の正本を作る / v3.1 の compiler の番号を v4 に書き換えて既存の gate を壊す |
| `U-LRG-023` | 実 repo の `dev/docs/process/vmodel-layer-registry.yaml` と `dev/docs/process/vmodel-contract.yaml` を loader で読み、`checkLayerRegistry` に渡す | `ok` は true。loader が読んだ file はこの 2 つだけ | 正本の file が無い・食い違う状態で CI を通す / loader が他の file (v3.1 の層表以外) を読む |
| `CANDIDATE-U-LRG-024` | 最終 schema v2: L12 に旧 G11 obligation 1 件と L12 exception 1 件を置き、discriminator を `[L12,L13]` とする | `ok: true`。split target は exception の `allowed_pair_layers` から得て、各 target gate は対応層の契約 `gate` と一致する | 最終 v2 が旧 G11 の split 集合を失う / L12 formal `pair_layers` を誤用する |
| `CANDIDATE-U-LRG-025` | (a) `lrg-ok` 簡略 fixture は `schema_version` を省略、(b) 明示 v1、(c) path-only schema v2: いずれも L11 `pair_layers: [L1,L3,L4,L5,L6,L7]` を使う | すべて `ok: true`。簡略 fixture のみ欠落 version を v1 相当として扱う。実契約 compiler は欠落 version を拒否する。v1 は exception 対象を検査せず、path-only v2 は L11 source semantics | fixture 互換性を壊す / 実契約で version 欠落を許す / path-only v2 に最終 topology を誤適用する |
| `CANDIDATE-U-LRG-026` | (a) 最終 schema v2 の L12 legacy obligation から `source_gate` または `source_layer` の片方を除く。(b) obligation 自体を除く | どちらも `ok: false`。malformed/欠落の v2 input は既存 `lr.schema_invalid` を含む | 片方の marker、または obligation 無しで最終 v2 exception を有効化する |
| `CANDIDATE-U-LRG-027` | (a) 最終 schema v2 obligation に `source_gate` / `source_layer` の誤値を入れる。(b) 契約 version を未知値または null にする。(c) v2 の discriminator を `[L11,L13]` / `[L12,L13]` 以外にする | すべて `lr.schema_invalid:<path>` を含む。未知 version と判別不能な v2 を L11 経路へ fall-through させない | 別 obligation を G11 と扱う / 未知 version を v1 として受け入れる |
| `CANDIDATE-U-LRG-028` | 最終 schema v2 で L12 exception 全体を除く、または `allowed_pair_layers` から split target 層を除く / 未知層を加える | 例外全体の欠落は `lr.schema_invalid:<path>`。allowed set から split target を除くと `lr.review_gate_unknown:<L>`、allowed set に余分な層を加えると `lr.review_gate_missing:<L>` | exception が無い状態を通す / split source との欠落・余分を見逃す |
| `CANDIDATE-U-LRG-029` | 最終 schema v2 で legacy obligation、L12 exception、`allowed_pair_layers`、または `split_into` target を重複させる | すべて `lr.schema_invalid:<path>` を含む | 重複した v2 source / split を黙って後勝ち・集合化する |
| `CANDIDATE-U-LRG-030` | v1、path-only v2、最終 v2 それぞれで split target の `review_gate` を対応契約層の `gate` と異なる値にする | `lr.review_gate_mismatch:<L>` を含む | split source を選ぶ分岐で gate 照合を省略する |

## 5. 範囲と実行

- U-LRG-001〜019、U-LRG-021、U-LRG-022 の (a)、CANDIDATE-U-LRG-024〜030 は純関数の fixture テストで、file も git もネットワークも使わない。U-LRG-020 は一時ディレクトリの repo と doctor の登録の単体確認、U-LRG-022 の (b) と U-LRG-023 は実 file を読む。
- 実行環境による分岐 (`skipIf` など、win32 を除く分岐) は置かない。
- 各 oracle の「反例」は、それを通せば誤実装を検出できる条件を示す。Red の段階で `it.fails` にしたとき、反例の実装が緑になってはならない。
- 層ごとの gate の中身 (証跡・approval) の検査は本書の範囲外で、既存の `vmodel-contract-compiler` のテストが持つ。

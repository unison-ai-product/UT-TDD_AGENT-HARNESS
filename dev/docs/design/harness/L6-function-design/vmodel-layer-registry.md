---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_vmodel_layer_registry
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-vmodel-layer-registry-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-07
issue: 2338
---

> **L6 contract marker**: `checkLayerRegistry(input) => LayerRegistryResult` (v4 の層の registry と契約を読み、L7〜L14 の並びと名称、左右の対、L11 総合レビューの各層 gate への分割を機械で検査する純関数。`src/vmodel-contract/application/layer-registry.ts` に置く) と、doctor check `layer-registry` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input.registry` と `input.contract` は YAML を parse した未検証の値で、入力を書き換えない。post: 違反は finding の配列で返し、例外を投げない。invariant: 検査は file を読まず、gate・証跡・pair_layers の正本を複製しない。oracle は `dev/docs/test-design/harness/L7-unit/L7-vmodel-layer-registry-test-design.md` の `U-LRG-001`〜`023` と `CANDIDATE-U-LRG-024`〜`030` が固定する。

# v4 の層の registry と対の検査 — 関数設計 (Issue #2338、親 #2196)

## 1. 目的と位置付け

UTV4-FR-066 / UTV4-AC-079 は、v4 の右腕を L7 単体テスト / L8 仕様書作成 (as-built) / L9 結合テスト / L10 システムテスト / L11 UX 検証 / L12 受入 (UAT を含む) / L13 デプロイ後検証 / L14 運用検証 の順に定め、対を L5 ↔ L9、L4 ↔ L10、L8 ↔ L4〜L6 とし、v3.1 の L11 総合レビューを各層の gate へ分けると言う。現状は FR の本文だけがあり、これを読む file も検査も無い。
本書は、registry の正本の置き場、schema、検査、finding、doctor での報告を定める。層番号と置き場は #1791 (PR #1691、#1795) の凍結表 (`ut-tdd-concept-v4-requirements.md` の「層番号の旧→新対応表」) を入力にし、本書は凍結を変えない。

## 2. 既存との関係 (正本を増やさない)

| 既存 | 本書との関係 |
| --- | --- |
| `dev/docs/process/vmodel-contract.yaml` (v3.1 の番号。`src/vmodel-contract/` が compile する) | **gate・証跡・approval・pair_layers の正本のまま**。本書は複製しない。v4 の物理的な切り替え (FR-069、工程 ④) までは番号が v3.1 のままで、本書の registry が v3.1 の層への対応 (`v31_layers`) を持つ橋になる。切り替えの後に registry が契約の層表を置き換える (本書の範囲外) |
| `RIGHT_ARM_LAYERS` / `VMODEL_LAYERS` (`contract-compiler.ts`) | v3.1 の番号のまま触れない。既存の `compileRightArmContract` の入出力と test は変えない |
| 凍結表 (#1791) | `v31_layers` の期待値と層名の出典。registry の値と食い違えば検査が落ちる |
| `pair-freeze` check (`vmodel/lint.ts`) | 文書の対 (L6 と L7 の文書) を見る。本書は層の対の宣言を見る別物で、重ならない |

## 3. registry の正本

置き場は `dev/docs/process/vmodel-layer-registry.yaml` の 1 file である (`vmodel-contract.yaml` と同じ `dev/docs/process/`)。schema (未知の key は `lr.schema_invalid`、これが正本の複製を防ぐ)。

```yaml
schema_version: ut-tdd.vmodel-layer-registry/v1
freeze_ref: "#1791"
layers:                      # L7〜L14 を FR-066 の順に並べる (右腕)
  - layer: L9
    name: 結合テスト
    v31_layers: [L8]         # 凍結表の旧番号。L8 (as-built) は新設で []
    pairs: [L5]              # FR-066 が明記した対だけ。他は []
  - ...
left_arm_pairs:              # 左腕側の宣言
  - layer: L4
    pairs: [L10, L8]
retired_layers:
  - v31_layer: L11
    name: 総合レビュー
    split_into:              # 各層の gate (契約 schema/version に応じた正本から導く)
      - { layer: L1, review_gate: G1 }
```

- 層名の期待値: L7 単体テスト、L8 仕様書作成 (as-built)、L9 結合テスト、L10 システムテスト、L11 UX 検証、L12 受入 (UAT を含む)、L13 デプロイ後検証、L14 運用検証。
- `v31_layers` の期待値 (凍結表): L7 → [L7]、L8 → []、L9 → [L8]、L10 → [L9]、L11 → [L10]、L12 → [L11, L12]、L13 → [L13]、L14 → [L14]。各要素は `vmodel-contract.yaml` の層に実在すること。
- 凍結する対は 3 つだけ: L5 ↔ L9、L4 ↔ L10、L8 ↔ {L4, L5, L6}。L6 ↔ L7 など FR-066 が明記しない対は宣言してはならない (凍結表の「今回は確定せず、工程 ⑥」)。
- 分割 source の版判定は次のとおり。簡略 fixture `lrg-ok` でだけ `schema_version` の欠落を v1 相当として扱い、既存 `U-LRG-001`〜`022` の判定を保つ。実契約では `schema_version` が必須であり、欠落は `compileRightArmContract` / `finalizeRegistry` が拒否する。明示的な v1 は契約 L11 の `pair_layers` を分割先集合に使い、pair-reciprocity exception 対象を検査しない。path-only schema v2 は L11 `pair_layers` を分割先集合に使い、exception 対象 `[L11,L13]` を識別する。最終 schema v2 は `legacy_obligations` 配列がちょうど 1 件で、その object が `source_gate: G11` と `source_layer: L11` を持ち、`forward_workflow.pair_reciprocity_exception_contracts` に L12 向け exception がちょうど 1 件あり、exception 対象が `[L12,L13]` の場合に限り、その exception の `allowed_pair_layers` を分割先集合に使う。旧 G11 由来の L12 集合は L1・L3・L4・L5・L6・L7 で、これは L12 formal `pair_layers: [L3]` と別である。未知または null の `schema_version`、または v2 と分かるが stage discriminator が `[L11,L13]` / `[L12,L13]` のどちらにも該当しない契約は、既存の `lr.schema_invalid` (path 付き) で拒否する。最終 v2 で source object / L12 exception の欠落・重複、source marker の欠落・不一致、`allowed_pair_layers` と `split_into` target の重複は同じ既存 code で拒否する。正確な exception 集合と discriminator の canonicality は `contract-compiler-v2.ts` が検査する。この registry checker は選択した契約 source に対する split の欠落 (`lr.review_gate_missing:<L>`) / 余分な層 (`lr.review_gate_unknown:<L>`) と、各 split target gate の契約 `gate` 不一致 (`lr.review_gate_mismatch:<L>`) を検査する。双方が同じ値へ改ざんされた場合に compiler の正本検査を複製しない。

## 4. 検査と finding

`checkLayerRegistry` は次の順に検査し、finding を全て集める (最初の 1 件で止めない)。schema が不正なら他の検査を飛ばし `lr.schema_invalid` だけを返す。

| finding | 条件 |
| --- | --- |
| `lr.schema_invalid:<path>` | 必須 key の欠落、型違い、未知の key、未知/null の `schema_version`、判別不能な v2 stage、malformed v2 obligation/exception shape、最終 v2 の重複 `split_into` target |
| `lr.layer_missing:<L>` / `lr.duplicate_layer:<L>` / `lr.unknown_layer:<L>` | 右腕の層が L7〜L14 の各 1 件でない |
| `lr.order_mismatch` | `layers` の並びが L7〜L14 の順でない |
| `lr.name_mismatch:<L>` | 層名が §3 の期待値と違う (v3.1 の「結合テスト = L8」などの旧い対応を含む) |
| `lr.v31_mapping_mismatch:<L>` | `v31_layers` が凍結表と違う |
| `lr.contract_drift:<L>` | `v31_layers` の層が `vmodel-contract.yaml` に無い |
| `lr.pair_missing:<A>-<B>` / `lr.pair_unexpected:<A>-<B>` | 凍結した 3 つの対の欠落、凍結外の対の宣言 |
| `lr.pair_not_reciprocal:<A>-<B>` | 片側だけが対を宣言している (右腕の `pairs` と `left_arm_pairs` の突き合わせ) |
| `lr.general_review_remains:<L>` | v4 の層に総合レビューの層・名称が残っている、または `retired_layers` に v3.1 の L11 の記載が無い |
| `lr.review_gate_missing:<L>` / `lr.review_gate_unknown:<L>` / `lr.review_gate_mismatch:<L>` | 分割先の層の欠落、選択した契約 source 集合に無い層、契約の gate と違う `review_gate` |

finding は `code:` の文字列で辞書順に返す。メッセージは「何が、どの値で、どの値を期待したか」を 1 行で書く (例 `lr.name_mismatch:L10 actual=総合テスト expected=システムテスト`)。

## 5. doctor での報告

- doctor check `layer-registry` を `src/doctor/check-definition-groups.ts` の full group の `pair-freeze` の隣に登録する (`src/doctor/process-quality.ts` に `checkLayerRegistryDoctor(repoRoot)` を置く)。profile は増やさない。
- 通れば `layer-registry - ok: L7-L14 order, 3 pairs, 6 review gates` を 1 行出す。finding があれば finding ごとに `layer-registry - violation: <finding>` を出し、`ok: false` (fail-close) とする。
- registry の file が読めない・YAML として不正なときは `layer-registry - violation: registry could not be read` で fail-close とし、silent に pass しない。
- loader (`src/vmodel-contract/adapters/layer-registry-loader.ts`) は `dev/docs/process/vmodel-layer-registry.yaml` と `dev/docs/process/vmodel-contract.yaml` だけを読む。

## 6. 範囲外

- v4 への物理的な切り替え (ディレクトリ名・表示名、FR-069)。L6 ↔ L7 など凍結外の対、L12 に入る「デプロイ」の置き場 (工程 ⑥ の未確定)。
- 層ごとの gate の中身 (証跡・approval の定義)。契約の側が持つ。

## 7. 関数契約 (DbC)

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `checkLayerRegistry` | `checkLayerRegistry(input: { registry: unknown, contract: unknown }) => LayerRegistryResult` | 2 つとも YAML の parse 結果 (未検証) | `{ ok: boolean, findings: string[] }`。`ok` は finding が 0 件のときだけ true。finding は §4 の閉じた一覧で辞書順 | 例外を投げず、入力を書き換えず、file を読まない。同じ入力は同じ出力 | U-LRG-001〜019、021、022、CANDIDATE-U-LRG-024〜030 |
| `loadLayerRegistryInputs` | `loadLayerRegistryInputs(repoRoot: string) => { registry: unknown, contract: unknown }` | `repoRoot` が repo のルート | §5 の 2 file を読んで parse した値を返す。読めなければ `LayerRegistryUnreadable` を投げる | この 2 file 以外を読まない | U-LRG-020、022、023 |
| `checkLayerRegistryDoctor` | `checkLayerRegistryDoctor(repoRoot: string) => { messages: string[], ok: boolean }` | なし | §5 の形式で報告する。loader の失敗は `ok: false` | pass を既定にしない (fail-close) | U-LRG-020 |

## 8. 不変条件

- registry は gate・証跡・pair_layers の正本を持たない (§3 の schema が未知 key を拒否する)。
- 凍結した 3 つの対以外を宣言できない。
- v4 の層に総合レビューは無く、各層の gate が契約の gate と同じ id を使う。

## 9. oracle

oracle は `dev/docs/test-design/harness/L7-unit/L7-vmodel-layer-registry-test-design.md` の `U-LRG-001`〜`023` と `CANDIDATE-U-LRG-024`〜`030` が正本である。

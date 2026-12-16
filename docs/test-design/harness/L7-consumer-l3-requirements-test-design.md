---
title: "L7 consumer L3 requirements and connections test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/consumer-l3-requirements.md
status: draft
owner: PM
updated: 2026-12-15
---

# consumer L3 要件と接続のテスト設計 (issue #2440)

## 1. 位置付け

対になる L6 契約は `docs/design/harness/L6-function-design/consumer-l3-requirements.md` である。
A6/A7 layout、A9/A10 型別定義と参照、A11 接続行、A19 G2 warning/hold projection の oracle を本書に置く。L1 selector と G1/G3 business profile は先行pair `consumer-l1-profile.md` と `consumer-trace-gates.md` が正本であり、本pairでは重複定義しない。

## 2. Fixtureルール

注入readerと固定した文書文字列で検証する。repository template の複製・変更、setupによるfixture生成、外部副作用は起こさない。別ファイル配置とbundled配置は同じ論理行を持ち、同じfindingを返す。既存CTRACE pairは従来の G1/G3 契約と T2/T4 を保持する。本書は #2440 で差し替える L1 profile 入力に対する T1 逆参照と、型付き L3/G2 接続境界を確認する。T2 の参照先 `R ∪ F` は従来どおりである。

## 3. 候補oracle表

| 候補 | 入力 | 期待 | 検出する誤実装 |
| --- | --- | --- | --- |
| `CANDIDATE-U-CTRACE-056` | L6 §1 A6/A7 配置: 3つの型別L3文書に分けた版と、3 sectionを持つ `DOC-L3-FUNCTIONAL` 1文書のbundled版を用意する。partial/mixed、section欠落、table重複、誤った `doc_type_id` の版も作り、G2 consumer analyzerへ渡す | 有効な2配置は同じ論理ID集合とfindingを返す。無効な各版はlayout/tableの欠落または曖昧さでfail-closeし、union/fallbackしない | partial bundle/mixed layout/曖昧なtableを受理する、旧pathへfallbackする、ID内容でlayoutを選ぶ |
| `CANDIDATE-U-CTRACE-057` | L6 §1 A8 reverse coverage and A9/A10 typed declaration rules: A8 L1 table with exactly six headers and no `展開先`; non-screen F/NFR/IF rows whose `トレース元` covers each BR; add one uncovered BR, invalid typed ID, duplicate declaration ID across definition sites, and a L2 screen ID with a non-`SC-` prefix. Negative selector case includes only the legacy `functional-requirements.md` path / old `展開先` schema and no A8 table | Valid fixture passes G1/G3; each BR is covered through L3 non-screen reverse refs; uncovered BR has `l3_descent_missing:DOC-L1-REQUIREMENTS:<BR>`, malformed ID has `invalid_id:<doc_type_id>:<ID-column>:<token>`, duplicate IDs emit `connection.duplicate_definition:<ID>`. Arbitrary table-derived L2 ID remains accepted. G3 T3 checks only non-screen `トレース元` tokens against the BR set. Legacy-only input fails closed and is not unioned or used as fallback | Require an A8 `展開先` column; drop reverse coverage or T3; apply a prefix regex to L2 IDs; silently ignore new typed declaration classes; accept legacy-only input |
| `CANDIDATE-U-CTRACE-058` | L6 §1 A10/A11 reference graph: SR `画面ID` to L2 S, CN `画面要件ID` to SR, CN `非画面要件ID` to F/NFR/IF. Include one missing target of each edge and one non-screen target absent from each family. Keep G3 T4's existing R/S/F target set | Existing graph edges pass. Missing SR screen target is exactly `dangling_reference:<doc_type_id>:<SR>:画面ID:<token>`, with `doc_type_id` equal to the SR definition document's actual type for separate-file or bundled layout; missing CN targets/label and empty return use `connection.dangling_ref:<CN>:<列>:<token>` (empty is `<empty>`). L12 T4 continues to resolve R/S/F only. CN never treats BR as a direct target | Drop an edge family, accept dangling IDs, make CN define requirement bodies, expand G3 T4 to NFR/IF/SR/CN |
| `CANDIDATE-U-CTRACE-059` | L6 §1 A19 and #2303: create isolated cases for unmapped operation label, dangling SR/non-screen/label ref, empty `返るもの`, repeated definition ID, and an extra connection column containing a prohibited definition body | Analyzer emits exact `connection.operation_unmapped:<SR>`, `connection.dangling_ref:<CN>:<列>:<token>`, and `connection.duplicate_definition:<ID>` warnings (warning severity); empty return label uses `connection.dangling_ref:<CN>:返るもの:<empty>`. Repeated definition IDs target the duplicated ID. A prohibited extra column emits only `unexpected_table_column:DOC-L3-CONNECTION:<column>` and fail-closes; it does not emit a duplicate-definition warning. G2 does not become exit-ready for an unresolved warning. The existing evidence path/shape needed to define any hold exception is unverified, so a positive hold oracle is explicitly deferred until source confirmation | Collapse warnings into generic failure, emit duplicate-definition for a non-duplicate, treat A12–A14 alone as hold proof, invent semantic matching for `返るもの`, or assume a new hold schema/path exists |

## 4. 範囲

本pairは設計文書のみを変更し、実装、template、document catalog、Pack登録、gate、CLI command、evidence schemaを追加しない。従来の `CANDIDATE-U-CTRACE-001〜055` と `U-CTRACE-042〜050` は既存 L1 旧schemaを対象とした regression oracle として保持し、このpairはそれらを退役させない。#2440 の新L1 profile下での T1 と L3/G2固有境界は本書056〜059が追加で固定する。T2 `R ∪ F` と T4 `R ∪ S ∪ F` は既存pairの契約とoracleを維持する。
既存L2 screen IDは表由来でprefixを制限しない。L1 selectorは `consumer-l1-profile.md` の責務で、旧L1 path/schemaのみをfallbackしない。
`返るもの` は空にしない。意味の解釈と担当する既存review欄は12/17凍結時点で未決のため、analyzerは対応関係を推測しない。
G2 hold evidenceの既存保存先/形状は未確認。CANDIDATE-059のhold-projection節は既存契約のsource確認まで未確定で、positive hold oracleを作らずpair freeze根拠にも使わない。

## 5. 必要な証拠

後続の実装PRでは候補ごとのfocused testを追加し、Red→Greenとanalyzerのread-onlyを確認する。pair freeze前に既存review欄とevidence保存先の未決を照合し、二重台帳を作らない。

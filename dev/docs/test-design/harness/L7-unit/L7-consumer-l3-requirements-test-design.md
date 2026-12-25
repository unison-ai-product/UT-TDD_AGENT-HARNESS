---
title: "L7 consumer L3 requirements and connections test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-l3-requirements.md
status: confirmed
owner: PM
updated: 2026-12-15
---

# consumer L3 要件と接続のテスト設計 (issue #2440)

## 1. 位置付け

対になる L6 契約は `dev/docs/design/harness/L6-function-design/consumer-l3-requirements.md` である。
A6/A7 layout、A9/A10 型別定義と参照、A11 接続行、A19 G2 warning/hold projection の oracle を本書に置く。L1 selector と G1/G3 business profile は先行pair `consumer-l1-profile.md` と `consumer-trace-gates.md` が正本であり、本pairでは重複定義しない。#2658 の consumer L1 契約は、本PRの L3/G2 契約とは別の責務として参照する。

## 2. Fixtureルール

注入readerと固定した文書文字列で検証する。repository template の複製・変更、setupによるfixture生成、外部副作用は起こさない。別ファイル配置とbundled配置は同じ論理行を持ち、同じfindingを返す。本pairは L3/G2 の契約だけを扱い、L1 selector・G1 T1・G3 T3 の変更を重複定義しない。T2/T4 と旧 consumer G1/G3 契約からの切替は §4.1 に定める。

## 3. 候補oracle表

| 候補 | 入力 | 期待 | 検出する誤実装 |
| --- | --- | --- | --- |
| `CANDIDATE-U-CTRACE-056` | L6 §1 A6/A7 配置: 3つの型別L3文書に分けた版と、3 sectionを持つ `DOC-L3-FUNCTIONAL` 1文書のbundled版を用意する。partial/mixed、section欠落、table重複、誤った `doc_type_id` の版も作り、G2 consumer analyzerへ渡す | 有効な2配置は同じ論理ID集合とfindingを返す。無効な各版はlayout/tableの欠落または曖昧さでfail-closeし、union/fallbackしない | partial bundle/mixed layout/曖昧なtableを受理する、layout間でunionする、ID内容でlayoutを選ぶ |
| `CANDIDATE-U-CTRACE-057` | L6 §1 A9/A10 typed declaration rules: L3 non-screen F/NFR/IF and SR definition rows; add one malformed typed ID and one duplicate declaration ID across definition sites. L1 selector、G1 T1 coverage、G3 T3 は本pairのfixture対象外とし、それぞれ #2658 の CL1 pair と既存 consumer trace-gates pair に委ねる | Valid L3 definitions pass typed-ID checks; malformed IDs emit `invalid_id:<doc_type_id>:<ID-column>:<token>`, duplicate IDs emit `connection.duplicate_definition:<ID>`. L2 screen IDs remain table-derived under existing consumer trace-gates contract | Silently ignore new typed declaration classes, allow malformed typed IDs or duplicate declarations, duplicate L1 selector/T1/T3 behavior already owned by the other pairs |
| `CANDIDATE-U-CTRACE-058` | L6 §1 A10/A11 reference graph: SR `画面ID` to L2 S, CN `画面要件ID` to SR, CN `非画面要件ID` to F/NFR/IF. Include one missing target of each edge and one non-screen target absent from each family. Keep G3 T4's existing R/S/F target set | Existing graph edges pass. Missing SR screen target is exactly `dangling_reference:<doc_type_id>:<SR>:画面ID:<token>`, with `doc_type_id` equal to the SR definition document's actual type for separate-file or bundled layout; missing CN targets/label and empty return use `connection.dangling_ref:<CN>:<列>:<token>` (empty is `<empty>`). L12 T4 continues to resolve R/S/F only. CN never treats BR as a direct target | Drop an edge family, accept dangling IDs, make CN define requirement bodies, expand G3 T4 to NFR/IF/SR/CN |
| `CANDIDATE-U-CTRACE-059` | L6 §1 A19 and #2303: create isolated cases for unmapped operation label, dangling SR/non-screen/label ref, empty `返るもの`, repeated definition ID, and an extra connection column containing a prohibited definition body. Run both separate-file and bundled layouts for column diagnostics. Analyzer receives no hold-evidence input because no such input is in the existing contract | Each valid A19 warning-only case returns `ok: true`, `violations: []`, and `warnings: [<exact warning>]`; empty return label uses `connection.dangling_ref:<CN>:返るもの:<empty>`. Repeated definition IDs target the duplicated ID. A prohibited extra column emits only `unexpected_table_column:<doc_type_id>:<column>`, where `<doc_type_id>` is the actual connection-document type in that layout (`DOC-L3-CONNECTION` separate, `DOC-L3-FUNCTIONAL` bundled); it does not emit a duplicate-definition warning. No hold or ready flag is emitted by the analyzer. G2 exit projection is owned by #2303 and is not asserted by this unit oracle | Collapse warnings into generic failure, emit duplicate-definition for a non-duplicate, treat A12–A14 alone as hold proof, invent semantic matching for `返るもの`, or assume a new hold schema/path exists |

## 4. 範囲

本pairは設計文書のみを変更し、実装、template、document catalog、Pack登録、gate、CLI command、evidence schemaを追加しない。consumer runtimeの切替点は、#2658 のL1契約と本pairのL3/G2契約を一体で消費する #2440 runtime implementationである。そこでは現行の単一consumer契約を新契約へ一度だけ切り替え、旧schemaと新schemaを並行profileとして提供しない。

切替時の既存oracleの扱いは次のとおり。旧契約のL1専用期待を新runtimeでも維持するとは解釈しない。L1 selector/BR coverageの後継は#2658 pairの記載を使い、L3/G2の後継は本pairの056〜059を使う。

| 旧oracle | 切替時の扱い | 後継・保持条件 |
|---|---|---|
| `CANDIDATE-U-CTRACE-006/008/012` (`展開先` のplaceholder、range、空値) | 列が新A8 schemaに存在しないため、これらの参照列-specific expectationsは退役 | 同じ列を要求しないことは#2658 `CANDIDATE-U-CL1-009` が検査。旧range/token semanticsの後継は置かない |
| `CANDIDATE-U-CTRACE-010/011` (`展開先` のdangling、L1から画面への参照) | 旧T1のforward-reference behaviorは退役 | 未宣言BRのG3 danglingは#2658 `CANDIDATE-U-CL1-006`、BR coverageは`CANDIDATE-U-CL1-005`だが、これらは旧S∪F forward-reference behaviorの代替ではない |
| `CANDIDATE-U-CTRACE-016/025` (旧L1表の空集合・template fixture) | L1部分を#2658のA8 fixtureへ移植し、既存の空集合/fail-close判定を保持 | `CANDIDATE-U-CTRACE-016` の空BR setは#2658 `CANDIDATE-U-CL1-009` が扱う。template parityは`CANDIDATE-U-CTRACE-023`として別途扱う。本pairのmalformed-table fixtureをlive template証拠とみなさない |
| `CANDIDATE-U-CTRACE-017` (L2空集合) と `CANDIDATE-U-CTRACE-013/014/015` (T2/T3/T4参照) | L1 fixture部分だけ新A8 fixtureへ更新し、既存trace gateの範囲で判定を保持 | T2は`R ∪ F`、T3/T4の対象集合は既存consumer trace-gates pairが所有。本pairで拡張しない |
| `参照: CANDIDATE-U-CTRACE-035` (consumer D1 / L1からL3への降下) | 旧 `REQ-*` / `展開先` 前提のconsumer期待を退役 | BR reverse coverageは#2658 `CANDIDATE-U-CL1-005` が後継。harness D1 oraclesは維持 |
| `U-CTRACE-042` (business-requirements.mdを読まない) | 読取0件期待を置換。consumer L1 canonical pathは#2658で読む | #2658 `CANDIDATE-U-CL1-004` がcanonical path read、`CL1-007` が旧path fail-close、`CL1-008` が新pathのdoc-type precedenceを固定 |
| `U-CTRACE-044` (L1 `展開先` の文字列正規化) | (a)〜(c) の旧L1 dangling期待を退役。(d)の任意prefix L2 ID期待を既存trace-gates pairで保持 | L1 selector契約は#2658 pair。L2 IDの表由来抽出は既存consumer trace-gates L6 §14 |
| `参照: CANDIDATE-U-CTRACE-023` (実templateの見出し/列 parity) | 未解決。#2658 CL1 malformed fixtureはlive template検証を代替しない | runtime/template follow-upで新A8/L3 templatesの実在parityを正負両方で固定するまで#2440 cutoverの完了証拠にしない |

既存consumer oracleのうちL1 schemaに依存しないfixtureは、L1入力だけ新A8 fixtureへ移植して意味を保持する。L1 selectorは `consumer-l1-profile.md` の責務であり、旧L1 path/schema fallbackの検証を本pairへ重複させない。
`返るもの` は空にしない。意味の解釈と担当する既存review欄は12/17凍結時点で未決のため、analyzerは対応関係を推測しない。
G2 hold evidenceの既存保存先/形状は未確認。CANDIDATE-059のhold-projection節は既存契約のsource確認まで未確定で、positive hold oracleを作らずpair freeze根拠にも使わない。

## 5. 必要な証拠

後続の実装PRでは候補ごとのfocused testを追加し、Red→Greenとanalyzerのread-onlyを確認する。pair freeze前に既存review欄とevidence保存先の未決を照合し、二重台帳を作らない。

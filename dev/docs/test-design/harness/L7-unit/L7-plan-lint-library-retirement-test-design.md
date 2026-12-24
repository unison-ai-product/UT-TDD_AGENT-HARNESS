---
title: "L7 PLAN lint ライブラリ退役 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/plan-lint-library-retirement.md
status: confirmed
issue: 2056
updated: 2026-11-30
---

# PLAN lint ライブラリ退役のテスト設計

[対になる L6](../../../design/harness/L6-function-design/plan-lint-library-retirement.md) の D5 を検証する。候補 oracle は後続の着手条件を示す。現行テストの合格や、まだ実装されていない検査を計測済みとして扱わない。

## 1. 既存49件の処置

行は調査基準 `60846a5b6f17feee0d761e5b0029abf3d37f313b` の `it` 宣言。表の「維持」は行が担う一般保証の意味であり、旧 PLAN fixture を現行の実証に転用しない。

| ファイルと処置 | 行 | テスト数 | 内容 |
| --- | --- | ---: | --- |
| `dev/tests/backfill-pairing.test.ts` の PLAN 固有テストの退役 | 33, 52, 66, 156, 289, 311, 321, 331, 342, 350 | 10 | PLAN frontmatter の解析、アーカイブ PLAN、日付と legacy debt の適用、旧結果と診断文 |
| 同ファイルの一般保証を維持 | 86, 100, 114, 142, 168, 192, 212, 234 | 8 | Add-feature と該当する Reverse の相互関係。片側参照、偽の根拠、無関係な組、免除すべきでない状態を拒む |
| 同ファイルの一般保証を維持 | 120, 261, 271 | 3 | 条件付きの Reverse または適用範囲が明示された理由。旧日付は退役 |
| 同ファイルの一般保証を維持 | 127 | 1 | 必要な用語が該当の用語集に実際に載ったこと |
| `dev/tests/forward-convergence.test.ts` の PLAN 固有テストの退役 | 37, 47, 72, 107, 148, 170, 192, 206, 212, 228, 272, 276, 281, 293 | 14 | PLAN span、requires、status と旧 debt 表の適用・解析・表示 |
| 同ファイルの一般保証を維持 | 42, 52, 57, 97, 118, 128, 158, 218 | 8 | 設計、Reverse、右腕の成果が該当先へ接合されること。接合がない作業は完了に数えない |
| 同ファイルの一般保証を維持 | 78, 138 | 2 | 局所完結には対象と実質のある理由が必要 |
| 同ファイルの一般保証を維持 | 243, 255, 266 | 3 | 将来版への移管と完了を区別し、終えた成果への後付け免除や空の対象を認めない |

`U-BACKFILL-001`〜`005` が正式な宣言であり、小文字の枝番を持つ `describe` も機械上は親 ID の引用になる。宣言と引用を数え合わせる。`006` は #1358 で退役済み。Forward 側に対応する正式 ID はなく、両ファイルの直接の trace baseline 記録はない。旧 PLAN intake の `IT-ROUTE-04` と widened は別の宣言であり、今回の49件に数えない。Add-feature の FR-L1-24 を PLAN 表現と一緒に失効させない。

## 2. 現行の正例と負例

- `drive-model-passage.test.ts` の U-DMP-002 は Forward 再入欄欠落を拒む。存在するが無関係な Forward 先と、個々の完了は扱わない。
- `vmodel-pair.test.ts` の双方向参照検査と G7 の静的検査は、設計・テスト設計などの対応と引用の欠落を検知する。元の駆動モデルと合流先の結合は別に確認する。
- `github-pr-trace.test.ts` は Issue 番号欠落と旧 PLAN フィールドを拒み、`review-merge-gate.test.ts` は HEAD 不一致を拒む。同じ HEAD の green CI や merge 記録があっても、合流先が間違う場合の包括的な検査にはならない。
- `plan-mechanism-retirement-acceptance.test.ts` の #1379 S7 は新規と旧版の移行を確認している。これを合流の一実例に参照する場合も、全 Retrofit や他 mode の判定に流用しない。

## 3. 退役を許せる境界の候補 oracle

| 候補 ID | 入力と操作 | 期待結果と拒否すべき変異 |
| --- | --- | --- |
| `CANDIDATE-U-D5-001` | A-143 の `drive-model-bookbinding` と validator の対象を隔離 fixture で評価する。現行の必須パスを一本だけ抜く場合と、後続契約で承認した現行の証拠一式で置き換える場合を分ける | 現行パスが欠けると失敗。付け替え後も必要な証拠一件の欠落を拒む。既存検査がパスの存在だけで個別合流まで成立させる変異を拒む |
| `CANDIDATE-U-D5-002` | 元の Issue・route・exact HEAD から合流対象の layer と義務を特定し、合流 PR の trace・承認 HEAD・base・main commit、当該 revision の L6/L7 と実行した assertion の名前または ID・run・job を照合する。負例では同じ元の対象に別作業の証拠、誤った合流先、必要な差分なし、違う revision の実行、または assertion の未実行を一つずつ入れる | 元作業と対象 layer の反映、双方向参照、該当 assertion の合格を確認した例だけを合流と数える。負例はすべて未接合を返し、不足と担当 Issue を記録する |
| `CANDIDATE-U-D5-003` | 同じ対象で、該当 Reverse の相互参照、局所補正の元 Issue・route・exact HEAD、変更範囲、影響しうる上位の箇所、Reverse が不要な具体的理由、base と審査対象の比較結果、正本用語集の定義、将来版の担当 Issue・送り先・残る義務を個別に照合する。負例には片方向・別対象の Reverse、空または一般論の理由、変更範囲の欠落、影響しうる上位箇所の欠落、base と審査対象の比較の欠落、元 Issue・route・exact HEAD の一項目だけが別対象の局所完結宣言、上位の意味・受入条件・外部契約・運用手順のいずれかが変わる比較を各々含める。変更範囲、上位箇所、比較、同一対象の負例では残りの根拠を正例と同じにする。さらに対象外の文書だけにある用語、別対象の後続 PR または未実行の assertion を含める | 該当 Reverse と正本用語集への反映を確認する。局所補正はすべての不変根拠を持つ場合に audit へ記録し、個別合流の件数には含めない。移管は残る義務の実行証跡が揃うまで未完了。根拠不足の例は未接合として不足と担当 Issue を記録する |
| `CANDIDATE-U-D5-004` | 49件を基準 revision から取得し、退役する宣言とテストの引用、維持対象の行き先と照合する | 24件は PLAN 固有、25件は一般保証の維持。どの行も一度だけ分類する。U-BACKFILL の親 ID だけ残る、枝番だけ残る、宣言だけ消える、または維持対象に行き先がない場合は失敗 |
| `CANDIDATE-U-D5-005` | 後続の削除 PR の main で L14 監査、oracle trace、lint-wiring、repository-read roster と設計とテスト設計に残る現在の参照を比較する | 有効な参照がすべて解決し、退役した実行入口や roster 行が残らない。既存の G9 ST-FUNC-01/01b は #1705 の未接合として扱い、履歴の path の存在だけで PASS に変えない |

初回の書面確認は、候補の入力と期待結果が L6 と対応するか、既存テストの path と predicate が一致するかを扱う。後続の L14 証跡の付け替えでは、同じ revision で正例と負例の実行記録を採る。その後に宣言・引用を先に退役し、別 PR のコード削除後にも main の回帰を確認する。

## 4. U-PLANLINT 旧 oracle ID の退役履歴

以下の4 IDは、旧 `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` に個別 oracle 行として宣言されていた。Issue #1379 / PR #1756 の commit `0e5170f79` が各行を削除した。PLAN-only design family の退役境界は Issue #2040 / PR #2703 に記録されている。ここで記録する ID は退役履歴であり、新しい oracle 宣言ではない。Issue #1379 の36 file 処分表・152 ID集合には含めない。

| Family | 退役した個別 ID |
| --- | --- |
| U-PLANLINT | `U-PLANLINT-001`, `U-PLANLINT-002`, `U-PLANLINT-003`, `U-PLANLINT-004` |

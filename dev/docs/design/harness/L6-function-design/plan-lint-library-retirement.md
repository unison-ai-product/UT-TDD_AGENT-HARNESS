---
title: "PLAN lint ライブラリの退役契約"
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_plan_lint_library_retirement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-plan-lint-library-retirement-test-design.md
issue: 2056
---

# PLAN lint ライブラリの退役契約

## 1. 対象

A4 D5 (#1168、#2040) は `src/lint/backfill-pairing.ts` と `src/lint/forward-convergence.ts` の PLAN 向けライブラリを退役させる。#1358 で doctor から配線と PLAN loader を取り除いた後も、合成テストと L14 の証跡がこの2本を参照している。現行の Forward 合流と Add-feature の義務を維持したうえで、旧 PLAN 表現だけを外す。[配線退役の記録](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/pull/1395)

対象とする既存テストは L7 の棚卸しに示す49件。ソース、テスト本体、稼働中の L14 監査は、この契約を確認できる状態で保持する。A6 の PLAN 処分資料、#1705 の G9 全体、一般の駆動モデル機構の再設計は各 Issue の範囲とする。[対になる L7](../../../test-design/harness/L7-unit/L7-plan-lint-library-retirement-test-design.md)

## 2. 保持する保証

- **Forward への合流。** 非 Forward の駆動モデルの成果は、その経路が指定する Forward の正本に反映し、必要な設計、実装、テスト設計、テスト実行を結び付けてから完了とする。mode 表に合流先の文言があるだけでは、個々の成果が反映されたとは判定できない。[L5 の完備性 invariant](../L5-detailed-design/internal-processing.md#appendix-c-駆動モデルルーター内部処理-plan-l5-10)
- **必要な Reverse と用語の反映。** Add-feature の実装と対応する Reverse の関係は相互に確認できること。無関係な Reverse、退役済みの参照、片方向だけの関係を充足と数えない。Reverse の要否が条件付きの変更は、対象に結び付く理由か実際の合流を求める。新しく必要になった用語は、対象の用語集に反映して初めて充足とする。[L1 FR-L1-24](../L1-requirements/functional-requirements.md)
- **未完了と完了。** 理由や対象を欠く局所完結は免除として扱わない。将来版へ送る場合は、移した先と残る義務が追跡できる状態を保ち、実際に合流した証拠が揃うまで完了と数えない。旧 PLAN の日付、status、span、allowlist はこれらを表す現行の入力から外す。

## 3. 現行の証跡と不足

| 現行証跡 | 確認できること | D5 の退役前に残る確認 |
| --- | --- | --- |
| `drive-model-passage`、`dev/tests/drive-model-passage.test.ts` の U-DMP-002 | mode の定義に Forward 再入と残件の欄があり、欠落を拒む | 指定された Issue、対象 layer、反映した変更の一致は検査していない |
| `vmodel-pair-freeze`、`dev/tests/vmodel-pair.test.ts` の `U-VPAIR-003`（逆参照欠落で `trace-orphan`）、`src/gate/static.ts` の `evaluateG7` | 設計とテスト設計の双方向参照、実装の証跡、oracle 引用と被覆に関する静的検査 | これらの成果が元の非 Forward 作業に属し、該当先へ反映されたことは検査していない |
| `pr-trace` v2、`review-merge-gate`、実 merge と exact HEAD の CI | PR、route、Issue 番号、HEAD、base、merge 検収の関係を記録する。HEAD 不一致を拒む | trace 自体は Issue の実在、Forward 合流先の revision、そこでの検証を結び付けていない |
| #1379 S7 と `dev/tests/plan-mechanism-retirement-acceptance.test.ts` | PLAN を除いた新規、v29、v30 の移行と保存済みデータの保全。L14 の `workflow-definition` を別の証跡に更新した実例 | S7 は個別の移行事例で、全 mode の合流を立証しない。`drive-model-bookbinding` は S7 の更新対象外 |
| `improvement-backlog`、version-up routing | backlog の入力欄と version-up の route 形式を検査する | Reverse 免除の理由、用語集への反映、将来版の履行と既済の区別を検査する assertion は未接合 |

A-143 を照合していた `l14-close-audit` は退役した (#3088)。`forward-convergence.ts` を保持する根拠に、この検査の要求は使わない。A-144-06 は mode の証明書の構造と個別成果の合流を区別している。上表の現行検査は合流証跡の一部として使い、未接合の義務は別の検証で満たす。[A-143](../../../../../.ut-tdd/audit/A-143-l14-close-system-foundation-audit.md) · [A-144-06](../../../../../.ut-tdd/audit/A-144-06-drive-models.md)

個々の合流を証明する場合は、元の Issue と mode、合流先の設計パスと revision、その箇所に対応する PR と main の commit、該当テストの assertion と実行結果を照合する。既存の Issue、PR trace、検収記録、CI を使用する。合流先が存在しない、別の Issue の成果を引用する、変更が必要な箇所に反映がない、または必要な assertion が実行されていない場合は個別合流の証拠を満たさない。Refactor などにより変更不要とされる箇所は、既存の規律に従って不変の証拠を確認する。

## 4. 退役の順序

1. この L6 と L7 を非著者レビューで照合する。PLAN 固有の表現を退役させる範囲と、反証可能な形で維持する義務を確定する。
2. 個別合流、条件付き Reverse、用語集、先送りの未接合部分について、該当する現行契約と assertion を確定する。証跡不足の項目は open の担当 Issue と不足条件を明記する。L14 の必須経路については、将来の合流先を単に登録した状態で完了に進めず、現行の正例と誤接続を拒む負例を同じ subject で確認する。
3. L14 の証跡を付け替える PR で、A-143 の行、validator の必須パス、対応する正例と負例を揃える。現行の mode 表、相互参照、静的 G7 と検収記録が証明する範囲は拡張解釈しない。実際の合流を立証できない間は旧パスを維持し、L14 の残る確認を明記する。
4. [既存の oracle 退役手順 §6.5](oracle-test-citation-trace.md#65-工程-2-pr) に従い、正式宣言とテストの ID 引用を先に同じ非実装 PR で外す。対応する意味の行き先と、どの PLAN assertion を退役させたかを記録する。
5. 先行変更の main CI が揃った後、承認済みのソースとテスト本体を後続 PR で取り除き、`DEFERRED_LINTS`、repository-read roster、参照する規範文書を同期する。旧監査記録は履歴として参照可能にする。削除後 main で L14 監査、参照解決、Windows と Linux の CI を確かめる。

### 4.1 手順2の照合条件

- **個別合流。** 元作業の Issue・route・exact HEAD と、合流先 layer・パス・義務を特定する。合流 PR には元作業から辿れる関係、承認された exact HEAD と base、main の取り込み commit を求める。対象 revision に必要な差分と設計・テスト設計の双方向参照があり、その義務を検証する assertion が同じ revision の実行記録で合格したとき、証拠が揃う。合流が別 PR の場合は元作業と合流 PR をそれぞれの revision に結び付ける。実行記録には検証名または oracle ID と run・job を残す。PR の green 表示だけでは assertion の実行を確認できない。
- **条件付き Reverse と局所完結。** Reverse が必要なら、対象の実装と対象層の Reverse に相互の参照を求める。局所補正は `local_impl_only` として、同じ Issue・route・exact HEAD に、変更範囲、影響しうる上位の箇所、Reverse が不要な具体的理由を紐付ける。base と審査対象の比較、および該当する差分やテストの証跡から、L1/L3/L4–L6 の意味、受入条件、外部契約、運用手順の不変を確認する。根拠を欠く場合は当該義務を未接合とする。条件を満たす局所完結は audit に記録する。[requirements v1.2 §6.8.8](../../../governance/ut-tdd-agent-harness-requirements_v1.2.md) · [Forward の discovery 手順](../../../process/forward/overview.md)
- **用語と先送り。** 追加が必要な用語は、対象の正本用語集のパスと revision で当該定義を確認する。先送りは対象の担当 Issue と送り先、残る義務を記録し、その義務を追跡中とする。後続作業は元の対象と残る義務を結び直し、個別合流と同じ証拠を揃えてから完了とする。
- **L14 へ渡す証拠。** 対象ごとに実在する合流正例と、同じ対象の証拠を一つずつ誤接続・欠落させた負例の実行結果を確認する。未接合の場合は担当 Issue と欠けている根拠を明記し、手順3の付け替え条件を満たすまで追跡する。

## 5. 検証契約

| 機能 | Signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| 退役まで残す Reverse の対応判定 | `analyzeBackfill(plans, glossaryText, auditedLegacyIds) => BackfillResult` | `plans` は `parsePlan` で読んだ合成 PLAN。`archived` は対象外 | Reverse の無い必須 kind、片方向の参照、判断の無い条件付き kind、用語集に無い用語、監査記録と allowlist の不一致を種類ごとに返し、1 件でもあれば `ok=false` | I/O を持たず、doctor へ再配線しない。判断待ちの条件付き kind (`conditionalPending`) は `ok` を落とさない | `CANDIDATE-U-D5-004` |
| 退役まで残す Forward 合流の分類 | `analyzeForwardConvergence(plans, roadmapSpanIds, reverseReferencedIds) => ForwardConvergenceResult` | `plans` は合成 PLAN。対象は `impl` と `verify` の kind | 対象の PLAN を 1 つの区分にだけ分類し、完了済みで合流も免除の理由も無い新規の PLAN があれば `ok=false` | I/O を持たず、doctor へ再配線しない。完了済みの PLAN は将来版の指定があっても将来送りと数えない | `CANDIDATE-U-D5-004` |
| 個別合流の証跡照合 | 既存の Issue、PR trace、CI と成果物の revision を照合 | 元の作業、合流先、該当変更と実行した検証が提示される | 自身に属する成果と検証が揃う場合に限り個別合流を記録 | 別 Issue、欠落、未実行、局所完結や先送りを完了へ昇格させない | `CANDIDATE-U-D5-002`、`CANDIDATE-U-D5-003` |
| 旧ライブラリの退役を確認 | L7 の棚卸し、trace 検査、Git の差分と CI を照合 | L14 の付け替えと対となる宣言・引用の退役が確定 | 退役対象だけを除去し、維持する保証に実行可能な証跡を残す | 歴史参照を runtime 配線や現在の実証へ戻さない | `CANDIDATE-U-D5-004`、`CANDIDATE-U-D5-005` |

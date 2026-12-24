---
title: "L7 review dispatch orphan check test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/review-dispatch-orphan-check.md
parent_doc: dev/docs/design/harness/L6-function-design/review-dispatch-orphan-check.md
status: confirmed
created: 2026-12-17
issue: 2472
---

# review 依頼と受領の対応欠落の doctor check テスト設計 (issue #2472、UTV4-AC-022 (e))

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/review-dispatch-orphan-check.md` である。本書は §3 判定、§4 重大度と出力、§5 doctor への登録を検証する oracle を、候補 ID `CANDIDATE-U-RVORPH-001`〜`006` として宣言する。実装 PR が同じ候補 ID を引用する test を入れた後、別の docs PR で正式 ID `U-RVORPH-*` に昇格する。

## 2. fixture の共通の約束

- 一時 dir に `.ut-tdd/review/requests/*.json` と `.ut-tdd/review/receipts/*.json` を書き、`checkReviewDispatchOrphans(dir, now)` を呼ぶ。`now` は `2026-12-17T12:00:00.000Z` で固定する。
- 依頼は PR #301、head は 40 桁の 16 進、`authorFamily = claude`、`memoryId = m1`、`reviewRevision = r1`。受領は `reviewerFamily = codex`、依頼と同じ identity。fixture ごとに 1 か所だけ変える。
- 1 行は mutation を 1 本だけ殺す。

## 3. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では出さない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-RVORPH-001` | 依頼が 1 件、受領が 0 件 | `ok = true`。`warn` 行に `受領の無い依頼 1 件` を含み、個別行に `PR #301` と `m1@r1#<head>` を含む | finding があるのに `ok = false` にしない。件数と識別を欠かさない |
| `CANDIDATE-U-RVORPH-002` | 依頼が 0 件、別 identity (`memoryId = m9`) の受領が 1 件 | `ok = true`。`warn` 行に `依頼に対応しない受領 1 件`、個別行に `orphan_receipt:unmatched_identity:m9@301@<head>@r1` を含む | 依頼の有無を見ずに受領を孤児にしない。診断の文字列を作り直さず `analyzeReviewDispatch` の `orphan_receipt:*` をそのまま出す |
| `CANDIDATE-U-RVORPH-003` | (i) 依頼 1 件と `acknowledged` の受領 1 件 (identity 一致、依頼以後)、(iv) 依頼 1 件と `in_review` の受領だけ、(v) 依頼 1 件と `verdict` (`PASS`) の受領だけ、(ii) 依頼 1 件と同 family (`claude`) の `acknowledged` だけ、(iii) 依頼 1 件と依頼より前の受領だけ | (i)(iv)(v) はそれぞれ `review-dispatch-orphan — OK` の 1 行だけで finding なし。(ii)(iii) は `受領の無い依頼 1 件` が出る | 受理されない受領 (同 family、依頼前) を受領とみなして消さない。対応する受領がある依頼に出さない。`acknowledged` 以外の種別 (`in_review` だけ、`verdict` だけ) の受領を持つ依頼を孤児にしない |
| `CANDIDATE-U-RVORPH-004` | (i) `.ut-tdd/review/` が無い、(ii) 依頼の JSON が壊れている (`{`)、(iii) 依頼の JSON が `null` (JSON としては正しい)、(iv) 受領の JSON が `null` | (i) `review-dispatch-orphan — OK`、`ok = true`。(ii)(iii)(iv) はそれぞれ例外を投げず `ok = true`、`入力を読めない` を含む 1 行 (OK 行を出さない) | 壊れた入力を「問題なし」にしない。読み込み時だけでなく判定 (`analyzeReviewDispatch`) 中の例外でも doctor を落とさない |
| `CANDIDATE-U-RVORPH-005` | 受領の無い依頼 12 件 (PR #301〜#312) と、孤児の受領 12 件 | 個別行は種別ごとに 10 件まで (PR 番号の昇順)、`ほか 2 件` の行が種別ごとに 1 行。入力ファイルの並びを逆にしても出力が完全に同じ。2 回呼んでも同じ | 全件を出して doctor 出力を埋めない。入力の順に依存しない |
| `CANDIDATE-U-RVORPH-006` | doctor の check registry (`buildFullDoctorCheckDefinitions`) と `FULL_DOCTOR_OUTPUT_IDS`、`DOCTOR_RUN_PROFILES` | `review-dispatch-orphan` が `full` profile の定義に 1 件だけあり、`FULL_DOCTOR_OUTPUT_IDS` に含まれる。`TOOLCHAIN_DOCTOR_OUTPUT_IDS` と `SOURCE_DOC_LANE_OUTPUT_IDS` には含まれない。定義の `run()` が fixture 上で `checkReviewDispatchOrphans` と同じ結果を返す | registry に無い check を出力 id だけに足さない。toolchain / doc-lane に混ぜない |

## 4. Red の判定の形

001〜005 は `checkReviewDispatchOrphans` の unit test (一時 dir)。実装前は import が解決せず fail する (Red)。006 は registry の unit test で、実装前は定義が無いため fail する。

## 5. 既存 oracle との関係

`U-RVDISP-*` (`L7-unit-test-design.md`) は変えない。`analyzeReviewDispatch` の検出規則は既存 oracle が固定しており、本書は呼び出しの adapter と登録だけを検証する。

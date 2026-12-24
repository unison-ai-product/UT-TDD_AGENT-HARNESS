---
title: "L7 review verdict contract test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/merge-gate-refactor-stage.md
created: 2026-12-10
issue: 2478
---

# reviewer 出力契約と verdict 抽出 テスト設計 (U-RVCON)

## 1. 位置付け

`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` の §1.16.2b3 にあった U-RVCON の全節を、同文書の行数上限 (doc-split baseline) を増やさないために本書へ移した。ID と oracle の意味は移動前から変えない。U-RVCON-020..025 (#2478 の型付き FINDING) は、未実装の oracle なので `CANDIDATE-` 接頭辞で宣言し、実装 PR の後続の docs PR で正規 ID へ昇格する。

## 2. U-RVCON (reviewer 出力契約と verdict 抽出)

> ペア = `src/feedback/review-verdict-contract.ts` と `src/cli/delegation.ts` の判断ゲート委譲。reviewer に同一の行頭出力契約を注入し、その出力だけを fail-close で抽出する。D1 の receipt analyzer へ不正な verdict を流さず、producer 不在の consumer-only 検査を防ぐ。

| ID | 対象 | Oracle |
|---|---|---|
| U-RVCON-001 | `extractVerdict` | 行頭 `VERDICT: PASS` 1件を空 findings として採用する |
| U-RVCON-002 | `extractVerdict` | `PASS-WEAK` を値のハイフンを保持して採用する |
| U-RVCON-003 | `extractVerdict` | インデント・箇条書き・引用内の verdict を候補にせず、行頭の実判定だけを採用する |
| U-RVCON-004 | `extractVerdict` | 行頭候補なしを `verdict_absent` で fail-close する |
| U-RVCON-005 | `extractVerdict` | 不一致の行頭候補を `verdict_ambiguous` で fail-close する |
| U-RVCON-006 | `extractVerdict` | 同値の行頭候補再掲を冪等に受理する |
| U-RVCON-007 | `extractVerdict` | 未知 verdict を `verdict_unknown` で fail-close する |
| U-RVCON-008 | `extractVerdict` | FLAG 後の行頭 `FINDING[correctness]:` を順序を保って全件抽出し、blocking finding とする |
| U-RVCON-009 | `extractVerdict` | finding 無し FLAG を `flag_without_findings` で fail-close する |
| U-RVCON-010 | `extractVerdict` | 空白だけの finding を数えず `flag_without_findings` にする |
| U-RVCON-011 | `extractVerdict` | 最後の行頭 verdict より前の finding を抽出範囲外として無視する |
| U-RVCON-012 | `extractVerdict` | PASS/PASS-WEAK 上の `FINDING[correctness]:` を `findings_on_pass` で fail-close する (従来どおり) |
| U-RVCON-013 | `extractVerdict` | finding 本文の前後空白を trim する |
| U-RVCON-014 | `extractVerdict` + `analyzeReviewDispatch` | 抽出した FLAG は merge_ready を阻止し、PASS は merge_ready になる |
| U-RVCON-015 | `REVIEW_OUTPUT_CONTRACT` + `reviewOutputContractExample` + `extractVerdict` | contract の sentinel 内にある模範 FLAG 出力そのものを取り出して parser が受理し、producer/consumer の乖離を防ぐ。模範の `VERDICT:` を壊す mutation も検出する |
| U-RVCON-016 | CLI delegation | review_lane を持つ role にだけ `REVIEW_OUTPUT_CONTRACT` を task stdin へ注入する |
| U-RVCON-017 | `extractVerdict` | 契約が prompt echo されたログでも実判定 `PASS` を採用する (echo された模範 verdict を候補にしないので `verdict_ambiguous` にならない) |
| U-RVCON-018 | `extractVerdict` | 契約 echo 下の `FLAG` は模範 finding を拾わず、実 finding だけを返す |
| U-RVCON-019 | `REVIEW_OUTPUT_CONTRACT` / `reviewOutputContractExample` | 契約本文は行頭 `VERDICT:` / `FINDING:` を含まない (echo 汚染を作らない) が、dedent 後の模範は parser が受理する (round-trip 維持) |
| CANDIDATE-U-RVCON-020 | `extractVerdict` | `FINDING[preference]:` を受理し、blocking finding に数えない。FLAG 上でも `blockingFindings` へ入れない |
| CANDIDATE-U-RVCON-021 | `extractVerdict` | preference finding だけを付けた PASS / PASS-WEAK を受理し、`blockingFindings` は空になる (従来は `findings_on_pass`) |
| CANDIDATE-U-RVCON-022 | `extractVerdict` | 型の無い `FINDING:` は、止める側の `FINDING[correctness]:` として読む (#3088 A21)。FLAG では blocking finding に数え、PASS / PASS-WEAK では `findings_on_pass` で fail-close する。未知の型 (`FINDING[foo]:`) と空の型 (`FINDING[]:`) は `finding_type_invalid` で fail-close する。本文が空白だけの行は U-RVCON-025 のとおり扱う |
| CANDIDATE-U-RVCON-023 | `extractVerdict` | preference finding だけの FLAG は blocking が 0 件なので `flag_without_findings` で fail-close する |
| CANDIDATE-U-RVCON-024 | `REVIEW_OUTPUT_CONTRACT` | 契約本文が `FINDING[correctness]:` / `FINDING[preference]:` の別を reviewer に指示し、型の無い `FINDING:` を指示しない。模範出力は型付きで parser が受理する (producer と consumer の乖離を防ぐ) |
| CANDIDATE-U-RVCON-025 | `extractVerdict` | 空本文でも型の無い `FINDING:` と未知型の `FINDING[foo]:` を `finding_type_invalid` で fail-close する (空本文を理由に型検査を素通りさせない) |

> 移行 (U-RVCON-020..025、#2478): 型の検査は verdict file の取り込み時 (`extractVerdict`) だけで行う。取り込み済みの receipt は `blockingFindings` を文字列配列で保持し、再パースしないので、型の無い `FINDING:` を含む過去の verdict から作った receipt はそのまま有効である。receipt には blocking (correctness) の finding だけを残し、preference は verdict file (digest 保全) にだけ残る。

---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_merge_receipt_admission
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-merge-receipt-admission-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_l6_function_spec: dev/docs/design/harness/L6-function-design/function-spec.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2473
owner: PM
---

# merge receipt の admitter と自己 admission の印 - 機能設計 (Issue #2473)

`runPrMerge` (`src/feedback/run-pr-merge.ts`) が merge 結果 receipt に admitter と自己 admission の印を記録する規則を定める。実装は PR #2488、試験 oracle は `dev/docs/test-design/harness/L7-unit/L7-merge-receipt-admission-test-design.md` (`CANDIDATE-U-RVMG-ADM-001`〜`006`) が固定する。

> **L6 contract marker**: `deriveAdmissionMark(identity) => AdmissionMark`、`runPrMerge(input) => PrMergeResult` は unit-test 粒度の contract である。oracle は L7 の `CANDIDATE-U-RVMG-ADM-001`〜`006` が固定する。

## §0 範囲

- 対象: merge 結果 receipt (`receiptKind: "merge_result"`) の `admitter` / `selfAdmission` 欄、および admission の取得と判定。
- 範囲外: evidence tier (`cross_agent` / `intra_runtime_subagent` / `human`) の記録 (AC-067 (b))。tier の規則は `merge-receipt-evidence-tier.md` が定める。本書の印の規則は変えない。
- 範囲外: CI 状態、review verdict、baseline 競合 (それぞれ `merge-gate-check-run-selection.md`、`merge-gate-consumer.md`、`merge-gate-refactor-stage.md` が正本)。

## §1 入出力

- 入力: `ports.readAdmission(pr) => AdmissionIdentity`。`AdmissionIdentity = { author: string | null, admitter: string | null }`。gh port (`createGhPrMergePorts`) は `readGhAdmission` で実装する。
- 出力: `AdmissionMark = { admitter: string | null, selfAdmission: boolean | "unknown" }`。`makeResult` が merge 結果 receipt の `admitter` / `selfAdmission` へ写す。
- 呼び出し位置: `runPrMerge` で baseline 競合の確認の後、intent receipt の書き込みの前。

## §2 取得規則

- author: `gh pr view <pr> --json author` の `author.login`。取得・解析に失敗したら `null`。
- admitter: `gh api user --jq .login` の出力。失敗したら `null`。
- 2 つは独立に取得し、片方の失敗がもう片方を消すことはない。
- 取得の失敗 (author または admitter が `null`)、`readAdmission` が例外を投げる場合、`readAdmission` が無い port の場合は、いずれも identity を確認できない状態として §4 で扱う。

## §3 印の導出

- `deriveAdmissionMark(identity)`: author または admitter が `null` なら `selfAdmission: "unknown"`。両方あるなら、大文字小文字を無視して一致したとき `true`、それ以外は `false`。
- 1 人運用 (全 lane が同じ GitHub アカウント) では両者が一致するため `true` が記録される。

## §4 identity を確認できないとき

GitHub App や Actions の token では `gh api user` が使えず、admitter を取れない。このときは merge を止めず、receipt に `selfAdmission: "unknown"` を残す (#3088 A19)。author と admitter を確認できる環境では、印は同じ identity から導くので、自己 admission が印なしで残ることは無い (UTV4-AC-066 (e))。

## §6 evidence

- merge 結果 receipt: `admitter`、`selfAdmission` (`true` / `false` / `"unknown"`)。admission を渡さない deny (判定、baseline の deny を含む) の receipt は `admitter: null`、`selfAdmission: "unknown"` を記録する。identity を確認できない merge の receipt も `selfAdmission: "unknown"` である。
- intent receipt (`merge_intent`) には admitter を記録しない。
- 試験: `dev/tests/review-merge-gate-admission.test.ts` (oracle は L7 の `CANDIDATE-U-RVMG-ADM-001`〜`006`)。

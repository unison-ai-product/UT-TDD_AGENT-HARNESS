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

`runPrMerge` (`src/feedback/run-pr-merge.ts`) が merge 結果 receipt に admitter と自己 admission の印を記録する規則と、author = admitter のとき印を必須にする規則を定める。実装は PR #2488、試験 oracle は `dev/docs/test-design/harness/L7-unit/L7-merge-receipt-admission-test-design.md` (`CANDIDATE-U-RVMG-ADM-001`〜`006`) が固定する。

> **L6 contract marker**: `deriveAdmissionMark(identity) => AdmissionMark`、`checkSelfAdmissionMark(identity, mark) => string | null`、`runPrMerge(input) => PrMergeResult` は unit-test 粒度の contract である。oracle は L7 の `CANDIDATE-U-RVMG-ADM-001`〜`006` が固定する。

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
- 取得の失敗 (author または admitter が `null`)、`readAdmission` が例外を投げる場合、`readAdmission` が無い port の場合は、いずれも identity を確認できない状態として §4 の deny 規則で扱う。merge は続行しない (fail-closed)。

## §3 印の導出

- `deriveAdmissionMark(identity)`: author または admitter が `null` なら `selfAdmission: "unknown"` (merge 経路では §4 で先に deny されるため、この値が merge 成功の receipt に残ることは無い)。両方あるなら、大文字小文字を無視して一致したとき `true`、それ以外は `false`。
- 1 人運用 (全 lane が同じ GitHub アカウント) では両者が一致するため `true` が記録される。

## §4 deny 規則

- `checkSelfAdmissionMark(identity, mark)`: author または admitter が `null` (identity を確認できない) なら `admission_identity_unresolved` を返して deny する。両方あるとき、大文字小文字を無視して一致し、かつ `mark.selfAdmission !== true` のとき `self_admission_mark_missing` を返して deny する。それ以外は `null` (通過)。
- `runPrMerge` は取得失敗・例外・port 欠落のいずれでも `admission_identity_unresolved` で deny する。
- `runPrMerge` は印を同じ identity から導出して渡すため、本番経路でこの deny が起きるのは印の導出が変わった場合だけである。規則自体は独立した guard として試験する (U-RVMG-ADM-004 は関数を直接呼ぶ)。
- deny されたとき intent receipt は書かれず、merge も行わない。

## §5 失敗時の振る舞い

- identity (author / admitter) を確認できないとき、merge の前に `admission_identity_unresolved` で deny する (fail-closed)。取得失敗 (`null`)、`readAdmission` の例外、`readAdmission` を持たない port のどれでも同じである。
- 根拠は上位 AC (`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-066 (e)) である。AC は 1 人運用の self-admission を印なしで記録することを deny とし、取得成功という条件を置いていない。author を確認できなければ自己 admission か判別できず、必須の印 (`selfAdmission: true`) を残せないので、通過させない。
- 一人運用でも、author と admitter の両方を取得できれば一致して印 `true` が付き、merge は成功する (U-RVMG-ADM-001)。取得できないときの回復は再試行であり、印なしの通過ではない。
- deny の理由 (`gh_fetch_failed` 等) と identity の取得失敗は同じ deny 経路で、receipt の `selfAdmission` は `"unknown"` になる。

## §6 evidence

- merge 結果 receipt: `admitter`、`selfAdmission` (`true` / `false` / `"unknown"`)。admission を渡さない deny (判定、baseline、自己 admission の deny を含む) の receipt は `admitter: null`、`selfAdmission: "unknown"` を記録する。identity を確認できない deny も同じである。merge 成功の receipt の `selfAdmission` は `true` / `false` のどちらかで、`"unknown"` にならない。
- intent receipt (`merge_intent`) には admitter を記録しない。
- 試験: `dev/tests/review-merge-gate-admission.test.ts` (oracle は L7 の `CANDIDATE-U-RVMG-ADM-001`〜`006`)。

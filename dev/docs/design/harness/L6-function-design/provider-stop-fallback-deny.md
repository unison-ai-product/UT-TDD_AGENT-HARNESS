---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_provider_stop_fallback_deny
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-provider-stop-fallback-deny-test-design.md
related_l0: dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md
created: 2026-12-18
issue: 902
---

# 利用上限で止まったときの代替の審査 - 機能設計 (Issue #902、#3088 A08)

## 1. 目的

別 family の審査を必須にするのは、両方の family が動く環境だけである。片方の family が利用上限で止まったとき、または片方の provider しか無い導入先では、同じ family の別 process による審査 (`intra_runtime_subagent`) を代替として受け付ける。運用規則は `dev/docs/governance/operating-rules-claude.md` §唯一の回避条件 にある。

代替には理由の記録が要る。理由が無い格下げは拒否する (UTV4-AC-034 (b))。理由は自己申告で、真偽を機械では確かめない。

## 2. 審査の依頼と merge

- `ut-tdd claude|codex --role <審査の role> --review-...` は、`--review-fallback-reason <text>` に「どの model が、いつ、どの上限で止まったか」を受け取り、依頼の `fallbackReason` に残す。著者と審査者の family が同じときだけ使う。
- 検出した mode が `claude-only` / `codex-only` なら、CLI が `runtime mode <mode>` を理由として残す。
- `fallbackReason` は依頼の digest に含めない。別 family の審査が利用上限で失敗した依頼を、同じ依頼のまま代替に切り替えられる。
- `isAcceptedReviewer` (`src/feedback/review-identity.ts`) が、family が違うか理由があるかを判定する。受理、attempt、receipt、merge gate はこの 1 つを使う。
- 代替の審査者は著者と同じ provider なので、memory namespace の比較はしない。FLAG の効力、model の下限、exact head の照合は別 family の審査と同じである。
- merge の receipt には `evidenceTier: intra_runtime_subagent` が残る。

受け付けないもの:

- 理由の無い同じ family の審査 (`same_family_reviewer_denied` / `same_family_reviewer`)。
- `ut-tdd review submit` (GUI の session) による同じ family の審査。著者の session と区別できないため。
- 上位の統制 (policy guard) の対象になる PR。代替の審査は `independent: false` として渡す。

## 3. 判断ゲート

`ut-tdd gate <id> --mode claude-only|codex-only` は、検出した mode が `hybrid` のとき `--fallback-reason <text>` が無ければ `provider_stop_record_missing` で拒否する。理由があれば単一 runtime の規則 (合格した checklist) で判定し、理由を `messages` と gate run evidence に残す。

次の入力では、この検査をしない。

- 検出した mode が `hybrid` 以外。
- 宣言した mode が `hybrid` または `standalone`。
- 判断ゲートでない gate。
- `--mode` の指定が無い呼び出し。

## 4. 単体契約

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `evaluateGateReview` | `evaluateGateReview(input: GateReviewInput) => GateReviewResult` | CLI は `--mode` 指定時だけ `detectedMode` を渡す。 | hybrid 検出下の単一 runtime 宣言は、`fallbackReason` が無ければ `deny_reason: "provider_stop_record_missing"`、あれば checklist の判定に従う。 | 理由の無い格下げを pass させない。 | `CANDIDATE-U-PSFD-001`; `CANDIDATE-U-PSFD-002`; `CANDIDATE-U-PSFD-004` |
| `reviewerAdmissionDenial` | `reviewerAdmissionDenial(input) => string \| undefined` | なし。 | 著者と同じ family は、`fallbackReason` が無ければ `same_family_reviewer_denied`。 | model の下限は理由があっても検査する。 | `CANDIDATE-U-PSFD-003` |

審査から merge までの oracle は `dev/docs/test-design/harness/L7-unit/L7-review-verdict-rejection-recovery-test-design.md` の `CANDIDATE-U-RVREJ-026`〜`028` に置く。

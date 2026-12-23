---
layer: L6
artifact_type: design_doc
sub_doc: function-spec
artifact_role: topic_ac012_refactor_candidate_decisions
status: confirmed
owner: PM
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-ac012-refactor-candidate-decisions-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1128
---

# AC-012 リファクタ候補判断 receipt — 関数設計

## 1. 契約

本書は既存の確定済み L6 `function-spec.md` に追加する AC-012 の草案である。L5 / L7 の pair が draft の間は現行 contract を置き換えず、以下は提案する関数境界と振る舞いである。

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `loadRefactorCandidateDecisionReceipts` | `loadRefactorCandidateDecisionReceipts(repoRoot) => { decisions_by_key, findings }` | tracked receipt tree を読める。 | receipt path/schema/digest/candidate identity/supersede graph を検証し、候補ごとの唯一の current decision または findings を返す。 | 同一内容の重複は idempotent。曖昧な leaf を時刻や列挙順で選ばない。 | `CANDIDATE-U-REFACTOR-DECISION-001..003` |
| `recordRefactorCandidateDecision` | `recordRefactorCandidateDecision(repoRoot, { candidate_key, kind, subject, state, decided_at, linked_plan_id?, supersedes[] }) => DecisionReceipt` | candidate が detector output または既存 decision receipt で解決する。accepted / implemented は `linked_plan_id` を持つ。 | exact receipt field set を `canonicalJson` 規則で digest 化し、`<candidate-key-suffix>/<digest-hex>.json` に新 receipt を追加する。 | 既存 receipt を更新・削除しない。同期された最新 leaf set 以外を supersede する要求は拒否する。DB row に直接書かない。 | `CANDIDATE-U-REFACTOR-DECISION-001`, `003`, `006` |
| `projectRefactorCandidateSignals` | `projectRefactorCandidateSignals(repoRoot, db, deps) => void` | detector output と検証済み `loadRefactorCandidateDecisionReceipts` 結果がある。DB row は decision source ではない。 | detector observation と receipt decision の union を `refactor_candidates` に投影する。decision 無しは `open`、receipt state はそのまま使う。検出されない決定済候補も terminal row として残す。 | Conflict は DB clear/write より前に fail-close し、prior projection の全 row を保全する。`quality_signals.status=warn` と feedback 発火は `state=open` かつ high-confidence 上位候補に限定する。 | `CANDIDATE-U-REFACTOR-DECISION-002`, `004` |
| `validateRefactorCandidateDecisionMigration` | `validateRefactorCandidateDecisionMigration(legacyRows, receipts) => ContractResult-like` | 既存 decided rows と tracked receipts を読み取り可能。 | 非 `open` legacy row の全件について candidate identity / state / linked plan / `decided_at` と digest の両方向一致を検証する。 | 欠落・重複・conflict では fail-close し既存 row を保全する。成功の証跡より前に既存 table row を消さない。 | `CANDIDATE-U-REFACTOR-DECISION-005` |

処理は、receipt tree 読み取り、exact schema/path/digest/identity 検証、supersede graph reduction、競合拒否、projection transaction の順とする。Receipt load / validate が失敗した場合、projection の clear / write を開始しない。

## 2. Oracle の接続と既存記述の提案更新

候補 oracle `CANDIDATE-U-REFACTOR-DECISION-001..005` は L7 topic design に宣言する。既存 `U-REFACTOR-LIFE-003` と `U-REFACTOR-ROUTE-002` が参照する判断関数は、この pair の確認後に `decideRefactorCandidate` から `recordRefactorCandidateDecision` へ更新する提案である。

基準 commit `7206d0d455cd3e0d51fb9646343c6ba2d803baec` の source search `rg -n "review_evidence_registry" src --glob '*.ts'` では schema / index / rebuild exemption のみが見つかった。実行時 writer / projector は未確認で、test `dev/tests/guardrail-invariant-advisory.test.ts:98-106` は synthetic row fixture である。したがって本草案は `review_evidence_registry` の現行動作を断定せず、退役判断を L5 data disposition に委ねる。

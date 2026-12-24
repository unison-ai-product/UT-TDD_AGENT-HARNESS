---
title: "L7 AC-012 リファクタ候補判断 receipt 単体テスト設計"
layer: L6
executed_at_layer: L7
artifact_type: test_design
artifact_role: topic_ac012_refactor_candidate_decisions
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/ac012-refactor-candidate-decisions.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_l6_function_spec: dev/docs/design/harness/L6-function-design/ac012-refactor-candidate-decisions.md
next_pair_freeze: L6
updated: 2026-12-14
issue: 1128
---

# AC-012 リファクタ候補判断 receipt — 単体テスト設計

対応する L6 関数設計は [AC-012 tracked refactor candidate decisions](../../../design/harness/L6-function-design/ac012-refactor-candidate-decisions.md) である。既存の確定済み L7 aggregate の改訂案であり、本 pair の freeze 前に formal oracle として扱わない。

| 候補 ID | subject | oracle |
|---|---|---|
| `CANDIDATE-U-REFACTOR-DECISION-001` | canonical receipt parser/reducer | Valid tracked receipt exact keys/path, canonical UTF-8 JSON digest (object keys UTF-8 bytewise sorted; digest field excluded), candidate key, kind/subject identity, required linked plan, and UTC time produce one current decision. Same digest/content duplicates are idempotent. Each invalid fixture (digest mismatch, path suffix mismatch, missing/extra key, derived candidate-key mismatch, accepted/implemented without `linked_plan_id`, rejected with non-null `linked_plan_id`, or non-UTC `decided_at`) returns a typed finding and does not project a decision. |
| `CANDIDATE-U-REFACTOR-DECISION-002` | competing receipt branches | Two distinct current decisions for one candidate without a receipt that supersedes every current leaf produce `candidate-decision-conflict`; rebuild fails before clearing and the entire prior DB projection is unchanged. This is a negative case: neither timestamp order nor selecting only one leaf may proceed. |
| `CANDIDATE-U-REFACTOR-DECISION-003` | explicit supersede | A new receipt that names every current leaf digest yields one current decision; every prior receipt remains unchanged and deterministic rebuild projects the new state. Missing, cross-candidate, duplicate, or cyclic supersede references are explicit negative fixtures: each returns a typed finding and preserves the prior current decision/projection. |
| `CANDIDATE-U-REFACTOR-DECISION-004` | detector/decision union | Detector fields and `reason` are regenerated from source. Decision receipts remain projected for candidates absent from the current detector set; they do not become `open` on later re-detection. Receipt records state/link/time only and does not claim a separate decision rationale. |
| `CANDIDATE-U-REFACTOR-DECISION-005` | legacy row migration validation | A synthetic legacy DB with each decided state and matching receipts passes exact two-way candidate-key/identity/state/linked-plan/decision-time comparison. Negative fixtures with a missing, duplicate, conflicting, or identity/state/plan/time/digest-altered receipt fail validation before row removal and leave every pre-migration row unchanged. No live harness DB is an oracle. |
| `CANDIDATE-U-REFACTOR-DECISION-006` | receipt writer | `recordRefactorCandidateDecision` emits the exact canonical JSON digest and `<candidate-key-suffix>/<digest-hex>.json` path, appends a new receipt while byte-preserving all existing receipt files, and never writes DB rows directly. Negative fixtures requesting supersede of a stale, partial, or extra leaf set are rejected without changing prior receipt bytes or projection. |

L5 data boundary: `dev/docs/design/harness/L5-detailed-design/ac012-refactor-candidate-decisions.md`. `CANDIDATE-U-REFACTOR-DECISION-006` covers writer byte-preservation, append-only behavior, latest-leaf binding, canonical digest/path, and the prohibition on direct DB writes. 既存 aggregate にある `U-REFACTOR-LIFE-003` / `U-REFACTOR-ROUTE-002` の関数名更新は本 draft の formal coverage ではなく、pair review 後に同期する。

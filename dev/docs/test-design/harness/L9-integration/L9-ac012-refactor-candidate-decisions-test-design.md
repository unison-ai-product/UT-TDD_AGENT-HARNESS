---
title: "L8 AC-012 リファクタ候補判断 receipt 結合テスト設計"
layer: L5
executed_at_layer: L9
artifact_type: test_design
artifact_role: topic_ac012_refactor_candidate_decisions
status: confirmed
owner: PM
pair_artifact: dev/docs/design/harness/L5-detailed-design/ac012-refactor-candidate-decisions.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_l5_physical_data: dev/docs/design/harness/L5-detailed-design/ac012-refactor-candidate-decisions.md
next_pair_freeze: L5
updated: 2026-12-14
issue: 1128
---

# AC-012 リファクタ候補判断 receipt — 結合テスト設計

対応する L5 物理設計は [AC-012 refactor candidate decisions](../../../design/harness/L5-detailed-design/ac012-refactor-candidate-decisions.md) である。本書は既存 L8 aggregate の改訂案で、fixture 設計であり live harness DB の操作・計測ではない。

| Candidate IT-ID | Given | When | Then | Boundary / evidence |
|---|---|---|---|---|
| `CANDIDATE-IT-AC012-REFDEC-01` | A valid tracked receipt fixture and paired malformed fixtures for invalid digest, path suffix mismatch, missing/extra exact key, derived candidate-key mismatch, missing accepted/implemented `linked_plan_id`, non-null rejected `linked_plan_id`, and non-UTC `decided_at`; detector inputs, fixed clock, and two in-memory or temporary databases. | Build projection from the valid snapshot; repeat rebuild; separately submit each malformed receipt fixture. | Valid builds yield identical normalized row-set digests. Each malformed fixture returns a typed finding before projection write; prior projection bytes/rows remain unchanged. Candidate absent from detection remains terminal and does not reopen on re-detection. | Repository source + receipt reducer + `rebuildHarnessDb` -> isolated SQLite projection. No live DB/provider input. |
| `CANDIDATE-IT-AC012-REFDEC-02` | Synthetic legacy fixture with decided rows and matching receipts, plus negatives for missing/duplicate receipt and each candidate identity, state, linked plan, decision time, and digest mismatch. | Run the read-only migration validator on each fixture; rebuild only after the exact matching fixture passes. | Matching input produces exact two-way row-to-receipt coverage. Every negative refuses cutover before row removal and preserves all pre-validation rows/bytes. | Synthetic old-schema file fixture only; no repository DB. |
| `CANDIDATE-IT-AC012-REFDEC-03` | Prior projection plus (a) two distinct current receipt leaves, (b) missing, cross-candidate, duplicate, or cyclic supersede reference, and (c) a valid resolver naming all current leaves. | Reduce (a) and (b); then add and reduce (c). | (a) and every (b) variant fail with typed conflict/finding before projection mutation and preserve prior rows and receipt bytes. (c) leaves exactly one current decision and preserves every prior receipt unchanged. No timestamp/filesystem order selects a winner. | Receipt parser/reducer and transaction rollback boundary. |
| `CANDIDATE-IT-AC012-GH-01` | Frozen remote observation fixture for bindings and Project V2 projection, plus a local source snapshot; second run has no remote fixture. | Rebuild with the fixture, then run repository-only rebuild without remote observation; separately run explicit remote reconcile with the same fixture. | Remote observation projection matches its fixture after reconcile. Repository-only rebuild does not claim remote reconciliation and preserves last observation until a successful replacement snapshot exists. | No network, credentials, or GitHub mutation; remote input is an explicit fixture. |
| `CANDIDATE-IT-AC012-OUTBOX-01` | Synthetic `github_projection_outbox` rows for `pending`, `applying`, and `applied`, each with payload digest, attempt count, and timestamps. | Run the repository projection rebuild twice. | Every outbox field and row is conserved exactly; no retry, status, error, or payload is silently reset or dropped. Report this durable table separately from deterministic index-row digest. | Local DB fixture + `clearRebuildableProjectionTables`; not a rebuildable projection source. |
| `CANDIDATE-IT-AC012-REVIEWREG-01` | Synthetic `review_evidence_registry` row and a fixture showing whether the authoritative review-evidence source exists. | Run the AC-012 rebuild fixture before a separate retirement disposition is complete. | Existing row is retained and reported as unresolved retirement candidate; the AC-012 PR does not silently delete it. A later retirement PR must prove the canonical source and row disposition before removing schema/read/write paths. | Current-source scan at base `7206d0d455cd3e0d51fb9646343c6ba2d803baec` found only schema/index/rebuild-exemption references; `dev/tests/guardrail-invariant-advisory.test.ts:98-106` is synthetic fixture coverage. |
| `CANDIDATE-IT-AC012-REFDEC-04` | Existing receipt files for one candidate and an isolated projection; valid current leaf set plus a stale/partial supersede request. | Record a new decision with canonical `canonicalJson`, then retry with a stale/partial supersede set. | Success appends `<candidate-key-suffix>/<digest-hex>.json`, matches the recomputed digest, and leaves every prior receipt byte unchanged. Stale/partial request is rejected without receipt mutation or DB-row write. | Temporary tracked source tree and isolated DB fixture; no live DB or repository write. |

The final AC-012 result reports deterministic projection set equality, receipt coverage for legacy decisions, remote reconciliation state, exact outbox conservation, and `review_evidence_registry` disposition independently. This draft does not claim AC-012 pass: `github_projection_outbox` remains authoritative durable state stored in harness.db, and `review_evidence_registry` remains unresolved until its separate source disposition is accepted. Under the literal frozen zero DB-only-state criterion, both boundaries need a later control reconciliation or an authoritative source outside the projection DB before acceptance can pass.

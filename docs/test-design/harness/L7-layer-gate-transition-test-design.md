---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: docs/design/harness/L6-function-design/layer-gate-transition.md
related_function: src/vmodel-contract/application/contract-compiler.ts
issue: 2848
---

# vmodel 層番号切替と gate 証跡保全 — テスト設計 (Issue #2848)

> Draft candidate oracles only. They define refusal and preservation boundaries; they do not claim an implementation or resolve PO-owned gate semantics.

L6 pair: `docs/design/harness/L6-function-design/layer-gate-transition.md`. Existing `L7-vmodel-layer-registry-test-design.md` tests FR-066 registry/bridge consistency; this pair tests the FR-069 transition lifecycle around the canonical v3.1 contract.

## Candidate oracle matrix

| Candidate ID | Stimulus | Expected observable result | Mutation rejected |
|---|---|---|---|
| CANDIDATE-U-LGTRANS-001 | Path-only migration fixture with old gate IDs, approval, artifacts and references | Paths map bijectively; content, layer/gate IDs and evidence digests remain byte-identical; reverse mapping recovers every original path; collisions or missing targets refuse the transition | Path phase also rewrites IDs/content or accepts lossy mapping |
| CANDIDATE-U-LGTRANS-002 | Apply frozen FR-066 layer mapping to a complete contract; include an explicit new L8 obligation | Result has L0-L14 exactly once and compiles; existing gate IDs, required artifact sets, approvals and pair contract remain preserved; new L8 is distinct and not inferred by renaming an old obligation | Blind string replacement creates duplicate L12/missing L8, reuses unrelated gate or changes compiler semantics |
| CANDIDATE-U-LGTRANS-003 | Omit new L8 obligation, duplicate a layer, or remove any L0-L14 layer | Transition is rejected; no partial output is accepted; current compiler's exact-once topology rejection remains observable | Missing/duplicate layer can pass because total count still matches |
| CANDIDATE-U-LGTRANS-004 | Legacy G11 fixture with UAT review artifact + PO decision and legacy G12 fixture with deploy receipt, acceptance results and rollback readiness; vary one artifact/approval/reference missing at a time | Each old G11/G12 evidence record remains independently addressable by original gate and contract version; missing evidence or unresolved reference prevents transition completion; no side is inferred from the other | One legacy gate's evidence silently substitutes for the other or is dropped on migration |
| CANDIDATE-U-LGTRANS-005 | Remove path target, alter digest, or make reverse mapping non-bijective before rollback | Rollback-ready is false and transition is not accepted; with valid manifest the reverse conversion restores the old IDs/paths and references exactly | Rollback claimed despite missing, changed or ambiguous source data |
| CANDIDATE-U-LGTRANS-006 | Compare canonical v3.1 `compileRightArmContract` input/output before and after transition-design integration; check frozen `v31_layers` mapping | Existing compiler output and v3.1 layer identities remain unchanged; bridge matches the frozen mapping, and gate/artifact/approval fields remain owned by `vmodel-contract.yaml` | Compiler contract is rewritten to v4 numbering or bridge becomes a duplicate gate source |
| CANDIDATE-U-LGTRANS-007 | Attempt transition with only old G11 or only old G12 evidence complete, while new-L8 PO-owned mapping/approval policy is unresolved | State is explicitly pending/refused, never complete/pass; implementation cannot invent successor gate, approver or rollback destination | Either side alone is accepted or unresolved policy is silently defaulted |

## Scope and unresolved acceptance

Fixtures use copies of the canonical YAML and synthetic evidence; tests do not edit repository contract/registry files, invoke doctor, or perform migration. Candidate 001-007 remain draft until PO resolves the L6 §5 decisions and both artifacts are frozen. Exact successor gates and approval identities are intentionally not asserted before that decision; once decided, the candidate expectations must be revised as a paired L6/L7 change.

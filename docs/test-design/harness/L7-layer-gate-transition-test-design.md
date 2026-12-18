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
| CANDIDATE-U-LGTRANS-001 | Seven existing reference paths, including contract L8 `governance_artifact` for integration design, are resolved with real `scanReferences` / `planReferenceRewrites` against the placement move table | Path-only phase updates only `governance_artifact` to the move-table destination (`dev/docs/test-design/harness/L9-integration-test-design.md`); all layer/gate IDs, approvals, evidence manifests, pair_layers and artifact meanings are unchanged. Existing path normalization/boundary checks remain; placed `dev/docs/` is accepted. Reverse lookup through Git T0 + move table restores original path; missing/colliding target refuses before layer conversion | Generic text rewrite, incorrect L8→L9 ID substitution during path phase, failure to map reference, or weakening path normalization |
| CANDIDATE-U-LGTRANS-002 | Apply frozen FR-066 layer mapping to complete contract after path stage; include new L8 obligation with G8, `pair_layers: [L4,L5,L6]`, and proposed governance artifact `dev/docs/design/harness/L8-specification-authoring.md` | Result has L0-L14 exactly once and compiles; existing gates/required artifact sets/approvals/pairs remain preserved; L8 has an independent as-built specification obligation derived from FR-066, not a rename of old integration L8. Artifact key/schema and approval role remain explicitly unresolved pending PO | Blind string replacement creates duplicate L12/missing L8, reuses unrelated gate or invents PO-owned fields |
| CANDIDATE-U-LGTRANS-003 | Omit new L8 obligation, duplicate a layer, or remove any L0-L14 layer | Transition is rejected; no partial output is accepted; current compiler's exact-once topology rejection remains observable | Missing/duplicate layer can pass because total count still matches |
| CANDIDATE-U-LGTRANS-004 | Legacy G11 (`end_to_end_trace_review`, `po_uat_decision`) and G12 (`deploy_receipt`, `acceptance_results`, `rollback_readiness`) evidence with their current `PO/TL` approvals are mapped to new L12; vary one item/reference/approval missing at a time | New L12 requires both legacy evidence families and approvals; each remains attributable to source gate/version and existing diff/defect route. Either side missing or unresolved path prevents completion. G11/G12 evidence is never credited to new L8 | One legacy gate substitutes for the other, either legacy family is omitted, or approval role is changed |
| CANDIDATE-U-LGTRANS-005 | Remove a path target, alter its bytes, or make the move-table reverse lookup non-unique before rollback | Rollback-ready is false and transition is rejected; with intact T0/tree and move table, reverse lookup restores original paths and references | Rollback claimed despite missing, changed or ambiguous source data; introduction of a separate invented manifest is required |
| CANDIDATE-U-LGTRANS-006 | Compare canonical v3.1 `compileRightArmContract` input/output before and after transition-design integration; check frozen `v31_layers` mapping | Existing compiler output and v3.1 layer identities remain unchanged; bridge matches the frozen mapping, and gate/artifact/approval fields remain owned by `vmodel-contract.yaml` | Compiler contract is rewritten to v4 numbering or bridge becomes a duplicate gate source |
| CANDIDATE-U-LGTRANS-007 | Attempt transition with only old G11 or only old G12 evidence complete; separately compile an interim contract whose remapped `governance_artifact` uses `../`, backslash, or an unapproved root | One-sided evidence remains pending/refused. Interim contract accepts normalized `dev/docs/` placement but rejects traversal, non-normalized separators and roots outside `docs/` plus placement-authorized `dev/docs/`; existing v3.1 output is unchanged | Either evidence side alone passes; path check is bypassed or broadened beyond approved repository roots |

## Scope and unresolved acceptance

Fixtures use copies of the canonical YAML and synthetic evidence; tests do not edit repository contract/registry files, invoke doctor, or perform migration. Candidate 001-007 remain draft until PO resolves the L6 §5 schema/approval details and both artifacts are frozen. Gate G8 derives from existing compiler's `G${layer number}` rule; G11 and G12 legacy evidence both remain required at L12 under their existing `PO/TL` approval. Exact evidence collection schema is intentionally unasserted until the canonical contract owner decides it.

---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_layer_gate_transition
pair_artifact: docs/test-design/harness/L7-layer-gate-transition-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2848
owner: PM
---

> **L6 contract marker (draft)**
>
> | Function | Signature | pre | post | invariant | oracle |
> |---|---|---|---|---|---|
> | `scanReferences` → `planReferenceRewrites` → `compileRightArmContract` | `scanReferences({ repo, baseCommit, moves, effectiveTree? }) => ReferenceScan`; `planReferenceRewrites({ hits, moves, resolutions }) => ReferenceRewritePlan`; `compileRightArmContract(raw) => CompiledRightArmRegistry` | 凍結済み Git T0、placement move table、正本 v3.1 contract、FR-066 mapping がある。未解決の reference hit がない | 7 path の移動結果は、実際に使う凍結 move table から導く。現行 production-r2 表では5件移動・G11/G13 の process evidence 2件据置。TPR-079 を含む凍結表では7件すべて移動する。path 段階では `governance_artifact` の配置先だけを更新する。正規化 path 規則を保ち `docs/` と placement で承認された `dev/docs/` を許可する。L0-L14 の v4 contract は migration schema v2 として検査する。新 L8 は G8、FR-066 の `pair_layers: [L4,L5,L6]`、既存 discrepancy register gate を持つ | 既存 schema v1 `compileRightArmContract` input/output は不変。v2 は本文と L7 oracle の通り L8/L9/L11/L12 を検査する。G11/G12 の両証跡は一つの L12 entry 内に保ち、欠落時は拒否。新 L8 の承認主体は Control 決定 `TL/reviewer`。不変条件: `v31_layers` bridge を保つ | `CANDIDATE-U-LGTRANS-001`〜`007` |

# vmodel 層番号切替と gate 証跡保全 — 機能設計 (Issue #2848)

> draft。切替手順と機械的な拒否境界を先行設計する。既存契約にある技術的な key/path は設計側で決める。承認権限自体を変える必要が生じた場合に限り、上流判断へ戻す。L6/L7 pair の凍結と非著者 review 前に実装へ進まない。

## 1. 既存正本と境界

- `docs/process/vmodel-contract.yaml` は gate ID、required artifacts、approval role、`pair_layers`、evidence の意味を持つ正本である。`contract-compiler.ts` / `compileRightArmContract` は現行 v3.1 の契約を検査し、変更しない。
- `docs/process/vmodel-layer-registry.yaml` は FR-066 の v4 L7〜L14 の名称・順序・`v31_layers` bridge・pair 宣言だけを持つ。gate 要件を複製しない。
- FR-066 の凍結対応表と FR-069 が層番号切替の境界である。パス移行 (repository placement) と層番号切替は別の変換段階として扱い、同一操作の暗黙置換にしない。

## 2. 切替入力と順序

切替入力は、切替前の契約、FR-066 の凍結 mapping、既存 file/reference inventory、path migration の期待結果、切替後 contract candidate とする。順序は次の通り。

1. 切替前 tree の checksum付き inventory を取得する。旧番号を含む contract、evidence、approval receipt、差し戻し先、テンプレート・skill・source・lint・参照を一覧化し、旧 v3.1 contract が通常 compile に通ることを確認する。
2. path-only 移行を行う。既存 Git T0/tree と実際に採用する凍結済み move table を使い、7件の参照それぞれについて `scanReferences` / `planReferenceRewrites` の通常経路が返す移動先と表の `from` / `to` を照合する。現行の `issue2234-move-table-production-r2.json` では test-design 5件が移動し、移動先は integration `dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md`、system `dev/docs/test-design/harness/L10-system/L10-system-test-design.md`、UX `dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md`、acceptance `dev/docs/test-design/harness/L12-acceptance/L12-acceptance-test-design.md`、operational `dev/docs/test-design/harness/L14-operational/L14-vmodel-engine-swap-operational-test-design.md`。この表では G11/G13 の `docs/process/evidence/...` 2件は据置であり、これは r2 時点の測定値に限る。#2412/#2844 の TPR-079 を含む後続の凍結表では、同じ2件も `dev/docs/process/evidence/g11-uat-review-design.md` と `dev/docs/process/evidence/g13-post-deploy-verification-design.md` へ移り、計7件すべてが移動することを表の実データから検証する。実際の凍結表が期待する値と異なる場合は成功扱いせず停止する。`compileRightArmContract` の正規化規則 (`/` 区切り、dot segment 禁止、repository-relative) は維持する。compiler は schema v1 の既存入力/出力を不変に保ち、migration schema v2 にだけ許可 prefix `dev/docs/` を追加する。他の内容・layer ID・gate ID・approval・artifact reference・evidence manifest は変更しない。新変換器を作らない。衝突・欠落・多重対応があれば停止する。
3. 旧 layer ID の変換は凍結済み FR-066 mapping を用いる明示的な表で行う。v3.1 L8/G8 integration は新 L9/G9 へ移し、`integration_manifest` / `integration_results`、`QA/TL`、#1579 と他の単一値 field を保全する。新 L8 は既存の `l8-discrepancy-register.md` / `checkDiscrepancyRegister` / doctor `l8-discrepancy-gate` を G8 の判定正本として参照する。FR-067/AC-080 に従い、食い違い0件または全件が異なる family に振り分け済みのときだけ release 前照合を通す (ticket単位のgateではない)。新 entry の concrete fields: `role: l8_discrepancy_gate`; `pair_layers: [L4,L5,L6]`; `required_artifacts: [discrepancy_register]`; `evidence_families: [DISCREPANCY]`; `exit_criteria: l8_discrepancy_register_ok`; `defect_routing: fix_implementation_or_backfill_design_or_escalate_design_decision`; `approval_role: TL/reviewer`; `verification_issue: #2481`; `governance_artifact: dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md`; `case_id_prefix: DSR-`; `evidence_manifest: .ut-tdd/evidence/l8-discrepancy/engine-swap.json`. compiler 必須 field の参照先には production-r2 move table に実在する `L7-unit/` の移動先を使う。#2481 の既存 L7 文書は `checkDiscrepancyRegister` と同じ gate を oracle 001〜015 で検証するため、新しい L8 文書は作らない。#2845 により L8 固有の as-built 文書・生成は必須ではない。#2339 の exact frozen head は変更せず、後続の layer-cutover commit で必要なら既存 L7 文書への contract reference を更新する。重複文書を作らない。
4. 切替後 contract は schema v2 として既存 compiler に渡す。v1 は現在の挙動・出力を不変に保ち、v2 は許可 root `dev/docs/` と移行後 pair exception topology を受ける。L0-L14 各1件、固定 gate `G<layer>`、右腕全必須 field、一意の issue / evidence manifest / case prefix を検査し、違反時は拒否する。G8 exit criterion は既存 discrepancy register の `ok` に結び付け、FR-067 の release 前照合を使う。RACI の現行 G8-G9 統合行は新 G8 discrepancy review と G9 integration に切り直し、G8 の A=tl を保つ。source/compiler、YAML/RACI の変更は別 implementation scope で行う。
5. path-only tree と番号切替 tree の両方を事前に生成・比較する。失敗時は変換前 tree へ戻し、部分適用状態を成功扱いしない。

## 3. 旧 G11/G12 と新 L12 の証跡保持

旧 G11 (UAT review) と旧 G12 (acceptance) は切替時に削除・上書きしない。FR-066 bridge では両方が新 L12 に合流するが compiler の L12 entry は各単一値 field を1つしか持てない。二重化を避ける具体案は、新 schema v2 の L12 entry に `legacy_obligations` をネストし、既存 G12 の top-level field は維持し、旧 G11 を1 objectで保持すること。旧 G11 object には `source_gate: G11`, `source_layer: L11`, `verification_issue: #1582`, `governance_artifact: docs/process/evidence/g11-uat-review-design.md`, `evidence_manifest: .ut-tdd/evidence/g11-uat/engine-swap.json`, `case_id_prefix: UAT-`, `required_artifacts: [end_to_end_trace_review, po_uat_decision]`, `evidence_families: [TRACE, UAT]`, `approval_role: PO/TL`, `defect_routing: reverse_to_owning_layer` を残す。G12 top-level は既存 #1583、L12 governance artifact、G12 manifest、`AT-`、`[deploy_receipt, acceptance_results, rollback_readiness]`、`[AT, DEPLOY]`、`PO/TL`、rollback routing を保つ。単一の新 L12 gate では両方の artifact/approval/evidence family が必須であり、どちらか欠けたら通さない。新規の別台帳ではなく正本 contract の1 entry内で保持する。

pair reciprocity exception も v2 で明示的に移す。旧 G12/L12 の正本 `pair_layers: [L3]` と、左腕 L3 の reciprocal `[L12]` は新 L12 contract にそのまま保つ。registry の `pairs: []` は FR-066 が明記した formal pairs だけの表であり、contract の pair_layers 正本ではない。v3.1 の L11 exception は新 L12 の cross-layer trace/UAT aggregation に対応するため `pair_reciprocity_exceptions: [L12, L13]` とし、L12 exception の `allowed_pair_layers: [L1,L3,L4,L5,L6,L7]` と理由を保つ。これは旧 G11 由来の exception 範囲であって L12 formal `pair_layers` ではない。v2 compiler は既存 v1 の strict equality・L11/L13 固定を維持しつつ、v2 では L12 exception の allowed set が L12 contract pair_layers `[L3]` と異なることだけを legacy G11 cross-layer exception として認める。L13 exception は現行どおり。既存 v1 input/output は不変。

## 4. rollback と互換 bridge

切替前 v3.1 contract と証跡は既存 Git T0/tree history に保持し、切替後 tree から既存 move table の逆引きで切替前 path を復元する。逆引きが非一意、参照先欠落、digest不一致なら rollback-ready としない。新たな manifest / signature / retention store は追加しない。移行後も `v31_layers` bridge は凍結表どおり各 v4 層の旧層対応を保持する。既存 v3.1 `compileRightArmContract` 契約・出力は不変とし、path migration 中の interim contract は通常 compiler の厳格な path check を通す。bridge を gate 要件の新しい正本にしない。

## 5. 実装時の変更と判断境界

- 実装は `vmodel-contract.yaml` / compiler を schema v2 に更新し、既存 schema v1 input/output は不変にする。v2 は G8 discrepancy register gate、旧 G11 nested evidence、L12 pair exception の移行、`dev/docs/` governance path を扱う。これらは同じ正本内の fields であり、外部台帳・署名・新 as-built 生成器は作らない。
- 新 L8 承認主体は Control 決定 `TL/reviewer` (G8 の A=tl、別 family reviewer) とする。現行 G8-G9 複合 RACI 行を G8 discrepancy review と G9 integration に分け、G8 の A=tl を保つ。
- as-built の生成は FR-067 によりリリース前照合の範囲であり、1.0.0 では新しい as-built 生成要求を追加しない。G8 は既存 discrepancy register の `ok` を検査する。

本PRでは設計 pair のみ変更し、source / contract YAML / registry YAML / RACI は変更しない。これらの実装反映は L6/L7 凍結後の別作業で行う。

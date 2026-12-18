---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_layer_gate_transition
pair_artifact: docs/test-design/harness/L7-layer-gate-transition-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2848
---

> **L6 contract marker (draft):** `prepareLayerGateTransition(input) => TransitionPlan` separates path-only conversion from layer-number conversion. Pre: canonical v3.1 contract and frozen FR-066 mapping are supplied as parsed data plus the repository placement move table. Post: path phase rewrites only `governance_artifact` paths through the existing planned moves and compiles under the existing normalized-path rules, allowing the repository's placed `dev/docs/` destination; gate IDs, layer IDs, artifacts, approvals, evidence manifests, `pair_layers`, and compiler semantics are unchanged. The later layer phase produces L0-L14 exactly once, derives new L8 from FR-066, and preserves both legacy G11/G12 records at new L12. Invariant: no phase is complete if required evidence/reference is missing; until the pair is frozen and reviewed, transition is refused. L7 candidates `CANDIDATE-U-LGTRANS-001`–`007` define the draft observable boundaries.

# vmodel 層番号切替と gate 証跡保全 — 機能設計 (Issue #2848)

> draft。切替手順と機械的な拒否境界を先行設計する。PO が決めるべき gate の意味、承認主体の変更、証跡の受入条件は本書で補完しない。L6/L7 pair の凍結と非著者 review 前に実装へ進まない。

## 1. 既存正本と境界

- `docs/process/vmodel-contract.yaml` は gate ID、required artifacts、approval role、`pair_layers`、evidence の意味を持つ正本である。`contract-compiler.ts` / `compileRightArmContract` は現行 v3.1 の契約を検査し、変更しない。
- `docs/process/vmodel-layer-registry.yaml` は FR-066 の v4 L7〜L14 の名称・順序・`v31_layers` bridge・pair 宣言だけを持つ。gate 要件を複製しない。
- FR-066 の凍結対応表と FR-069 が層番号切替の境界である。パス移行 (repository placement) と層番号切替は別の変換段階として扱い、同一操作の暗黙置換にしない。

## 2. 切替入力と順序

切替入力は、切替前の契約、FR-066 の凍結 mapping、既存 file/reference inventory、path migration の期待結果、切替後 contract candidate とする。順序は次の通り。

1. 切替前 tree の checksum付き inventory を取得する。旧番号を含む contract、evidence、approval receipt、差し戻し先、テンプレート・skill・source・lint・参照を一覧化し、旧 v3.1 contract が通常 compile に通ることを確認する。
2. path-only 移行を行う。既存 Git T0/tree と凍結済み move table を使い、`scanReferences` / `planReferenceRewrites` が列挙する既存参照のうち、contract の `governance_artifact` だけを対応する `dev/docs/...` の新 path に更新する。`compileRightArmContract` が要求する path 正規化 (`/` 区切り、dot segment 禁止、repository-relative) は維持し、許可 root に配置規則が定める `dev/docs/` を追加する。他の内容・layer ID・gate ID・approval・artifact reference・evidence manifest は変更しない。変換器を新設しない。path plan/逆引きは既存 Git T0 と移動表の from/to で得て、衝突・欠落・多重対応があれば停止する。
3. 旧 layer ID の変換は凍結済み FR-066 mapping を用いる明示的な表で行う。曖昧な番号文字列置換は禁止する。新 L8 (仕様書作成/as-built) は v3.1 に同値層がないため新規 obligation として明示し、既存 obligation の単純 rename で作らない。具体案は `layer: L8`, `gate: G8`, `pair_layers: [L4, L5, L6]` (FR-066)、`governance_artifact: dev/docs/design/harness/L8-specification-authoring.md` とし、required artifact は L4-L6 design input を用いた as-built specification とその trace/evidence。新しい governance artifact path は FR-066 の L8 仕様書作成義務から導くが、実際の artifact key/schema と approval role は正本に無いため PO 判断まで確定しない。
4. 切替後 contract candidate は既存 compiler に渡す。L0〜L14 が各1件、gate ID が一意、既存 approval と artifact 要件が保持されることを満たさない場合は切替を拒否する。現行 compiler の重複 L8 / 欠落層拒否を切替 gate として維持する。
5. path-only tree と番号切替 tree の両方を事前に生成・比較する。失敗時は変換前 tree へ戻し、部分適用状態を成功扱いしない。

## 3. 旧 G11/G12 と新 L12 の証跡保持

旧 G11 (UAT review) と旧 G12 (acceptance) は切替時に削除・上書きしない。v3.1 `v31_layers` mapping では旧 L11/G11 と旧 L12/G12 の両方が新 L12 に対応するため、新 L12 の受入では両方の証跡を必須にする。既存 contract が要求する G11 の `end_to_end_trace_review` / `po_uat_decision`、G12 の `deploy_receipt` / `acceptance_results` / `rollback_readiness` と各承認を別々に保持し、既存の approval role `PO/TL` を変更しない。元 gate ID、元 contract version、artifact digest、approval identity/time、差し戻し先を既存 evidence/ref records から辿れることを要件とする。元ファイルの移動後も参照解決できなければ切替を拒否する。T0 と move table による旧 path への逆引きを使い、新たな reversible manifest・署名形式・保管制度は導入しない。

新 L8 の as-built obligation は独立した G8/evidence identity を持ち、旧 G11/G12 artifact を L8 の充足として流用しない。新 L12 では G11・G12 両 legacy evidence family の存在・承認を要求し、片方だけの状態は完了・acceptance と扱わない。旧 gate evidence を L12 に格納/参照する正確な contract schema と 新 L8 approval role は既存正本から決められないため PO 判断点として残す。

## 4. rollback と互換 bridge

切替前 v3.1 contract と証跡は既存 Git T0/tree history に保持し、切替後 tree から既存 move table の逆引きで切替前 path を復元する。逆引きが非一意、参照先欠落、digest不一致なら rollback-ready としない。新たな manifest / signature / retention store は追加しない。移行後も `v31_layers` bridge は凍結表どおり各 v4 層の旧層対応を保持する。既存 v3.1 `compileRightArmContract` 契約・出力は不変とし、path migration 中の interim contract は通常 compiler の厳格な path check を通す。bridge を gate 要件の新しい正本にしない。

## 5. 意思決定が必要な点

- 新 L8 の as-built evidence の厳密な artifact key/schema と承認者。G8 は既存 compiler の layer/gate 同一番号規則から導出する。
- G11/G12 の証跡を新 L12 contract のどの既存 fields/collections に格納・参照するか。両方必須・既存 PO/TL role 維持は本案の契約境界とする。

上記が確定するまでは本文は draft のままとし、source、contract YAML、registry YAML は変更しない。

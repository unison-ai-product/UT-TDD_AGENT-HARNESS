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
owner: PM
---

> **L6 contract marker (draft)**
>
> | Function | Signature | pre | post | invariant | oracle |
> |---|---|---|---|---|---|
> | `scanReferences` → `planReferenceRewrites` → `compileRightArmContract` | `scanReferences({ repo, baseCommit, moves, effectiveTree? }) => ReferenceScan`; `planReferenceRewrites({ hits, moves, resolutions }) => ReferenceRewritePlan`; `compileRightArmContract(raw) => CompiledRightArmRegistry` | 凍結済み Git T0、repository placement move table、正本 v3.1 contract、FR-066 mapping がある。未解決の参照 hit がない | 既存 rewrite plan を使い、path 段階では `governance_artifact` だけを move table の配置先へ更新する。正規化 path の規則を保ち `dev/docs/` を許可する。続く番号切替後は L0-L14 が各1件で既存 compiler が受理する。新 L8 は G8、FR-066 の `pair_layers: [L4,L5,L6]`、as-built specification と design trace を持つ | path 段階では gate/layer ID、artifact の意味、approval、evidence manifest、`pair_layers` を変更しない。G11/G12 の両証跡と既存 PO/TL 承認を新 L12 で保ち、片側または参照の欠落時は完了にしない。L8 承認主体は未確定。既存 v3.1 compiler 出力と `v31_layers` bridge は不変 | `CANDIDATE-U-LGTRANS-001`〜`007` |

# vmodel 層番号切替と gate 証跡保全 — 機能設計 (Issue #2848)

> draft。切替手順と機械的な拒否境界を先行設計する。既存契約にある技術的な key/path は設計側で決める。承認権限自体を変える必要が生じた場合に限り、上流判断へ戻す。L6/L7 pair の凍結と非著者 review 前に実装へ進まない。

## 1. 既存正本と境界

- `docs/process/vmodel-contract.yaml` は gate ID、required artifacts、approval role、`pair_layers`、evidence の意味を持つ正本である。`contract-compiler.ts` / `compileRightArmContract` は現行 v3.1 の契約を検査し、変更しない。
- `docs/process/vmodel-layer-registry.yaml` は FR-066 の v4 L7〜L14 の名称・順序・`v31_layers` bridge・pair 宣言だけを持つ。gate 要件を複製しない。
- FR-066 の凍結対応表と FR-069 が層番号切替の境界である。パス移行 (repository placement) と層番号切替は別の変換段階として扱い、同一操作の暗黙置換にしない。

## 2. 切替入力と順序

切替入力は、切替前の契約、FR-066 の凍結 mapping、既存 file/reference inventory、path migration の期待結果、切替後 contract candidate とする。順序は次の通り。

1. 切替前 tree の checksum付き inventory を取得する。旧番号を含む contract、evidence、approval receipt、差し戻し先、テンプレート・skill・source・lint・参照を一覧化し、旧 v3.1 contract が通常 compile に通ることを確認する。
2. path-only 移行を行う。既存 Git T0/tree と凍結済み move table を使い、`scanReferences` / `planReferenceRewrites` が列挙する既存参照のうち、contract の `governance_artifact` だけを対応する `dev/docs/...` の新 path に更新する。`compileRightArmContract` が要求する path 正規化 (`/` 区切り、dot segment 禁止、repository-relative) は維持し、許可 root に配置規則が定める `dev/docs/` を追加する。他の内容・layer ID・gate ID・approval・artifact reference・evidence manifest は変更しない。変換器を新設しない。path plan/逆引きは既存 Git T0 と移動表の from/to で得て、衝突・欠落・多重対応があれば停止する。
3. 旧 layer ID の変換は凍結済み FR-066 mapping を用いる明示的な表で行う。曖昧な番号文字列置換は禁止する。v3.1 L8/G8 integration obligation は新 L9/G9 へ移し、`integration_manifest` / `integration_results` と既存 `QA/TL` approval を保全する。新 L8 (仕様書作成/as-built) は v3.1 に同値層がないため独立 obligation とする。具体案は `layer: L8`, `gate: G8`, `pair_layers: [L4, L5, L6]` (FR-066)、`governance_artifact: dev/docs/design/harness/L8-specification-authoring.md`、required artifact は L4-L6 design input を用いた as-built specification とその trace/evidence。artifact key は新 L8 の必要物として設計案に含めるが、approval role は承認済み正本に根拠がないため未確定とし、既存権限を変更する必要がある場合だけ上流判断に戻す。
4. 切替後 contract candidate は既存 compiler に渡す。L0〜L14 が各1件、gate ID が一意、既存 approval と artifact 要件が保持されることを満たさない場合は切替を拒否する。現行 compiler の重複 L8 / 欠落層拒否を切替 gate として維持する。
5. path-only tree と番号切替 tree の両方を事前に生成・比較する。失敗時は変換前 tree へ戻し、部分適用状態を成功扱いしない。

## 3. 旧 G11/G12 と新 L12 の証跡保持

旧 G11 (UAT review) と旧 G12 (acceptance) は切替時に削除・上書きしない。v3.1 `v31_layers` mapping では旧 L11/G11 と旧 L12/G12 の両方が新 L12 に対応するため、新 L12 の受入では両方の証跡を必須にする。既存 contract が要求する G11 の `end_to_end_trace_review` / `po_uat_decision`、G12 の `deploy_receipt` / `acceptance_results` / `rollback_readiness` と各承認を別々に保持し、既存の approval role `PO/TL` を変更しない。元 gate ID、元 contract version、artifact digest、approval identity/time、差し戻し先を既存 evidence/ref records から辿れることを要件とする。元ファイルの移動後も参照解決できなければ切替を拒否する。T0 と move table による旧 path への逆引きを使い、新たな reversible manifest・署名形式・保管制度は導入しない。

新 L8 の as-built obligation は独立した G8/evidence identity を持ち、旧 G8 integration および旧 G11/G12 artifact を L8 の充足として流用しない。FR-066 が要求する L4-L6 設計全体との対から、`required_artifacts: [as_built_specification, design_trace]` と `governance_artifact: dev/docs/design/harness/L8-specification-authoring.md` を設計案とする。現行 contract の旧 L8 integration は `approval_role: QA/TL` であり、新 L9 へそのまま保全する。一方、新 L8 の承認主体を定める根拠は FR-066、vmodel-layer-registry、現行 v3.1 contract のいずれにも無い。従って承認主体は未確定と記し、既存 TL/QA 職責を候補にする場合も承認済み設定とは扱わない。新 L12 では G11・G12 両 legacy evidence family の存在・既存承認を要求し、片方だけの状態は完了・acceptance と扱わない。

## 4. rollback と互換 bridge

切替前 v3.1 contract と証跡は既存 Git T0/tree history に保持し、切替後 tree から既存 move table の逆引きで切替前 path を復元する。逆引きが非一意、参照先欠落、digest不一致なら rollback-ready としない。新たな manifest / signature / retention store は追加しない。移行後も `v31_layers` bridge は凍結表どおり各 v4 層の旧層対応を保持する。既存 v3.1 `compileRightArmContract` 契約・出力は不変とし、path migration 中の interim contract は通常 compiler の厳格な path check を通す。bridge を gate 要件の新しい正本にしない。

## 5. 上流判断候補

- 現行 `vmodel-contract.yaml` の L8 (integration) は `approval_role: QA/TL` であり、新 L9 に保全する。新 as-built L8 の承認主体は正本に定義がない。既存 TL/QA 職責を候補として提示できるが、どちらも承認済みの結論ではない。承認権限を確定する必要がある場合のみ上流判断候補とする。
- 正本は旧 G11/G12 の両証跡を新 L12 に格納する具体的な契約形式を定めていない。移行では両方を必須とし、field の表現は既存 schema に沿って設計する。承認権限の追加・変更なしに要件を満たせないと判明した場合のみ、その権限を上流判断候補にする。

上記が確定するまでは本文は draft のままとし、source、contract YAML、registry YAML は変更しない。

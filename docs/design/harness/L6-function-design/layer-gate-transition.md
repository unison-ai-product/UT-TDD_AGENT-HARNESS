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

> **L6 契約マーカー (draft):** 既存の `scanReferences` / `planReferenceRewrites` と `compileRightArmContract` の組み合わせで、path-only 移行と層番号切替を別段階として扱う。事前条件: 正本 v3.1 contract、凍結済み FR-066 mapping、repository placement move table がある。事後条件: path 段階では planned move を使って `governance_artifact` の path だけを更新し、正規化 path の制約を保ちつつ配置先 `dev/docs/` を許容する。gate ID、layer ID、artifact、approval、evidence manifest、`pair_layers`、compiler の既存契約は不変。層番号段階では L0-L14 を各1件にし、FR-066 から新 L8 を導き、旧 G11/G12 の両証跡を新 L12 に保つ。不足した証跡・参照があれば完了扱いしない。pair の凍結と非著者 review 前は移行を拒否する。draft の観測境界は L7 `CANDIDATE-U-LGTRANS-001`〜`007`。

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
3. 旧 layer ID の変換は凍結済み FR-066 mapping を用いる明示的な表で行う。曖昧な番号文字列置換は禁止する。新 L8 (仕様書作成/as-built) は v3.1 に同値層がないため新規 obligation として明示し、既存 obligation の単純 rename で作らない。具体案は `layer: L8`, `gate: G8`, `pair_layers: [L4, L5, L6]` (FR-066)、`governance_artifact: dev/docs/design/harness/L8-specification-authoring.md` とし、required artifact は L4-L6 design input を用いた as-built specification とその trace/evidence。新しい governance artifact path は FR-066 の L8 仕様書作成義務から導くが、実際の artifact key/schema と approval role は正本に無いため PO 判断まで確定しない。
4. 切替後 contract candidate は既存 compiler に渡す。L0〜L14 が各1件、gate ID が一意、既存 approval と artifact 要件が保持されることを満たさない場合は切替を拒否する。現行 compiler の重複 L8 / 欠落層拒否を切替 gate として維持する。
5. path-only tree と番号切替 tree の両方を事前に生成・比較する。失敗時は変換前 tree へ戻し、部分適用状態を成功扱いしない。

## 3. 旧 G11/G12 と新 L12 の証跡保持

旧 G11 (UAT review) と旧 G12 (acceptance) は切替時に削除・上書きしない。v3.1 `v31_layers` mapping では旧 L11/G11 と旧 L12/G12 の両方が新 L12 に対応するため、新 L12 の受入では両方の証跡を必須にする。既存 contract が要求する G11 の `end_to_end_trace_review` / `po_uat_decision`、G12 の `deploy_receipt` / `acceptance_results` / `rollback_readiness` と各承認を別々に保持し、既存の approval role `PO/TL` を変更しない。元 gate ID、元 contract version、artifact digest、approval identity/time、差し戻し先を既存 evidence/ref records から辿れることを要件とする。元ファイルの移動後も参照解決できなければ切替を拒否する。T0 と move table による旧 path への逆引きを使い、新たな reversible manifest・署名形式・保管制度は導入しない。

新 L8 の as-built obligation は独立した G8/evidence identity を持ち、旧 G11/G12 artifact を L8 の充足として流用しない。FR-066 が要求する L4-L6 設計全体との対から、具体案は `required_artifacts: [as_built_specification, design_trace]`、`approval_role: TL`、`governance_artifact: dev/docs/design/harness/L8-specification-authoring.md` とする。既存 contract の field schema と設計層 TL 承認に沿う案であり、技術 key の選択を PO に求めない。新 L12 では G11・G12 両 legacy evidence family の存在・承認を要求し、片方だけの状態は完了・acceptance と扱わない。

## 4. rollback と互換 bridge

切替前 v3.1 contract と証跡は既存 Git T0/tree history に保持し、切替後 tree から既存 move table の逆引きで切替前 path を復元する。逆引きが非一意、参照先欠落、digest不一致なら rollback-ready としない。新たな manifest / signature / retention store は追加しない。移行後も `v31_layers` bridge は凍結表どおり各 v4 層の旧層対応を保持する。既存 v3.1 `compileRightArmContract` 契約・出力は不変とし、path migration 中の interim contract は通常 compiler の厳格な path check を通す。bridge を gate 要件の新しい正本にしない。

## 5. 意思決定が必要な点

- 既存正本は旧 G11/G12 の証跡を新 L12 に格納する形式を定めていない。移行時に両方を必須とする承認権限、または既存 PO/TL を超える承認主体が必要かだけを上流判断候補として残す。

上記が確定するまでは本文は draft のままとし、source、contract YAML、registry YAML は変更しない。

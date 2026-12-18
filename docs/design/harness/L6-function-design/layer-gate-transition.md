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

# vmodel 層番号切替と gate 証跡保全 — 機能設計 (Issue #2848)

> draft。切替手順と機械的な拒否境界を先行設計する。PO が決めるべき gate の意味、承認主体の変更、証跡の受入条件は本書で補完しない。L6/L7 pair の凍結と非著者 review 前に実装へ進まない。

## 1. 既存正本と境界

- `docs/process/vmodel-contract.yaml` は gate ID、required artifacts、approval role、`pair_layers`、evidence の意味を持つ正本である。`contract-compiler.ts` / `compileRightArmContract` は現行 v3.1 の契約を検査し、変更しない。
- `docs/process/vmodel-layer-registry.yaml` は FR-066 の v4 L7〜L14 の名称・順序・`v31_layers` bridge・pair 宣言だけを持つ。gate 要件を複製しない。
- FR-066 の凍結対応表と FR-069 が層番号切替の境界である。パス移行 (repository placement) と層番号切替は別の変換段階として扱い、同一操作の暗黙置換にしない。

## 2. 切替入力と順序

切替入力は、切替前の契約、FR-066 の凍結 mapping、既存 file/reference inventory、path migration の期待結果、切替後 contract candidate とする。順序は次の通り。

1. 切替前 tree の checksum付き inventory を取得する。旧番号を含む contract、evidence、approval receipt、差し戻し先、テンプレート・skill・source・lint・参照を一覧化し、旧 v3.1 contract が通常 compile に通ることを確認する。
2. path-only 移行を行う。内容・layer ID・gate ID・approval・artifact reference は変更しない。旧 path→新 path の一対一写像と逆写像を作り、衝突・欠落・多重対応があれば停止する。
3. 旧 layer ID の変換は凍結済み FR-066 mapping を用いる明示的な表で行う。曖昧な番号文字列置換は禁止する。新 L8 (仕様書作成/as-built) は v3.1 に同値層がないため新規 obligation として明示し、既存 obligation の単純 rename で作らない。
4. 切替後 contract candidate は既存 compiler に渡す。L0〜L14 が各1件、gate ID が一意、既存 approval と artifact 要件が保持されることを満たさない場合は切替を拒否する。現行 compiler の重複 L8 / 欠落層拒否を切替 gate として維持する。
5. path-only tree と番号切替 tree の両方を事前に生成・比較する。失敗時は変換前 tree へ戻し、部分適用状態を成功扱いしない。

## 3. 旧 G11/G12 と新 gate の証跡保持

旧 G11 (UAT review) と旧 G12 (acceptance) は切替時に削除・上書きしない。既存 contract が要求する G11 の `end_to_end_trace_review` / `po_uat_decision`、G12 の `deploy_receipt` / `acceptance_results` / `rollback_readiness` と approval role をそれぞれ独立した evidence record として保持する。記録は元 gate ID、元 contract version、artifact digest、approval identity/time、差し戻し先を参照可能にする。元ファイルの移動後も参照解決できなければ切替を拒否する。

新 L8 の as-built obligation は別 gate/evidence identity を持ち、旧 G11/G12 artifact を L8 の充足として流用しない。番号切替後にどの新 gate が旧 G11/G12 と対応するか、双方の完了をどの受入判断が要求するかは契約設計上の未決であり、現行 FR/registry/compiler から推定できない。従って dual evidence がそろわない状態は切替完了・acceptance と扱わず、対応関係・承認者・差し戻し先の確定を PO 判断点として残す。

## 4. rollback と互換 bridge

切替前 v3.1 contract と証跡を不変の rollback source として保管し、切替後 tree から切替前の layer/path identity を逆変換できる reversible manifest を生成する。逆変換が非一意、参照先欠落、digest不一致なら rollback-ready としない。移行後も `v31_layers` bridge は凍結表どおり各 v4 層の旧層対応を保持し、旧 v3.1 contract の compile 結果は切替前後で不変とする。bridge を gate 要件の新しい正本にしない。

## 5. 意思決定が必要な点

- 新 L8 obligation の正式 gate ID、required artifacts、approval role、差し戻し先。
- 旧 G11 UAT decision と G12 acceptance/rollback evidence の新契約での継承先、および切替完了時に両方を必須にする主体。
- rollback evidence の保管先・保持期間、承認記録の署名/identity source。

上記が確定するまでは本文は draft のままとし、source、contract YAML、registry YAML は変更しない。

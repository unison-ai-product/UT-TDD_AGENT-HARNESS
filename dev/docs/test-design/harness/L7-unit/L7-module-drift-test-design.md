---
layer: L6
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/module-drift.md
issue: 1032
---

# モジュールドリフトのテスト設計

### §1.16 U-MDRIFT (module-drift lint = 設計⊇実在の包含、PLAN-L7-16 / IMP-075)

> ペア = `module-drift.md` (L6↔L7)。architecture §3.1 設計 module 集合 ⊇ `src/` 実在 module の包含 drift (impl→design back-fill 漏れ) を機械保証する純関数の oracle。

| U-ID | 対象関数 | DbC oracle |
|---|---|---|
| U-MDRIFT-001 | `parseListedModules` | §3.1 見出し〜次見出しに限定し表 1 列目 `**name**` を抽出 / §3.2 以降の太字を含まない / 重複排除 |
| U-MDRIFT-002 | `parseListedModules` (不在) | §3.1 セクション不在 → `[]` (パース失敗を空虚 ok にしない) |
| U-MDRIFT-003 | `analyzeModuleDrift` (orphan) | 実在するが未列挙 → `orphans` + `ok=false` / listedCount・actualCount 集計 |
| U-MDRIFT-004 | `analyzeModuleDrift` (将来 module) | 設計が web/roster/skills を余分列挙 (src 未実在) は drift でない → `orphans=[]`/`ok=true` |
| U-MDRIFT-005 | `loadModuleDocs`+`analyzeModuleDrift` (実 repo CI fail-close ガード) | 実 repo の `src/` 実在 module は全件 architecture §3.1 列挙 (`orphans==[]`) + listedCount≥actualCount。以後 src module を足して設計未列挙だと red |

### §1.16.1 CANDIDATE-U-RETINV (legacy token inventory、FR-026 / AC-036(a))

> ペア = `module-drift.md` §3.2。退役ごとに temp fixture へ token を 1 つ仕込み、担当 check の関数を直接呼んで `ok=false` を確認する (`runDoctor` は呼ばない)。

| U-ID | 対象関数 | DbC oracle |
|---|---|---|
| CANDIDATE-U-RETINV-001 | `analyzeRuntimePortability` (Bun) | `src/` の doc に Bun spawn を 1 件置くと `bun-runtime-spawn` + `ok=false` |
| CANDIDATE-U-RETINV-002 | `analyzeRuntimePortability` (旧 runtime 名・env) | `src/` の doc に旧 runtime の env prefix を 1 件置くと `legacy-runtime-marker` + `ok=false` |
| CANDIDATE-U-RETINV-003 | `loadAssetDriftInput` + `analyzeAssetDrift` (旧 command) | temp repo の agent-memory に旧 runtime の delegation command を置くと `legacy-command-residue` + `ok=false` |
| CANDIDATE-U-RETINV-004 | `loadAssetDriftInput` + `analyzeAssetDrift` (旧 path) | temp repo の prompt template に旧 source repo の path を置くと `legacy-source-path-residue` + `ok=false` |
| CANDIDATE-U-RETINV-005 | `loadAssetDriftInput` + `analyzeAssetDrift` (旧 9-mode) | temp repo の skill に `9-mode` の語を置くと `legacy-runtime-name-residue` + `ok=false` |
| CANDIDATE-U-RETINV-006 | `collectFinalRetirementSurfaceInventory` (Bun 最終撤去) | temp git repo の HEAD に `bin/` 配下の Bun launcher (path のみ候補) を commit すると、surface inventory がそれを `reachable_production` として検出する。さらに収集した inventory を `verifyFinalRetirementSurfaces` に渡し、`reachable_bun_surface` で reject されること (fail-close、L6 §3.2) を検証する |

関連する U-DESIGNDB-R1 と §5 の対応表は [共有 L7](L7-unit-test-design.md) を参照します。

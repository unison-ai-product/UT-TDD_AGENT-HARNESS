---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_layer_gate_transition
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-layer-gate-transition-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2876
owner: PM
---

> **L6 contract marker（v1 と v2 を明示する。v1 と H_move のパス移動のみの挙動は維持する。最終版 v2 のゲート判定は 014〜021、左腕の pair_layers は 022 で検証する）**
>
> | 関数 | Signature | pre | post | invariant | oracle |
> |---|---|---|---|---|---|
> | `scanReferences` → `planReferenceRewrites` → `evaluateStaticGate` / `evaluateRightArmStaticGate` → `loadCompiledRightArmRegistry` → `compileRightArmContract` | `scanReferences({ repo, baseCommit, moves, effectiveTree? }) => ReferenceScan`; `planReferenceRewrites({ hits, moves, resolutions }) => ReferenceRewritePlan`; `evaluateStaticGate(input: StaticGateInput & { hMoveCheck?: HMoveContractCheckInput; hMoveContext?: HMoveEvidenceContext }) => StaticGateResult`; `evaluateRightArmStaticGate(gate, repoRoot, hMoveCheck?) => { passed: boolean; messages: string[] }`; `loadCompiledRightArmRegistry(repoRoot = process.cwd(), sourceText?: string) => CompiledRightArmRegistry`; `compileRightArmContract(raw) => CompiledRightArmRegistry` | 凍結済み Git T0、#2323 が参照する placement move table、正本 v1 contract、FR-066 mapping がある。未解決の reference hit がない | H_move の移動対象・書換先・契約YAMLの読取pathは凍結 move table の実 `from` / `to` のみから導く。H_move は schema v1 のまま保持する。schema v2 の path-only compiler 入力は H_move 契約の一時 copy で作り、schema marker 以外の値を変えない。最終層切替入力は schema v2 とし L0-L14 と G11/G12 の統合を検査する | full vmodel contract は `schema_version` が正確に `ut-tdd.vmodel-contract/v1` または `ut-tdd.vmodel-contract/v2` の場合だけ dispatch する。欠落・空・null・未知 marker は拒否し、v1 branch へ fallback しない。v1 `compileRightArmContract` の入力/出力と `docs/` path 検査は不変。v2 は正規 `docs/` / `dev/docs/` と、path-only旧 topology / 最終 layer topology を各段階で検査する。H_move の doctor/gate 経路も表で契約YAML pathを選び、保存済みpathを一度だけ読み、T0から独立導出した期待値と比較する。新 G8 discrepancy register、新 G9 integration、新 G10 system、新 G11 UX の個別必須条件と、旧 G11/G12 両証跡・L3-L12 正本 pair を保つ。#3026 で旧 G8/G9/G10 manifest の original `gate` identity は維持し、runtime gate dispatch の新 G9/G10/G11 と別フィールドとして扱う | `CANDIDATE-U-LGTRANS-001`〜`009`、`014`〜`022` |
> | 記録が引用した path の実在 | `citedPathExists(repoRoot: string, citedPath: string) => boolean` | `citedPath` は記録の原文の repo 相対 path | `resolveTemplateSourcePath` が返す path が実在すれば真。新旧どちらの配置にも無ければ偽 | 写しは既存の目標構造の行だけから導く。記録の本文を変えない。移動前の結果は不変 | `CANDIDATE-U-LGTRANS-010`〜`013` |

# vmodel 層番号切替と gate 証跡保全 — 機能設計 (Issue #2848)

> draft。切替手順と機械的な拒否境界を先行設計する。既存契約にある技術的な key/path は設計側で決める。承認権限自体を変える必要が生じた場合に限り、上流判断へ戻す。L6/L7 pair の凍結と非著者 review 前に実装へ進まない。

## 1. 既存正本と境界

- `docs/process/vmodel-contract.yaml` は gate ID、required artifacts、approval role、`pair_layers`、evidence の意味を持つ正本である。`loadCompiledRightArmRegistry` は現在 `VMODEL_CONTRACT_PATH` を `docs/process/vmodel-contract.yaml` に固定している。schema v1 の `compileRightArmContract` は現行 v3.1 契約を検査し、`docs/` の厳格な path 検査と出力を変えない。H_move のdoctor/gateでは契約YAML自体の読取pathも凍結 move table から選び、v2分岐で中間入力を検査する。実装する schema v2 分岐が有効になる前に、path-only 移動後の `dev/docs/` path を v1 compiler へ渡さない。
- `dev/docs/process/vmodel-layer-registry.yaml` は FR-066 の v4 L7〜L14 の名称・順序・`v31_layers` bridge・pair 宣言だけを持つ。gate 要件を複製しない。
- FR-066 の凍結対応表と FR-069 が層番号切替の境界である。パス移行 (repository placement) と層番号切替は別の変換段階として扱い、同一操作の暗黙置換にしない。

## 2. 切替入力と順序

### 正本 contract の schema dispatch

正本 `vmodel-contract` の dispatch は `ut-tdd.vmodel-contract/v1` と `ut-tdd.vmodel-contract/v2` の正確な marker だけを受理する。`schema_version` の欠落・空文字・null・未知値はどちらの branch に入る前にも拒否し、不正または未対応の marker を v1 へ fallback してはならない。この規則は `compileRightArmContract` と YAML contract loader 経路に適用する。独立に marker 省略互換を持つ registry-only input は、この正本 contract dispatch の境界外とする。v1 の compiled output は従来どおりで、厳格な `docs/` governance path 制約と L11/L13 pair exception を維持する。

v2 では、宣言された `forward_workflow.pair_reciprocity_exceptions` と `pair_reciprocity_exception_contracts` に含まれる層が一致し、その集合が path-only `[L11,L13]` または final `[L12,L13]` のどちらかでなければならない。宣言と実体の不一致、未知の集合、path-only input への final 専用 `legacy_obligations` の追加は fail-close する。compiler は role から stage を推論せず、v1 へ fallback しない。

### 最終段階のゲート判定の振り分け

Gate consumer は compiler が検証した contract stage から evaluator を選ぶ。compiler は raw v2 layer の role/topology と gate mapping を検証し、runtime dispatch は compiled registry の `contractRevision` と `pairExceptions` から stage を復元する。`CompiledVerificationObligation` に role は無いので、runtime は compiled obligation role を参照せず、gate ID を stage ごとの固定対応表へ照合する。v1 と v2 path-only は既存の gate dispatch を保つ。final v2 は次の対応だけを許す: G8 → 既存 `checkDiscrepancyRegister` を使う新 L8 register gate; G9 → 既存 G8 integration workflow; G10 → 既存 G9 system workflow; G11 → 既存 G10 UX workflow; G12 → 既存 G12 deploy/acceptance validator と nested legacy G11 UAT validator の両方。各 gate の必須証跡は独立して評価する。

Final v2 consumer は contract にない gate、compiler が検証した stage/gate mapping と合わない gate、unknown raw role、未知の right-arm slot key を拒否する。right-arm の slot lookup fallback (`unknown key` を G8 slot として読む) は v1/path-only の現行範囲に限り、final stage では許さない。G8 discrepancy register の読み込み・schema invalid・欠落・`not_ok` は gate failure とし、G8 を integration workflow の結果で代替しない。G12 は top-level の deploy receipt / acceptance results / rollback readiness と nested legacy G11 の UAT manifest・文書・必須 artifact の両方が通過したときだけ成功する。片側だけの成功や片方の実行省略は拒否する。

Final v2 の source evidence identity は runtime dispatch identity と別に保持する。旧 G8 integration の manifest は manifest `gate: G8` / `g8-integration-evidence-v1`、旧 G9 system は `gate: G9` / `g9-system-evidence-v1`、旧 G10 UX は `gate: G10` / `g10-ux-evidence-v1` のまま、新 runtime G9/G10/G11 consumer がそれぞれ評価する。manifest gate 値を runtime key に置換したり、source ID を失って実行 gate と同一視したりしない。

### 中間検査4の実経路と通常経路の分離

中間 path-only 検査は通常の doctor/gate 実行へ自動適用しない。通常実行は `evaluateStaticGate(input)` の既存引数だけを使う。4つの gate 呼出点は現行どおり `readGateAssetText(repoRoot, VMODEL_CONTRACT_PATH)` の結果を `loadCompiledRightArmRegistry(repoRoot, sourceText)` へ明示し、lint 呼出点は `loadCompiledRightArmRegistry(repoRoot)` の既定読取を使う。いずれもschema v1をそのまま compile する。従って v1 の入力・出力、`docs/` のみを許可する検査、L11/L13 例外は維持され、通常 v1 から v2 への自動昇格はない。

#2323 の四段階表の検査4だけが、中間入力を doctor/gate に明示引数で渡す。`HMoveContractCheckInput` は `{ t0Commit: string, moveTableDigest: string, hMoveTreeDigest: string, contractPath: string, sourceBytes: Uint8Array }` とする。`repoRoot`、move table path、move table bytes はこの5 fieldへ加えず、呼出側が照合済みcontextとして束縛する。`HMoveEvidenceContext` を `{ repoRoot: string, moveTablePath: string, moveTableBytes: Uint8Array }` とし、呼出元が実path解決後に作成する。`repoRoot` はH_move checkoutの絶対root、表bytesは凍結表の原本bytesとし、T0 commit・moveTableDigest・hMoveTreeDigest・contractPath/sourceBytesとの照合に失敗、空値、repo外path、表の重複/非一意導出なら拒否する。`evaluateStaticGate({ ..., hMoveCheck, hMoveContext })` は `createHMoveEvidencePathResolver(hMoveCheck, hMoveContext)` を呼び、戻り値を `workflowInput.evidencePathExists?: (path: string) => boolean` として束縛する。`analyzeG8IntegrationWorkflow` / `analyzeG9SystemWorkflow` / `analyzeG10UxWorkflow` から `validateManifest` へ伝搬し、G8はoptionsの `evidencePathExists`、G9/G10は第3引数で渡す。各 `pathExistsInsideRepo(repoRoot, path, evidencePathExists?)` は元証跡pathを受け、resolverが照合済み3-field contextを閉じ込めて、許可prefix照合後に凍結表から移動先（非移動なら元path）を解決する。
検査4の呼出元は検査対象のH_move隔離checkout（対応コードも移動後）を作業treeとし、与えられた T0 commit、実凍結 move table の digest、H_move exact tree の digest を実物から検査し、契約YAMLの `contractPath` と `sourceBytes` がその tree/table から一意に導かれたものと照合してから `evaluateStaticGate({ ..., hMoveCheck, hMoveContext })` を呼ぶ。旧証跡は各G8/G9/G10検査器の許可リスト内にある `dev/tests/` の計3出現を既存sidecarで個別keepし、原本は変更しない。全証跡は元の許可prefixで判定し、凍結表から一意に導く移動先（非移動なら元パス）だけをH_move treeで実在確認する。移動先の直接記述は許可しない。tokens.yaml / ui-standard.md の個別欠落、context不正、経路欠落も拒否する。変更後の `evaluateStaticGate(input: StaticGateInput & { hMoveCheck?: HMoveContractCheckInput })` は G8/G9/G10 の各実分岐へ同じ引数を渡し、`evaluateRightArmStaticGate(gate, repoRoot, hMoveCheck?)` にも渡す。検査4では `hMoveCheck` と `hMoveContext` の両方が必要で、片側のみの指定は拒否する。検査4以外でどちらかが指定された場合も拒否する。中間の `sourceBytes` は H_move tree の契約YAML原文bytesであり、既存 `sourceText?: string` へ渡す値は UTF-8 decode後に YAML parse した一時 copy の `schema_version` だけを v2 にして直列化した文字列である。4つの gate loader call point はこの `sourceText` を第2引数に渡し、lint の `loadRightLungDocDefinitions` も同じ text を `loadCompiledRightArmRegistry(repoRoot, sourceText)` に渡す。通常呼出しは現行引数/読取を保つ。copy は他の field/path を書き換えず、H_move tree・report・commitには保存しない。`compileRightArmContract(raw)` は v1/v2 を marker で dispatch し、v1 branch は変えず、v2 branch は H_move の L0-L14全層定義と現行 L11/L13 pair exception を維持したpath-only形だけを検査する。最終 v2 topology は別段階で検査し、中間 branch に新 L8/L9/L12 の層切替を混ぜない。

実呼出点は `src/gate/static.ts` の G8/G9/G10 分岐 (302/324/346)、`src/gate/right-arm-static.ts` の `evaluateRightArmStaticGate` 内 (1339)、`src/lint/right-lung-doc-governance.ts` の `loadRightLungDocDefinitions` 内 (48) で計5箇所。各 gate 分岐は現在 `loadCompiledRightArmRegistry(repoRoot, readGateAssetText(repoRoot, VMODEL_CONTRACT_PATH))` を呼び、lint は `loadCompiledRightArmRegistry(repoRoot)` を呼ぶ。既存 loader の完全な署名は `loadCompiledRightArmRegistry(repoRoot = process.cwd(), sourceText?: string): CompiledRightArmRegistry`。通常 gate は現在の明示 `sourceText`、lint は既定読取を維持する。検査4では doctor/gate の最上位から `hMoveCheck` を明示的に渡し、gate側は固定 `VMODEL_CONTRACT_PATH` でなく `hMoveCheck.contractPath` の source bytes を渡し、lint側も同じ契約path/sourceを使う。どれかが未伝搬なら検査失敗とする。`canLoadRightLungDocGovernanceInput(repoRoot = process.cwd(), hMoveCheck?)` の契約path `existsSync` と obligation path ごとの `existsSync` は同じ検査入力を使い、`loadRightLungDocGovernanceInput(repoRoot = process.cwd(), hMoveCheck?)` の実読込と一致させる。検査4の変更後は内部の `loadRightLungDocDefinitions(repoRoot, hMoveCheck?)` が loader に `sourceText` を渡す。通常経路の existsSync は現行 `VMODEL_CONTRACT_PATH` と compiled obligation paths の有無を確認する。path選択責務は検査4の呼出元、検証済み source の受渡し責務は各 doctor/gate 呼出元、YAML parse/compile 責務は loader/compiler に限定する。別の loader・恒常的 bridge・disk 上の schema 変更は設けない。

中間経路の拒否条件は一意である。T0/head違い、表 digest 不一致、exact H_move tree 不一致、契約 path が表から一意に出ない、source bytes が選択pathと不一致、許可外参照、移動先直接記述、導出先不存在、tokens.yaml/ui-standard.md個別欠落、不正context、二重変換、入力の5呼出点への伝搬漏れ、または v2 path-only compile 失敗は検査4を失敗させる。通常経路では追加引数、v2 marker、`dev/docs/` path を受け入れない。中間入力を通常呼出しへ流用する場合も拒否する。

### 通常経路で、記録が引用した path の実在を確かめる規則 (#2876)

`.ut-tdd/audit/` と `.ut-tdd/evidence/` の記録は移動せず、本文も書き換えない。記録が引用する旧 path は、移動後にはそのままでは実在しない。そこで通常経路の実在確認は、`join(repoRoot, path)` を直接調べず、新旧の配置を共通処理で解決してから調べる。

- **解決**: `src/shared/design-root.ts` の `citedPathExists(repoRoot, citedPath)` だけを使う。中身は既存の `resolveTemplateSourcePath` (`template-governance-dual-root.md` §2・§3.1: 写した path が実在すればそれ、無ければ元の path) と実在確認である。検査ごとに独自の写しや判定を足さない。
- **使う検査**: `fr-roadmap-coverage`、`cycle-p4-verification`、`l14-close-audit`、`g8-integration-workflow`、`g9-system-workflow`、`g10-ux-workflow` の 6 つ。`validateG8IntegrationEvidenceManifest` を通る G11〜G14 の証跡も同じ規則になる。
- **適用しない例外**: `cycle-p4-verification` が引用する `.ut-tdd/harness.db` は、git で追跡しない再構築可能な生成物なので、本規則の対象にしない。現在の `pathExists` の判定をそのまま保つ。`.ut-tdd/` と `src/state-db/projection-writer.ts` の両方が実在すれば、DB file が無くても実在扱いとし、どちらかが無ければ `missing_evidence_path` とする。例外はこの検査のこの 1 path だけで、`citedPathExists` には入れない。
- **失敗の条件**: 上の例外を除き、どちらの配置にも無い path は、従来どおり各検査の違反にする。G8/G9/G10 の repo 外 path の拒否は、写す前の元の path で判定する。
- **変えないもの**: 許可 prefix は元の path で判定し、移動先 (`dev/docs/` など) の直接記述は許可しない。`evidencePathExists` が渡された検査4では、上の凍結表の resolver だけを使い、本規則を使わない。
- **変換指示で済むもの (実装しない)**: 記録の原文と比べる文字列は、解決表で `keep` にする。対象は、G8/G9/G10 の許可 prefix の `"dev/tests/"` 3 出現 (上記)、`cycle-p4-verification` と `l14-close-audit` が引用を拾う条件の `"dev/tests/"` 各 1 出現、`l14-close-audit` の `REQUIRED_EVIDENCE_BY_ITEM` にある移動対象の path である。拾う条件を書き換えると、旧 path の引用は違反にならず、黙って照合から外れる。

切替入力は、切替前の契約、FR-066 の凍結 mapping、既存 file/reference inventory、path migration の期待結果、切替後 contract candidate とする。順序は次の通り。

1. 切替前 tree の checksum付き inventory を取得する。旧番号を含む contract、evidence、approval receipt、差し戻し先、テンプレート・skill・source・lint・参照を一覧化し、旧 v3.1 contract が通常 compile に通ることを確認する。
2. H_move を作る前に schema v2 対応を実装し、`compileRightArmContract` に version dispatch を追加する。この先行 compiler 実装中も正本 contract は v1 のまま通常 compile を通し、v1 branch の入力、出力、`docs/` のみの path 検査、L11/L13 例外を一切変えない。v2 branch は schema v2 の path-only旧 topology と最終 layer topology を扱う。切替前に両方の入力形と拒否境界を確かめ、対応完了まで H_move を作らない。
3. #2323 が所有する四段階表に従って H_move を作る。H_move は凍結 move table と T0 から codemod が作る exact tree であり、実際の表に載る path `from` / `to` だけを機械的に適用する。現在の production-r2 表の7参照は test-design 5件移動・G11/G13 evidence 2件据置、TPR-079 を含む後続表では同じ7参照すべてが移動する。実際の件数・path は表の行から計算し、固定一覧や別の mapping に置き換えない。層番号、gate、契約 schema、approval、evidence は変更せず、H_move の `schema_version` は v1 のままにする。H_move の doctor/gate経路は契約YAML自体の path も凍結表の行から選ぶ。表の適用後に値をもう一度写し替えてはならず、T0 と表から独立に導いた期待値と H_move の保存値が一度の変換後に一致することを比較する。中間 path-only compiler 検査は、H_move tree の契約YAMLを表から特定した実pathで一度だけ読み、parseした一時 copy の `schema_version` だけ v2 にする。この copy を YAML text として既存 `loadCompiledRightArmRegistry(repoRoot, sourceText?)` の `sourceText` 引数へ渡し、doctor/gateの実経路から `compileRightArmContract` まで通す。他の契約値は H_move の読み取り結果を保ち、`governance_artifact` 等の path は実表の `from` / `to` に一致した値であることだけを照合する。この copy は検証用の純粋な入力であり、H_move の tree・codemod report・commit に書き戻さない。schema v1 の H_move を v1 compiler で通ったと主張しない。実経路が旧固定 `docs/process/vmodel-contract.yaml` を読む、pathを二度書き替える、または純関数だけ通って doctor/gate が落ちる場合は拒否する。
   production-r2 の現測定値は test-design 5件の移動先が `dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md`、`dev/docs/test-design/harness/L10-system/L10-system-test-design.md`、`dev/docs/test-design/harness/L11-ux/L11-ux-validation-test-design.md`、`dev/docs/test-design/harness/L12-acceptance/L12-acceptance-test-design.md`、`dev/docs/test-design/harness/L14-operational/L14-vmodel-engine-swap-operational-test-design.md` で、G11/G13 evidence 2件は `docs/process/evidence/...` 据置である。これは r2 表だけの測定値で、後続表の期待値はその表自身の行から導く。
4. H_move の検証完了後、#2323 の後続段階で層番号と契約を一度に切り替える。最終 schema v2 は新 L8 obligation、旧 L8/G8 integration→新 L9、旧 G9/G10/G11→新 G10/G11/G12、旧 G11/G12→新 L12 の二証跡、L12 exception topology を検査する。新 G8 の `discrepancy_register` は結合結果だけで代替できない。既存 `checkDiscrepancyRegister` が FR-067/AC-080 release 前照合を適用して `ok` を返すことが G8 の1つの合格条件であり、別の二段階条件ではない。新 G11 は旧 G11 の trace/UAT 証跡だけでは通らず、新 G11 固有の UX artifact/evidence が必須である。L12 top-level `pair_layers: [L3]` と L3 reciprocal `[L12]` は保持し、旧 G11 の `allowed_pair_layers` は別の legacy exception としてのみ許す。旧 G11 の trace/UAT obligation は G12 の `legacy_obligations` から参照され、旧 G11 文書・manifest・各必須 artifact の欠落を G12 で拒否する。現行 `compileRightArmContract` が最終 topology を受理するのは v2 branch のみとし、v1 および H_move path-only の入力/出力・`docs/` 制約は変更しない。RACI の現行 G8-G9 統合行は新 G8 discrepancy review と G9 integration に切り直し、G8 の A=tl を保つ。新しい変換器や状態保存の橋渡し機構は追加しない。
5. #2323 の四段階表に従い、H_move と層番号切替後 tree の両方を同じ T0・凍結表から生成して比較する。中間 v2 object はメモリ上だけで検査し、commit対象 tree には含めない。失敗時は変換前 tree へ戻し、部分適用状態を成功扱いしない。

## 3. 旧 G11/G12 と新 L12 の証跡保持

本節に列挙する final-v2 field が L7 の final fixture の定義である。L7 test は既存 v1 contract の copy から開始し、§2 項4 の final role/gate mapping と本節の retained/mapped field を適用して final-v2 fixture を作る。fixture は v1 file を直接 v2 marker に置き換えたものではない。

新 L8 entry は既存 discrepancy register gate の参照として `role: l8_discrepancy_gate`、`pair_layers: [L4,L5,L6]`、`required_artifacts: [discrepancy_register]`、`evidence_families: [DISCREPANCY]`、`exit_criteria: l8_discrepancy_register_ok`、`defect_routing: fix_implementation_or_backfill_design_or_escalate_design_decision`、`approval_role: TL/reviewer`、`verification_issue: #2481`、`governance_artifact: dev/docs/test-design/harness/L7-unit/L7-l8-discrepancy-register-test-design.md`、`case_id_prefix: DSR-`、`evidence_manifest: .ut-tdd/evidence/l8-discrepancy/engine-swap.json` を保つ。既存 `checkDiscrepancyRegister` / `l8-discrepancy-gate` と FR-067/AC-080 を使い、新しい gate や L8 as-built 文書生成は要求しない。#2845 の非必須境界と #2339 の exact frozen head は維持し、既存 #2481 L7 文書への参照更新が必要なら後続 layer-cutover commit で行う。

旧 L8/G8 integration は新 L9/G9 に移す。contract の runtime gate は新 `G9` だが、その正本証跡 manifest の `gate: G8`、`schema_version: g8-integration-evidence-v1`、`evidence_manifest: .ut-tdd/evidence/g8-integration/engine-swap.json` は original G8 provenance として保持する。旧 G9/system は新 G10、旧 G10/UX は新 G11 となり、各 evidence manifest の original `gate` (`G9` / `G10`) と original schema/manifest path は保つ。runtime dispatch gate (new `G9` / `G10` / `G11`) と manifest `gate` field (source G8 / G9 / G10) は別 identity であり、移動だけを理由に manifest の source identity を書き換えない。`integration_manifest`、`integration_results`、`approval_role: QA/TL`、`verification_issue: #1579`、`case_id_prefix: IT-`、その manifest とその他の既存単一値 field を欠落・上書きしない。G11/G12 の移行時は以下の節のとおり、旧 G12 top-level の各 field と旧 G11 nested obligation をそれぞれ保持する。L3-L12 正本 reciprocal pair、旧 G11 由来の exception、`v31_layers` bridge も保全する。`registry pairs: []` を contract の pair_layers に転記しない。

旧 G11 (UAT review) と旧 G12 (acceptance) は切替時に削除・上書きしない。FR-066 bridge では両方が新 L12 に合流するが compiler の L12 entry は各単一値 field を1つしか持てない。二重化を避ける具体案は、新 schema v2 の L12 entry に `legacy_obligations` をネストし、既存 G12 の top-level field は維持し、旧 G11 を1 objectで保持すること。旧 G11 object には `source_gate: G11`, `source_layer: L11`, `verification_issue: #1582`, `governance_artifact: docs/process/evidence/g11-uat-review-design.md`, `evidence_manifest: .ut-tdd/evidence/g11-uat/engine-swap.json`, `case_id_prefix: UAT-`, `required_artifacts: [end_to_end_trace_review, po_uat_decision]`, `evidence_families: [TRACE, UAT]`, `approval_role: PO/TL`, `defect_routing: reverse_to_owning_layer` を残す。G12 top-level は既存 #1583、L12 governance artifact、G12 manifest、`AT-`、`[deploy_receipt, acceptance_results, rollback_readiness]`、`[AT, DEPLOY]`、`PO/TL`、rollback routing を保つ。単一の新 L12 gate では両方の artifact/approval/evidence family が必須であり、どちらか欠けたら通さない。新規の別台帳ではなく正本 contract の1 entry内で保持する。

pair reciprocity exception も v2 で明示的に移す。旧 G12/L12 の正本 `pair_layers: [L3]` と、左腕 L3 の reciprocal `[L12]` は新 L12 contract にそのまま保つ。registry の `pairs: []` は FR-066 が明記した formal pairs だけの表であり、contract の pair_layers 正本ではない。v3.1 の L11 exception は新 L12 の cross-layer trace/UAT aggregation に対応するため `pair_reciprocity_exceptions: [L12, L13]` とし、L12 exception の `allowed_pair_layers: [L1,L3,L4,L5,L6,L7]` と理由を保つ。これは旧 G11 由来の exception 範囲であって L12 formal `pair_layers` ではない。v2 compiler は既存 v1 の strict equality・L11/L13 固定を維持しつつ、v2 では L12 exception の allowed set が L12 contract pair_layers `[L3]` と異なることだけを legacy G11 cross-layer exception として認める。L13 exception は現行どおり。既存 v1 input/output は不変。

### 左腕 L2・L4・L5・L6 の pair_layers

右腕の層番号を振り直すと、左腕の相手の番号も変わる。最終 schema v2 の contract では、左腕の `pair_layers` を次のとおり移す。`pair_reciprocity_exceptions` の L12・L13 を除く全層で、`pair_layers` は相互に一致しなければならない。この一致は例外の追加で代えない。

| 左腕 | v1 | v2 | 根拠 |
|---|---|---|---|
| L2 | `[L10]` | `[L11]` | registry の `left_arm_pairs` に L2 の行は無いので導出する。v1 の L2 の相手は v3.1 の L10 (UX) であり、§3 のとおり旧 G10/UX は新 G11 になる。registry の L11 も `v31_layers: [L10]` を持つ |
| L4 | `[L9]` | `[L8, L10]` | registry の `left_arm_pairs` の L4 `[L10, L8]`。v3.1 の L9 (system) は新 L10、L8 は §3 の新 L8 の `[L4, L5, L6]` との相互 |
| L5 | `[L8]` | `[L8, L9]` | registry の `left_arm_pairs` の L5 `[L9, L8]`。v3.1 の L8 (integration) は新 L9、L8 は新 L8 との相互 |
| L6 | `[L7]` | `[L7, L8]` | registry の `left_arm_pairs` の L6 `[L8]` を追加する。L7 との正本の pair は L7 側の `[L6]` と相互なので保つ |

右腕は、旧 L8・L9・L10 の `pair_layers` がそのまま新 L9 `[L5]`・L10 `[L4]`・L11 `[L2]` へ移る。L3・L12 の正本 pair は変えない。v1 の contract と v1 compiler の入力・出力は変えない。

## 4. rollback と互換 bridge

切替前 v3.1 contract と証跡は既存 Git T0/tree history に保持し、切替後 tree から既存 move table の逆引きで切替前 path を復元する。逆引きが非一意、参照先欠落、digest不一致なら rollback-ready としない。新たな manifest / signature / retention store は追加しない。移行後も `v31_layers` bridge は凍結表どおり各 v4 層の旧層対応を保持する。v1 `compileRightArmContract` の入力/出力と厳格な path check は不変である。H_move の path-only 契約は v1 として通常 compile せず、§2 の一時 v2 input でだけ検査する。新しい保存 bridge や永続的な変換状態を設けない。

## 5. 実装時の変更と判断境界

- 実装順は §2 のとおり、v1 compiler を保ったまま v2 version dispatch と path-only旧 topology対応を先行し、その後に H_move を生成・照合し、最終 layer mapping を適用する。v2 は G8 discrepancy register gate、旧 G11 nested evidence、L12 pair exception、実表で許可された `dev/docs/` path を扱う。v1 正本の出力は不変。外部台帳・署名・新 as-built 生成器は作らない。
- 新 L8 承認主体は Control 決定 `TL/reviewer` (G8 の A=tl、別 family reviewer) とする。現行 G8-G9 複合 RACI 行を G8 discrepancy review と G9 integration に分け、G8 の A=tl を保つ。
- as-built の生成は FR-067 によりリリース前照合の範囲であり、1.0.0 では新しい as-built 生成要求を追加しない。G8 は既存 discrepancy register の `ok` を検査する。

本PRでは設計 pair のみ変更し、source / contract YAML / registry YAML / RACI は変更しない。これらの実装反映は L6/L7 凍結後の別作業で行う。

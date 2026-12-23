---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_template_governance_dual_root
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-template-governance-dual-root-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2876
updated: 2026-12-22
---

> **L6 contract marker**: issue #2876 の束 A5 の契約である。配布 template の source、asset-drift が読む skills・prompts の root、governance の file を、#2237 工程④ (移動) の前後の両方の配置で同じ件数・同じ結果で読むための規則を定める。`vmodel-root-dual-candidate.md` §1 が「別の契約」として対象外にした部分を本書が持つ。oracle (CANDIDATE-U-TGROOT-001〜) は `dev/docs/test-design/harness/L7-unit/L7-template-governance-dual-root-test-design.md` が固定する。実装は本書の凍結後に別 PR で行う (設計の PR と code の PR を分ける)。

# 配布 template・asset root・governance の新旧両配置対応 — 関数設計 (issue #2876 A5)

## 1. 目的と範囲

移動表の行 (`src/schema/file-placement-table.ts` の `TARGET_PLACEMENT_ROWS`) は、次の器を dir としては持たないか、file 単位で中身を移す。そのため codemod は、器を指す文字列 (`"docs/templates/vmodel/"`、`"skills"`、`join("docs", "templates", "prompts")`、`"docs/governance"`) を書き換えない (全数走査: `C:/dev/ut-audit-20261217/trial-19-claude-segmented-join-sweep.md` §3)。

| 旧配置 | 新配置 | 行 |
| --- | --- | --- |
| `docs/templates/vmodel/L<n>-*.md` | `product/parts/templates/design/` と `product/parts/templates/test-design/` (層番号の振り直しあり。例: `L8-integration-test-design.md` → `test-design/L9-integration-test-design.md`) | TPR-060〜074 (layer-files) |
| `docs/templates/vmodel/README.md`・`optional/`・`review-examples/` | `product/parts/templates/README.md`・`optional/`・`review-examples/` | TPR-076〜078 |
| `product/parts/templates/github/` | `product/parts/templates/github/` | TPR-003 |
| `skills/` | `product/parts/skills/` | TPR-001 |
| `docs/templates/prompts/` | `product/parts/templates/prompts/` | TPR-004 |
| `docs/governance/` | `dev/docs/governance/` (`candidates/v4-roadmap/migration/` は keep で残る) | TPR-020 |

旧 root は移動後も残る (`docs/templates/adapter`・`docs/templates/ops-controls` は TRN-011/012 で残り、`docs/governance/candidates/v4-roadmap/migration/` も残る)。`existsSync(旧root)` は真のままで、読む件数が黙って 0 件に減るか、ENOENT で落ちる。

実測 (origin/main 44283778f):

- `vmodel-template-writer.ts:12-14` は source 実行で `join(repoRoot, "docs/templates/vmodel/<file>")` を読む。移動後は ENOENT で落ちる。
- `dev/scripts/build-node.mjs:44-58` は `git ls-files docs/templates/vmodel` から alias を作る。移動後は alias が 0 件になり、bundle の `require("ut-tdd-vmodel-templates/...")` が解決できずに落ちる。
- `asset-drift.ts:88-103` は `skills` が無ければ `docs/skills` を読む。移動後は skill 0 件、prompt 0 件で黙って通る。
- `pack-build-inputs.ts` は C1 名を移動表の行で写す resolver (`createPackSourceMappingResolver`) を既に持つ。git の追跡 path 全件を `placedAuthoringSourcePath` で写した tree でも `selectPackBuildInputs` は `ok: true`、入力 52 件 (移動前と同数) で、template の source は全て `product/parts/templates/` を指す。

対象外:

- consumer へ届く名前。C1 名 (`docs/templates/vmodel/<file>`、`docs/governance/vmodel-document-catalog.md`) と bundle の alias 名 (`ut-tdd-vmodel-templates/<file>`、`ut-tdd-vmodel-document-catalog`) は変えない。`vmodel-template-assets.ts` は alias 名だけを使うので変えない。
- V-model の層 root (`vmodel-root-dual-candidate.md` が持つ)。
- 設計書保護 gate の保護 path (`PROTECTED_PATH_PREFIXES`)。
- 移動しない path (`docs/templates/adapter`、`docs/templates/ops-controls`、`docs/adr`)。
- 移動後に旧配置の候補を外す片付け。移動の後の別 PR で行う。

## 2. 共通の規則 (決定 1)

- 新配置を先に試し、無ければ旧配置を使う。両方に実在するときは新配置を採る (`vmodel-root-dual-candidate.md` §2 と同じ向き)。どちらにも無ければ旧配置の path を返し、呼び出し側の既存の失敗 (ENOENT・理由コード) をそのまま出す。
- 新配置の path は既存の行だけから導く。file 単位は `placedAuthoringSourcePath` (`src/shared/design-root.ts`)、dir 単位は §4.1 の関数で引く。呼び出し側に `"product/parts/..."` や `"dev/docs/..."` の固定文字列を書かない。新しい設定ファイル・環境変数・移動表の JSON の読み取りを足さない。
- 例外: `pack-build-inputs.ts` は両方に実在するとき `pack_build_input_mapping_duplicate` で止める (`pack-build-inputs.md` の既存の契約)。release の入力は一意でなければならないため、本書はこれを変えない。

## 3. 配布 template の source (決定 2)

### 3.0 GitHub CI policy と setup template の source root (TPR-003)

`product/parts/templates/github/` は product placement table で `product/parts/templates/github/` に移動する。`docs/templates/adapter/` は TRN-011 で旧位置に残る。source checkout の読み手は旧 root の存在だけで探索を終えず、次の規則で file ごとに入力を解決する。

- CI policy の GitHub template 候補には source・Pack の両 profile とも C1 path `product/parts/templates/github/...` を含める。`runtimeProfile === "source"` のときだけ `resolveTemplateSourcePath` を使って配置表の新 root を候補にし、Pack profile では C1 候補を維持して `product/parts/...` を候補に加えない。runtime workflow と source-only attestation workflow の条件は変えない。
- `loadTemplates` は存在する `BUILTIN_GITHUB_TEMPLATES` を基底とする。`isHarnessSourceCheckout(repoRoot)` が真のときだけ、GitHub templates の root を `placedRootDir("product/parts/templates/github")` で解決する。同一 key が新旧両配置にある場合は新配置の内容を選び、新配置だけ・旧配置だけの key もそれぞれ採る。root の走査順は契約しない。adapter templates は TRN-011 の旧 root を維持する。非 source checkout では配置表上の source root を探索しない。実在する consumer 独自 docs template は同一 key の builtin を上書きする。
- source の `GithubWorkflowDoc.file` は C1 の論理識別子を維持する。新配置から内容を読んだ場合も `product/parts/templates/github/...` を返す。これは診断・違反報告 path と既存 consumer contract の識別子であり、実ファイル所在は解決関数の内部で使う。
- 新 root に無い key は旧 root、双方に無ければ存在する builtin が供給する。loader は template 欠落で新しい拒否を行わない。必要な移行対象集合の減少は、L7 の独立期待値との比較で検出する。
- 旧 root に無関係な file だけが残り、新 root から必要 key が欠落しても loader は拒否しない。欠落検出はテストが独立に固定した期待 key・content・role/profile と比較して行い、builtin へのすり替わりも同じ比較で検出する。導入先の出力 path は変更しない。

この規則は #2876 の配置移行を source checkout の template 読込へ適用する。L7 `CANDIDATE-U-TGROOT-009` が旧/新混在、完全移行、template 減少、Pack consumer 偽 product tree を対照する。

### 3.1 file 単位の解決

`src/shared/design-root.ts` に次の 2 関数を足す。

- `selectTemplateSourcePath(c1Path: string, exists: (path: string) => boolean): string`。`placed = placedAuthoringSourcePath(c1Path)` が `null` でなく `exists(placed)` が真なら `placed` を、それ以外は `c1Path` を返す。
- `resolveTemplateSourcePath(repoRoot: string, c1Path: string): string`。`exists` を `existsSync(join(repoRoot, path))` として上を呼ぶ。

### 3.2 呼び出し側

- `src/setup/vmodel-template-writer.ts`: source 実行で読む 3 種 (`PORT_INDEX_PATH`、`DOCUMENT_CATALOG_PATH`、`TEMPLATE_ROOT` + file) の path を `resolveTemplateSourcePath` で解決してから読む。bundle 実行 (埋め込み asset) の経路、書き出し先、`subjectId` とエラー文の path (C1 名) は変えない。
- `dev/scripts/build-node.mjs`: template と catalog の alias を、C1 名の一覧 (`VMODEL_TEMPLATE_C1_NAMES` と `docs/governance/vmodel-document-catalog.md`) と `git ls-files` の全 path を `resolvePackBuildInputMappings` (`src/setup/pack-build-inputs.ts`) に渡して作る。alias 名は C1 名から、実 file は `sourcePath` から作る。`ok: false` なら理由を出して build を止める。`git ls-files docs/templates/vmodel` の接頭辞による選択は除く。これで build と pack の入力の選択規則が 1 つになる。
- `src/setup/pack-build-inputs.ts`: 変えない (§1 の実測)。
- `dev/tests/distribution-acceptance.test.ts:360-378` (build-node の写し): build-node と同じ関数で alias を作るように直す (#2876 の A4 から本書へ回した項目)。

## 4. asset-drift の root (決定 3)

### 4.1 dir 単位の写し

`src/shared/design-root.ts` に `placedRootDir(oldRel: string): string | null` を足す。`TARGET_PLACEMENT_ROWS` のうち、path 形の行で `source === "<oldRel>/"` のものがちょうど 1 つあれば、その `target` から末尾の `/` を外して返す。無いか 2 つ以上なら `null` を返す。`skills/` は `classifyTargetPlacement` で `outside-governed` になり `placedAuthoringSourcePath` では引けない (実測) ため、行を直接引く。

### 4.2 root の選択

- skills の root: 候補 `[placedRootDir("skills"), "skills", "docs/skills"]` (`null` は除く) を先頭から試し、最初に実在するものを採る。どれも無ければ `docs/skills` (現在と同じ)。
- prompts の root: 候補 `[placedRootDir("docs/templates/prompts"), "docs/templates/prompts"]` から同じ規則で選ぶ。どれも無ければ旧配置。
- `loadAssetDriftInput` は選んだ root を読む。asset の `path` は実 file の repo 相対 path にする。`enrolledRootCount` は選んだ root で数える。`empty-docs-skills` の違反の `path` は選んだ skills の root にする (どの skills root も無いときは `docs/skills`)。
- 判定 (`analyzeAssetDrift`) の規則は変えない。enrolled root (agent・skills・prompts の root のうち実在するもの) が 0 件なら違反なしで通る既存の規則もそのままである。そのため `empty-docs-skills` は、skills の root が無く agent か prompts の root がある repo で `analyzeAssetDrift(loadAssetDriftInput(repoRoot))` を呼んだときに出る。

## 5. governance の file (決定 4)

- 単一 file: `dualRootDirs("docs/governance")` の候補のうち実在する方を読む (A3 の `resolveDualRootFile`)。TPR-020 は file 単位で移すので、移動の前後とも file はどちらか一方にしか無い。順は既存 helper に従い、本書では変えない。
- 木全体: `listDualRootFiles` と `unionDualRootDocs` (A2)。docs 全体の scan: `docs`・`dev/docs`・`product/parts` を root にする (A3)。
- 配布 template が読む catalog は §3 で解決する。`dev/scripts/build-node.mjs:36-41` の alias (oracle baseline、bun-debt allowlist) と gate asset の path は path 全体の文字列なので、codemod が書き換える。本書の対象外である。

## 6. 不変条件

- 移動前の source repo では、全ての C1 名が旧配置の path に解決し、build の alias の集合、pack の入力、asset-drift の件数と違反は現在と同じである。
- 移動後の配置 (旧 root の残り file を含む) でも、上の件数と alias の集合 (C1 名の集合) は移動前と同じである。
- 写しの正本は既存の行だけである。

## 7. 関数の契約 (DbC)

| 関数 | signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| template の source | `selectTemplateSourcePath(c1Path, exists) => string` | `exists` は副作用を持たない | 写した path が実在すればそれ、無ければ `c1Path` | 写しは `placedAuthoringSourcePath` だけ | CANDIDATE-U-TGROOT-001 |
| template の書き出し | `writeVModelTemplates` (source 実行) | なし | 旧配置と移動後の配置で、書き出す path と内容が同じ | 書き出し先と C1 名は不変 | CANDIDATE-U-TGROOT-002 |
| build と pack の入力 | `resolvePackBuildInputMappings` (build-node から呼ぶ)、`selectPackBuildInputs` | `treePaths` は追跡 path | 旧配置と移動後の tree で、C1 名の集合と件数が同じ。移動後の source に `docs/templates/vmodel/` が無い | 選択規則は 1 か所 | CANDIDATE-U-TGROOT-003、CANDIDATE-U-TGROOT-004 |
| dir の写し | `placedRootDir(oldRel) => string \| null` | なし | path 形の行がちょうど 1 つならその target、それ以外は `null` | 行の定数だけを読む | CANDIDATE-U-TGROOT-005 |
| asset の root | `loadAssetDriftInput(repoRoot)` と `analyzeAssetDrift(loadAssetDriftInput(repoRoot))` | なし | 旧配置と移動後の配置で、件数・root 数・違反が同じ。両方あれば新配置 | 判定規則は不変 | CANDIDATE-U-TGROOT-006、CANDIDATE-U-TGROOT-007 |
| 実 repo | 上の各関数 | HEAD snapshot root | C1 名が全て実 file に解決し、skill が下限以上ある | root の文字列を test に書かない | CANDIDATE-U-TGROOT-008 |
| GitHub/setup template source root | `loadGithubCiPolicyDocs`、`loadTemplates` | source と Pack consumer の repo root | role/profile/key と C1 診断識別子を保つ。source は新配置を優先し、file 単位で旧配置へ fallback。Pack は偽 product tree を無視し、builtin / consumer docs の優先を保つ | 旧 template だけ/新だけ/双方/欠落と Pack の配置を分けて選択 | CANDIDATE-U-TGROOT-009 |

---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_vmodel_root_dual_candidate
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-vmodel-root-dual-candidate-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2876
---

> **L6 contract marker**: issue #2237 工程④ (移動) の前に、V-model の root 解決を移動前と移動後の両方の配置で正しく動かす契約である。`src/shared/design-root.ts` の候補列と、harness 分岐の判定と、path の正規化と、`l6-completion` が読む L7 test-design の置き場 (§4.2、#2876) と、root 全体を読む検査が旧 root の残置文書を含める規則 (§4.3、#2876) を定める。oracle (CANDIDATE-U-VROOT-001〜) は `dev/docs/test-design/harness/L7-unit/L7-vmodel-root-dual-candidate-test-design.md` が固定する。実装は本書の凍結後に別 PR で行う (設計の PR と code の PR を分ける)。

# V-model root の新旧両配置対応 — 関数設計 (issue #2237)

## 1. 目的と範囲

工程④の移動表 (`docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json` と、それを `base_commit` で作り直した 327 行の表) は、`docs/design/harness` と `docs/test-design/harness` を dir としては持たない。中身を 1 件ずつ `dev/docs/design/harness/...` と `dev/docs/test-design/harness/...` へ移す。このため codemod は、器の dir を指す root の文字列 (`"docs/design/harness"` など) を書き換えない。

移動後も旧 root は消えない。移動表で移らない file が残るためである (実測: `docs/design/harness` に v3.1 の番号の dir の `L10-ux/visual-design.md` の 1 件、`docs/test-design/harness` に 2 件)。現在の `resolveVModelRoots` は旧 root の実在だけで root を選ぶ。移動後は、ほぼ空の旧 root を選んで読む。検査は失敗せずに対象 0 件で通り、保護と分類が黙って無効になる。

移動の PR に手編集の commit を足すことはできない。#2238 の検証器は、最終 HEAD の tree 全体を機械生成の tree と比べるためである。そこで本書は、移動の前に root 解決を新旧両配置に対応させる。移動 PR では root 解決の code を書き換えない。

対象外:

- consumer へ配る path と file 名の決定。catalog の `authoring_source_path` の列は consumer に届く名前 (L8 など) のまま変えない (2026-12-17、advisor Fable の判断、案 A)。consumer の配置へ写す規則 (`resolveAuthoringSourcePath` の consumer root と旧 harness root での結果) は本書で変えない。変えるのは、新 harness root が選ばれたときに、その列から harness 自身の実 file へ届く経路だけである (§4.1)。
- 配布 template の source を読む側 (`src/setup/vmodel-template-writer.ts`・`vmodel-template-assets.ts`・`scripts/build-node.mjs`) の両配置対応。別の契約と別の PR で扱う。
- 設計書保護 gate の保護 path (`PROTECTED_PATH_PREFIXES`)。`design-protection-diff-gate.md` §3.1 と `placement-guard.md` §5 が「切り替えの PR で定数と表を同じ変更で直す」と定めており、移動 PR に手編集を足せない方針と食い違う。これらの契約の改訂として別に扱う。
- 器の root を直接読むほかの loader (`docs/governance`、`docs/templates/{github,prompts,vmodel}` など)。これらは本書と同じ「新 root 優先、旧 root へ fallback」の型で、別の契約として扱う。
- 移動後に旧 root の候補を外す片付け。移動の後の別 PR で行う。

## 2. 候補列 (決定 1)

`src/shared/design-root.ts` の候補列を次の順にする。最初に実在した root を採る規則 (`firstExistingRoot`) は変えない。

| 種類 | 候補 (先頭から順に試す) |
| --- | --- |
| design | `dev/docs/design/harness` → `docs/design/harness` → `docs/design` |
| test-design | `dev/docs/test-design/harness` → `docs/test-design/harness` → `docs/test-design` |

- 移動前の source repo には `dev/docs/...` が無いので、結果は現在と同じ `docs/design/harness` と `docs/test-design/harness` になる。
- 移動後の source repo では `dev/docs/...` が実在する。旧 root に file が残っていても、新 root が選ばれる。
- consumer の repo は `dev/docs/design/harness` を持たないので、結果は現在と同じ `docs/design` と `docs/test-design` になる。
- 新 root を旧 root より先に置く。逆の順では、移動後に旧 root の残り file だけを読む (§1 の問題が残る)。
- 候補列の正本は本関数 1 か所とする。呼び出し側に root の文字列を書き足さない。

## 3. harness 分岐の判定 (決定 2)

現在、harness 分岐は `resolveDesignRoot(repoRoot) === "docs/design/harness"` という文字列の一致で決めている (`src/gate/static.ts:318`、`:340`、`src/lint/g1-trace.ts:165`、`src/lint/g3-trace.ts:255`)。新 root が選ばれると、この一致は偽になり、harness 自身が consumer 分岐で検査される。

- `src/shared/design-root.ts` に述語 `isHarnessDesignRoot(designRoot: string): boolean` を足す。`dev/docs/design/harness` と `docs/design/harness` のときだけ真を返す。
- 上の 4 か所の文字列一致を、この述語に置き換える。移動前は `docs/design/harness` だけが現れるので、分岐の結果は変わらない。
- 分岐の規則 (root の layout だけで決め、文書の中身・PLAN の有無・profile では決めない) は `consumer-trace-gates.md` §3 のままとする。変わるのは判定の書き方だけである。

## 4. path の正規化 (決定 3)

`canonicalizeVModelPath(path)` は、harness の path を consumer の形 (`docs/design/...`、`docs/test-design/...`) へ正規化する。現在は `docs/(design|test-design)/harness` だけを外す。

- 先頭の `dev/` を任意として受け付ける。`dev/docs/design/harness/L1-x/y.md` は `docs/design/L1-x/y.md` になる。
- 旧 root の path と consumer の path の結果は変えない。
- `dev/` の後が `docs/(design|test-design)/harness` でない path は変えない (例: `dev/docs/governance/...`)。

### 4.1 catalog の path から harness の実 file へ (決定 5)

catalog (`dev/docs/governance/vmodel-document-catalog.md`) の `authoring_source_path` は consumer に届く名前のまま残る (§1)。移動後の harness では、その path に file が無い。test-design は層 dir の下へ移り、層番号も変わる (例: v3.1 の配置の `docs/test-design/harness/L8-integration-test-design.md` → `dev/docs/test-design/harness/L9-integration/L9-integration-test-design.md`)。接頭辞の付け替えだけでは届かない。

- `src/shared/design-root.ts` に純関数 `placedAuthoringSourcePath(path: string): string | null` を足す。既存の目標構造の行 (`src/schema/file-placement-table.ts` の `TARGET_PLACEMENT_ROWS`・`TRANSITIONAL_PLACEMENT_ROWS`・`PRODUCTION_ROW_IDS`) を、既存の `classifyTargetPlacement` (`src/restructure/target-placement.ts`) の `suggestedPaths` で引く。行がちょうど 1 つの移動先を示すときだけ、その path を返す。`#` 以降の anchor は外して引き、結果に付け直す。移動先がない path、または移動先が 2 つ以上の path には `null` を返す。移動先がない path の例は、経過措置にある `docs/adr/` 配下や、既に目標位置にある `dev/docs/process/` 配下である。
- 本関数は既存行から結果を導くため、行の追加・退役に伴って結果も変わる。#2412 の TPR-079 (`docs/process/` → `dev/docs/process/`) 採用前は `docs/process/evidence/g11-uat-review-design.md` に移動先がなく `null` だった。採用後は `dev/docs/process/evidence/g11-uat-review-design.md` を返す。G13 の process evidence も同じ行で写す。catalog に記録された consumer 向け path 自体は変えない。
- `resolveAuthoringSourcePath(repoRoot, path)` は、新 harness root (`dev/docs/design/harness`) が選ばれたときだけ、`placedAuthoringSourcePath` の結果を返す。TPR-079 の採用後、新 root では G11/G13 の catalog path を `dev/docs/process/evidence/...` へ解決する。`null` なら、従来どおり root の付け替え (`docs/design/harness` → 選ばれた design root、test-design も同じ) で写す。それ以外 (移動前の source repo と consumer の repo) の結果は現在と変えない。
- 写しの規則は上の行だけから導く。移動表の JSON、新しい設定、file 名の対応表を足さない。
- catalog の path と実 file の path を完全一致で比べる箇所は、catalog の path と、その `placedAuthoringSourcePath` の両方を対象に入れる。対象は `analyzeDesignDocCrossIntegrity` (`src/state-db/spec-ir-projections.ts`。一致が 0 件になると検査の対象が 0 件で通る) と、disposition の target 解決の registry (`src/disposition/adapters/tracked-target-registry.ts`。catalog の path が追跡されず、写した path が追跡されているときだけ、catalog の path を写した path への別名として足す)。移動前は写した path が存在しないので、どちらも結果は変わらない。

### 4.2 `l6-completion` が読む L7 test-design の置き場 (決定 7、#2876)

L7 の文書は、移動表の行 TPR-030 で `docs/test-design/harness/` の直下から `dev/docs/test-design/harness/L7-unit/` へ移る。root を付け替えて直下を読むだけでは 1 件も読めない (実測: 209 件 → 0 件)。codemod もこの列挙と判定を書き換えない。

- **置き場は 2 形だけ**: 旧配置 `docs/test-design/harness/` の直下と、新配置 `dev/docs/test-design/harness/L7-unit/` の直下の `L7-*.md` とする。再帰はしない。別の層の dir、新 root の直下、これらの下位の dir にある file は、L7 の対として認めない。
- **3 点を同じ集合で決める**: 実 file の列挙、L7 文書の適格性の path 条件、`pair_artifact` の path 条件は、同じ 2 形を使う。frontmatter の条件と逆参照の規則は変えない。
- **導出**: `src/shared/dual-root-docs.ts` の `layerFileDirs(oldRel, layer)` が、新配置の dir を移動表の行 (`TARGET_PLACEMENT_ROWS` の layer-files の行) から引く。当たる行が 0 件でも 2 件以上でも例外にし、片方の配置を黙って落とさず、複数の候補から一つを勝手に選ばない。照合する行は第 3 引数で渡せる (省略時は `TARGET_PLACEMENT_ROWS` の `dev/docs/` の行)。本番の呼び出しは省略する。
- **列挙する範囲**: 2 形のうち実在する dir を全て読む。どちらも無ければ、解決した test-design root の直下を読む (consumer の現在の結果を変えない)。
- **0 件と欠落**: L7 が 0 件のとき、または対の文書が無いときは not-ready とする。旧配置の path を指したままの `pair_artifact` も、そこに file が無ければ対なしとする。
- **新旧の両方に同じ文書がある場合**: 既存の `unionDualRootDocs` の契約に従う。文書 ID (`placedDocId`) が同じで内容が違えば例外 (`dual_root_doc_conflict`) とし、doctor は violation にする。内容が同じなら同じ文書とみなして許し、`pair_artifact` がどちらの path を指しても対とする。`unionDualRootDocs` は移動の前後を区別しないので、この検査も区別しない。
- **正式な変換の後の重複**: 内容が同じでも、旧 root に残った現役文書は許さない。これは本検査ではなく、旧 root の残留を登録済みの集合と照合する既存の検査が拒否する (`doctor-test-design-naming-root.md` §3 の `tdn.root_layout_residual_invalid` と、#2339 `checkPostMoveProtectionReady` の条件 4)。規則をここに複製しない。
- **前提 (L6 の側)**: 変換は全件を一度に移す。L6 文書は §2 で選んだ 1 つの design root だけから読むので、L6 が新旧に分かれて残ると、旧側は本検査の対象から外れる。分かれた状態は本検査では検出せず、④-C の前後の件数と文書集合の比較 (`restructure-codemod.md` §9 検査 3) で検出する。

### 4.3 旧 root に残す文書を、root 全体を読む検査の対象に含める (決定 8、#2876)

移動先が未決の文書は、経過措置の行 (`TRANSITIONAL_PLACEMENT_ROWS`、`target-placement-registry.md` §4) によって旧 root に残る。`.md` は `docs/design/harness/L10-ux/visual-design.md` (TRN-015) と `docs/test-design/harness/proposal-document-coverage-routing.md` (TRN-013) の 2 件である。新 root だけを読むと、この 2 件は検査から黙って落ちる (実測: 移動前の main `11f103672` で 438 件、その仮変換で 436 件)。移動表の漏れではないので、行は足さない。移動指示の解決表でも直らない。root は文字列の参照ではなく、実在の判定で選ばれるためである。

- **対象の判定**: `src/shared/design-root.ts` に純関数 `isVModelDocPath(path, root)` を足す。`root` の下の path なら真を返す。`root` が新 harness root のときだけ、対応する旧 harness root の下にあり、経過措置の行に当たる path も真とする。行の `path` が `/` で終わればその配下、そうでなければ完全一致で当てる。
- **登録済みだけを足す**: 移動先の行に当たらないだけの文書は足さない。旧 root に取り残された移動対象と、どの行にも当たらない文書は、これまでどおり読まない。その残留は、残留を登録済みの集合と照合する既存の検査が拒否する (`doctor-test-design-naming-root.md` §3、`placement-guard.md` の条件 4)。経過措置の行が消えれば、code を変えずに対象から外れる。
- **root ごとに決める**: design と test-design は別々に解決されるので、それぞれの root で判定する。
- **列挙**: 同じ file に `listVModelDocPaths(repoRoot, root)` を足す。`isVModelDocPath` が真になる実在の `.md` を再帰で集め、repo 相対 path の昇順で返す。残置文書は旧 root の path のまま返し、新 root の path に書き換えない。`.yaml` の残置 (TRN-014) は、固定の path で読む別の検査が扱うので含めない。
- **使う箇所**: root 全体を再帰で読む次の読み手は、個別の走査をやめて `listVModelDocPaths` を呼ぶ。`loadGateConfirmDocs`、`loadPairDocs`、`loadDocSplitSources`、`loadSpecIrSources`、`loadPlaceholderDepsDocs`、`loadSubDocSchemaIntegrityInput`、`loadSubDocSectionStructureInput`。
- **種別**: doc-split の `classifyDoc` は、対象かどうかを `isVModelDocPath` で決める。残置文書は `layer-doc` になる。`l6-topic` の dir の条件は選ばれた root だけで判定する。`baseline-conflict.ts` の対象の判定は `classifyDoc` を使うので、同じ集合になる。
- **層の到達判定**: `screen-impl-pair-freeze.ts` の `next_pair_freeze` は、root の直下の `L<n>-*` を見る。今の値は `L10` なので、移動後は v3.1 の番号の dir `L10-ux/` を見つけられず、文書が `confirmed` になっても到達と判定しない。`listVModelDocPaths` の path を、属する root からの相対 path にして先頭の dir を照合する。
- **変えないもの**: `resolveVModelRoots` が root を 1 つずつ返す契約 (§2) と、特定の層だけを読む検査 (§4.2 を含む)。

## 5. 実 repo の非空保証 (決定 4)

root の候補を足しても、選ばれた root が空なら検査は 0 件で通る。これを防ぐため、実 repo を読む test を 1 本置く。

- `resolveVModelRoots(repoRoot)` が返す 2 つの root について、directory が実在し、配下 (再帰) の `.md` が下限以上あることを確かめる。
- 下限は design・test-design とも 150 件とする (実測: 2026-12-17 の `origin/main` で、design 208 件、test-design 207 件の `.md`。移動後の新 root は design 207 件)。下限を超えて減らす変更は、この test の改訂を伴う。
- root の文字列を test に書かない。解決した root を読むので、同じ test が移動の前後で通る。移動後に旧 root (残り 1〜2 件) を選んだ場合は、この test が失敗する。
- catalog の全行について、`resolveAuthoringSourceAbsolutePath(repoRoot, authoring_source_path)` の `#` より前が、実 repo の file として実在することを確かめる (決定 6)。移動前は旧 path で、移動後は §4.1 の写しで通る。どちらかが壊れると失敗する。

## 6. 不変条件

- 移動前の source repo と consumer の repo で、`resolveVModelRoots`・`resolveDesignRoot`・harness 分岐・`canonicalizeVModelPath` の結果は変わらない。
- 候補列と harness root の集合の正本は `src/shared/design-root.ts` だけである。
- 移動前の source repo と consumer の repo で、`l6-completion` が読む L7 の集合と判定の結果は変わらない (§4.2)。
- 移動前の source repo と consumer の repo で、§4.3 の読み手が読む文書の集合と判定の結果は変わらない。
- 新しい設定ファイル・環境変数・移動表の読み取りを足さない。§4.1〜§4.3 が読むのは既存の目標構造の行 (code の定数) だけである。

## 7. 関数の契約 (DbC)

| 関数 | signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| root の選択 | `selectVModelRoots(exists: (path: string) => boolean) => VModelRoots` | `exists` は副作用を持たない | design と test-design のそれぞれで、§2 の候補を先頭から試し、最初に `exists` が真の候補を返す。どれも無ければ最後の候補 (consumer root) を返す | 候補列は §2 の 3 件ずつで、新 harness root が先頭 | CANDIDATE-U-VROOT-001、CANDIDATE-U-VROOT-005 |
| harness 分岐 | `isHarnessDesignRoot(designRoot: string) => boolean` | `designRoot` は `selectVModelRoots` の結果 | `dev/docs/design/harness` と `docs/design/harness` のときだけ真 | 前方一致で判定しない | CANDIDATE-U-VROOT-002 |
| 正規化 | `canonicalizeVModelPath(path: string) => string` | なし | 先頭の任意の `dev/` と `docs/(design\|test-design)/harness` を外して consumer の形にする。区切りの `\` を `/` にする | それ以外の path は区切りの正規化だけ | CANDIDATE-U-VROOT-003 |
| catalog の写し | `placedAuthoringSourcePath(path: string) => string \| null` | なし | §4.1 の行がちょうど 1 つの移動先を示せばその path (anchor を保つ)、それ以外は `null` | 行の定数だけを読む。file system を読まない | CANDIDATE-U-VROOT-006 |
| catalog の解決 | `resolveAuthoringSourcePath(repoRoot: string, path: string) => string` | なし | 新 harness root のときは §4.1 の写し (`null` なら root の付け替え)。それ以外は現在と同じ | consumer と旧 harness の結果は不変 | CANDIDATE-U-VROOT-005、CANDIDATE-U-VROOT-007 |
| 完全一致の照合 | `analyzeDesignDocCrossIntegrity`、`buildTrackedTargetRegistry` | なし | catalog の path と写した path の両方を対象にする | 移動前の結果は不変 | CANDIDATE-U-VROOT-008 |
| 非空保証 | `resolveVModelRoots(repoRoot: string) => VModelRoots` | `repoRoot` は実 repo の snapshot root | 返った root は実在し、配下の `.md` が 150 件以上 | test に root の文字列を書かない | CANDIDATE-U-VROOT-004、CANDIDATE-U-VROOT-009 |
| 層の文書の置き場 | `layerFileDirs(oldRel: string, layer: number, rows?: readonly TargetPlacementRow[]) => readonly [string, string]` | `oldRel` は旧配置の dir | 旧 → 新の順の dir (末尾は `/`)。行がちょうど 1 つでなければ例外 | 行の定数だけを読む。file system を読まない | CANDIDATE-U-VROOT-014 |
| L7 の読み取り | `loadL6CompletionInputs(repoRoot: string) => L6CompletionInputs` | `repoRoot` は repo のルート | `l7Docs` は §4.2 の置き場の `L7-*.md` 全件。同じ文書 ID で内容が違えば例外 | 再帰しない。移動前と consumer の結果は不変 | CANDIDATE-U-VROOT-010、011、013、015 |
| 対象の判定 | `isVModelDocPath(path: string, root: string) => boolean` | `root` は `resolveVModelRoots` の結果の 1 つ | §4.3 の条件のときだけ真 | 行の定数だけを読む。file system を読まない | CANDIDATE-U-VROOT-016 |
| 文書の列挙 | `listVModelDocPaths(repoRoot: string, root: string) => string[]` | `repoRoot` は repo のルート | `isVModelDocPath` が真の実在の `.md` 全件を昇順で返す | root が無ければ空。ENOENT 以外の読み取り失敗は投げる。旧 harness root と consumer root では root 配下の全件と同じ | CANDIDATE-U-VROOT-017、018、019 |
| L7 の対の判定 | `analyzeL6Completion(inputs: L6CompletionInputs) => L6CompletionResult` | `l7Docs` は上の結果 | §4.2 の置き場に無い path を対と認めない。L7 が 0 件なら not-ready | frontmatter と逆参照の規則は不変 | CANDIDATE-U-VROOT-010〜013 |

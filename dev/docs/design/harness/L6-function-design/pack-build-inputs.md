---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_pack_build_inputs
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-pack-build-inputs-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 1882
---

> **L6 contract marker**: `selectPackBuildInputs(treePaths, exists?) => PackBuildInputSelection` (tagged source の Git tree の path 一覧から Pack のビルド入力を選ぶ純粋関数。`src/setup/pack-build-inputs.ts` に置く) は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `treePaths` は `git ls-tree -r` 相当の tracked path (index を読まない)。post: 固定の 3 file と V-model テンプレート (§3) が全て tree に在るときだけ `ok: true` とその path の昇順の一覧を返し、1 件でも欠ければ書き出し前に止める理由コード (§4) を返す。invariant: ビルド入力の選択規則は repo 全体でこの 1 関数だけが持ち、`sync-pack` / `package` / テストの補助は同じ関数を呼ぶ。oracle は `dev/docs/test-design/harness/L7-unit/L7-pack-build-inputs-test-design.md` の `CANDIDATE-U-PKBIN-001`〜`017` と `020`〜`038` が固定する (正式 ID `U-PKBIN-*` への昇格は、src を含まない昇格 PR で行う)。

# Pack のビルド入力の一覧と検査 (Issue #1882)

新しい PC・新しい clone でも同じ Pack を作れることが必達条件である (PO 2026-11-20)。本書は、tagged source のビルド入力を
`src/` の 1 か所で持ち、`sync-pack` と `package` がそれを取り込んで検査する方式を freeze する。実装・テストは本書を
oracle の正本として別 PR で行う。PLAN は凍結中 (#1166) のため、方式判断はここへ置く。公開手順は
`docs/reference/pack-release-runbook.md` が持つ。

## 1. 実測した事実 (main `c45be126`)

| 事実 | 根拠 |
| --- | --- |
| ビルド入力を選ぶ処理は、テストの補助にしか無い。固定 2 file (`node-toolchain-provenance.json`、`tsconfig.node.json`) と、`vmodel-document-catalog.md` と `docs/templates/vmodel/*.md` (`review-examples/` 除く) の選択 | `dev/tests/support/pack-internal-canary.ts:126-150` |
| `src/` の `sync-pack` / `package` にこの入力を扱う処理は無い。`sync-pack` は `exportPlan.artifactPaths` だけを copy し、`--prune-local` は artifact でない既存 file を消す | `src/cli/distribution.ts` の `sync-pack` (`existingBefore`、prune、copy の各 block) |
| `package` の producer は、Pack checkout の `artifactSourceCommit` (C1) を `git clone --shared` + `checkout --detach` した snapshot で動く。build は snapshot の root から固定 2 file を読み、無ければ `node-bootstrap-provenance-missing` / `node-bootstrap-tsconfig-missing` で止まる (canary.8 の ENOENT) | `src/cli/distribution.ts:336-351` (snapshot)、`:575`、`src/runtime/node-bootstrap.ts:724-731` |
| `package` は C2 (tag) が C1 から `release/` だけを変えることを要求する (外の diff は `consumer_runtime_release_diff_outside_release`)。したがって build 入力は C1 に在る必要があり、C2 の差分には入らない | `src/cli/distribution.ts:325-331` |
| canary.7 では C1 に build 入力 52 件 (固定 3 + テンプレート 49) を人が足した。現行 main の tracked テンプレートも 49 件 (合計 52 件) | #1879 コメント、`git ls-files docs/templates/vmodel` の実測 |
| `collectDistributionCandidatePaths` は `git ls-tree -r HEAD` の tracked path を返す (Git が無いときだけ filesystem を歩く) | `src/cli/distribution.ts:120-139` |

## 2. 採択

1. **一覧は新しい小さな module `src/setup/pack-build-inputs.ts` が持つ**。`src/setup/distribution.ts` は肥大が進んでおり (code-size gate)、
   artifact の一覧 (`buildCleanDistributionPlan`) とは別の概念なので同居させない。module は定数 2 個と関数 1 個だけにする
   (層・class・registry を足さない、最小実装原則)。
2. **ビルド入力は Pack の artifact ではない**。`buildCleanDistributionPlan` の `artifactPaths`、release manifest の inventory、公開 tar には入れない
   (入れると公開物が変わり、既存の契約に触れる)。C1 に置くだけで、`package` が snapshot から読む。同じ path が artifact にも入っている場合は artifact を優先して 1 回だけ copy する (変換後の bytes が C1 に入り、build 入力としての bytes 同一の照合は行わない)。
3. **検査は書き出しの前に行う**。`sync-pack` は prune / copy の前、`package` は依存の install と asset の stage の前に、`selectPackBuildInputs` を呼び、
   `ok: false` なら何も書かずに止まる (§5)。
4. **テストの補助は同じ関数を読む**。`dev/tests/support/pack-internal-canary.ts` の独自の選択 (path の文字列 literal) を削除し、`selectPackBuildInputs` の結果を copy する。
   一覧が 2 か所に残ると今回の再発になる。
5. **棄却**: (a) 一覧を JSON / YAML の宣言 file にする案 (3 件 + 1 規則の定数に比べ、読み込みと検証の層が増えるだけ)。
   (b) build 入力を artifact に昇格して tar に入れる案 (公開物の変更。必要なら別 Issue)。
   (c) `sync-pack` が `--prune-local` で入力を除外するだけの案 (`package` 側の検査が無く、C1 を手で作る経路で再発する)。

## 3. 選択規則

`treePaths` は `/` 区切りに正規化する。選ぶ path は次の和集合で、昇順・重複なしで返す。

| 種別 | 規則 | 欠けたとき |
| --- | --- | --- |
| 固定 file | `docs/governance/node-toolchain-provenance.json`、`tsconfig.node.json`、`docs/governance/vmodel-document-catalog.md` の 3 件。tree に完全一致で在ること | 1 件ごとに `pack_build_input_missing` |
| テンプレート | `docs/templates/vmodel/` で始まり、`.md` で終わり、`docs/templates/vmodel/review-examples/` で始まらない path。子 directory は含む | 0 件なら `pack_build_input_template_set_empty` |

- テンプレートは glob ではなく**接頭辞 + 接尾辞 + 除外接頭辞**で判定する (現行 helper の判定と同一。件数は固定しない。canary.7 の 52 件は例であって契約ではない)。
- 固定 file が tree に無く、`exists(path)` が真 (working tree に在る) のときは `pack_build_input_untracked` とする。commit し忘れを `missing` と区別して示すためである。
  `exists` を渡さない呼び出し (`package` の snapshot) は常に `missing` になる。

## 4. 関数のシグネチャと理由コード

```ts
export const PACK_BUILD_INPUT_FILES: readonly string[]; // 固定 3 件
export const PACK_BUILD_INPUT_TEMPLATE_RULE: { prefix: string; suffix: string; excludePrefix: string };
export type PackBuildInputReason =
  | { code: "pack_build_input_missing" | "pack_build_input_untracked"; path: string }
  | { code: "pack_build_input_template_set_empty" }
  | { code: "pack_build_input_mapping_missing" | "pack_build_input_mapping_duplicate"; path: string }; // §5.2 (#2234)
export type PackBuildInputSelection =
  | { ok: true; mappings: readonly { sourcePath: string; c1Name: string }[]; paths: readonly string[] } // paths は mappings の c1Name の昇順 (§5.2)
  | { ok: false; reasons: readonly PackBuildInputReason[] };
export function selectPackBuildInputs(
  treePaths: readonly string[],
  exists?: (path: string) => boolean,
): PackBuildInputSelection;
```

理由コードは `reasons` に path の昇順で全て並べる (最初の 1 件で止めない。足りない物を一度で直せるようにする)。出力に出すのは理由コードと path だけで、file の内容は出さない。

## 5. `sync-pack` と `package` の配線

- **`sync-pack`**: `collectDistributionCandidatePaths(repoRoot)` の結果を `selectPackBuildInputs(sourcePaths, existsInWorkTree)` に通す。
  - `ok: false`: `output.ok = false` (exit 1)、prune・copy を行わず、JSON に `pack.buildInputs: { ok: false, reasons }` を出す。`repoDir` を一切変えない。
  - `ok: true`: artifact の copy に続けて、ビルド入力を **bytes を変えずに** 同じ相対 path で `repoDir` へ copy する (`transformCleanDistributionArtifact` を通さない)。
    `plannedArtifacts` と同じ保護集合に含めるので、`--prune-local` で消えず、`unmanagedExistingPaths` にも出ない (canary.8 の原因)。
    `nextCommands` の `git add` の pathspec に含め、`pack.buildInputs: { ok: true, count, paths }` を copy evidence に記録する。
  - secret-scan / privacy-scan (`privacy-scan.md` §5、denylist 必須) の入力にもビルド入力を加える。Pack に入る file は全て同じ検査を通す。
- **`package`**: `createTaggedSourceSnapshot` の後、`collectDistributionCandidatePaths(sourceRoot)` を `selectPackBuildInputs` に通す。`ok: false` なら
  `ConsumerRuntimeReleaseProducerError("pack_build_input_<code>", paths)` で、`installDependencies` と asset の stage より前に止める (`outDir` は空のまま)。
  snapshot は C1 の checkout なので、C1 からのビルド入力の欠落を、ENOENT より前に理由コード付きで検出する。
- どちらも `selectPackBuildInputs` の戻り値以外から path を作らない。`package` が source repo を読み戻して補う経路は作らない (Pack 単独で再現できなくなる)。

### 5.1 公開の照合 (`pack-exec-mode.md` §4.3) が期待する C1 の集合

本書は `pack-exec-mode.md` §4.3 の「期待 entry の集合」を次のとおり**改訂する** (§4.3 の他の規則は変えない)。ビルド入力を C1 に置くので、照合の期待集合へ入れないと、
正しく作った C1 を `commit_entries_mismatch` で拒否する。

- **期待集合** = artifact (`release.artifacts`) + **ビルド入力** + C2 の `release/manifest.yaml` (control manifest の sidecar)。この集合と C1 の全 entry / 全 blob を `exactCommitEntries` が完全に比べる。
- **ビルド入力の entry**: path は `selectPackBuildInputs` の `paths` (§3 と同じ単一の正本。照合側に独自の一覧を持たない)。mode は `100644` 固定。bytes は**固定した source commit** の同じ path の blob と一致する
  (変換しない。§5 の `sync-pack` が bytes を変えずに copy するのと対)。entry の種別は artifact / control manifest とは別の `build-input` とする。
  artifact と同じ path のときは artifact の entry だけを期待し、`build-input` の entry は足さない。
- **artifact の entry**: 期待 bytes は、materializer が §5.3 の参照の投影を含む変換を適用した結果とする。path、mode、全 entry の照合は変えない。
- **責務**: 期待集合を作るのは `packCommitEntries` (`src/setup/pack-publication-staging.ts`) である。呼び出し側が、固定した source commit の `git ls-tree -r` を `selectPackBuildInputs` に通し、
  その `paths` の blob を `git cat-file` で読んだ `{ path, bytes }` の列を渡す。`packCommitEntries` は選択をしない (選択の正本は 1 つ)。`ok: false` (§4) のときは、期待集合を作らず公開を止める。
  期待集合の外の entry を 1 件でも観測すれば、従来どおり拒否する。
- **`package` の照合での期待 bytes (#1894 で改訂)**: `package` は source repo を読まない (§5)。そのため `package` の中の照合 (`pack-publication-audit-wiring.md`) では、ビルド入力の期待 bytes を **C1 の blob** とする。
  この照合が保証するのは、path・mode・extra・欠落の完全一致と、C1 と C2 の間で bytes が変わっていないことである。ビルド入力の bytes が source commit の blob と一致することは保証しない。
  source commit との一致は `sync-pack` が bytes を変えずに copy すること (`CANDIDATE-U-PKBIN-007`) が保証する。`sync-pack` の後、C1 の commit の前に人がビルド入力を書き換える場合は、どちらでも検出できない (残余リスク)。
  上の「bytes は固定した source commit の blob と一致する」は `sync-pack` の出力についての規則であり、`package` の照合の oracle ではない。`CANDIDATE-U-PKBIN-013` の「source commit の blob と一致」は、fixture の C1 を source から作るときの前提として読む。
- **公開物は変えない**: ビルド入力は公開 tar と manifest の `artifacts[]` に入らない (§2.2)。増えるのは C1 の期待集合だけである。
- **実測 (本書の根拠)**: 現行の `packCommitEntries` (`pack-publication-staging.ts:223-256`) は `release.artifacts` と control manifest だけから期待集合を作る。
  `auditPackPublication` の呼び出し元は `src/` に無く (テストだけ)、`exactCommitEntries` に実 C1 を読ませる配線は未実装である (`pack-exec-mode.md` §4.3 の「公開の必須条件」)。
  canary.7 は C1 に 52 件のビルド入力を人が足して公開されたが、この照合を通っていない。照合を配線すると、期待集合を改訂しないままでは同じ C1 を拒否する。

### 5.2 source path と C1 名の分離 (#2234、#2237 の dev 側 path 移動に備える)

§3・§5・§5.1 は、ビルド入力を source と**同じ相対 path** で C1 へ置くと読める。#2237 の再構成で、harness 自身の docs と vmodel テンプレートの source path が dev 側の新 path へ動くと、この読みは成り立たない。
本節は、**source path** (tagged source 上の path) と **C1 名** (C1 に置く path) を別の概念として分ける。Pack は既存の出力配置を保ち、C1 の配布名は変えない (PO 決定)。§3・§5・§5.1 の「同じ相対 path」は、source path と C1 名が一致する現行の配置についての記述と読み替える。

- **写像の契約**: 選択 (§3) の結果は、`{ sourcePath, c1Name }` の組の列 (以下 写像) として返す。`paths` (§4) は写像の `c1Name` の昇順の一覧とする。`sync-pack` は `sourcePath` の bytes を `c1Name` へ copy し、§5.1 の照合は `c1Name` を期待 entry の path とする。
- **前方解決**: `c1Name` を source path の接頭辞から**逆算しない**。TPR-071 (`L11-` → `L12-`) と TPR-072 (`L12-` → `L12-`) は、どちらも新しい層番号が L12 になるので、新 path から旧名は一意に戻せない。
  解決は前方に行う。出発点は既存の consumer が持つ C1 名 (v3.1 の番号のままの名前。`src/setup/vmodel-template-assets.ts` が `require` する `L11-trace-uat.md`・`L12-acceptance-test-design.md` など) である。
  それぞれを `target-placement-registry.md` の TPR の行 (配置規則。vmodel の雛形は TPR-060〜078) に通して `sourcePath` を求め、全ての名前を 1 件ずつ確かめる。
  例: source `L12-trace-uat.md` は C1 の v3.1 の L11 名 `L11-trace-uat.md` に、source `L12-acceptance-test-design.md` は C1 の v3.1 の L12 名 `L12-acceptance-test-design.md` に対応する。
- **fail-closed**: 次のどれかは写像を作らず `ok: false` とし、書き出し前に止める。理由は `reasons` に全て並べる (§4)。
  - **重複**: 2 つ以上の `sourcePath` が同じ `c1Name` に解決される、または 1 つの `sourcePath` が 2 つ以上の `c1Name` に解決される (`pack_build_input_mapping_duplicate`。多対 1 と 1 対多の両方を独立に検査する)。
  - **欠落**: consumer が持つ C1 名のうち、配置規則を通した `sourcePath` が tree に無い、または解決先が無い (`pack_build_input_mapping_missing`)。欠落した名前を黙って落とさない。
- **不変**: `sourcePath` の bytes は変換しない。C1 名は現行の配布名のまま変えない (名前の変更は本契約の範囲外)。
- **受入**: 同じ計画 (plan) で、`missingRequired` が 0、意図しない削除 (unintended deletions) が 0 であること。`sync-pack --prune-local` は、`c1Name` の集合を保護集合に入れる (§5)。

### 5.2.1 Node builder の asset alias と source path (#2234)

`dev/scripts/build-node.mjs` は source tree の文書・skill を esbuild の alias として bundle に取り込む。alias の左辺は C1 consumer が要求する識別名、右辺は現在の source tree にある物理 path であり、同じ値として扱わない。再編後も alias の左辺とその集合を維持し、右辺だけを配置表から解決する。TPR 適用前の tree と適用後の tree は、それぞれの物理 source から同じ alias 集合を作る。両方の source が混在し同じ C1 asset へ複数 source が候補になる場合は fail-closed とする。

- **識別名の正本**: gate 文書は `ut-tdd-gate-assets/<C1 path>`、oracle baseline と bun allowlist はそれぞれ既存の単一 alias 名を維持する。skills は TPR-001 の source root `skills/` と target root `product/parts/skills/` の双方から tracked path の相対名を取り、`ut-tdd-skills/<relative-name>` を alias key とする。vmodel catalog は既存 consumer 名 `ut-tdd-vmodel-document-catalog`、各雛形は consumer の C1 名を suffix とする `ut-tdd-vmodel-templates/<C1 name>` を維持する。gate-design、oracle baseline、bun allowlist と vmodel catalog は TPR-020、vmodel 雛形は TPR-060〜078 で source path を解決する。gate asset の C1 alias 名は `ut-tdd-gate-assets/docs/process/gates.md` と `ut-tdd-gate-assets/docs/process/vmodel-contract.yaml` のまま保つ。TPR-079 適用後、この2 alias の source はそれぞれ `dev/docs/process/gates.md` と `dev/docs/process/vmodel-contract.yaml` に解決する。TPR-079 適用前は現行 `docs/process/` 配下を source とする。
- **既存 resolver の利用**: §5.2 の source/C1 resolver を共有し、tracked tree と C1 名から `sourcePath` だけを得る。関数名は固定しない。alias key は resolver の結果や物理 source path から生成・変更せず、配置規則は `target-placement-registry.md` の TPR 行を正本とする。skills の相対名取得は TPR-001 の2 root に限る。vmodel alias の source は catalog に TPR-020、雛形に TPR-060〜078 を使い、層番号の変更後も旧 C1 名を alias key に保つ。TPR-077 の `review-examples/` は build-node の対象外だが、TPR-076 の `optional/` と TPR-078 の README は対象となる。
- **旧・移動後・混在 tree**: 旧配置の tracked tree では既存 source path を使い、TPR-079 適用後の tree では2つの process asset の右辺だけを新 source path へ変える。完全な旧配置・移動後 tree と、各 C1 asset につき旧・新どちらか一方の source だけを持つ部分移動の混在 tree は、同じ alias key / C1 名集合へ写像する。旧 path と新 path の両方に同じ asset がある混在 tree (一つの C1 名に複数 source が候補になる)、又はどちらかの source が欠けた tree は、写像を作らず §5.2 の既存 duplicate / mapping-missing 理由で fail-closed とする。source が一意に解決できても、別の C1 名へ誤配線された写像は runtime の duplicate/missing 判定では検出しない。これは独立 alias-plan oracle が期待する alias key と source path の組を比較して検出する。新しい runtime 理由コードや同等の重複検査は追加しない。TPR-079 の移動先を実装前に検証する fixture は、明示した仮想 tracked path `dev/docs/process/gates.md` と `dev/docs/process/vmodel-contract.yaml` を入力に使う。これは現行 source tree に実ファイルがあるとの主張でも、TPR 実装済みとの前提でもない。
- **維持する集合**: `selectPackBuildInputs` (§3) が選ぶ catalog と雛形を alias 用に再列挙せず、§5.2 の同じ写像と選択結果を使う。alias 集合は非-vmodel の skills・gate 3 assets・oracle baseline・bun allowlist と、vmodel catalog・雛形を別群として全件解決する。監査時点の観測値は非-vmodel が 92 skills / 97 alias、vmodel が 49 雛形 alias + catalog 1 = 50 alias (consumer の51箇所の require は README を2回参照)、総数147 alias だが、どの件数も契約に固定しない。skills または vmodel 雛形が0件、catalog/必須 source の欠落、同じ論理名への複数 source、又は1 sourceへの複数 C1 名は build 開始前に失敗する。誤配線は独立 alias-plan oracle で検出し、runtime に重複機構を作らない。
- **layout と Pack 境界**: 旧配置、TPR 適用後、旧・新が混在する tree を扱う。旧 path と移動先に同一論理名の両実体があれば拒否し、一方を優先しない。alias key に物理 root を含めず、キー集合は consumer 名のまま保つ。`sourcePath` だけを §5.2 で解決し、C1 名、`selectPackBuildInputs` の C1 `paths` 集合、artifact path、公開 tar / manifest inventory は変えない。`missingRequired` と意図しない削除は同一 plan で0件とする。
- **実 build の確認**: 旧・移動後・混在の各 tracked tree で全 alias plan を独立期待集合と比較し、`dev/scripts/build-node.mjs` を実行する。metafile は実 consumer が使った source input と照合し、bundle から vmodel consumer の内容を復号して期待値と照合する。未使用 alias が metafile に出ることは要求しない。source 誤配線は alias-plan oracle の変異で検出し、不正な欠落・重複・0件入力は build を開始せず失敗する。C1 の選択集合にも増減がないことを確かめる。
- **実装順序**: #2234 の source/C1 写像が使える状態になってから、build-node の alias source 解決を実装する。後続の設計先行実装で alias 側だけを先に出さない。

### 5.3 artifact の中の参照の投影 (#2234)

再編後は、source の `dev/tests/x.test.ts` を C1 の `tests/x.test.ts` として配る。名前だけを旧名に保って bytes をそのまま copy すると、
`../../src/y.ts` のような参照が Pack の外を指し、Pack の型検査・テスト・build が動かない。そのため artifact に限り、次に列挙した参照だけを C1 の配置に合わせて計算し直す。
ビルド入力は対象外で、§5 のとおり bytes を変えない。

**対象の参照**

| 対象 file (C1 名) | 参照の位置 | 基準 |
| --- | --- | --- |
| `.ts` `.tsx` `.js` `.mjs` `.cjs` | 構文木で特定した相対指定: `import` / `export ... from` / `import()` / 型の `import("...")` / `require()` / `vi.mock`・`doMock`・`unmock`・`doUnmock` の第 1 引数、`new URL("...", import.meta.url)` の第 1 引数 | その file の directory |
| `tsconfig.json` | `include` の各要素 | repo root |
| `biome.json` | `files.includes` の各要素 (先頭の `!` は保つ) | repo root |
| `vitest.config.ts` | `test` の `include`・`setupFiles`・`globalSetup` の文字列 | repo root |
| `package.json` | `scripts` の値を空白で区切った語 | repo root |

コメント、上の表に無い文字列、文書は変えない。file 全体への文字列置換や、移動表の新 path から旧 path への逆算はしない (§5.2 の前方解決と同じ理由)。

**Pack の lint の範囲**: 投影で参照が短くなると、biome が 1 行に収める import と import の並び順が source と変わる。投影は行数を変えないので、
投影が働く Pack では `package.json` の `scripts.lint` が 参照の投影を適用した後の値が `biome check src tests` に一致するときだけ `biome lint src tests` にする (整形と並び順は source の CI が同じ code で検査する)。
投影が働かない入力では変えないので、保存済みの release の replay は変わらない。

**計算の仕方**

1. artifact ごとの source path と C1 名の組を、書き出し前に確定する (既存の `cleanDistributionSourceResolver` の結果)。
2. 参照先を、**source の配置で** 実在する path に解決する。指定どおりの path があればそれに決める。無いときだけ、拡張子の省略と `/index` を既存の module 解決と同じ候補で調べる。
3. 参照先の C1 名を 1 の組から引き、参照元の C1 名の directory (repo root 基準の参照では root) からの相対 path を書く。拡張子の有無、`?` / `#` 以降、引用符は元のまま保つ。
4. directory と glob は、glob 記号より前の directory を対象にする。その下の全 artifact が同じ接頭辞の置き換えで C1 名になるときだけ、その置き換えを使う。
5. 参照先が配布対象外でも、その path が配置の行で動いていなければ C1 名は同じ path とする。追跡しない `node_modules/` も同じ扱いとする。
6. 計算の結果が指す先が変わらない参照は、元の文字列を 1 byte も変えない。

**書き出し前に止める条件**。理由コードと、参照元の path だけを全件返す。`sync-pack` / `sync-stage` は prune と copy の前に判定し、artifact もビルド入力も書かず、出力先に元からある file を変えない (`sync-stage` が出力先に残す実行記録は、今までどおり書く)。materializer は `invalid_artifact` を返し、entry を返さない。

| 理由コード | 条件 |
| --- | --- |
| `pack_reference_unresolved` | 相対指定、または配置の行の移動先で始まる repo root 基準の参照が、source の path に解決できない |
| `pack_reference_ambiguous` | 指定どおりの path が無く、補った候補が 2 つ以上ある、または directory の下の C1 名が 1 つの置き換えにそろわない |
| `pack_reference_not_distributed` | 参照先が配置の行で動いた path で、配布対象に入っていない |

**配線**: 投影は純粋関数 1 つに置き、既存の `package.json` の変換 (`transformCleanDistributionArtifact`) と合成する。順序は投影が先、既存の変換が後とする。
`sync-pack`、`sync-stage`、`materializeReleaseArtifacts` の 3 経路が同じ合成を呼ぶ。現在の `package.json` だけに限った呼び出し条件は広げる。ビルド入力専用の file の copy は別の無変換の経路に分ける。artifact と path が重なる file は、今までどおり artifact の bytes を出す。
symlink と、上の表に無い file は、文字列として読み直さずに copy する。

**無変更と `materializerVersion`**: 全 artifact について、配置の行による source path と C1 名の差が 1 件も無い入力では、投影は本文を構文解析せず、bytes をそのまま返す。
旧配置の source と、Pack の C1 はこれに当たる。したがって C1 から materialize し直しても二重に変換しない。
保存済みの release の source は Pack の C1 commit なので、v1 / v2 の replay の結果と digest は変わらず、新しい `materializerVersion` は要らない。
この前提が崩れる release record (移動後の配置を source に持つ record) が見つかったときは、実装を止めて version を分ける。

**範囲外**: `join(process.cwd(), "dev/tests/...")` のように文字列で組み立てる path と、テストの期待値に書いた path は投影しない。Pack でも動く必要があるものは、両配置を引く共通関数に寄せるか、移動の解決表で維持する。
node-bootstrap が provenance と builder を探す位置は、別の契約改訂で扱う。

## 6. 不変条件 (DbC)

- Pre: 入力は tracked path の一覧のみ。選択は読み取りだけで、file を書かない。
- Post: `ok: true` のとき、`mappings` の `sourcePath` は全て source の tree に在り (§5.2 の移動後の path)、`c1Name` は C1 の出力名で tree の path とは限らない。`paths` は `c1Name` の昇順で、固定 3 件とテンプレート 1 件以上を含む。`ok: false` のとき、`reasons` は欠けた全ての固定 file と、必要ならテンプレート空の理由を含む。
- Invariant (単一の正本): ビルド入力を**選ぶ**規則 (固定 3 件の一覧とテンプレート規則) は `src/setup/pack-build-inputs.ts` にだけ在る。`sync-pack` / `package` / `dev/tests/support/` は、ビルド入力を選ぶために独自の一覧や規則を持たず、この関数を呼ぶ。入力の**中身を読む**ための既存の参照 (例: `src/runtime/node-bootstrap.ts` の provenance の検証と読込み、`src/setup/vmodel-template-writer.ts` の catalog の読込み) は選択の重複ではないので対象外とする。
- Invariant (非破壊): ビルド入力の検査が失敗した `sync-pack` は `repoDir` を変えず、`package` は `outDir` に何も書かない。
- Invariant (投影の範囲): §5.3 の投影が変えるのは表に列挙した参照の文字列と、同節の `scripts.lint` だけで、artifact の path の集合、mode、行数は変わらない。
- Invariant (artifact と別): `plan.artifactPaths`、release manifest、tar inventory は本契約の前後で変わらない。照合の期待集合だけが §5.1 のとおり広がる。
- Invariant (出力の語彙): 出力は理由コード、path、件数だけ。`nextCommands` は引き続き `git add` / `commit` / `push` を実行しない (`localGitMutationExecuted: false`)。

## 7. oracle

`CANDIDATE-U-PKBIN-001..017` と、§5.2 の `CANDIDATE-U-PKBIN-020`〜`023`、§5.2.1 の `CANDIDATE-U-PKBIN-024`〜`027`、§5.3 の `CANDIDATE-U-PKBIN-028`〜`038` (`dev/docs/test-design/harness/L7-unit/L7-pack-build-inputs-test-design.md`。共有の `L7-unit-test-design.md` には足さない)。012 は L12 の受入
(新しい clone での再現の実測。再現性の範囲は §7.1) である。013〜017 は §5.1 の期待集合の oracle、020〜023 は §5.2 の写像の oracle、024〜027 は §5.2.1 の alias 計画と build の oracle、028〜038 は §5.3 の参照の投影の oracle である。unit の oracle は path 区切りや実行 bit に依らず、tracked path だけを観測する。

### 7.1 再現性の定義

「同じ C1 / C2 から同じ Pack を作れる」を、5 asset ごとに次のとおり定義する (コードの読みによる。実測は 012)。

| asset | 同一になる条件 | 理由 |
| --- | --- | --- |
| `<tag>.tar.gz`、`<tag>.tar.gz.sha256` | **PC・checkout・Node の path に依らず byte 同一** | C2 の sealed な entry だけから作り、Node の path を入力に持たない |
| `<tag>.ut-tdd.mjs` | **同上 (path 非依存の期待)** | esbuild は `absWorkingDir` 相対のコメントだけを出し、sourcemap は無く、banner は定数 (`dev/scripts/build-node.mjs`)。012 の実測で崩れたら本表を改訂する |
| `<tag>.consumer-runtime.json`、`<tag>.consumer.sha256` | **Node / npm の install path が同一のときだけ** byte 同一 | receipt の `node.path` / `npm.cli_path` (絶対 path) と、それを含む `generation_id` が runtime json に base64 のまま入り (`src/runtime/node-bootstrap.ts:796-827`、`src/setup/consumer-runtime-release.ts:531`)、`consumer.sha256` は runtime json の digest を持つ (`src/cli/distribution.ts:668-671`) |

- **比べ方**: 同じ PC の 2 つ目の checkout (Node の path が同じ) では 5 asset 全てが一致する。別の PC では、Node / npm の install path が同一なら 5 asset 全て、異なるなら上の 3 asset だけを必須とする。
  後者で `consumer-runtime.json` が違うときは、receipt を base64 から戻し、`node.path`、`npm.cli_path`、`generation_id`、`receipt_digest` 以外が一致することを確かめて、差が path だけであることを示す。
- **範囲外 (別 Issue で扱う)**: receipt から絶対 path を除く (または path に依らない形で `generation_id` を作る) こと。receipt 形式 (schema v2) と consumer の検証 (`verifyToolchain`) に触れる契約変更であり、本書では行わない。
- 本書が保証するのは「ビルド入力の不足で作れない」を無くすことであり、path 非依存の byte 同一は保証しない。

## 8. 範囲外

C2 の `release/manifest.yaml` の生成 (materializer の呼び出し) の自動化、公開 (`gh release`) の自動化、`sync-pack` の mode 保持 (`pack-exec-mode.md`)。
運用手順 (`pack-release-runbook.md`) は、これらを自動化されていない手順として明記する。

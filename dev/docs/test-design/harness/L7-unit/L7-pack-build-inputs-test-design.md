---
title: "L7 Pack ビルド入力の一覧と検査 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/pack-build-inputs.md
status: confirmed
updated: 2026-12-17
issue: 1882
---

# Pack のビルド入力の一覧と検査 テスト設計 (issue #1882)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/pack-build-inputs.md` である。共有の
`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない (shared file の直列化規律)。本書が
oracle の正本である。自動検証の `U-PKBIN-001`〜`011` と `U-PKBIN-013`〜`017` は、
Red で登録した `it.fails` のテストから引用する。`CANDIDATE-U-PKBIN-012` は L12 受入として control が手動で実行する。
実装 PR で Red を Green (`it` へ戻す) に切り替える (設計書保護 gate)。
`CANDIDATE-U-PKBIN-024`〜`027` (§5.2.1) は契約のみで、実装 PR で Red test と同時に正規 ID へ昇格する。

## 2. Oracle と手動受入

fixture は一時 Git repo (tracked は `git ls-tree` で観測) を使う。
各 oracle は、その oracle が守る条件だけが成立する入力を 1 つだけ持つ。

| ID | 入力 / 独立変異 | 期待 | その行が Red にする mutation |
| --- | --- | --- | --- |
| `U-PKBIN-001` | 全て揃った tree (固定 3 件 + テンプレート複数 + `review-examples/` の `.md` + `docs/templates/vmodel/` 直下の非 `.md`) を `selectPackBuildInputs` に渡す | `ok: true`。`paths` は固定 3 件 + 対象テンプレートだけで、昇順・重複なし。`review-examples/` と非 `.md` は含まない | 除外接頭辞を外す / 接尾辞の判定を外す |
| `U-PKBIN-002` | 固定 3 件のうち 1 件だけを tree から外す (3 通りを表で回す。他は全て揃う) | `ok: false`。`reasons` はその 1 件の `pack_build_input_missing` と path だけ | 固定 file の検査を 1 件でも外す |
| `U-PKBIN-003` | `docs/templates/vmodel/*.md` を 0 件にした tree (固定 3 件は揃う) | `ok: false`、`pack_build_input_template_set_empty` だけ | テンプレート 0 件を許す (空集合の素通り) |
| `U-PKBIN-004` | 固定 file が working tree に在り、tree (HEAD) には無い。`exists` を渡す | `pack_build_input_untracked` (`missing` ではない)。`exists` を渡さないと `missing` | untracked と missing を区別しない |
| `U-PKBIN-005` | 複数の欠落 (固定 2 件とテンプレート 0 件) | `reasons` が全てを path の昇順で返す (最初の 1 件で止めない) | 最初の欠落で return する |
| `U-PKBIN-006` | `sync-pack` を、ビルド入力が 1 件欠けた source (HEAD) で実行。`repoDir` に既存 file と、prune 対象の stale file を置く | exit 1、JSON の `pack.buildInputs.ok === false` と理由コード。`repoDir` は実行前後で byte 単位で同一 (prune も copy も無い) | 検査を prune / copy の後ろに置く |
| `U-PKBIN-007` | `sync-pack` の成功。`repoDir` は空の clone | ビルド入力が source と bytes 同一で `repoDir` の同じ相対 path に在る。`nextCommands` の `git add` pathspec に全て含まれる。`pack.buildInputs.count/paths` が evidence に在る。`copiedArtifacts` と `exportPlan.artifactPaths` に増減が無い | 変換 (`transformCleanDistributionArtifact`) を通す / artifact へ混ぜる |
| `U-PKBIN-008` | `sync-pack --prune-local`。`repoDir` に前回のビルド入力と、一覧に無い stale file がある | ビルド入力は消えない (上書きされ、`unmanagedExistingPaths` にも出ない)。stale file だけが prune される (canary.8 の ENOENT の退行) | ビルド入力を保護集合に入れない |
| `U-PKBIN-009` | `package`。C1 の snapshot に、ビルド入力が 1 件欠ける (C1 / C2 の構造は正しい) | `installDependencies` を呼ぶ前に `ConsumerRuntimeReleaseProducerError("pack_build_input_*")` で止まり、`outDir` に何も書かれない。ENOENT / `node-bootstrap-*-missing` ではない | 検査を install / build の後ろに置く |
| `U-PKBIN-010` | 単一の正本 (静的検査): ビルド入力を選ぶ経路 (`sync-pack` / `package` の実装と `dev/tests/support/pack-internal-canary.ts`) に、ビルド入力を選ぶための独自の path の一覧やテンプレート接頭辞の規則が無い。中身を読むための既存の参照 (`src/runtime/node-bootstrap.ts`、`src/setup/vmodel-template-writer.ts`) は対象外。helper は `selectPackBuildInputs` を import する | 選択経路に独自の一覧が 0 件。`sync-pack` / `package` / helper が同じ関数を呼ぶ | helper または `sync-pack` に path の literal を戻す |
| `U-PKBIN-011` | ビルド入力のうち 1 file の内容に denylist の entry が一致する (denylist は `provided`。他は全て清潔) | `sync-pack` と `package` のどちらも書き出し前に `privacy-denylist-hit` で止まる。出力に一致した文字列を含まない | ビルド入力を scan の入力から外す |
| `CANDIDATE-U-PKBIN-012` | **L12 受入 (手動 + 記録)**: 新しい clone と何も入っていない作業 directory で、`docs/reference/pack-release-runbook.md` の手順だけで 5 asset を作る。同じ PC の 2 つ目の checkout でも作る。別の PC を使えるときは、Node の path が同一の条件と異なる条件の両方で作る | 5 asset の sha256 が、独立に再計算した値と一致する。producer が人手で足したビルド入力を必要としない。2 つ目の checkout (同じ Node path) では 5 asset 全てが一致する。別の PC では、`tar.gz`、`tar.gz.sha256`、`ut-tdd.mjs` が必ず一致し、`consumer-runtime.json` / `consumer.sha256` は Node path が同一のときだけ一致する (異なるときは receipt の path と `generation_id`、`receipt_digest` 以外の一致を示す。設計 §7.1) | 手順書が前提を欠く (denylist、Node の pin、ビルド入力)。または path 依存の asset を無条件の一致として扱う |
| `U-PKBIN-013` | 期待集合の組み立て: artifact + `selectPackBuildInputs` の `paths` の blob + control manifest を `packCommitEntries` に渡し、同じ集合の C1 を `auditPackPublication` に観測させる | `attested`。ビルド入力の entry は mode `100644`、種別 `build-input`、bytes は source commit の blob と一致し、公開 tar と manifest の `artifacts[]` には無い | 期待集合へビルド入力を足さない (正しい C1 を拒否する) / ビルド入力を artifact に混ぜる |
| `U-PKBIN-014` | 013 の正しい C1 に、期待集合に無い `100644` の file を 1 件だけ足す | `partial_publication` / `commit_entries_mismatch` (extra は引き続き拒否) | 期待集合を「C1 の全 entry」へ緩める (extra の素通り) |
| `U-PKBIN-015` | 013 の正しい C1 から、ビルド入力を 1 件だけ外す (他は全て在る) | `commit_entries_mismatch` (欠落したビルド入力を拒否) | ビルド入力を任意扱いにする |
| `U-PKBIN-016` | 013 の正しい C1 で、ビルド入力 1 件の bytes だけを 1 byte 変える (path / mode / size は同じ) | `commit_entries_mismatch` | bytes の照合を path だけにする |
| `U-PKBIN-017` | ビルド入力の path が artifact の出荷先 path と重なる (artifact の bytes は変換後で source と異なる) | 期待集合に当該 path が 1 件だけ在り、artifact の変換後の bytes を期待する。`build-input` の entry は足さない。C1 がその bytes ならば `attested` | 重なった path に source の bytes を期待する / 2 件並べる |
| `U-PKBIN-018` | `U-PKBIN-008` と prefix が一致する登録済み test task を `ctx.task.suite.tasks` から取得 | 登録は 1 件だけで、`timeout` metadata が数値。`timeout === 75_000` を期待する (契約 PR + Red では `it.fails`) | 対象 test が標準 timeout のまま、または対象を特定できない |
| `U-PKBIN-019` | `U-PKBIN-011` と prefix が一致する登録済み test task を `ctx.task.suite.tasks` から取得 | 登録は 1 件だけで、`timeout` metadata が数値。`timeout === 75_000` を期待する (契約 PR + Red では `it.fails`) | 対象 test が標準 timeout のまま、または対象を特定できない |
| `U-PKBIN-020` | #2234 前方解決: source path の層番号と C1 名の旧層番号が食い違う写像を作る (source `L12-trace-uat.md` と `L12-acceptance-test-design.md`。consumer 名 `L11-trace-uat.md` と `L12-acceptance-test-design.md` から TPR-071・072 を通して解く) | 写像は `L12-trace-uat.md` → `L11-trace-uat.md`、`L12-acceptance-test-design.md` → `L12-acceptance-test-design.md`。bytes は source と同一。全 consumer 名が 1 件ずつ解決され、`missingRequired` 0 と意図しない削除 0 | C1 名を source の接頭辞から逆算する (TPR-071 と TPR-072 が同じ L12 になり、旧 L11 名を作れない) |
| `U-PKBIN-021` | consumer 名のうち 1 件だけ、配置規則を通した source が tree に無い (他は全て在る) | `ok: false`、`pack_build_input_mapping_missing` とその名前。prune も copy も行わず、`repoDir` は変わらない | 欠落した名前を黙って落とし、残りで `ok: true` にする |
| `U-PKBIN-022` | (多対 1) 2 つの source path が同じ C1 名に解決される (他は全て正しい) | `ok: false`、`pack_build_input_mapping_duplicate` と当該の C1 名。写像は返らない | 重複を受理し、後勝ち・先勝ちで 1 件に畳む |
| `U-PKBIN-023` | (1 対多) 1 つの source path が 2 つの C1 名に解決される。C1 名どうしの重複は無い (他は全て正しい) | `ok: false`、`pack_build_input_mapping_duplicate` と当該の source path。写像は返らない | C1 名の重複だけを検査し、1 つの source が複数の C1 名に出るのを受理する |
| `CANDIDATE-U-PKBIN-024` | `dev/scripts/build-node.mjs` のalias計画を旧配置、TPR-079等の移動後、各C1 assetにつき旧・新どちらか一方のsourceを置いた部分移動の混在tracked treeで作る。skillsはTPR-001両root以下の`.md`/`.yaml`/`.yml`と実consumer specifier、gate assetsは3件、oracle・allowlistは各consumer、vmodel群はcatalogと`vmodel-template-assets.ts`の全requireを入力にする。TPR-079適用後のprocess sourceは仮想入力`dev/docs/process/gates.md`と`dev/docs/process/vmodel-contract.yaml`を使う。旧・新の同一assetを同時に置く曖昧な混在treeも別の負例として作る | 旧配置・移動後・一意に解決できる混在treeではconsumer key集合とplanが一致し、各keyが1件。gate aliasのC1名は`ut-tdd-gate-assets/docs/process/gates.md`と`ut-tdd-gate-assets/docs/process/vmodel-contract.yaml`のまま、移動後sourceだけ`dev/docs/process/`配下。旧・新の同一assetが併存する混在treeはduplicateとして失敗。skill keyは`ut-tdd-skills/<root相対名>`、vmodel keyはcatalog名またはconsumerのC1 suffixで不変。観測件数92/97/50/147は固定しない | physical rootをkeyに含める / 97群だけを全体扱いする / 旧・新sourceが同じassetに併存する場合も受理する / READMEの重複requireを別keyにする / 観測件数を契約化する / key集合の欠落・余剰を許す |
| `CANDIDATE-U-PKBIN-025` | 024の完全な旧配置・移動後・一意に解決できる混在treeでaliasごとにsourceを確認する。gate-design・oracle・allowlist・vmodel catalogはTPR-020、vmodel templateはTPR-060〜078、`dev/docs/process/gates.md`と`dev/docs/process/vmodel-contract.yaml`はTPR-079から解決する | 旧配置ではprocess assetのsourceが各`dev/docs/process/` path、移動後は対応する`dev/docs/process/` path。混在treeでも各C1名のsourceは一つだけである。どのlayoutもC1 alias keyを維持し、aliasごとに正しいsourceを1件だけ指す。TPR-077 review-examplesはbuilder対象外、TPR-076 optionalとTPR-078 READMEは対象。source bytesは各layoutの選択済みsourceと一致し、Pack C1名集合は同一 | alias keyと物理sourceを同じ値にする / TPR-079後もprocess sourceを旧pathのままにする / 一意な混在treeを拒否する / TPR-077をaliasに含める / moved governance/template assetを誤配線する |
| `CANDIDATE-U-PKBIN-026` | 024/025の完全fixtureから一つだけ独立に変異する。**runtime入力変異**はskillsまたはvmodel template source setを0件、catalog・gate・TPR-079 process consumer sourceの欠落、同じC1 alias keyの旧新source重複、又は1 sourceから複数C1名への解決。**oracle-only変異**は一意で欠落のないtracked treeに対し、期待alias keyと違う配布名を割り当てるか、sourceを別assetへ誤配線したplanを与える。TPR-079移動先は仮想tracked pathとして与える | runtime入力変異は既存 `pack_build_input_template_set_empty` / `pack_build_input_missing` / `pack_build_input_mapping_missing` / `pack_build_input_mapping_duplicate` 理由でbuild開始前に失敗する。oracle-only変異ではruntimeが有効な一意写像を返してもよく、独立alias-plan oracleが期待するalias key / source path組との不一致を失敗として検出する。仮想source pathはTPR-079適用後の期待pathとしてだけ使う。失敗時にkey集合を静かに縮めない | 空集合・欠落・重複を許す / alias名を物理sourceから生成する / oracleが誤配線を見逃す / runtimeに同じ誤名・誤配線検査を重複実装する |
| `CANDIDATE-U-PKBIN-027` | 024/025の旧配置・移動後・一意に解決できる混在tracked tree各々で`dev/scripts/build-node.mjs`を実行しmetafileとbundleを確認する。曖昧な旧新source重複や欠落のtreeはruntime拒否を確かめる。誤名・誤配線は別に実行可能なplanを独立alias-plan oracleと比較する。TPR-079後の2つのprocess inputは仮想source pathで与える | metafileは実consumer input sourceを示し、bundleから読んだprocess/vmodel内容は対応するTPR sourceの期待値と一致する。移動後もgate aliasのC1名は変更しない。一意に解決できる混在treeはbuildできる。runtimeは重複・欠落を既存理由コードで停止し、誤名・誤配線はoracle比較が検出する。51 require箇所 (README重複含む) を処理し、全147という現行観測値は固定しない。未使用aliasのmetafile出現は要求しない。alias key/source対応と`selectPackBuildInputs`のC1 `paths` 集合は基準と同じ | 未使用aliasのmetafile出現を必須にする / vmodel実consumerを照合しない / mapping unit testだけで実inputを代用する / alias解決でC1選択集合を変える / oracle-onlyの誤名・誤配線をruntime拒否に重複実装する |

## 2.1 Pack CLI テストの実行上限 (#1956)

Windows 2/3 で、`U-PKBIN-008` は31.071秒、`U-PKBIN-011` は42.969秒で、いずれも既定の30秒上限に達した。#1949 の再実行では、それぞれ16.722秒と13.371秒で成功した。Windows の committed snapshot `46995742` では両方が30秒で失敗し、実測はそれぞれ51.063秒と36.650秒だった。

この2件は `heavyIt` の `['pack', 75_000]` で登録し、`[hook-timing]` に実行時間を出す。75秒は観測された最大所要時間を約24秒上回る。子プロセスには `runDistribution` の既存の上限が適用される。

Red では Vitest が登録した2件の timeout をテストコンテキストから取得する。通常テストが各 ID の登録1件と数値の timeout を確認し、018 と 019 が個別に75秒と比較する。Green では既存のシナリオと `[hook-timing]` のログも確認する。

- [U-PKBIN-008 の30秒上限到達](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/45533194323/attempts/3)
- [U-PKBIN-011 の30秒上限到達](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/45382094247/job/138403439892)
- [2件が成功した試行](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/45533194323/attempts/5)

## 3. 範囲と実行

- 001〜005 は `selectPackBuildInputs` の純粋関数テスト。006〜009 と 011 は `sync-pack` / `package` の fixture テスト、013〜017 は `packCommitEntries` と `auditPackPublication` の unit テスト (一時 Git repo、ネットワークなし、`installDependencies` は注入の spy)。
  010 は静的検査 (grep 相当のテスト)。012 は L12 の受入で、結果は #1879 / #1882 のコメントに記録する (CI の対象にしない)。
- 007 の bytes 同一の照合は、変換を通る artifact (`package.json` 等) と区別するため、ビルド入力の path だけを対象にする (`pack-exec-mode.md` §4 の bytes を比べない範囲と衝突しない)。
- 020〜023 は §5.2 の写像の純粋関数テスト (consumer 名と配置規則の fixture、ネットワークなし)。
- 全 ID は `Red -> Green` の対象である。`it.fails` 登録の段階では、`pack-build-inputs.ts` が無いことによる import 失敗ではなく、各 oracle の期待の不成立で Red になること (import は stub で解決する)。

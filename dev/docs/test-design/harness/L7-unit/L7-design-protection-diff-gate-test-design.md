---
title: "L7 design protection diff gate test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
updated: 2026-12-23
---

# 設計書保護 diff gate テスト設計 (issue #898)

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-25 | §6 を、期待 tree の生成の oracle だけに改めた。再編移動 PR の分類の oracle は撤回した | Issue #2344。一括移動 (#2975) の合流後に、設計書保護 gate の第 3 の分類を削除する |
| 2026-10-13 | 001〜032 の確定 | issue #898 の契約確認 |
| 2026-12-07 | §6 (CANDIDATE-U-DPROT-033〜040・CANDIDATE-U-DPROT-041・U-DPROT-042〜050) を追加 (草案、pair-freeze 前) | Issue #2344。再編移動 PR の分類 (`design-protection-restructure-move.md`) の oracle。#898 の PO 決定を改訂する変更で、改訂は PO が了承済み (#2344 に記録)。非著者 family の review を経て凍結する |
| 2026-12-08 | §3 に CANDIDATE-U-DPROT-051〜053 を追加し、§2 の fixture を merge-base 対応にした (草案、pair-freeze 前) | ローカルの `--base origin/main --head HEAD` が、枝を切った後に main が変えた設計書を誤って BLOCK していた。diff 基点を `git merge-base` に改める (L6 §2 の改訂、CI の merge commit `^1` と等価)。本体の diff に限る改訂で、再編移動 PR の base `B` は変えない (#2344)。非著者 family の review を経て merge された時点で凍結する。 |
| 2026-12-08 | CANDIDATE-U-DPROT-050 の移動先を訂正 | move (3) の移動先を `docs/test-design/` 配下に揃え、保護先から逆算して `R_base` に含める観点を保つ。対応する L6 は変更しない |
| 2026-12-09 | §6.4 に CANDIDATE-U-DPROT-054〜066 を追加 (草案、pair-freeze 前) | Issue #2344。再編移動 PR の期待 tree に、記帳の path (契約に固定した 3 path) だけ base の blob を重ねる改訂 (`design-protection-restructure-move.md` §3・§4・§7・§8) の oracle。既存の 033〜050 の行は変えない。決定は #2344 の comment 7545307092 (advisor `claude-fable-5-2`、decision=design、2026-12-09)。非著者 family の review を経て凍結する 。r1 の FLAG への対応で、054 を実 codemod で検証する形にし (論理 base は `T0`、有効 tree は内部入力)、058・059・063・064 を改め、065 (解決表の循環)・066 を足した。**041 の「実文書は常に 0 行かつ `null`」という前提は 066 で置き換える** (041 は #2465 の昇格対象から除外する) |
| 2026-12-09 | §6.2 の 033〜040・042〜050 を正式 ID へ昇格 (041 は候補のまま) | #2465。CANDIDATE-U-DPROT-066 が 041 の実 repo 固定期待を置き換えるため 041 は昇格対象から除外。既存 Red の失敗設定と assertions は維持する |
| 2026-12-10 | 041・054〜060・062〜066 を候補状態に戻す | Issue #2344。strict oracle-test-trace に合わせた。Red citation と formal promotion は後続で行う。061 は #2494 の gate-module scope 追加後に昇格する状態を維持する |
| 2026-12-09 | CANDIDATE-U-DPROT-066 を改訂: 凍結の PR と pin の行の契約 PR を 1 本の文書 PR にまとめてよい (状態 (b) は省略してよい中間、(a) から (c) の直接の遷移は有効)。(a) からの定数の変更が失敗する fixture を足す。(c) から (d) の定数だけの変更が唯一の有効化である点と他の行は変えない | Issue #2344。対の L6 `design-protection-restructure-move.md` の「有効にする順序」(5) の改訂 (review と CI の周回を 1 つ減らす) に合わせる。fail-close の性質は変えない |
| 2026-12-10 | CANDIDATE-U-DPROT-061 に `src/github/design-protection-restructure-expected-tree.ts` を追加し、期待 tree を作る gate module も手編集を拒み `TH` が `TE` と完全一致する scope に含める | #1078 comment 7573111811 の docs-only scope を L6 の gate-module 一覧と対にする |
| 2026-12-17 | U-DPROT-027/030 の root existence oracle を旧・新 root の混在に対応させる | #2237 dual-root 移行で実在する全 prefix の保護を検証し、旧・新いずれか片側だけの状態も許す。L6 §3.1 と対にする。root別件数は固定しない |
| 2026-12-23 | CANDIDATE-U-DPROT-041 に、移動後の配置での照合の正例 (d) と負例 (e)〜(h) を追加 | Issue #2868。別文書 §4「移動後の配置での照合」の追加と対にする。実装の変更は別 PR で行う |

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/design-protection-diff-gate.md` である。
本書はその §3 分類規則、§4 拒否規則、§5 出力、§7 CI 接続、§8 不変条件を検証する oracle を定義する。一括移動の期待 tree の生成 (`dev/docs/design/harness/L6-function-design/design-protection-restructure-move.md`、Issue #2344) の oracle は §6 に置く。
共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引 (§設計書保護 diff gate) だけを置き、本書が詳細の正本である。

候補IDで引用したRedの登録は #1012 でmainへ到達した。この昇格PRで候補001〜032を正式 ID `U-DPROT-*` へ1:1に昇格し、登録済みRedの引用も同時に書き換える (設計文書 §10.3)。
Redのテスト (`it.fails`) は `dev/tests/design-protection.test.ts` と `dev/tests/design-protection-repository-contract.test.ts` に置く。実装 PR は `it.fails` を `it` に戻して Green を観測するだけで、本書には触れない。
§2 の再利用部品の挙動不変は、それらを使う既存テストが無変更で green であることで確かめる。なお CI の step manifest からは `plan admission-check` step を外した(#1168、方針は #1078 issuecomment-6265568869)。

## 2. fixture

- 純粋関数 (`classifyPullRequestChanges` / `checkDesignProtection`) の行は、`PlanChange` の配列か、`git diff --name-status -z` 形式の bytes を返す fake `GitCommandPort` で作る。この fake は `rev-parse` と `diff` に加えて `merge-base` にも応答する (`merge-base` は base の解決結果の 40 hex を返す。応答できない fake では 001〜032 が `merge-base` の呼び出しで壊れる)。053 だけは `merge-base` を失敗させる。
- git 経路の行 (013、014、022、023、051〜053) は temp directory に実 git repository を作る。CLI の終了 code を注入した git port で見る行 (032) と、入力境界の行 (031) は実 git を使わない。開発 worktree や実 repository を対象にしない。
- 保護対象の既存ファイルは `docs/design/harness/x.md` と `docs/test-design/harness/y.md` を base に commit して用意する。
- 実装 PR は `src/a.ts` の変更を、scripts の行は `dev/scripts/b.sh` の変更を含めて作る。
- 単一定義点の行 (027) は実 repo の `dev/docs/governance/repository-structure.md` を読む。028 と 029 は `paths` 引数か fake の変更列を使う純粋関数の行、030 は実 repo と temp の実 git repository の行である。
- CI policy の行 (016、024〜026) は、実 repo の workflow を読み込んだ `GithubWorkflowDoc` を複製し、1 点だけ変えて `analyzeGithubCiPolicy` にかける。
- 各行は L6 の規則を 1 本だけ殺すように作る。D / R は `docs/design/` (002 / 003) と `docs/test-design/` (018 / 019) を別の行で固定する。ref の解決失敗 (013) と diff の実行失敗 (020) も別の行で固定する。

## 3. Candidate oracle matrix

| Oracle ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `U-DPROT-001` | 実装 PR (`src/a.ts` を M) で `docs/design/harness/x.md` を M | `ok=false`、違反 1 件 `protected-modified` (path = x.md)、分類 `implementation` | M を許可にする / 保護 prefix から `docs/design/` を外す |
| `U-DPROT-002` | 実装 PR で `docs/design/harness/x.md` を D | `ok=false`、違反 `protected-deleted` | D を許可にする / D を base 側 path で照合しない |
| `U-DPROT-003` | 実装 PR で (a) `docs/design/harness/x.md` → `docs/design/harness/z.md` の R、(b) `docs/design/harness/x.md` → `docs/archive/x.md` の R | (a)(b) とも `ok=false`、違反 `protected-renamed` (from = x.md) | rename を head 側 path だけで判定する ((b) が通る) / R を added に丸める |
| `U-DPROT-004` | 実装 PR で `docs/design/harness/new.md` を A、および `docs/archive/old.md` → `docs/design/harness/moved.md` の R | `ok=true`、違反 0 件 | A を拒否する / 保護対象外からの rename を拒否する |
| `U-DPROT-005` | 実装 PR で `docs/test-design/harness/y.md` を M | `ok=false`、違反 `protected-modified` | 保護 prefix から `docs/test-design/` を外す |
| `U-DPROT-006` | `dev/scripts/b.sh` だけを含み src を含まない PR で `docs/design/harness/x.md` を M | `ok=false`、分類 `implementation` | 実装 PR の判定を `src/` だけにする |
| `U-DPROT-007` | 実装側の path が rename の `from` だけにある PR (`src/a.ts` → `lib/a.ts` の R) で `docs/design/harness/x.md` を M | `ok=false`、分類 `implementation` | 分類で rename の `from` を見ない |
| `U-DPROT-008` | 契約 PR + Red (src も dev/scripts も含まない) で `docs/design/harness/x.md` と `docs/test-design/harness/y.md` を M、別の設計文書を D、`dev/tests/z.test.ts` を A と M | `ok=true`、分類 `non-implementation`、違反 0 件 | 分類を見ずに常に保護規則をかける / `dev/tests/` を実装 PR の発火条件に入れる |
| `U-DPROT-009` | (a) src も docs も含まない PR (`README.md` と `.ut-tdd/memory/m.md` を M)、(b) `.claude/hooks/work-guard.ts` と `docs/design/harness/x.md` を M、(c) `.github/workflows/harness-check.yml` と `docs/test-design/harness/y.md` を M。いずれも src/scripts は含まない | すべて `ok=true`、分類 `non-implementation`、違反 0 件。初版の非保証境界を観測するもので、全実行系保護の成功例ではない | 対象外 PR を BLOCK にする / 初版の分類を承認なしに hooks/workflows へ拡張する |
| `U-DPROT-010` | 空の diff (変更 0 件) | `ok=true`、分類 `non-implementation`、`error` なし | 空 diff を入力エラーにする / 空 diff で例外を投げる |
| `U-DPROT-011` | Windows のパス区切り: (a) fake git が `docs\design\harness\x.md` を返す、(b) `C:/x` や `../x` を返す、(c) 大文字の `Docs/Design/x.md` と `SRC/a.ts` を M | (a)(b) `ok=false`、`error.code = git-path-invalid` (区切りを `/` へ置換して通さない)。(c) `Docs/` も `SRC/` も対象外として `ok=true` | `\` を `/` に正規化して判定を続ける / 大文字小文字を無視して比較する |
| `U-DPROT-012` | fake git が (a) 未知 status `T`、(b) NUL 終端の無い出力、(c) R の path 欠落を返す | 3 つとも `ok=false`、分類 `unknown`、`error.code` はそれぞれ `git-status-unknown` / `git-diff-malformed` / `git-diff-malformed` | 不明 status を読み飛ばす / 部分的に読めた変更だけで判定する |
| `U-DPROT-013` | 実 git repository で CLI を実行し、`--base` に argv で運べる不正な ref を渡す: (a) base に存在しない ref (`refs/heads/nope`)、(b) 空文字、(c) tab を含む ref | すべて終了 code 1、`design-protection: BLOCK`、`error.code = git-ref-invalid`。(b) は `resolveCommit` の事前検査で、(a)(c) は `git rev-parse --verify` の失敗で `git-ref-invalid` になる。NUL / LF / CR は argv に載らない (または OS 依存になる) ので、この行では扱わず 031 で固定する | 解決できない ref を空 diff として PASS にする / `git-ref-invalid` 以外の code に丸める |
| `U-DPROT-014` | 実 git repository で、実装 PR の違反 3 件 (M / D / R) を 1 commit に入れて CLI を `--json` 付きと無しで実行 | 終了 code 1。違反 3 件が path の辞書順で全件出る。人向け出力は BLOCK 行と違反 3 行と分割の案内 1 行 | 最初の違反で打ち切る / 終了 code を 0 にする |
| `U-DPROT-015` | 同じ変更集合を順序を入れ替えて 2 回渡す。PLAN (`docs/plans/PLAN-*.md`) の追加を混ぜた版も渡す | 2 回の結果が一致。PLAN の有無で分類と違反が変わらない | 分類を最初の変更だけで決める / PLAN kind を分類に使う |
| `U-DPROT-016` | `RUNTIME_STEP_MANIFESTS` は正しく更新したまま、workflow の `jobs.harness-check-linux.steps` から design-protection step を消す。別の入力として、step の `if` を `${{ steps.classify.outputs.lane == 'full' }}` に替える。両方を `analyzeGithubCiPolicy` にかける | 前者は `missing_runtime_leg` と `missing_step` (label `design protection`) の両方。後者は `missing_runtime_leg` | `SOURCE_REQUIRED_STEPS` に登録しない (前者で `missing_step` が出ない) / doc lane で skip させる |
| `U-DPROT-017` | gate の実行前後で実 git repository の HEAD、index、working tree、object 数を比較する。override を試す入力 (環境変数 `UT_TDD_ALLOW_DESIGN_EDIT=1`、未知の CLI option `--allow`) も与える | 前後で差 0。override の入力は結果を変えない (未知 option は CLI が拒否) | gate が何かを書く / override の入口を足す |
| `U-DPROT-018` | 実装 PR (`src/a.ts` を M) で `docs/test-design/harness/y.md` を D。`docs/design/` は変更しない | `ok=false`、違反 1 件 `protected-deleted` (path = y.md) | 保護 prefix の照合を D について `docs/design/` だけにする / test-design の D を許可する |
| `U-DPROT-019` | 実装 PR で (a) `docs/test-design/harness/y.md` → `docs/test-design/harness/y2.md` の R、(b) `docs/test-design/harness/y.md` → `docs/archive/y.md` の R。`docs/design/` は変更しない | (a)(b) とも `ok=false`、違反 `protected-renamed` (from = y.md) | 保護 prefix の照合を R について `docs/design/` だけにする / test-design の R を許可する |
| `U-DPROT-020` | fake `GitCommandPort` で `rev-parse` は base / head とも 40 hex を返し、`diff` の実行だけが `GitDiffAdapterError("git-command-failed")` を投げる | `ok=false`、分類 `unknown`、`error.code = git-command-failed`、違反 0 件。CLI の終了 code は 032 で固定する (この行は `checkDesignProtection` の結果だけを見る) | diff の実行失敗を捕まえて空 diff (変更 0 件) として PASS にする / code を `git-ref-invalid` に丸める |
| `U-DPROT-021` | fake git が copy status を返す: (a) 実装 PR 形 `C75` + `src/a.ts` → `docs/design/harness/c.md`、(b) 契約 PR 形 `C90` + `docs/design/harness/x.md` → `docs/design/harness/x-copy.md` | (a)(b) とも `ok=false`、分類 `unknown`、`error.code = git-status-unknown` | `C` を added (コピー先の追加) として読み替える ((a) が PASS する) / `C` を読み飛ばす |
| `U-DPROT-022` | 実 git repository で、`src/a.ts` の M と同じ commit に `git update-index --chmod=+x docs/design/harness/x.md` (内容は不変) を入れる。別の入力として、src を含まない PR で同じ mode 変更だけを入れる | 前者は `ok=false`、違反 `protected-modified` (path = x.md)。後者は `ok=true` | blob の内容 digest だけで変更を判定し、mode だけの `M` を無視する |
| `U-DPROT-023` | 実 git repository で base から 2 commit 進める。commit 1 で `src/a.ts` を M し `docs/design/harness/x.md` を削除、commit 2 で同じ path に x.md を追加する。(a) 内容を変えて追加、(b) base と同じ bytes・mode で追加 | (a) `ok=false`、違反 `protected-modified` (added と見なさない)。(b) x.md は変更なしとして違反 0 件、`ok=true` | commit を 1 本ずつ辿り、最後の commit の `A` を見て (a) を許可する / 途中の `D` を見て (b) を拒否する |
| `U-DPROT-024` | 実装 PR の完成形 (workflow の `jobs.harness-check-linux.steps` と `RUNTIME_STEP_MANIFESTS["harness-check-linux"]` の両方に、L6 §7 の位置・`name`・`if`・`env`・`run` で step を足す) を、実 repo の workflow に対して `analyzeGithubCiPolicy` にかける | `ok=true`。`missing_runtime_leg` も `missing_step` も出ない | workflow だけを直し manifest を更新しない (`missing_runtime_leg` で fail する) |
| `U-DPROT-025` | manifest は正しく更新したまま、workflow 側の step を 1 点ずつ変える: (a) `if` を削除 (push でも動く)、(b) `if` を `${{ always() }}` に変更、(c) `branch-type guard (commitlint / poc / hotfix)` の前へ移動、(d) `typecheck` の後へ移動、(e) `continue-on-error: true` を追加、(f) 同じ step を `harness-check-windows` にも追加 | (a)〜(e) は `jobs.harness-check-linux` の `missing_runtime_leg`。(f) は `jobs.harness-check-windows` の `missing_runtime_leg` | manifest 照合を順序なしの集合比較にする ((c)(d) が通る) / `if` を比較から外す ((a)(b) が通る) |
| `U-DPROT-026` | 実 repo の `.github/workflows/harness-check.yml` を parse し、`jobs.harness-check-linux.steps` から `run` に `github design-protection` を含む step を取り出す。加えて §3.1 の main 先行 fixture に、その step の base/head 式を適用する | ちょうど 1 件。`if` は `${{ github.event_name == 'pull_request' }}` と完全一致。`env` は `BASE_SHA` だけで値は `${{ github.sha }}^1` と完全一致。head は `${{ github.sha }}`。event の `base.sha` や push の `before` に fallback しない。024 と合わせて manifest 側も同じ値に固定される。実 git の対照結果は §3.1 に従う | workflow と manifest を揃えて `if` を外す / base を event の `base.sha`、push の `before`、merge commit 自身へ置換する |
| `U-DPROT-027` | 実 repo の `dev/docs/governance/repository-structure.md` §3.1 の2表を読み、`IMPLEMENTATION_PATH_PREFIXES` / `PROTECTED_PATH_PREFIXES` と比べる。論理保護 root 2本の表・定数一致は実 repo で確認する。別の dual-root fixture では表・定数の論理 rootは据え置き、`dualRootDirs` 展開後の4候補 (`docs/design/`、`docs/test-design/`、`dev/docs/design/`、`dev/docs/test-design/`) を確認し、追跡 file がある混在状態で各候補 prefixを1つずつ外す変異をそれぞれ比較する。見出し変更・0行・`lib/` 追加・行順入替の既存対照も行う | 実 repo では表と定数が集合として一致する。fixture では論理 root表・定数を変えずに4候補すべてへ展開される。実在 rootの候補を1つ落とした変異はその prefix の保護欠落で失敗する。見出し変更・0行は読取失敗、`lib/` は不一致、行順入替は一致 | 表と定数を一方だけ変えても通る / 実在する旧・新の root prefixを展開から落とす / 表・定数へ移動先 prefixを先行追加する / 空集合同士の一致や順序依存を許す |
| `U-DPROT-028` | `paths = { implementation: ["product/"], protected: ["spec/design/"] }` を渡す。(a) `product/a.ts` と `spec/design/x.md` を M、(b) `src/a.ts` と `spec/design/x.md` を M、(c) `product/a.ts` と `docs/design/harness/x.md` を M | (a) `ok=false`、分類 `implementation`、違反 `protected-modified` (path = spec/design/x.md)。(b) 分類 `non-implementation`、`ok=true`。(c) 分類 `implementation`、違反 0 件、`ok=true` | 分類か拒否の関数の中に `src/` / `docs/design/` を直接書き、`paths` を無視する ((a) が PASS、(b) が BLOCK になる) |
| `U-DPROT-029` | 実装 PR で (a) `src/a.ts` → `product/a.ts` の R (既定の定数のまま)、(b) `dev/scripts/b.sh` → `tools/b.sh` の R、(c) `src/a.ts` → `src/sub/a.ts` の R、(d) `paths.implementation = ["src/", "product/"]` を渡して (a) と同じ R、(e) `src/a.ts` → `docs/design/harness/moved.md` の R | (a)(b)(e) は `ok=false`、違反 `implementation-moved-out` 1 件だけ (path = 移動先、from = 移動元)。(e) は保護対象への rename の許可 (004) より移動の拒否が優先する。(c)(d) は違反 0 件、`ok=true` | 判定 path の外への rename を許可する ((a) が PASS) / 判定 path の中での rename まで拒否する ((c) が BLOCK) / 移動先の判定に定数ではなく固定の `src/` を使う ((d) が BLOCK) / 保護対象への rename の許可を先に判定する ((e) が PASS) |
| `U-DPROT-030` | 実 repo の HEAD で `git ls-files` を読み、`IMPLEMENTATION_PATH_PREFIXES` と、`dualRootDirs` 展開後の保護候補 prefix の追跡 file 数を調べる。temp repo で (a) 旧 root のみ、(b) 新 root のみ、(c) 旧・新が混在し両側に file がある状態、(d) 一つの論理 root の両側を空にする状態を作る。さらに tracked file が0件の新 root pathへの追加を含む差分と、その後の同じ path の変更を判定する | 実 repo と (a)〜(c) は、各論理 root の少なくとも片側に tracked file があれば成功する。(d) は空の論理 rootを示して失敗する。旧のみ・新のみでは空側を理由に失敗しない。新 rootへの追加自体は既存規則どおり許可されるが、追加後の変更・削除は `protected-modified` / `protected-deleted` で拒否する。prefix別file数は動的に導出する | 存在確認を省く / 旧・新双方の空を許す / 片側が空なだけで拒否する / tracked file数0を理由に新 rootのprefixを保護対象から外す / working treeの未追跡 file で空を見逃す |
| `U-DPROT-031` | 呼び出し回数を数える fake `GitCommandPort` を渡し、`baseRef` を (a) NUL を含む文字列、(b) LF を含む文字列、(c) CR を含む文字列にして `checkDesignProtection` を呼ぶ。`headRef` は正常な 40 hex | 3 つとも `ok=false`、分類 `unknown`、`error.code = git-ref-invalid`。fake port の呼び出しは 0 回 | ref を検査せずに git へ渡し、`rev-parse` の失敗経路で同じ `git-ref-invalid` に見せる (fake port が呼ばれるので殺せる) |
| `U-DPROT-032` | `runDesignProtectionCommand` に fake `GitCommandPort` を注入する。(a) `rev-parse` は 40 hex を返し `diff` だけが `GitDiffAdapterError("git-command-failed")` を投げる、(b) 違反 0 件の正常な diff を返す、(c) 違反 1 件 (実装 PR で x.md を M) の diff を返す | (a) 終了 code 1、出力に `design-protection: BLOCK` と `git-command-failed`。(b) 終了 code 0、`design-protection: PASS`。(c) 終了 code 1 | 終了 code を違反の件数から計算する ((a) が 0 になる) / diff の実行失敗を CLI で握りつぶす |
| `CANDIDATE-U-DPROT-051` | 実 git の temp repository で `main` に seed commit `S` (x.md と src/a.ts) を作り、枝 `feat` を `S` から切って src/a.ts だけを変更する。枝を切った後に `main` 側で x.md を変更して tip `MT` にする。(a) `--base MT --head feat`。(b) `feat` を `MT` へ `--no-ff` で merge した commit `H` を作り (第 1 親は `MT`、第 2 親は `feat`)、`--base H^1 --head H` | (a)(b) とも終了 code 0、`design-protection: PASS`、違反 0 件。(a) と (b) の `--json` の結果 (分類・違反・implementationPaths) が一致する。(b) が CI の base/head 式と等価な形である | base の tip と head の二点差分を読む ((a) で main が後から変えた x.md が `protected-modified` で残り、(b) と食い違う) |
| `CANDIDATE-U-DPROT-052` | 051 と同じ repository で、枝が x.md (と y.md は別の設計書として main 側だけが変更) と src/a.ts を実際に変更する。`--base MT --head feat --json` | 終了 code 1、違反は枝が触った x.md の `protected-modified` だけ (main 側だけが変えた y.md は出ない) | merge-base 化と同時に保護を緩め枝自身の設計書変更も通す / 枝の変更を落とす |
| `CANDIDATE-U-DPROT-053` | (a) fake `GitCommandPort` で `rev-parse` は base / head とも 40 hex を返し、`merge-base` の実行だけが `GitDiffAdapterError("git-command-failed")` を投げる。(b) 実 git で履歴が無関係な 2 つの root commit を base / head にして CLI を実行する | (a) `ok=false`、分類 `unknown`、`error.code = git-command-failed`、違反 0 件、`diff` は 1 回も呼ばれない。(b) 終了 code 1 で出力に `git-command-failed` を含む | merge-base の失敗を二点差分へ fallback して PASS にする / 空 diff として PASS にする |

### 3.1 main が先行した場合の比較元 (026 の対照)

temp の実 git repository で共通 commit O に既存の設計 x.md と実装 src/a.ts を置く。O から main 側 M では x.md だけを変更し、PR 側 P では src/a.ts だけを変更する。M を第 1 親、P を第 2 親とする merge commit H を作り、event の base.sha は O、github.sha は H として固定する。

- 実 workflow の step が指定する base/head 式を fixture の O/H に束縛して解決し、その ref から gate を呼ぶ。テストが独自に正しい比較元を渡すだけでは、workflow の接続を検証したことにしない。
- M (= H^1) と H の比較では src/a.ts だけが変更で、分類 implementation、違反 0 件、PASS。古い O と H の比較では main 側の x.md が混ざり BLOCK になることも対照として確かめる。
- 別の PR 側 P2 では src/a.ts に加えて既存の test-design y.md を変更する。y.md は O/M で同じ bytes とし、M を第 1 親とする H2 を作る。H2^1 と H2 の比較は y.md の protected-modified だけを返して BLOCK とし、main 側の x.md は違反へ混ぜない。これにより PR 自身の保護対象変更まで除外する修正を拒否する。
- github.sha に第 1 親の無い root commit を与えた場合は ref 解決失敗で BLOCK とする。空 diff への置換や event base への fallback は認めない。

この契約改訂は期待値の確定だけを行う。対応テストの接続と Red 観測は契約の merge 後、#1079 の同一 PR で行い、production の分類・保護規則は変更しない。

## 4. Gate and scope fence

- 本書の oracle は `docs/design/` と `docs/test-design/` の保護だけを扱う。`dev/tests/` の oracle 保護、追加による実質上書き、push event の検査は対象外 (設計文書 §9)。
- テスト設計の確定・正式 ID への昇格・Red のテストは、src/ も dev/scripts/ も含まない PR (契約 PR + Red) で入れる (設計文書 §10.2)。開発 repo を読むテストファイルがあるときは次項の §10.3 の順序が優先する。実装 PR は本書と共有の索引に触れず、Green にするだけにする。本書は昇格のための例外 oracle を持たない。
- 開発 repo を読むテストファイル (`test-repository-isolation` が読取ありと判定するもの) の Red は、その登録行と一緒に入れる。順序は L6 §10.3 に従い、(1) 候補 ID で引用する Red と登録行、(2) 昇格 (全件) とテストの引用の正式 ID への書き換え、(3) 実装 PR とする。昇格を Red より先に入れない (未引用の正式 ID は `oracle-test-trace` が拒否する)。
- candidate の存在だけを Green の証跡にしない。
- 契約 PR + Red で、`src/github/design-protection.ts` がまだ無いために import が失敗して `it.fails` が成立しても、それは各 guard の Red の証拠にならない。実装 PR は、候補ごとに L6 の規則を 1 本だけ殺す mutation を入れて Red になることを確かめ、そのログを §5 の証跡に残す (issue #898 の契約確認、2026-10-13)。
- 009(b)(c) は L6 §3 / §9 の非保証境界を固定する。workflow 内容の CI policy 検査016/024〜026とは別である。issue #973 で分類対象を広げないと決めたので (2026-11-02)、009(b)(c) の期待は変えない。L6 §3 の再開条件で広げることになったら、その契約改訂で期待を `implementation` / `BLOCK` に反転する。
- 027〜030 は L6 §3.1 の単一定義点と、表と定数を据え置いた移動の検出を固定する (issue #913)。工程 ④ の移動 PR は repository-structure.md §3.1 の表と定数を同時に直し、027 を Green のまま通す。移動後の実際の path で実装 PR が BLOCK になる Red→Green は、その移動 PR が自分の差分で示す。現行001〜026を移動後の証明へ流用しない。

## 5. Required evidence

実装 PR は次を残す。

- 各 candidate の Red→Green ログ (mutation を入れた Red の再現を含む)。
- 既存 admission テスト (`dev/tests/` の plan-admission 系) が無変更で green であること。
- typecheck / Biome、Linux / Windows / aggregate CI の run ID、exact HEAD、非著者 closing receipt digest。

## 6. 一括移動の期待 tree の生成の oracle (Issue #2344)

対になる設計文書は `dev/docs/design/harness/L6-function-design/design-protection-restructure-move.md` (以下「別文書」) である。対象は期待 tree の生成の入口 (`buildTrustedRestructureExpectedTree`)、codemod の port、pin の照合である。

再編移動 PR の分類の oracle は、分類の廃止で撤回した: U-DPROT-033〜037、038 の (a)(b)、039、042〜050、CANDIDATE-U-DPROT-055、060〜065、077〜085。実装 PR の保護対象の変更が BLOCK のままであることは、§3 の U-DPROT-001〜006 と 018、019 が検証する。

### 6.1 fixture

- temp directory に実 git repository を作る。開発 worktree と実 repository を対象にしない (041 だけは実 repo の別文書を読む)。
- commit の形: `O` = 移動表の `base_commit`。`B` = `O` に、移動表、手編集の一覧、codemod の入口を足し、記帳の path 3 つを変えた commit。
- 期待 tree は fake の `RestructureCodemodPort` が返し、呼び出しの回数と request を記録する。054 は system の port を使う。
- 「codemod の前に止める」行は、port の呼び出しが 0 回であることを確かめる。

### 6.2 Oracle matrix

下表の「理由」は、生成の入口が返す `reasons` の code である。

| Oracle ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `U-DPROT-038` | 手編集一覧の形式: (c) 一覧の `files` を path の降順にする、(d) 一覧に同じ path を 2 回載せる | (c)(d) `restructure-hand-edits-invalid`、codemod の port の呼び出し 0 回 | 一覧の形式を検査しない |
| `U-DPROT-040` | pin の `moveTableSha256` を、(a) B の移動表の blob の sha256 と 1 文字違う値にする、(b) 正しい値のまま、B の移動表の末尾に改行を 1 つ足す、(c) 正しい値で、Windows の checkout で working tree の移動表が CRLF になっている。手編集の一覧の sha256 だけを違えた (d) と、codemod の報告の解決表の sha256 が pin の `resolutionsSha256` と違う (e) (B の解決表の `replace` で保護対象に任意の文字列を入れた版) も渡す | (a)(b)(d)(e) `ok=false`、理由 `restructure-digest-mismatch` 1 件 (detail に移動表・一覧・解決表のどれか)、内容の理由を返さない。(a)(b)(d) は codemod の port の呼び出し 0 回。(c) は blob から求めるので一致し、`ok=true` | digest の不一致でも codemod を起動して内容で判定する / digest を working tree の file から求める ((c) が BLOCK) / 一覧の digest を照合しない / 解決表を pin で固定しない ((e) が PASS) |
| `CANDIDATE-U-DPROT-041` | 実 repo の別文書の「許可した pin の一覧」を `allowedRestructurePins` で読み、`RESTRUCTURE_MOVE_PIN` と照合する。加えて (a) 一覧を 2 行にした文書、(b) 表の見出しを変えた文書、(c) 1 行の一覧と、その行と 1 field だけ違う定数。移動後の配置 (別文書が移動先だけにある) の fixture は、dir の move の子孫を入口とする移動表で作り、行の `codemodEntryPath` を移動先の名前、定数を移動前の名前にする。(d) そのままの版、(e) 行の `codemodEntryPath` 以外の 5 field を 1 つずつ変えた版、(f) 行の `codemodEntryPath` を移動前の名前のままにした版と、移動先でも移動前でもない名前にした版、(g) 移動表が無い版、digest が定数と違う版、入口に対応する move が無い版、入口の移動先が 2 つになる版、(h) (d) と同じ行と定数で、別文書が移動前の path だけにある版、両方にある版、どちらにも無い版 | 実 repo の照合の期待は 066 に従う (凍結の前は一覧 0 行・定数 `null` で一致し、凍結の後の状態は 066 の (b)〜(d) が定める)。(a)(b) は失敗 (読めない表を 0 行として通さない、2 行以上は一回限りに反する)。(c) は不一致で失敗し、違う field を示す。(d) は一致。(e)〜(h) はどれも失敗する | 定数か一覧の片方だけを変えても通る / 表が読めないとき 0 行を返す / 複数の pin を許す / 移動後の配置で `codemodEntryPath` を比べない、または旧名も許す ((f) が通る) / ほかの field を比べない ((e) が通る) / 移動表を使わず固定の文字列で移動先を組み立てる、対応が無いか曖昧でも元の値で比べる ((g) が通る) / 配置を行の値から推測する、または配置を見ずに常に写す ((h) が通る) |
| `CANDIDATE-U-DPROT-054` | `O` の後に main が記帳の path の 3 つを変えた `B` を作り、system の port で `B` の tree の実の codemod の入口を実行する | 成功。期待 tree は `T0'` に codemod を適用した tree。port が受け取る重ね合わせは 3 件 (path の昇順) で、blob は `B` のもの。repository の object、ref、status は変わらない | `T0` のまま期待 tree を作る / repository に書く |
| `CANDIDATE-U-DPROT-056` | 記帳の path が `T0` と `TB` の間で (a) `TB` に無い (削除)、(b) `T0` に無い (追加)、(c) mode が `100644` から `100755` に変わった、(d) `T0` の path が `TB` では別の path へ rename された。他の path は変えない | すべて `ok=false`、理由 `restructure-bookkeeping-invalid` (その path、全件)。codemod の port の呼び出し 0 回 | 追加・削除・mode の変更でも重ねる / 重ねられない path を黙って `T0` のままにして PASS / 重ね合わせの不正を内容の理由として codemod を起動する |
| `CANDIDATE-U-DPROT-057` | 記帳の path 3 つのうち別文書の path が、移動表の移動元 (`kind: file`、移動先 `docs/archive/design-protection-restructure-move.md`) で、`B` で blob が変わっている | 成功。重ね合わせの path は移動前の path で、移動後の path への重ね合わせは 0 件 | 重ねる path を移動後の path にする / 移動元の記帳の path を重ね合わせから外して `T0` の blob で期待 tree を作る |
| `CANDIDATE-U-DPROT-058` | 三者の一致: `B` の `design-protection.ts` の `RESTRUCTURE_MOVE_PIN` の `moveTableSha256` / 移動表の blob の sha256 / RP の現行の行の digest のうち、(a) 定数だけを 1 文字違える、(b) 移動表だけを変えて (定数と RP は元の値)、(c) RP の行だけを違える。(d) 三者とも一致し、RP に旧い行 (別の file、別の `base_commit`、superseded と書いたもの) が残置されている。(e) 定数の宣言の前に、同じ識別子を含むコメントと文字列を置き、宣言を実行すると `process.exit` する式を値の外に書く | (a)(b)(c) `ok=false`、理由 `restructure-digest-mismatch` で、detail が違う組 (定数と表、表と RP、定数と RP のどれか) を示す。codemod の port の呼び出し 0 回。(d) `ok=true` (旧い行は選ばれない)。(e) 定数はコメントや文字列でなく宣言から 1 つのリテラルとして読まれ、`design-protection.ts` は実行・import されない (副作用 0)。 | 三者のうち 2 つしか照合しない / 一致を `H` 側の定数や RP から読む / 不一致でも codemod を起動して内容の理由だけを返す / 定数を `import` や `eval` で読む / コメントの値を拾う / 旧い行が残るだけで失敗する |
| `CANDIDATE-U-DPROT-059` | 三者の一致の入力の欠落と重複: (a) `B` の定数の宣言が読めない (宣言を消す)、(b) 宣言が 2 つある、(c) 定数が `null`、(d) RP に pin の表の path と `base_commit` に対応する行が無い (旧い行や別の file の行だけがある)、(e) 対応する行が 2 行ある | すべて `ok=false`、理由 `restructure-digest-mismatch` (detail に欠落か重複)。期待 tree を返さない。codemod の port の呼び出し 0 回 | 読めない定数や行を `null` や 0 行として通す / 2 行を先頭の行だけで判定する / 欠落した対応行を別の file の行で代用する |
| `CANDIDATE-U-DPROT-086` | port の成功結果の (a) 報告の `effective_tree` を別の oid にする、(b) 有効 tree の entry のうち記帳の path でない 1 件の blob を変える | どちらも `restructure-codemod-failed`。書き換えない対照は成功する | 有効 tree の oid か entry の照合をしない |
| `CANDIDATE-U-DPROT-087` | 報告の手解決の候補 (`ambiguous`) が記帳の path にある | `restructure-bookkeeping-invalid` (その path) | 循環する記帳の path を通す |
| `CANDIDATE-U-DPROT-088` | (a) 存在しない `trustedBase`、(b) 形が不正な pin、(c) 移動表が無い、(d) 手編集の一覧が無い、(e) port が失敗を返す | 順に `restructure-input-missing`、同、`restructure-table-missing`、`restructure-hand-edits-missing`、`restructure-codemod-failed`。(a)〜(d) は port の呼び出し 0 回 | 欠落や失敗を成功にする |
| `CANDIDATE-U-DPROT-066` | 041 の前提の改訂: 実 repo の別文書の「許可した pin の一覧」と RP の「凍結した表の一覧」を読み、(a) 凍結の前 (一覧 0 行、定数 `null`、RP に対応行なし)、(b) 凍結の後 (RP に対応行が 1 行ある、定数 `null`、一覧 0 行。省略してよい中間の状態)、(c) pin の行の後 (一覧 1 行、RP に対応行 1 行、定数 `null`)、(d) 定数の後 (一覧 1 行、定数が一覧の行と全 field 一致、RP に対応行 1 行と旧い行の残置) の 4 状態を fixture にする。凍結の PR と pin の行の契約 PR は 1 本の文書 PR にまとめてよいので、(a) から (c) への直接の遷移 (1 本の文書 PR で RP の行と pin の行を同時に足す。定数は `null` のまま、src は変えない) も fixture にする。(e) (d) で、定数だけを一覧の行と違う `null` でない値に変える、または一覧だけを変える。(g) (d) で定数だけを `null` に戻す ((d) から (c))。続けて、定数が `null` のまま一覧の 1 行を新しい 1 行に差し替える ((c) から (c))。(f) (c) から (d) への遷移で、実際に変える file が `design-protection.ts` の定数だけ (テストと L6 の一覧は変えない) の fixture。(a) から (d) へ、および (b) から (d) へ定数だけを変える fixture も用意する (どちらも一覧が 0 行のまま)。実 repo では、RP の現行の行 (pin の表の path と `base_commit` に対応する行) の有無と、定数・一覧との対応を照合する | (a)〜(d) は整合し、(a) から (c) への直接の遷移も整合する (中間の (b) を必須にしない)。`allowedRestructurePins` の照合は成功する。(e) は失敗し、違う field を示す。(g) の 2 つの遷移は、どちらも照合が通る。RP の行の有無だけでは失敗しない。041 の「実文書は常に 0 行で定数は `null`」という前提は、本行の期待に置き換える。(f) (c) から (d) は照合が通る。pin の行を入れた後に必要な変更は定数だけである。(a) または (b) から定数だけを変えた fixture は、一覧 0 行と定数の不一致で失敗する。定数を有効にできる遷移は (c) から (d) だけである | 凍結の前後で RP の行が現れるだけで失敗する (041 の固定前提) / 一覧と定数と RP の整合を、実 repo の現時点の値でしか検証しない |

`forward-freeze-contracts` の結合テスト設計の実施層 (一括移動の前後) の oracle は次の 1 件である。同じ検査の既存の oracle `U-FREEZE-CONTRACT-001`〜`004` は `L7-unit-test-design.md` に置いたまま変えない。

| ID | Target | Oracle |
| --- | --- | --- |
| CANDIDATE-U-FREEZE-CONTRACT-005 | `integrationExecutionLayers(testDesignPath)` / `analyzeForwardFreezeContracts(input)` | 結合テスト設計の `executed_at_layer` に許す値は、旧配置 (file 名の層が L8) では L8 だけ、移動後 (file 名の層が L9) では L8 と L9 とする。旧配置の L9、どちらの配置でも L7・L10・欠落は `l8-execution-layer-mismatch`。移動後に残った L8 を拒むのは `test-design-naming` で、本検査は重ねて拒まない (移動の commit の新しい違反を、codemod 契約 §9 の集合 D だけに保つ)。殺す mutation: L9 を旧配置でも許す / 移動後に L9 だけを許す / 値の検査を外す |

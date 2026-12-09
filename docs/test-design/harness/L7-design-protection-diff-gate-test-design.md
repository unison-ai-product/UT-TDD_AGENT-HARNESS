---
title: "L7 design protection diff gate test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
updated: 2026-12-09
---

# 設計書保護 diff gate テスト設計 (issue #898)

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-10-13 | 001〜032 の確定 | issue #898 の契約確認 |
| 2026-12-07 | §6 (CANDIDATE-U-DPROT-033〜050) を追加 (草案、pair-freeze 前) | Issue #2344。再編移動 PR の分類 (`design-protection-restructure-move.md`) の oracle。#898 の PO 決定を改訂する変更で、改訂は PO が了承済み (#2344 に記録)。非著者 family の review を経て凍結する |
| 2026-12-08 | §3 に CANDIDATE-U-DPROT-051〜053 を追加し、§2 の fixture を merge-base 対応にした (草案、pair-freeze 前) | ローカルの `--base origin/main --head HEAD` が、枝を切った後に main が変えた設計書を誤って BLOCK していた。diff 基点を `git merge-base` に改める (L6 §2 の改訂、CI の merge commit `^1` と等価)。本体の diff に限る改訂で、再編移動 PR の base `B` は変えない (#2344)。非著者 family の review を経て merge された時点で凍結する。 |
| 2026-12-08 | CANDIDATE-U-DPROT-050 の移動先を訂正 | move (3) の移動先を `docs/test-design/` 配下に揃え、保護先から逆算して `R_base` に含める観点を保つ。対応する L6 は変更しない |
| 2026-12-09 | §6.4 に CANDIDATE-U-DPROT-054〜064 を追加 (草案、pair-freeze 前) | Issue #2344。再編移動 PR の期待 tree に、記帳の path (契約に固定した 3 path) だけ base の blob を重ねる改訂 (`design-protection-restructure-move.md` §3・§4・§7・§8) の oracle。既存の 033〜050 の行は変えない。決定は #2344 の comment 7545307092 (advisor `claude-fable-5-2`、decision=design、2026-12-09)。非著者 family の review を経て凍結する |

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/design-protection-diff-gate.md` である。
本書はその §3 分類規則、§4 拒否規則、§5 出力、§7 CI 接続、§8 不変条件を検証する oracle を定義する。再編移動 PR の分類 (`docs/design/harness/L6-function-design/design-protection-restructure-move.md`、Issue #2344) の oracle は §6 に置く。
共有の `docs/test-design/harness/L7-unit-test-design.md` には索引 (§設計書保護 diff gate) だけを置き、本書が詳細の正本である。

候補IDで引用したRedの登録は #1012 でmainへ到達した。この昇格PRで候補001〜032を正式 ID `U-DPROT-*` へ1:1に昇格し、登録済みRedの引用も同時に書き換える (設計文書 §10.3)。
Redのテスト (`it.fails`) は `tests/design-protection.test.ts` と `tests/design-protection-repository-contract.test.ts` に置く。実装 PR は `it.fails` を `it` に戻して Green を観測するだけで、本書には触れない。
§2 の再利用部品の挙動不変は、それらを使う既存テストが無変更で green であることで確かめる。なお CI の step manifest からは `plan admission-check` step を外した(#1168、方針は #1078 issuecomment-6265568869)。

## 2. fixture

- 純粋関数 (`classifyPullRequestChanges` / `checkDesignProtection`) の行は、`PlanChange` の配列か、`git diff --name-status -z` 形式の bytes を返す fake `GitCommandPort` で作る。この fake は `rev-parse` と `diff` に加えて `merge-base` にも応答する (`merge-base` は base の解決結果の 40 hex を返す。応答できない fake では 001〜032 が `merge-base` の呼び出しで壊れる)。053 だけは `merge-base` を失敗させる。
- git 経路の行 (013、014、022、023、051〜053) は temp directory に実 git repository を作る。CLI の終了 code を注入した git port で見る行 (032) と、入力境界の行 (031) は実 git を使わない。開発 worktree や実 repository を対象にしない。
- 保護対象の既存ファイルは `docs/design/harness/x.md` と `docs/test-design/harness/y.md` を base に commit して用意する。
- 実装 PR は `src/a.ts` の変更を、scripts の行は `scripts/b.sh` の変更を含めて作る。
- 単一定義点の行 (027) は実 repo の `docs/governance/repository-structure.md` を読む。028 と 029 は `paths` 引数か fake の変更列を使う純粋関数の行、030 は実 repo と temp の実 git repository の行である。
- CI policy の行 (016、024〜026) は、実 repo の workflow を読み込んだ `GithubWorkflowDoc` を複製し、1 点だけ変えて `analyzeGithubCiPolicy` にかける。
- 各行は L6 の規則を 1 本だけ殺すように作る。D / R は `docs/design/` (002 / 003) と `docs/test-design/` (018 / 019) を別の行で固定する。ref の解決失敗 (013) と diff の実行失敗 (020) も別の行で固定する。

## 3. Candidate oracle matrix

| Candidate | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `U-DPROT-001` | 実装 PR (`src/a.ts` を M) で `docs/design/harness/x.md` を M | `ok=false`、違反 1 件 `protected-modified` (path = x.md)、分類 `implementation` | M を許可にする / 保護 prefix から `docs/design/` を外す |
| `U-DPROT-002` | 実装 PR で `docs/design/harness/x.md` を D | `ok=false`、違反 `protected-deleted` | D を許可にする / D を base 側 path で照合しない |
| `U-DPROT-003` | 実装 PR で (a) `docs/design/harness/x.md` → `docs/design/harness/z.md` の R、(b) `docs/design/harness/x.md` → `docs/archive/x.md` の R | (a)(b) とも `ok=false`、違反 `protected-renamed` (from = x.md) | rename を head 側 path だけで判定する ((b) が通る) / R を added に丸める |
| `U-DPROT-004` | 実装 PR で `docs/design/harness/new.md` を A、および `docs/archive/old.md` → `docs/design/harness/moved.md` の R | `ok=true`、違反 0 件 | A を拒否する / 保護対象外からの rename を拒否する |
| `U-DPROT-005` | 実装 PR で `docs/test-design/harness/y.md` を M | `ok=false`、違反 `protected-modified` | 保護 prefix から `docs/test-design/` を外す |
| `U-DPROT-006` | `scripts/b.sh` だけを含み src を含まない PR で `docs/design/harness/x.md` を M | `ok=false`、分類 `implementation` | 実装 PR の判定を `src/` だけにする |
| `U-DPROT-007` | 実装側の path が rename の `from` だけにある PR (`src/a.ts` → `lib/a.ts` の R) で `docs/design/harness/x.md` を M | `ok=false`、分類 `implementation` | 分類で rename の `from` を見ない |
| `U-DPROT-008` | 契約 PR + Red (src も scripts も含まない) で `docs/design/harness/x.md` と `docs/test-design/harness/y.md` を M、別の設計文書を D、`tests/z.test.ts` を A と M | `ok=true`、分類 `non-implementation`、違反 0 件 | 分類を見ずに常に保護規則をかける / `tests/` を実装 PR の発火条件に入れる |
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
| `U-DPROT-027` | 実 repo の `docs/governance/repository-structure.md` §3.1 の 2 つの表 (判定 path、保護 path) を読み、`IMPLEMENTATION_PATH_PREFIXES` / `PROTECTED_PATH_PREFIXES` と比べる。加えて、(a) 表の見出しを変えた文書、(b) 表の行を 0 件にした文書、(c) 表に `lib/` を 1 行足した文書を同じ比較関数にかける | 実 repo では両方とも集合として一致。(a)(b) は「表を読めない」で失敗し、空集合同士の一致として通さない。(c) は判定 path の不一致で失敗し、差分に `lib/` を示す。加えて (d) 2 つの表それぞれの行の順序を入れ替えた文書 (定数は据え置き) は一致する | 定数か表の片方だけを変えても通る / 表が読めないとき空集合を返して、空の定数と一致させる / 順序込みで比べて、並べ替えだけで赤にする ((d) が失敗する) |
| `U-DPROT-028` | `paths = { implementation: ["product/"], protected: ["spec/design/"] }` を渡す。(a) `product/a.ts` と `spec/design/x.md` を M、(b) `src/a.ts` と `spec/design/x.md` を M、(c) `product/a.ts` と `docs/design/harness/x.md` を M | (a) `ok=false`、分類 `implementation`、違反 `protected-modified` (path = spec/design/x.md)。(b) 分類 `non-implementation`、`ok=true`。(c) 分類 `implementation`、違反 0 件、`ok=true` | 分類か拒否の関数の中に `src/` / `docs/design/` を直接書き、`paths` を無視する ((a) が PASS、(b) が BLOCK になる) |
| `U-DPROT-029` | 実装 PR で (a) `src/a.ts` → `product/a.ts` の R (既定の定数のまま)、(b) `scripts/b.sh` → `tools/b.sh` の R、(c) `src/a.ts` → `src/sub/a.ts` の R、(d) `paths.implementation = ["src/", "product/"]` を渡して (a) と同じ R、(e) `src/a.ts` → `docs/design/harness/moved.md` の R | (a)(b)(e) は `ok=false`、違反 `implementation-moved-out` 1 件だけ (path = 移動先、from = 移動元)。(e) は保護対象への rename の許可 (004) より移動の拒否が優先する。(c)(d) は違反 0 件、`ok=true` | 判定 path の外への rename を許可する ((a) が PASS) / 判定 path の中での rename まで拒否する ((c) が BLOCK) / 移動先の判定に定数ではなく固定の `src/` を使う ((d) が BLOCK) / 保護対象への rename の許可を先に判定する ((e) が PASS) |
| `U-DPROT-030` | 実 repo の HEAD で `git ls-files` を読み、`IMPLEMENTATION_PATH_PREFIXES` と `PROTECTED_PATH_PREFIXES` の各 prefix の配下の追跡ファイルを数える。加えて、temp の実 git repository で `src/` 配下を全部 `product/` へ動かした commit (定数は据え置き) に同じ確認をかける | 実 repo では各 prefix とも 1 件以上。temp repository では `src/` が 0 件で失敗し、空の prefix に `src/` を示す | 置き場の存在を確かめない (全部を動かしても 027 が一致のまま通る) / working tree を読み、追跡されていないファイルで空を見逃す |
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

- 本書の oracle は `docs/design/` と `docs/test-design/` の保護だけを扱う。`tests/` の oracle 保護、追加による実質上書き、push event の検査は対象外 (設計文書 §9)。
- テスト設計の確定・正式 ID への昇格・Red のテストは、src/ も scripts/ も含まない PR (契約 PR + Red) で入れる (設計文書 §10.2)。開発 repo を読むテストファイルがあるときは次項の §10.3 の順序が優先する。実装 PR は本書と共有の索引に触れず、Green にするだけにする。本書は昇格のための例外 oracle を持たない。
- 開発 repo を読むテストファイル (`test-repository-isolation` が読取ありと判定するもの) の Red は、その登録行と一緒に入れる。順序は L6 §10.3 に従い、(1) 候補 ID で引用する Red と登録行、(2) 昇格 (全件) とテストの引用の正式 ID への書き換え、(3) 実装 PR とする。昇格を Red より先に入れない (未引用の正式 ID は `oracle-test-trace` が拒否する)。
- candidate の存在だけを Green の証跡にしない。
- 契約 PR + Red で、`src/github/design-protection.ts` がまだ無いために import が失敗して `it.fails` が成立しても、それは各 guard の Red の証拠にならない。実装 PR は、候補ごとに L6 の規則を 1 本だけ殺す mutation を入れて Red になることを確かめ、そのログを §5 の証跡に残す (issue #898 の契約確認、2026-10-13)。
- 009(b)(c) は L6 §3 / §9 の非保証境界を固定する。workflow 内容の CI policy 検査016/024〜026とは別である。issue #973 で分類対象を広げないと決めたので (2026-11-02)、009(b)(c) の期待は変えない。L6 §3 の再開条件で広げることになったら、その契約改訂で期待を `implementation` / `BLOCK` に反転する。
- 027〜030 は L6 §3.1 の単一定義点と、表と定数を据え置いた移動の検出を固定する (issue #913)。工程 ④ の移動 PR は repository-structure.md §3.1 の表と定数を同時に直し、027 を Green のまま通す。移動後の実際の path で実装 PR が BLOCK になる Red→Green は、その移動 PR が自分の差分で示す。現行001〜026を移動後の証明へ流用しない。

## 5. Required evidence

実装 PR は次を残す。

- 各 candidate の Red→Green ログ (mutation を入れた Red の再現を含む)。
- 既存 admission テスト (`tests/` の plan-admission 系) が無変更で green であること。
- typecheck / Biome、Linux / Windows / aggregate CI の run ID、exact HEAD、非著者 closing receipt digest。

## 6. 再編移動 PR の oracle (Issue #2344、草案)

対になる設計文書は `docs/design/harness/L6-function-design/design-protection-restructure-move.md` (以下「別文書」) である。本節は別文書の §2 発火、§3 base への固定、§4 pin と手編集の一覧、§5 保護の範囲と tree の一致、§6 範囲の外の差分、§7 main の先行、§8 理由 code と出力、§9 DbC を検証する oracle を定義する。ID は候補 (`CANDIDATE-U-DPROT-033〜050`) で、Red の登録と昇格は §4 と別文書の順序 (本体 L6 §10.2・§10.3) に従う。

### 6.1 fixture

- temp directory に実 git repository を作る。開発 worktree と実 repository を対象にしない (041 だけは実 repo の別文書を読む)。
- commit の形: `O` = 移動表の `base_commit` (保護対象 `docs/design/harness/x.md`・`docs/test-design/harness/y.md`、実装 `src/a.ts` (x.md の path を文字列で持つ)、移動対象 `docs/templates/p/` の dir と `docs/templates/v.json`)。`B` = `O` に、移動表 (`docs/governance/candidates/v4-roadmap/migration/issue9999-move-table-fixture.json`)、手編集の一覧、codemod の入口 (`scripts/fixture-codemod.mjs`) を足した commit。`H` = `B` を第 1 親とする merge commit で、PR 側の変更を持つ。
- 期待 tree `TE` は、fake の `RestructureCodemodPort` が、fixture の移動表どおりに `O` の tree の entry を付け替え、移動元の path の文字列を移動先へ置き換えた blob を一時の object dir に書いて作る。fake は呼ばれた `codemodCommit` と `codemodEntryPath` と呼び出し回数を記録する。042(b)・048 だけは system の port を使い、`B` の tree にある小さな入口 script (同じ付け替えを git の plumbing で行う) を実行する。
- 「移動 PR 相当の H」は、`TE` をそのまま `H` の tree にし、手編集の一覧に載せた file だけを手で変えたものである。各行は別文書の規則を 1 本だけ殺すように、この H から 1 点だけ変えて作る。
- pin は `checkDesignProtection` の `pin` 引数で渡す (定数 `RESTRUCTURE_MOVE_PIN` は `main` では `null` のまま。041 だけが定数を読む)。

### 6.2 Candidate oracle matrix

| Candidate | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-DPROT-033` | (a) pin = `null` で、移動 PR 相当の H (保護対象の R と M を含む)、(b) pin あり・非実装 PR (docs だけの変更)、(c) pin あり・違反 0 件の実装 PR (`src/a.ts` だけを M) | (a) `ok=false`、分類 `implementation`、本体の違反 (`protected-renamed` など)、`restructure.evaluated=false`。(b)(c) 本体どおり `ok=true`。3 つとも codemod の port の呼び出し 0 回 | pin を見ずに常に評価する / 非実装 PR や違反 0 件の PR でも codemod を起動する |
| `CANDIDATE-U-DPROT-034` | pin あり、移動 PR 相当の H (保護対象の rename と本文の path の書き換え、`src/a.ts` の書き換え、一覧に載せた `tests/t.test.ts` の手編集)。同じ tree で commit の author・日時・message だけを変えた H' も渡す。環境変数 `UT_TDD_ALLOW_DESIGN_EDIT=1` を設定した実行も行う | H と H' で同じ結果: `ok=true`、分類 `restructure-move`、`violations=[]`、`restructure.reasons=[]`、`restructure` に移動表の digest・codemod の commit (= B)・期待 tree と head の tree の oid。環境変数は結果を変えない | 本体の違反を残したまま `ok=true` にする / commit の metadata や環境変数で結果が変わる / 分類を `implementation` のまま返す |
| `CANDIDATE-U-DPROT-035` | 034 の H に加えて、head 側で (a) pin の `codemodEntryPath` である `scripts/fixture-codemod.mjs` を、head の tree を出力するように書き換える、(b) 移動表の file を書き換える、(c) 解決表を足す、(d) codemod の入口が import する gate の module でない補助 file `scripts/fixture-codemod-lib.mjs` を、head の tree を出力するように書き換える。いずれも手編集の一覧には載せない | (a) は gate の module なので `ok=false`、理由 `restructure-gate-modified` (その path)。(b)(c)(d) は `ok=false`、理由 `restructure-outside-mismatch` (その path)。いずれも期待 tree は B の codemod (B の入口と補助 file) から作られ、head の変更は TE に反映されない。fake の port が受け取った `codemodCommit` は B で、head の SHA を 1 度も受け取らない。移動表の digest は B の blob から求める | codemod・移動表・解決表を head 側の tree から読む ((a) や (d) が PASS する) / head の差分を一覧外の差分として数えない / codemod の入口を gate の module として扱わない ((a) が `restructure-outside-mismatch` になる) |
| `CANDIDATE-U-DPROT-036` | 034 の H から 1 点だけ変える: (a) 保護対象の移動先の文書の 1 byte を変える、(b) 移動先の文書の mode を `100755` にする、(c) 保護 path の下に新しい文書を 1 つ足す、(d) 保護対象を保護 path の外 (`docs/archive/`) へ動かす `kind: file` の move を持つ表で、移動先の文書を手編集の一覧に載せて書き換える。加えて (e) 保護対象 60 件を、本文の 60% 以上を書き換えながら別 dir へ動かす表 (`git diff --find-renames` では rename と検出されない) で、H を TE どおりにする | (a)(b)(c) `restructure-protected-mismatch` (その path)。(d) `restructure-hand-edits-invalid` (一覧の path が `R_head`)。(e) `ok=true`、分類 `restructure-move` | 変更種別 (R / M / D) や rename の類似度で判定する ((e) が BLOCK、または (a) が通る) / mode や新規追加を比べない / 保護の外へ出た移動先を保護の範囲から外す ((d) が通る) |
| `CANDIDATE-U-DPROT-037` | 034 の H で、手編集の一覧に載っていない `src/b.ts` を 1 行だけ手で変える (他は 034 と同じ) | `ok=false`、分類 `implementation`、理由 `restructure-outside-mismatch` 1 件 (path = `src/b.ts`)、本体の違反も全件返る | 一覧外の差分を許す / 最初の不一致で打ち切り本体の違反を落とす |
| `CANDIDATE-U-DPROT-038` | 034 から 1 点だけ変える: (a) codemod が書き換える `src/a.ts` を H で書き換えずに残す (適用漏れ)、(b) 一覧に載せた `tests/t.test.ts` を H で TE と同じにする (手編集なし)、(c) 一覧の `files` を path の降順にする、(d) 一覧に同じ path を 2 回載せる | (a) `restructure-outside-mismatch` (`src/a.ts`)。(b) `restructure-hand-edit-unused`。(c)(d) `restructure-hand-edits-invalid` | PR が変えた path だけを検査し適用漏れを見逃す / 一覧を実際の手編集の集合と照合しない / 一覧の形式を検査しない |
| `CANDIDATE-U-DPROT-039` | 034 の H で、(a) gate の module `src/github/design-protection.ts` の pin の値を手で変える、(b) 同じ file を手編集の一覧に載せて変える、(c) `package-lock.json` を変える、(d) pin の `codemodEntryPath` の script を手編集の一覧に載せて変える | (a)(c) `restructure-gate-modified`。(b)(d) `restructure-hand-edits-invalid` | gate の module を一覧で手編集できる / 依存の変更を通す |
| `CANDIDATE-U-DPROT-040` | pin の `moveTableSha256` を、(a) B の移動表の blob の sha256 と 1 文字違う値にする、(b) 正しい値のまま、B の移動表の末尾に改行を 1 つ足す、(c) 正しい値で、Windows の checkout で working tree の移動表が CRLF になっている。手編集の一覧の sha256 だけを違えた (d) と、codemod の報告の解決表の sha256 が pin の `resolutionsSha256` と違う (e) (B の解決表の `replace` で保護対象に任意の文字列を入れた版) も渡す | (a)(b)(d)(e) `ok=false`、理由 `restructure-digest-mismatch` 1 件 (detail に移動表・一覧・解決表のどれか)、内容の理由を返さない。(a)(b)(d) は codemod の port の呼び出し 0 回。(c) は blob から求めるので一致し、`ok=true` | digest の不一致でも codemod を起動して内容で判定する / digest を working tree の file から求める ((c) が BLOCK) / 一覧の digest を照合しない / 解決表を pin で固定しない ((e) が PASS) |
| `CANDIDATE-U-DPROT-041` | 実 repo の別文書の「許可した pin の一覧」を `allowedRestructurePins` で読み、`RESTRUCTURE_MOVE_PIN` と照合する。加えて (a) 一覧を 2 行にした文書、(b) 表の見出しを変えた文書、(c) 1 行の一覧と、その行と 1 field だけ違う定数 | 実 repo では一覧 0 行・定数 `null` で一致。(a)(b) は失敗 (読めない表を 0 行として通さない、2 行以上は一回限りに反する)。(c) は不一致で失敗し、違う field を示す | 定数か一覧の片方だけを変えても通る / 表が読めないとき 0 行を返す / 複数の pin を許す |
| `CANDIDATE-U-DPROT-042` | fail-close: (a) fake の port が `{ ok: false, exitCode: 3, stopReasons: ["unresolved"] }` を返す、(b) system の port で入口 script が終了コード 1 で終わる、(c) port が tree の oid の無い報告を返す、(d) B の tree の `moveTablePath` に file が無い、(e) `handEditsPath` に file が無い、(f) 移動表の `base_commit` が object database に無い | すべて `ok=false`、分類 `implementation`、本体の違反を全件返す。理由は (a)(b)(c) `restructure-codemod-failed` (detail に終了コードと止める理由)、(d) `restructure-table-missing`、(e) `restructure-hand-edits-missing`、(f) `restructure-input-missing`。(d)(e)(f) は port の呼び出し 0 回 | codemod の失敗を「期待 tree = head の tree」や「評価しない (本体の結果だけ)」に倒して PASS / 予期しない終了コード 1 を止めた理由として扱わずに読み飛ばす |
| `CANDIDATE-U-DPROT-043` | main の先行: (a) `O` と `B` の間で main が保護対象 `x.md` を変えた、(b) `O` と `B` の間で main が codemod の書き換える `src/a.ts` を変えた、(c) `O` と `B` の間で main が codemod の触らない `src/c.ts` を変えた (H は B の `src/c.ts` のまま) | (a)(b) `ok=false`、理由 `restructure-base-advanced` (その path)。(c) `ok=true`、分類 `restructure-move` | 保護の範囲の凍結を検査しない ((a) で main の変更を巻き戻して PASS) / codemod が触る path の先行を見逃す ((b)) / codemod が触らない path の先行まで止める ((c) が BLOCK) |
| `CANDIDATE-U-DPROT-044` | 移動後の Red → Green: 034 の H を merge した commit を新しい base `B2` とし、codemod が書き換えた定数 (保護 path の移動先を含む `paths`) で、(a) `src/a.ts` と移動先の保護対象の文書を M する通常の実装 PR、(b) 同じ PR を pin を残したまま評価、(c) 同じ差分を移動前の定数 (`paths` = B の値) で評価 | (a) `ok=false`、`protected-modified` (移動先の path)。(b) 同じ違反に加えて `restructure-base-advanced` で BLOCK (一回限り)。(c) 移動先の path は移動前の保護 path の外なので `protected-modified` が出ない (Red の参照値) | 移動後の定数で保護 path を判定しない ((a) が PASS) / 移動 PR の merge 後も同じ pin で再び PASS できる ((b)) |
| `CANDIDATE-U-DPROT-045` | 保護対象を含まず、`src/a.ts` を判定 path の外 (`product/a.ts`) へ動かすだけの表で、H を TE どおりにする (本体の違反は `implementation-moved-out` だけ) | `ok=true`、分類 `restructure-move` | 再編移動 PR の評価を保護対象の違反があるときだけに限る (`implementation-moved-out` だけの移動 PR が BLOCK) |
| `CANDIDATE-U-DPROT-046` | pin あり、#973 の境界: (a) `.claude/hooks/work-guard.ts` と保護対象 `x.md` を M、(b) `.github/workflows/harness-check.yml` と `y.md` を M。いずれも src/scripts を含まない | 本体 009(b)(c) と同じ `ok=true`、分類 `non-implementation`、codemod の port の呼び出し 0 回 | 再編移動 PR の導入に合わせて分類対象を hooks / workflow へ広げる / 非実装 PR でも評価する |
| `CANDIDATE-U-DPROT-047` | pin あり、通常の実装 PR: `src/a.ts` を M し、保護対象 `x.md` の本文を 1 行変える (移動は無い) | `ok=false`、分類 `implementation`、違反 `protected-modified` (x.md) が残る。`restructure.evaluated=true` で、理由に `restructure-protected-mismatch` を含む | pin が有効な間は保護対象の変更を広く通す / 再編移動 PR の評価の失敗で本体の違反を消す |
| `CANDIDATE-U-DPROT-048` | system の port で 034 の評価を実行し、前後で実 git repository の ref、HEAD、index、working tree、object database の object 数と、一時 dir の残存を比べる | 前後で差 0。期待 tree の object は一時の object dir にだけあり、終了後に一時 dir が残らない | 期待 tree を repository の object database に書く / codemod を working tree や head の checkout で実行する / 一時 dir を残す |
| `CANDIDATE-U-DPROT-049` | `runDesignProtectionCommand` に fake の git port と codemod port を注入し、(a) 034 の PASS、(b) 037 の BLOCK、(c) 042(a) の BLOCK を実行。`--json` 付きでも実行する | (a) 終了 code 0、`design-protection: PASS (restructure-move)` と digest・期待 tree の行。(b)(c) 終了 code 1、本体の BLOCK 行・違反行に加えて理由 1 件につき 1 行。`--json` は `restructure` を含む | 終了 code を分類から計算する / 再編移動 PR の PASS を本体の PASS 行と区別しない |
| `CANDIDATE-U-DPROT-050` | 保護の範囲の算出: 表が (1) `docs/design` → `design` の `kind: dir` の move、(2) `docs/test-design/harness/y.md` → `docs/archive/y.md` の `kind: file` の move、(3) `docs/notes/n.md` → `docs/test-design/harness/n.md` の `kind: file` の move を持ち、codemod が `PROTECTED_PATH_PREFIXES` を `["design/", "docs/test-design/"]` に書き換えた fixture で、`restructureProtectedRegion` に head 側の prefix を渡す | `R_base` は `docs/design/harness/x.md`、`docs/test-design/harness/y.md`、`docs/notes/n.md` (移動先が保護 path) を含み、`src/a.ts` を含まない。`R_head` は `design/harness/x.md`、`docs/archive/y.md` (保護の外への移動先)、`docs/test-design/harness/n.md`、`TH` で手で足した `docs/design/new.md` を含み、`src/a.ts` を含まない。tree の列挙の順を入れ替えても同じ集合 | 保護の範囲を head 側の prefix だけで決める (`docs/design/new.md` と `R_base` の x.md が漏れる) / base 側の prefix だけで決める (`design/harness/x.md` が漏れる) / `kind: dir` の移動だけを写像する (`docs/archive/y.md` と `docs/notes/n.md` が漏れる) |

### 6.3 Gate and scope fence (再編移動 PR)

- 033〜050 は別文書の契約だけを検証する。本体の 001〜032 の期待は変えない (本体の 009(b)(c) は 046 で再確認する)。
- 移動 PR そのものの受入 (#2344 の受入条件 2、#2323 のリハーサルで移動 PR 相当の差分が PASS し、通常の実装 PR は BLOCK のまま) は、使い捨ての branch で、B に例示の表 (digest `5326d966…be0ca`) の pin を置いて実行し、その記録を #2323 に残す。`main` の pin は `null` のままで、このリハーサルの pin を `main` へ入れない。
- 044 の Red → Green は、本番の移動 PR が自分の差分 (codemod が書き換えた定数と、一覧に載せたテスト) で同じ形を示す (別文書 §9、#913 の完了条件 2)。fixture の 044 は、その形が契約として成り立つことの確認であり、本番の証明の代わりにしない。

### 6.4 記帳の path の重ね合わせの oracle (草案)

別文書の §3 (`T0'`)・§4 (記帳の path、重ね合わせ、三者の一致)・§7 (凍結から外す)・§8 (`restructure-bookkeeping-invalid`、`restructure-digest-mismatch` の拡張) を検証する。fixture は §6.1 に、記帳の path 3 つ (`docs/design/harness/L4-basic-design/repository-placement.md`、別文書、`src/github/design-protection.ts` の fixture 版) を `O` に足したものを使う。「重ねた H」は、`O` の後に main が記帳の path だけを変えた `B` を作り、`TE` (`T0'` に codemod を適用) をそのまま `H` の tree にしたものである。

| Candidate | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-DPROT-054` | 重ねた H。`O` と `B` の間で main が記帳の path の 3 つとも blob を変えている (digest の行、pin の行、定数)。他は 034 と同じ | `ok=true`、分類 `restructure-move`、`violations=[]`。`restructure.expectedTree` は `T0'` から作った tree で、`T0` から作った tree と違う。port が受け取った重ね合わせは 3 件 (path の昇順) | 記帳の path の先行を凍結の検査で BLOCK する (重ね合わせが無い) / 重ねても `TE` に反映しない / 重ね合わせを `H` 側の blob から作る |
| `CANDIDATE-U-DPROT-055` | `O` と `B` の間で main が、記帳の path でない保護対象 `x.md` (a)、codemod が書き換える `src/a.ts` (b) を変えた。同時に記帳の path も変えている。H は `TE` どおり | (a)(b) `ok=false`、理由 `restructure-base-advanced` (その path)。記帳の path は理由に含まれない | 凍結の検査から記帳の path 以外も外す / 記帳の path が変わっていれば凍結の検査全体を飛ばす |
| `CANDIDATE-U-DPROT-056` | 記帳の path が `T0` と `TB` の間で (a) `TB` に無い (削除)、(b) `T0` に無い (追加)、(c) mode が `100644` から `100755` に変わった、(d) `T0` の path が `TB` では別の path へ rename された。いずれも他の path は 034 のとおり | すべて `ok=false`、分類 `implementation`、理由 `restructure-bookkeeping-invalid` (その path、全件)。codemod の port の呼び出し 0 回。内容の理由は返さない | 追加・削除・mode の変更でも重ねる / 重ねられない path を黙って `T0` のままにして PASS / 重ね合わせの不正を内容の理由として codemod を起動する |
| `CANDIDATE-U-DPROT-057` | 記帳の path 3 つのうち別文書の path が、移動表の移動元 (`kind: file`、移動先 `docs/archive/design-protection-restructure-move.md`) で、`B` で blob が変わっている。H は、移動先の path に、重ねた blob に codemod を適用した内容を持つ | `ok=true`、分類 `restructure-move`。重ね合わせの path は移動前の path で、移動後の path への重ね合わせは 0 件。移動先の `TH` の entry は `TE` と一致する。H の移動先の blob を `T0` の blob に codemod を適用した内容にすると `restructure-protected-mismatch` | 重ねる path を移動後の path にする (移動先の path が `T0` に無く `restructure-bookkeeping-invalid` になる) / 移動元の記帳の path を重ね合わせから外して `T0` の blob で期待 tree を作る |
| `CANDIDATE-U-DPROT-058` | 三者の一致: pin の `moveTableSha256` (`B` の定数) / 移動表の blob の sha256 / RP の行の digest のうち、(a) 定数だけを 1 文字違える、(b) 移動表だけを変えて (定数と RP は元の値)、(c) RP の行だけを違える。(d) 三者とも一致する | (a)(b)(c) `ok=false`、理由 `restructure-digest-mismatch` で、detail が違う組 (定数と表、表と RP、定数と RP のどれか) を示す。codemod の port の呼び出し 0 回。(d) `ok=true` | 三者のうち 2 つしか照合しない / 一致を `H` 側の定数や RP から読む / 不一致でも codemod を起動して内容の理由だけを返す |
| `CANDIDATE-U-DPROT-059` | 三者の一致の入力の欠落: (a) `B` の定数の宣言が読めない (宣言を消す)、(b) RP に表の行が無い、(c) RP に同じ表の行が 2 行ある | すべて `ok=false`、理由 `restructure-digest-mismatch` (detail に欠落か重複)。評価に進まず PASS にならない | 読めない定数や行を `null` や 0 行として通す / 2 行を先頭の行だけで判定する |
| `CANDIDATE-U-DPROT-060` | 重ねた H から 1 点だけ変える: (a) `H` の `design-protection.ts` の定数を、`B` の値と違う値に手で変える、(b) `H` の RP の行を `B` の行と違う digest に変える、(c) `H` の別文書の pin の行を消す | (a)(b)(c) `ok=false`、理由 `restructure-protected-mismatch` (その path) または `design-protection.ts` は gate の module なので `restructure-gate-modified`。記帳の path の差分の中身を gate が別に許す経路は無い (`TH` が `TE` と違えば BLOCK) | 記帳の path を `TE` との一致の検査から外す / 差分の中身を検査しないことを「`TH` の任意の blob を許す」に広げる |
| `CANDIDATE-U-DPROT-061` | `H` で、gate の module `src/github/design-protection-restructure-move.ts` (a)、`src/github/design-protection-restructure-codemod.ts` (b)、`src/github/design-protection-restructure-inputs.ts` (e) を、手編集の一覧に載せずに書き換える。(c) 同じ 3 file を手編集の一覧に載せて書き換える。(d) 3 file を書き換えず `TE` と一致させる | (a)(b)(e) `ok=false`、理由 `restructure-gate-modified` (その path)。(c) `restructure-hand-edits-invalid`。(d) `ok=true` | 新しい 3 つの module (評価器、隔離した codemod の実行、入力の解析) を gate の module に数えず、一覧外の差分 (`restructure-outside-mismatch`) や手編集で通す |
| `CANDIDATE-U-DPROT-062` | 重ね合わせは §3 の入力の固定を破らない: 054 の入力で (a) `H` 側の記帳の path を `B` と違う blob にした `H'`、(b) codemod の入口を `H` で変えた `H''` を渡し、port が読んだ object の識別子を記録する | (a)(b) 重ね合わせの blob は `B` (= `TB`) の oid だけから作られ、`H` の記帳の path の blob は読まれない。(a) は `restructure-protected-mismatch`、(b) は `restructure-gate-modified` | 重ねる元を `H` の tree にする (人が書き換えた blob が期待 tree に入って PASS) |
| `CANDIDATE-U-DPROT-063` | 重ねた H で、(a) `restructureProtectedRegion` の `R_base` に記帳の path が含まれても、§7 の検査対象から外れている、(b) 記帳の path が保護の範囲の外に出ない (`R_head` に入る) | (a) 記帳の path の `T0` と `TB` の差は `restructure-base-advanced` を返さない。(b) `R_head` に 3 path とも含まれ、`TH` と `TE` の一致が検査される。tree の列挙の順を入れ替えても同じ | 記帳の path を `R_head` から外す (人が書き換えられる入口になる) / 除外を path の prefix 一致で広げる |
| `CANDIDATE-U-DPROT-064` | 記帳の path の一覧が閉じている: (a) 3 path に似た path (`docs/design/harness/L4-basic-design/repository-placement.md.bak`、`src/github/design-protection.test.ts`、大文字小文字だけ違う path) を main で変えた、(b) 記帳の path の一覧を足す入口 (PR label、環境変数 `UT_TDD_ALLOW_BOOKKEEPING=1`、PR 本文の marker、CLI option) を与える | (a) その path は凍結の検査に残り `restructure-base-advanced` (その path)。(b) 結果は入口なしと同じ。一覧は契約の 3 path の bytes の完全一致だけ | prefix や大文字小文字を区別しない比較で記帳の path を広げる / 人の入力で記帳の path を足せる |

- 054〜064 は別文書の改訂の契約だけを検証し、033〜050 の期待は変えない。054 の重ねた H の `TE` から codemod の出力の範囲を除いた部分は、034 と同じ検査 (§6 の範囲の外の差分) を通る。
- 重ね合わせが成り立つ現実の確認 (記帳の path が全部先行した本番の `main` で、凍結 PR・pin の行の PR・定数の PR の後に切り替えの PR が PASS する) は、#2323 のリハーサルの使い捨ての branch で行い、記録を #2323 に残す。fixture の 054 は契約が成り立つことの確認であり、本番の証明の代わりにしない。

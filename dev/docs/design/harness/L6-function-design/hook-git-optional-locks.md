---
title: "hook の Git 読み取りと optional lock"
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_hook_git_optional_locks
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-hook-git-optional-locks-test-design.md
issue: 1909
---

# hook の Git 読み取りと optional lock

> pair-freeze 済み (HGIT-007 の契約変更、#2410 の r2 PASS)。

## 製品契約

canary.10 の work-guard で起動した `git status --porcelain` は、読み取り時に optional index lock を取ることがある。Windows の隔離試験では保持中の Git を終了させると空の `index.lock` が残り、次の `git add` が失敗した。Git の読み取りを実行する子だけに optional lock の無効化を適用し、利用者の Git 操作を妨げないようにする。[計測結果](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1909#issuecomment-7271686804)

| 機能 | Signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| hook の読み取り専用 Git 起動 | `runHookReadOnlyGit(args, options) => GitResult` | hook が Git への書き込みを伴わない引数を指定 | 共通の起動経路がその子に `GIT_OPTIONAL_LOCKS=0` を与え、元のコマンドの結果を返す | 比較対象は同じ Git、引数、cwd、環境、入出力設定。親環境と書き込み側の Git には波及させない | `CANDIDATE-U-HGIT-001` `CANDIDATE-U-HGIT-002` `CANDIDATE-U-HGIT-003` `CANDIDATE-U-HGIT-004` `CANDIDATE-U-HGIT-005` `CANDIDATE-U-HGIT-006` `CANDIDATE-U-HGIT-007` |

表の Signature は境界を示す。既存の同期・非同期 API とエラーの伝搬を保持する。呼び出し元に個別の環境設定を散らさず、共通の起動箇所で子の環境を組み立てる。呼び出し元の実効環境を引き継ぎ、`GIT_OPTIONAL_LOCKS` だけを上書きする。Windows で同じキーの大小文字違いがある場合も子に渡す値を一意にする。書き込みを伴う呼び出しは別経路にし、許容理由を呼び出し箇所と検査で示す。

## 適用範囲

| hook 経路 | 適用 |
| --- | --- |
| `agent-guard` と `work-guard` | ソースと Pack の guard から直接または共有モジュールを介して実行する Git の読み取り |
| `session start` と `session summary` | 起動時および集計時の HEAD、変更情報、作業ツリー情報などの読み取り。summary が起動する DB 更新 worker の Git 読み取りを含む |
| `hook post-tool-use` と `hook subagent-stop` | 対象セッションの記録と判定に使う Git の読み取り。書き込み経路は別扱い |
| `hook claude-memory-wake` | Stop で起動する通知経路の Git の読み取り。session summary とは別入口として検査する |

調査時点で確認した起動を示す。検査対象は以下の設定から機械的に決める。行番号は基準 `60846a5b6f17feee0d761e5b0029abf3d37f313b` のもの。

| file / 呼び出し | argv の読み取り |
| --- | --- |
| `.claude/hooks/work-guard.ts:46` / source work-guard、`src/lint/change-impact.ts:219` / consumer の `loadChangedFiles` | `status --porcelain` |
| `src/cli.ts:296` / `gitHead`、`src/cli.ts:475` / `recentHeadCommits` | `rev-parse --short HEAD` と `log -N --format=%h %s` |
| `src/memory/project-memory-root.ts:142` / root 解決、`src/kernel/project-identity.ts:99,286` / project identity | `rev-parse`、`ls-tree`、`show`、`remote get-url` |
| `src/runtime/claude-memory-wake.ts:43` / Stop | `rev-parse HEAD`。共有の project memory / identity 解決も使う |
| `src/disposition/adapters/git-authoring-provenance.ts:32` と `src/disposition/adapters/tracked-target-registry.ts:49` / summary の DB worker | `rev-parse HEAD`、`ls-files -s` / `ls-files -z`。変更読取は上記 `loadChangedFiles` を共有 |
| agent-guard、subagent-stop の action | 現行の action 本体に Git 起動なし。後から追加された起動も検査対象 |

## 静的検査 HGIT-004

目的は不注意による実装の逸脱を検出すること。検査器は `.claude/settings.json` の hook command から entry を抽出し、静的な import 閉包を調べる。ファイルの手書きリストや関数の flow 追跡は用いない。閉包内の非リテラルの `import()` と `require()` は finding にする。

閉包内にある `child_process` と `node:child_process` の specifier、`getBuiltinModule`、`runHookReadOnlyGit` の出現は原則すべて finding にする。許す形は次の三つに限る。

1. `src/git/hook-read-only-git.ts` が正規 runner を宣言し、子プロセス API を一度だけ import して一度だけ Git を起動する。
2. 利用側が正規 runner を別名なしで named import し、callee の位置で `runHookReadOnlyGit(...)` と直接呼ぶ。
3. `child_process` の named import を直接呼び、第1引数に Git と shell 以外の実行ファイルを文字列リテラルで渡す。`shell: true` は許可しない。例は `execFileSync("gh", ...)` と `spawn("node", ...)`。`git`・`git.exe`、`bash`・`sh`・`cmd`・`cmd.exe`・`powershell`・`pwsh`、非リテラル、コマンド文字列を取る `exec` と `execSync` は finding にする。[許可形 (c) の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7277491599)

namespace import、alias、再 export、引数渡し、`.call` / `.apply` / `.bind`、分割代入、代入は finding にする。hook が実行する読み取りは共通 runner に移す。書き込みを観測した場合は件数と箇所を control に報告し、扱いを確認する。hook 実行経路外の Git 直接起動 (読み取り専用の runner を経ない `git` の literal 起動) は、手書きのファイル免除リストではなく性質検査 (HGIT-007) で扱う。免除の追跡は [Issue #2079](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2079)。

### 性質検査 HGIT-007 (免除ファイルの導出、#2280 / #2285)

手書きの `hookGitFileExemptions` (path・keepActiveLines・offPathSymbols・reason・issue) と、非 Git 指摘の記号・件数の対応表を廃止し、検査器が閉包の AST 走査から導出する。gh 起動の性質検査 (U-CMDINPUT-020) と同じ型で、走査が見つけた全起動に性質を課し、理由付きの免除だけを短い表に残す。

1. 導出: 閉包内の `child_process` 起動のうち runner 以外のものを走査で全件求める。Git の literal 起動、非 Git の指摘 (binding / nonliteral / shell) の別を問わず、ファイル単位で集める。
2. 実行時の観測: HGIT-006 の shim は、runner 経由の起動を発行元 `src/git/hook-read-only-git.ts` として記録する。runner 以外のファイルを発行元とする起動が 1 つでも現れれば、そのファイルは hook 経路上にあり、免除してはならない。観測は実行ごとに取り直し、手書きの記録を導出に使わない (fixture の記録は実測件数の照合にのみ使う)。
3. 導出される免除: 手順 1 のファイルのうち、次の拒否条件に当たらないものは hook 経路外として許す。免除はファイルごとの記録を持たず、毎回の走査で再計算するため、ファイル追加・削除・行移動で更新漏れが起きない。
4. 拒否条件 (導出された免除でも許さない): (a) 実行 hook 経路が確定しているファイル、つまり設定から抽出した entry ファイル本体 (CLI の振り分け `src/cli.ts` は除く。そのファイル内の直接起動は手順 2 の実行時の観測で見張る) に直接の Git literal 起動があること。(b) 実測した 2 adapter site を持つファイルが免除側に入ること。(c) 導出された免除ファイルの site が HGIT-006 の shim に現れること (従来と同じ finding)。
5. ファイル単位の基準の固定 (P2 対応): 導出結果を `dev/tests/fixtures/hook-git-derived-baseline.json` の基準と完全一致で照合する。基準は path ごとの `{ gitLiterals, offPathSymbols }` (symbol は `category:symbol` の並び) で、手で書かず生成コマンド (`node dev/tests/support/regen-hook-git-baseline.ts`) で書き出す。ファイルの追加・削除、件数の増減、symbol の変化はどれも不一致になり、総数が相殺される置換・移動 (既存の起動を 1 件消して別ファイルに 1 件足す) も path 単位で検出する。基準の差分は PR で人が確認する。従来の手書きリストが担った新規ファイルの関門を、reason / issue / 行番号の手書きなしで保つ。基準は行番号を持たない。総数 (導出 site 数) は基準から求め、別の固定値は持たない。
6. 理由付き免除と未観測だけでは免除しない原則 (P1 対応): 非 Git の指摘 (非リテラルの実行ファイル、shell 有効化、`exec` 等) も、基準に無い新規のものは「未観測」を理由に自動免除せず finding にする。例: `const executable = "git"; execFileSync(executable, [...])` は nonliteral として基準との差分になり拒否される。さらに entry 本体 (`src/cli.ts` を除く) と実測 2 adapter には、literal Git に加えて非リテラル・shell の指摘も許さない。導出で足りない例外は短い表 (`hookGitReasonedExemptions`: path・reason・issue) に残し、現時点は 0 行とする。導出と重複する行、走査に現れない行は stale として finding にする。
7. 空走査の拒否: 閉包が空、または Git literal の直接起動と非 Git 指摘がともに 0 件の走査は検査の失敗とする (検査器が壊れて全件 0 になるのを合格にしない)。

保証の比較: 従来は「閉包内の新しい直接 Git 起動は、手書きの免除を足すまで失敗する」だった。新しい検査は、新しい直接起動を (i) 確定した hook 経路上のファイルでは即失敗、(ii) その他では path 単位の基準との不一致で失敗、(iii) 実行時は shim の観測で失敗、とする。ファイル名の記録は失うが、行番号のずれ (#2059 r5) と未使用免除の更新漏れの原因を除き、拒否条件 (a)(b) と path 単位の基準で新規の逸脱を検出する。非 Git の指摘も基準 (symbol 単位) で固定し、保証は旧リスト (path・symbol・件数の照合) を下回らない。

実験では、全追跡 V-model checkout を含む emitted Pack の detached Stop worker が上表の 2 adapter site に到達した。したがって、この 2 ファイルは hook 経路外として免除できず、引き続き観測・検査対象に含める。静的検査の Git 直接起動 71 箇所のうち、3 条件で読み取り 10 箇所、書き込み 0 箇所を観測した。未観測の箇所は導出された免除であり、path 単位の基準で固定する (上記 61 箇所は #1909 の時点の値で、基準 `144683467` では 65 箇所)。`runHookReadOnlyGit` を import しつつ別の直接起動を持つ混在ファイルは導出の対象とし、その起動は実行時の観測と path 単位の基準で見張る。[control の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7296859311)

eval、`new Function`、計算プロパティ、文字列を合成した module 名、native addon、Git 以外の子プロセス経由の Git 起動は静的検査の非目標とし、実行時の HGIT-005 が受ける。非目標の回避形は follow-up Issue に記録する。これだけを理由に契約レビューを FLAG にしない。[control の方式決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7277114786)

Green の受入では、実ソースへの HGIT-004 の免除適用後の findings をゼロにし、CI の通常検査として維持する。直接の Git 起動以外の指摘も hook 実行経路に乗るものを修正する。経路外と確認できたものは HGIT-007 が導出する免除とし、導出で足りないものだけを #2079 の理由付き免除にする。r5 では分類ごとの残数を表示し、規則3は fixture corpus で継続して強制する。[Green の受入条件](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7297035496)

## 実行時の契約 HGIT-005 と回帰検査 HGIT-006

runner は spawn 前に argv を調べる。既存の `-C <root>` を解釈した後、subcommand とその読み取り形を allow-list に照合する。対象は `status --porcelain`、読み取り形の `diff`、`rev-parse`、`log`、`show`、`ls-tree`、`ls-files`、`cat-file`、`remote get-url`。書き込み形、`-c` / `--exec-path` 等の許可されない global option、allow-list 外の呼び出しは子を起動する前に throw する。読み取り子の env には必ず `GIT_OPTIONAL_LOCKS=0` を設定する。親環境と独立した書き込み子の環境を保持する。

各 hook entry を PATH の先頭に記録用 Git shim を置いて実行し、観測した全 Git 起動の argv と子環境を照合する。起動した読み取り子の env が欠けていれば回帰である。kill 後の index.lock の確認は補助証拠とする。既存の前段登録、5秒上限、`onFailure=block` と判定内容は維持する。

## 互換性

変更内容を読むコマンドと解釈は現行どおりとする。staged、unstaged、untracked、rename、削除、同サイズの素早い書き換えで同じ判断になることを確かめる。ロックを消して回復する処理は追加しない。ロック無しの対照は、ロックを取らずに完走できることと、ロック作成が起き得る Git の実行中に終了させても後続の書き込みが成功することを確かめる。[対になる L7](../../../test-design/harness/L7-unit/L7-hook-git-optional-locks-test-design.md)

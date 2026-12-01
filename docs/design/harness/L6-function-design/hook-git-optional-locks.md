---
title: "hook の Git 読み取りと optional lock"
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_hook_git_optional_locks
pair_artifact: docs/test-design/harness/L7-hook-git-optional-locks-test-design.md
issue: 1909
---

# hook の Git 読み取りと optional lock

## 製品契約

canary.10 の work-guard で起動した `git status --porcelain` は、読み取り時に optional index lock を取ることがある。Windows の隔離試験では保持中の Git を終了させると空の `index.lock` が残り、次の `git add` が失敗した。Git の読み取りを実行する子だけに optional lock の無効化を適用し、利用者の Git 操作を妨げないようにする。[計測結果](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1909#issuecomment-7271686804)

| 機能 | Signature | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- | --- |
| hook の読み取り専用 Git 起動 | `runHookReadOnlyGit(args, options) => GitResult` | hook が Git への書き込みを伴わない引数を指定 | 共通の起動経路がその子に `GIT_OPTIONAL_LOCKS=0` を与え、元のコマンドの結果を返す | 比較対象は同じ Git、引数、cwd、環境、入出力設定。親環境と書き込み側の Git には波及させない | `CANDIDATE-U-HGIT-001` `CANDIDATE-U-HGIT-002` `CANDIDATE-U-HGIT-003` `CANDIDATE-U-HGIT-004` `CANDIDATE-U-HGIT-005` `CANDIDATE-U-HGIT-006` |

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

1. `src/runtime/hook-read-only-git.ts` が正規 runner を宣言し、子プロセス API を一度だけ import して一度だけ Git を起動する。
2. 利用側が正規 runner を別名なしで named import し、callee の位置で `runHookReadOnlyGit(...)` と直接呼ぶ。
3. `child_process` の named import を直接呼び、第1引数に Git と shell 以外の実行ファイルを文字列リテラルで渡す。`shell: true` は許可しない。例は `execFileSync("gh", ...)` と `spawn("node", ...)`。`git`・`git.exe`、`bash`・`sh`・`cmd`・`cmd.exe`・`powershell`・`pwsh`、非リテラル、コマンド文字列を取る `exec` と `execSync` は finding にする。[許可形 (c) の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7277491599)

namespace import、alias、再 export、引数渡し、`.call` / `.apply` / `.bind`、分割代入、代入は finding にする。hook が実行する読み取りは共通 runner に移す。書き込みを観測した場合は件数と箇所を control に報告し、扱いを確認する。hook 実行経路外の Git 直接起動はファイル単位で免除を記録し、理由と [追跡 Issue #2079](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2079) を付ける。HGIT-006 の実 Git shim 記録に発行元を対応付け、免除した site が現れれば finding にする。同じファイル内で hook が通る site は対象に残す。未使用の免除も finding にする。実験では、全追跡 V-model checkout を含む emitted Pack の detached Stop worker が上表の2 adapter site に到達した。したがって、この2ファイルは hook 経路外として免除できず、引き続き観測・検査対象に含める。現行の実行記録は read 10 / write 0、静的 inventory は全 hook 経路候補の Git site 61 件、file exemptions は31件。PR 本文に免除ファイル数・site 数と観測した読み取り、書き込みの件数を記録する。[control の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7296859311)

eval、`new Function`、計算プロパティ、文字列を合成した module 名、native addon、Git 以外の子プロセス経由の Git 起動は静的検査の非目標とし、実行時の HGIT-005 が受ける。非目標の回避形は follow-up Issue に記録する。これだけを理由に契約レビューを FLAG にしない。[control の方式決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7277114786)

Green の受入では、実ソースへの HGIT-004 の免除適用後の findings をゼロにし、CI の通常検査として維持する。直接の Git 起動以外の指摘も hook 実行経路に乗るものを修正する。経路外と確認できたものだけを #2079 の理由付き免除にする。r5 では分類ごとの残数を表示し、規則3は fixture corpus で継続して強制する。[Green の受入条件](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7297035496)

## 実行時の契約 HGIT-005 と回帰検査 HGIT-006

runner は spawn 前に argv を調べる。既存の `-C <root>` を解釈した後、subcommand とその読み取り形を allow-list に照合する。対象は `status --porcelain`、読み取り形の `diff`、`rev-parse`、`log`、`show`、`ls-tree`、`ls-files`、`cat-file`、`remote get-url`。書き込み形、`-c` / `--exec-path` 等の許可されない global option、allow-list 外の呼び出しは子を起動する前に throw する。読み取り子の env には必ず `GIT_OPTIONAL_LOCKS=0` を設定する。親環境と独立した書き込み子の環境を保持する。

各 hook entry を PATH の先頭に記録用 Git shim を置いて実行し、観測した全 Git 起動の argv と子環境を照合する。起動した読み取り子の env が欠けていれば回帰である。kill 後の index.lock の確認は補助証拠とする。既存の前段登録、5秒上限、`onFailure=block` と判定内容は維持する。

## 互換性

変更内容を読むコマンドと解釈は現行どおりとする。staged、unstaged、untracked、rename、削除、同サイズの素早い書き換えで同じ判断になることを確かめる。ロックを消して回復する処理は追加しない。ロック無しの対照は、ロックを取らずに完走できることと、ロック作成が起き得る Git の実行中に終了させても後続の書き込みが成功することを確かめる。[対になる L7](../../../test-design/harness/L7-hook-git-optional-locks-test-design.md)

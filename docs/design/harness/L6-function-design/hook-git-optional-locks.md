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
| hook の読み取り専用 Git 起動 | `runHookReadOnlyGit(args, options) => GitResult` | hook が Git への書き込みを伴わない引数を指定 | 共通の起動経路がその子に `GIT_OPTIONAL_LOCKS=0` を与え、元のコマンドの結果を返す | 比較対象は同じ Git、引数、cwd、環境、入出力設定。親環境と書き込み側の Git には波及させない | `CANDIDATE-U-HGIT-001` `CANDIDATE-U-HGIT-002` `CANDIDATE-U-HGIT-003` `CANDIDATE-U-HGIT-004` |

表の Signature は境界を示す。既存の同期・非同期 API とエラーの伝搬を保持する。呼び出し元に個別の環境設定を散らさず、共通の起動箇所で子の環境を組み立てる。呼び出し元の実効環境を引き継ぎ、`GIT_OPTIONAL_LOCKS` だけを上書きする。Windows で同じキーの大小文字違いがある場合も子に渡す値を一意にする。書き込みを伴う呼び出しは別経路にし、許容理由を呼び出し箇所と検査で示す。

## 適用範囲

| hook 経路 | 適用 |
| --- | --- |
| `agent-guard` と `work-guard` | ソースと Pack の guard から直接または共有モジュールを介して実行する Git の読み取り |
| `session start` と `session summary` | 起動時および集計時の HEAD、変更情報、作業ツリー情報などの読み取り。summary が起動する DB 更新 worker の Git 読み取りを含む |
| `hook post-tool-use` と `hook subagent-stop` | 対象セッションの記録と判定に使う Git の読み取り。書き込み経路は別扱い |
| `hook claude-memory-wake` | Stop で起動する通知経路の Git の読み取り。session summary とは別入口として検査する |

対象の本体・共有関数で確認した起動を列挙する。行番号は基準 `60846a5b6f17feee0d761e5b0029abf3d37f313b` のもの。

| file / 呼び出し | argv の読み取り |
| --- | --- |
| `.claude/hooks/work-guard.ts:46` / source work-guard、`src/lint/change-impact.ts:219` / consumer の `loadChangedFiles` | `status --porcelain` |
| `src/cli.ts:296` / `gitHead`、`src/cli.ts:475` / `recentHeadCommits` | `rev-parse --short HEAD` と `log -N --format=%h %s` |
| `src/memory/project-memory-root.ts:142` / root 解決、`src/kernel/project-identity.ts:99,286` / project identity | `rev-parse`、`ls-tree`、`show`、`remote get-url` |
| `src/runtime/claude-memory-wake.ts:43` / Stop | `rev-parse HEAD`。共有の project memory / identity 解決も使う |
| `src/disposition/adapters/git-authoring-provenance.ts:32` と `src/disposition/adapters/tracked-target-registry.ts:49` / summary の DB worker | `rev-parse HEAD`、`ls-files -s` / `ls-files -z`。変更読取は上記 `loadChangedFiles` を共有 |
| agent-guard、subagent-stop の action | 現行の action 本体に Git 起動なし。後から追加された起動も検査対象 |

## argv と機械検査

分類は Git の実行ファイルと argv に適用する。Git の global option `-C <root>` があればそれを除いて subcommand と副作用を確認する。読み取りは既存の `status --porcelain`、`diff` の読み取り形、`rev-parse`、`log`、`show`、`ls-tree`、`ls-files`、`cat-file` と `remote get-url` のように、index・ref・作業ツリー・設定へ明示的に書き込まない形に限る。Git が stat cache を更新する optional lock は分類を変えない。`remote add` やファイルを出力する `diff --output` は読み取り形に含めない。共通 runner は `src/runtime/hook-read-only-git.ts` の export `runHookReadOnlyGit` を宣言で識別する。runner 内で第1引数を `execFileSync("git", args, ...)` に渡す単一の起動だけを許す。runner の別名への格納・引数渡し・間接呼び出しは未解決として検出する。モジュール初期化から実行される関数、即時関数、Promise executor と登録されたメソッドも検査する。呼び出し元ではリテラルの既知の読み取り subcommand と引数を照合し、書き込み形と未解決の argv を拒む。

書き込みは `add`、`commit`、`update-index`、`stash`、`mv`、`rm`、`reset`、`restore`、`checkout`、`switch`、`merge`、`rebase`、`cherry-pick`、`apply`、`update-ref` など、意図して Git の状態を変えるもの。現行の対象 hook に許可する書き込みは確認されていない。将来、契約上必要な書き込みを許可する場合は、呼び出し文の直前に `// ut-tdd:git-write <subcommand>: <reason>` を置き、単一検査は同じリテラル subcommand、書き込み分類、非空の理由の3点を照合する。読み取りや未分類の起動に marker は適用できない。 `apply --check`、`--stat`、`--numstat`、`--summary` は確認または集計だけなら読み取りに含め、`--apply` などにより実際に適用される形を書き込みに分類する。機械検査で分類できない raw Git 起動は不合格とする。

機械検査は source shim と、CLI の7入口および summary から再入する db-refresh の handler を起点とする。TypeScript の実行時参照を同じリポジトリ内の宣言にたどり、import と再 export をたどり、共有関数、参照される初期化子、モジュール読込時に直接実行される起動を検査する。子プロセス API は `child_process` の binding で見分ける。実行ファイル名がリテラルでない起動、動的ロード、再 export、分割代入・再代入・引数渡しなどで静的に解決できない起動関数の受け渡しを拒む。モジュール初期化で登録される callback も検査する。SessionStart digest の外部観測分岐は、呼び出し元のオプションが `not_checked` で、分岐前に当該入力が変わらず条件が確実に成立することを確認できる場合に限り除く。Windows の既存の windowsHide 登録は対象の module 受け渡しに限定して許す。既存の Stop の Node worker だけは、起動前の Node entrypoint 確認と db-refresh の argv を照合して扱う。既存の `node -e` の前段登録、5秒のガード上限、`onFailure=block` は現行の契約に従う。前段登録から起動される runtime の読み取りが対象である。前段の正規ルート探索と runtime 不在時の Git 参照および Codex の shell 前段で行う root 探索は、どちらも index を参照しない前段として区別する。[方式決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1909#issuecomment-7271904538)

## 互換性

変更内容を読むコマンドと解釈は現行どおりとする。staged、unstaged、untracked、rename、削除、同サイズの素早い書き換えで同じ判断になることを確かめる。ロックを消して回復する処理は追加しない。ロック無しの対照は、ロックを取らずに完走できることと、ロック作成が起き得る Git の実行中に終了させても後続の書き込みが成功することを確かめる。[対になる L7](../../../test-design/harness/L7-hook-git-optional-locks-test-design.md)

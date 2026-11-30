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

機械検査は上記の入口、共有する Git 呼び出し、および共通の起動箇所を照合し、対象の読み取りが共通経路を外れる変更を拒む。既存の `node -e` の前段登録、5秒のガード上限、`onFailure=block` は現行の契約に従う。前段登録から起動される runtime の読み取りが対象である。前段の正規ルート探索と runtime 不在時の Git 参照および Codex の shell 前段で行う root 探索は、どちらも index を参照しない前段として区別する。[方式決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1909#issuecomment-7271904538)

## 互換性

変更内容を読むコマンドと解釈は現行どおりとする。staged、unstaged、untracked、rename、削除、同サイズの素早い書き換えで同じ判断になることを確かめる。ロックを消して回復する処理は追加しない。ロック無しの対照は、ロックを取らずに完走できることと、ロック作成が起き得る Git の実行中に終了させても後続の書き込みが成功することを確かめる。[対になる L7](../../../test-design/harness/L7-hook-git-optional-locks-test-design.md)

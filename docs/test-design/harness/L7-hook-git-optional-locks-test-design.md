---
title: "L7 hook の Git optional lock テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/hook-git-optional-locks.md
status: draft
issue: 1909
---

# hook の Git optional lock テスト設計

[対になる L6](../../design/harness/L6-function-design/hook-git-optional-locks.md) の Git 起動境界を検証する。Git の代替実装だけで work-guard の判定を立証せず、実 Git を使う。

| 候補 ID | 入力と操作 | 観測する判定 |
| --- | --- | --- |
| `CANDIDATE-U-HGIT-001` | 同じ隔離 repo の独立した fixture に staged、unstaged、untracked、rename、削除、同サイズの素早い書き換えを用意し、現行と同じ `status --porcelain` の結果と実 guard の終了コードを照合。対象外の clean file の許可も確認 | 対象パスと exit 0/2 が既存実装と一致する。既存の扱いを変更する別の Git サブコマンドや、状態の種類を落とす変異を拒む |
| `CANDIDATE-U-HGIT-002` | 隔離 repo の work-guard を起動し、対象 repo の `git status` 子を実行中に特定して終了。Windows で Git 起動と終了を Trace2 等で確認し、直後に `git add` を実行 | 終了が実際に起きたこと、`index.lock` が残らないこと、直後の書き込み成功をすべて要求。旧経路で lock 残留を起こす対照を用い、子の起動や終了を観測できなかった試行は合格に数えない |
| `CANDIDATE-U-HGIT-003` | 対象の読み取り起動の argv と子環境を検査し、optional-lock 設定と別のキーを明示した fixture で実 work-guard と独立した書き込みの対照を比較 | 元の argv、cwd、入出力設定と既存環境を保持し、対象の子にだけ `GIT_OPTIONAL_LOCKS=0` を渡す。親側の変更や書き込み経路への波及を拒む |
| `CANDIDATE-U-HGIT-004` | 上記各 hook の到達範囲で共有の Git 起動経路を確認。選択された CLI handler から再 export 経由で新しい共有モジュールの raw Git 起動に到達する負例、実行ファイルを変数にした負例、`child_process` の動的ロード・分割代入・再代入・引数渡し・再 export・初期化 callback の負例、初期化時に呼ぶ関数・即時関数・Promise executor・メソッドと未実行の宣言の対照、process.getBuiltinModule から分割代入した起動の負例、共通 runner の直接呼び出しと別名・引数渡し・call の対照、共通 runner の正規の読み取りと生の追加起動・書き込み・未解決 argv の対照、read/unknown を書き込み marker で隠す負例と、確認だけの `git apply` と実際に適用する起動の対照、許可される書き込み marker および範囲外 CLI handler の対照を区別 | 読み取り専用の raw Git 起動は機械検査で拒まれる。実行可能な検査として維持し、呼び出し一覧の確認だけで済ませない |

強制終了を使う場合は、新しく作った一時 repo とその試行で起動した子だけを対象にする。PID と対象 repo を同じ試行の記録で照合し、ユーザーの repo や既存プロセスを操作しない。観測順、強制終了の結果、lock と書き込みの結果を残す。実 VS Code の timeout と同じ終了順であるという結論は、この試験からは導かない。

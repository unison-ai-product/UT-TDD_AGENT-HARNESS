---
title: "L7 hook の Git optional lock テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/hook-git-optional-locks.md
status: confirmed
issue: 1909
---

# hook の Git optional lock テスト設計

> pair-freeze 済み (HGIT-007 の契約変更、#2410 の r2 PASS)。

[対になる L6](../../../design/harness/L6-function-design/hook-git-optional-locks.md) の Git 起動境界を検証する。Git の代替実装だけで work-guard の判定を立証せず、実 Git を使う。

| 候補 ID | 入力と操作 | 観測する判定 |
| --- | --- | --- |
| `CANDIDATE-U-HGIT-001` | 同じ隔離 repo の独立した fixture に staged、unstaged、untracked、rename、削除、同サイズの素早い書き換えを用意し、現行と同じ `status --porcelain` の結果と実 guard の終了コードを照合。対象外の clean file の許可も確認 | 対象パスと exit 0/2 が既存実装と一致する。既存の扱いを変更する別の Git サブコマンドや、状態の種類を落とす変異を拒む |
| `CANDIDATE-U-HGIT-002` | 隔離 repo の work-guard を起動し、対象 repo の `git status` 子を実行中に特定して終了。Windows で Git 起動と終了を Trace2 等で確認し、直後に `git add` を実行 | 終了が実際に起きたこと、`index.lock` が残らないこと、直後の書き込み成功をすべて要求。旧経路で lock 残留を起こす対照を用い、子の起動や終了を観測できなかった試行は合格に数えない |
| `CANDIDATE-U-HGIT-003` | 対象の読み取り起動の argv と子環境を検査し、optional-lock 設定と別のキーを明示した fixture で実 work-guard と独立した書き込みの対照を比較 | 元の argv、cwd、入出力設定と既存環境を保持し、対象の子にだけ `GIT_OPTIONAL_LOCKS=0` を渡す。親側の変更や書き込み経路への波及を拒む |
| `CANDIDATE-U-HGIT-004` | 設定から抽出した entry の静的 import 閉包を検査し、L6 の三つの許可形と、r3 の6形・r4 の全形を含む fixture を照合。非 Git のリテラル実行と、Git・shell・shell 有効化・非リテラル・コマンド文字列を対照し、混在ファイル内の対象 site も検査 | 原則拒否の規則を機械的に強制し、違反 fixture は全件検出する。未使用免除も finding にする |
| `CANDIDATE-U-HGIT-005` | 読み取り argv と許可外 subcommand、危険な global option を runner 境界に渡し、spawn と子環境を観測 | 許可外では spawn 前に throw する。読み取りでは元の環境を保ちつつ子の `GIT_OPTIONAL_LOCKS` が `0` になる |
| `CANDIDATE-U-HGIT-006` | PATH の先頭に記録用 Git shim を置き、各設定 entry を実行。各 entry が fixture 上で期待した終了状態に達したことを確認し、Git 起動記録と既知の読み取り経路を照合する。入口の初期化失敗は対照の失敗とする | 記録された全 Git に runner の子環境が付く。shim が観測した発行元と免除を照合し、免除した site の実行は finding にする。kill 後の lock 確認は補助証拠 |
| `CANDIDATE-U-HGIT-007` | 合成 source の閉包で HGIT-007 を検証する。(1) runner 以外の直接 Git 起動を持つファイルが免除として導出される、(2) 非 Git の指摘 (非リテラルの実行ファイル等) のみのファイルは記号を限った免除として導出され、許可形のみのファイルは導出されない、(3) entry ファイル本体 (振り分けの `src/cli.ts` を除く) の直接 Git 起動は拒否し、runner を import する混在ファイルは導出して runner 自身は導出しない、(4) 実測 2 adapter site のファイルが免除側に入ると拒否、(5) 導出された免除ファイルの site が shim に現れると拒否、(6) 導出結果が path 単位の基準と食い違うと拒否 (ファイルの追加・削除、件数・symbol の変化。既存の起動を 1 件消して別の新規ファイルに 1 件足す相殺する置換・移動を含む)、(7) 理由付き免除表の stale 行 (導出と重複・走査に現れない) を拒否、(8) 空の閉包と指摘 0 件の走査を拒否、(9) 基準に無い新規の非 Git 指摘 (`const executable = "git"` を変数で渡す nonliteral など) は未観測でも拒否し、entry 本体と 2 adapter では非リテラル・shell も拒否、(10) 基準の再生成後の差分が path 単位で現れる。実ソースでは手書きのファイル免除リストが存在しないことと、旧リストと同じ 45 ファイル・導出件数 65 であることを確認 | 新しい直接起動は確定経路では即時、その他では件数固定で検出され、更新漏れで CI が落ちない。従来の保証 (新規逸脱の検出、免除 site の実行時拒否、2 adapter site の対象維持) を下回らない |

補足実験 (HGIT-006 の CI fixture 要件ではない): 全追跡 V-model checkout を含む emitted Pack を使い、detached Stop worker が `src/disposition/adapters/git-authoring-provenance.ts:32` と `src/disposition/adapters/tracked-target-registry.ts:49` に到達することを確認した。計測は3条件で行った。ソース版は設定の7登録から37起動・読み取り8箇所、小規模の配布版は40起動・読み取り7箇所、全追跡 V-model checkout の配布版 Stop worker は12起動・読み取り3箇所。合計89起動を argv と発行元で照合し、重複を除くと読み取り10箇所・書き込み0箇所だった。静的検査の直接起動71箇所から未観測61箇所を31ファイルの免除に登録し、実測した2 adapter site を対象に残す。

契約レビュー r5 の PASS は、HGIT-004 の三つの許可形を機械的に強制すること、違反 fixture を全件検出すること、HGIT-005 と HGIT-006 の双方が現行製品で Red になることの3条件で判定する。

強制終了を使う場合は、新しく作った一時 repo とその試行で起動した子だけを対象にする。PID と対象 repo を同じ試行の記録で照合し、ユーザーの repo や既存プロセスを操作しない。観測順、強制終了の結果、lock と書き込みの結果を残す。実 VS Code の timeout と同じ終了順であるという結論は、この試験からは導かない。

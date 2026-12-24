---
title: "L7 main checkout lag warning test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/main-checkout-lag-warning.md
status: confirmed
updated: 2026-12-07
issue: 2268
---

# merge の後の既定の main の checkout の遅れの警告テスト設計 (issue #2268)

[L6 main-checkout-lag-warning](../../../design/harness/L6-function-design/main-checkout-lag-warning.md) を検証する。

## 1. 位置付けと工程

1. **Red の PR**: 本書の oracle を `dev/tests/main-checkout-lag.test.ts` (001〜012、014〜016) と既存の `dev/tests/session-start-project-identity-read.test.ts` (013。SSOBS-001 の文言の比較と同じ隔離 consumer) に `it.fails` で置く。`src/` を変えない。対象の module がまだ無いことで落ちる弱い Red なので、実装 PR は `it` に戻す前に、下の表の「殺す mutant」を 1 つずつ入れてその oracle が落ちることを確かめ、PR 本文に記録する。
2. **実装 PR**: `it.fails` を `it` に戻す。`docs/design/` と `docs/test-design/` を変えない。

## 2. fixture

- 実 git の一時 repo を `mkdtemp` に作る。`origin` は同じ一時 dir の bare repo (`git init --bare`) で、ネットワークを使わない。main root は `origin` を clone した通常の checkout、linked worktree はその main root から `git worktree add` で作る。commit は `-c user.name=... -c user.email=...` を付けた `git commit --allow-empty` で作り、利用者の git の設定に依存しない。
- origin を進めるときは、別の clone から `main` に commit して push し、main root の側で `refs/remotes/origin/main` を進める必要があるときだけ main root で `git fetch` する (観測の関数自身には fetch させない)。
- path の比較は realpath で行う (Windows の 8.3 の短い名前と大小文字、macOS の `/private` の揺れを吸収する)。
- 実プロセスの外部通信が無く、OS に依存する面も無いので、すべて Windows と POSIX の両方で `skipIf` なしに走る。改行は出力を `\r?\n` で分けて比べる。
- 008〜010 の `ut-tdd pr merge` は、既存の pr merge のテストと同じく `registerPrMergeCommands` に fake の `GhPrMergePorts` を渡し、merge を成功 (または deny) させる。fetch の git の呼び出しは実 git で、`origin` は上の bare repo である。011 は fetch を失敗させるため `origin` の URL を存在しない path に変える。

## 3. oracle

| ID | 入力 | 期待結果 | 殺す mutant |
| --- | --- | --- | --- |
| `CANDIDATE-U-MAINLAG-001` | main root が `main` で、origin/main が 3 commit 先 (ローカルの ref は fetch 済み)。linked worktree の path を `repoRoot` に渡す | `{ status: "compared", ahead: 0, behind: 3, mainRoot: <main root の realpath> }` | main root ではなく `repoRoot` (linked worktree) の HEAD を比べる |
| `CANDIDATE-U-MAINLAG-002` | main root に origin へ push していない commit が 2 つあり、origin/main は同じ点から 1 commit 先 | `{ status: "compared", ahead: 2, behind: 1 }`。`formatMainCheckoutLag(_, "pr-merge")` は `has diverged` の行で、`pull --ff-only` を含まない | `--left-right` をやめて遅れだけ数える / 先行があっても pull を案内する |
| `CANDIDATE-U-MAINLAG-003` | main root が origin/main と同じ commit | `ahead: 0, behind: 0`。digest の行は `  main checkout: up to date with origin/main as of last fetch (<root>)` | 0 件のときに行を出さない |
| `CANDIDATE-U-MAINLAG-004` | main root が `feature/x` を checkout している | `{ status: "not_on_main", branch: "feature/x" }`、件数を持たない | branch を見ずに別の branch の HEAD で数える |
| `CANDIDATE-U-MAINLAG-005` | main root が detached HEAD | `{ status: "detached" }` (`not_on_main` で `branch: "HEAD"` にしない) | detached の分岐を外す |
| `CANDIDATE-U-MAINLAG-006` | (a) `refs/remotes/origin/main` が無い main root、(b) git が無い dir (repo でない) | (a) `unavailable` / `count_failed`、(b) `unavailable` / `main_root_unresolved`。どれも例外を投げない | 例外を外へ投げる / count の失敗を `main_root_unresolved` と区別しない |
| `CANDIDATE-U-MAINLAG-007` | 001〜006 の観測の間、ports の git の呼び出しを記録する。前後で main root の `HEAD`、index、作業ツリーの bytes、`refs/remotes/origin/main` を比べる | git の呼び出しは L6 §3 の 6 形だけ (`fetch`・`pull`・`checkout`・`reset`・`merge` が無い)。前後で何も変わらない。`runHookReadOnlyGit` の allowlist は `rev-list --left-right --count HEAD...refs/remotes/origin/main` を受け、`rev-list --count HEAD..refs/remotes/origin/main` などの他の形を拒否する | 観測の中で fetch や pull をする / allowlist を `rev-list` の任意の引数に広げる |
| `CANDIDATE-U-MAINLAG-008` | main root が origin/main と同じ状態で、別の linked worktree から text 出力の `ut-tdd pr merge` を成功させる。fake の merge の中で origin の `main` に 1 commit を push する | stdout は `pr merge — MERGED` の行が先、次に `main checkout: <root> is 1 commit(s) behind origin/main. ut-tdd does not pull; ...pull --ff-only` の行。stderr に `pr merge: [main-checkout] fetch origin/main` が出る。終了コード 0。main root の HEAD は変わらない (自動の pull が無い) | fetch を省いて merge 前の ref で数える / MERGED の行より前に fetch の結果を書く / 自動で pull する |
| `CANDIDATE-U-MAINLAG-009` | 008 と同じ状態で `--json` の `ut-tdd pr merge` を成功させる | 出力の object に `mainCheckout` があり、`fetched: false`。fetch の git の呼び出しが無い。既存の field (`ok`、`pr`、`headSha`、`reason` など) は従来と同じ値 | JSON 出力でも fetch する / 既存の field を変える |
| `CANDIDATE-U-MAINLAG-010` | merge gate が deny する PR (fake の ports で review 無し) と、`merge_failed` になる PR | `main checkout:` の行も `mainCheckout` の field も出ず、fetch の呼び出しが無い。終了コード 1 (従来どおり) | `ok` を見ずに観測する |
| `CANDIDATE-U-MAINLAG-011` | 008 と同じ成功の merge で、`origin` の URL を存在しない path にして fetch を失敗させる | `main checkout: not checked (fetch_failed)` の 1 行 (`fetch_timeout` ではない)。行に remote の URL と git の stderr を含まない。終了コード 0、`ok` と `reason` は変わらない | fetch の失敗で終了コードを変える / stderr をそのまま載せる / 失敗しても古い ref で件数を出す |
| `CANDIDATE-U-MAINLAG-012` | `selectSessionStartDigest` に `mainCheckout` (001 の結果) と `postMergeBackstop`・`stalls` を注入して描画する。もう 1 回、`mainCheckout` を渡さずに描画する | 1 回目: `[1/4 runtime-signals]` の中で、滞留の節の後に `  main checkout: 3 behind origin/main as of last fetch (<root>)` の 1 行がある。post-merge backstop の行の直後に滞留の節が続く順は変わらない。2 回目: `main checkout:` の行が無い (既存の digest のテストを動かさない) | 行を backstop と滞留の間に入れる / 入力が無いときに digest の中で観測する |
| `CANDIDATE-U-MAINLAG-013` | 実 SessionStart (`CANDIDATE-U-SSOBS-001` と同じ隔離 consumer と計測)。main root を origin/main より 2 commit 遅らせておく | 既存の SSOBS-001 の期待 (`gh` の起動 0、hook 全体 50.0 秒以内、inbox の未照合) に加え、git の起動に `fetch` が無い。digest に `  main checkout: 2 behind origin/main as of last fetch (<root>)` があり、backstop の行は `  post-merge backstop: not checked (scans bypass and no-verdict merges; not main checkout sync)` と完全一致する | SessionStart で fetch する / 旧文言 `  post-merge backstop: not checked` のまま |
| `CANDIDATE-U-MAINLAG-014` | DB を開けない状態の SessionStart (劣化した digest) | 劣化した digest に `main checkout:` の行が無く、`EXTERNAL_OBSERVATIONS_NOT_CHECKED` の新しい文言の行がある | 劣化した digest の経路を変える |
| `CANDIDATE-U-MAINLAG-015` | L6 §3 の 1 の実測表の layout を実 git で作り、それぞれを入力にする。(a) 通常の clone `<d>` そのもの。(b) `<d>` の linked worktree。(c) `git init --separate-git-dir <o>/.git <in>` (`core.worktree` は設定しない) の `<in>`。`<o>` に作業ツリーのファイルを置いた形も通す。(d) (c) で `git -C <in> config core.worktree <in>` を明示した `<in>`。(e) `git init --bare <p>/.git` から `worktree add` した `<w>`。(f) (d) の `<in>` から `worktree add` した `<w>`。(g) (c) の `<in>` から `worktree add` した `<w>`。fixture の作成の直後に、各入力と候補で `rev-parse` の 4 つの値を読み、L6 の実測表と同じであることを前提として assert する (git の版で値が変わったら、判定の前に前提の assert が落ちる) | (a) と (b) は main root = `<d>`。(c) と (d) は main root = `<in>` で、`<o>` にしない。(e) と (f) は `unavailable` / `main_root_unresolved`。(g) は main root = `<o>` で、`git -C <w> worktree list --porcelain` の先頭の `worktree` の path と同じ (既知の限界)。(g) の `ahead` / `behind` は (c) の `<in>` を入力にしたときと同じ値 | 主の checkout (`G === C`) の分岐を外し、常に `C` の親を候補にする ((c) と (d) が `<o>` か unresolved になって落ちる) / 候補の `--is-inside-work-tree` と `--show-toplevel` の両方の照合を外す ((e) と (f) が落ちる。実 git 2.52 では (e) は toplevel が失敗し、(f) は inside `false` かつ toplevel が `M` と不一致なので、片方だけを外した mutant は他方に拒否されて生き残る。2 つは多重防御で、片方だけの削除は本 oracle の殺す対象に含めない) / linked worktree でも入力の toplevel を main root にする ((b) が落ちる) |
| `CANDIDATE-U-MAINLAG-016` | 008 と同じ成功の merge で、CLI の依存の `fetchOriginMain` port を差し替える。(a) `code: "ETIMEDOUT"` の error を投げる。(b) `killed: true`、`signal: "SIGTERM"` の error を投げる。(c) `code: 128` の通常の error を投げる | (a) と (b) は `main checkout: not checked (fetch_timeout)`、(c) は `main checkout: not checked (fetch_failed)`。どれも観測をせず (`rev-list` の呼び出しが無い)、終了コード 0、`ok` と `reason` は変わらない | 分類を外してすべて `fetch_failed` にする / すべて `fetch_timeout` にする / `isGitTimeout` の代わりに `code === "ETIMEDOUT"` だけを見る ((b) が落ちる) |

## 4. 既存の oracle との関係

- `CANDIDATE-U-SSOBS-001` (`L7-session-start-project-identity-read-test-design.md`) の oracle の意味 (未照合を示し、完了・検知 0 件と解釈させない) は変わらない。実装 PR はそのテストの比較の文字列を新しい文言に改め、013 がその文言と SessionStart の無通信を併せて固定する。
- `CANDIDATE-U-STALL-023` (backstop の行の直後に滞留の節) は変えない。012 が同じ順を確かめる。
- pr merge の既存のテスト (merge gate、receipt、baseline、`merge_reconciled_after_gh_*`) の期待は変えない。010 が deny と `merge_failed` で観測しないことを、009 が JSON の既存の field の不変を確かめる。

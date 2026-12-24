---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_main_checkout_lag_warning
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-main-checkout-lag-warning-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-07
issue: 2268
---

> **L6 contract marker**: `observeMainCheckoutLag(repoRoot: string, ports: MainCheckoutLagPorts) => MainCheckoutLag` と `formatMainCheckoutLag(lag: MainCheckoutLag, context: "pr-merge" | "digest") => string` は unit-test-granularity contract である (未実装の目標契約)。読み取りだけを行い、checkout を変えない。DbC は §7 にまとめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-main-checkout-lag-warning-test-design.md` の `CANDIDATE-U-MAINLAG-001`〜`016` が固定する。

# merge の後の既定の main の checkout の遅れの警告 — 関数設計 (issue #2268、親 #1528)

## 1. 事象と前提

- Pack #23 の 4: consumer で PR を GitHub の main に merge したが、PO が見ているローカルの main の checkout が pull されておらず、「何も変わっていない」と差し戻された。作業は別の worktree と GitHub API で進めていたので、気づく場面が無かった。
- session-start digest の `  post-merge backstop: not checked` (`src/handover/session-start-digest.ts` の `EXTERNAL_OBSERVATIONS_NOT_CHECKED`) は、bypass merge と verdict 無しの merge の検出 (`src/feedback/post-merge-backstop.ts` の `formatPostMergeBackstop`) が未照合であることを示す行であり、checkout の同期とは別物である。利用者には同期の確認に見えている。
- 既定の checkout が origin/main より遅れていることを見る仕組みは `src/` に無い。
- `ut-tdd pr merge` の baseline の検査は `git fetch -q origin +refs/heads/main:refs/remotes/origin/main` で origin/main を取る (`src/feedback/baseline-conflict.ts`)。merge 後の fetch (`src/feedback/review-merge-github.ts`) は merge commit の SHA だけを取り、`refs/remotes/origin/main` を進めない。
- SessionStart はネットワークを使わない (#1938、`CANDIDATE-U-SSOBS-001`: `gh` の起動 0、hook 全体 50.0 秒以内)。SessionStart の git の読み取りは `runHookReadOnlyGit` (`src/git/hook-read-only-git.ts`) の allowlist を通る。

## 2. 判断 (advisor の記録)

- 2026-12-07、`claude-fable-5-2`、`--decision design` (issue #2268 本文): 採る。警告だけ (読み取りのみ) で、高影響境界ではない。fetch は `ut-tdd pr merge` の直後 (もともとネットワークを使う場所) だけで行い、SessionStart では fetch しない。digest はローカルの ref で数え、「最終 fetch 時点」と明記する。自動の pull はしない (共有 tree に他ランタイムの未 commit があると壊すため)。`post-merge backstop: not checked` の文言を同じ slice で直す。
- 2026-12-07、`claude-fable-5-2`、`--decision design` (本書の草案への反証): 条件付きで採る。取り込んだ指摘は次のとおり。(1) 遅れだけ数えると、main の checkout が先行 (他ランタイムの直 commit) しているときも 0 になり「最新」と誤るので、先行と遅れを 1 回の `rev-list --left-right --count` で数え、先行があるときは pull を案内しない (§4)。(2) ref の不在と他の失敗を allowlist の追加なしに区別できないので、理由は `count_failed` に畳む。detached HEAD は `not_on_main` と別に示す (§3)。(3) text 出力では merge の結果の行を fetch より先に書き、fetch の待ちで merge 済みなのに結果が出ないまま打ち切られる事故を防ぐ。JSON 出力は 1 つの object なので fetch しない (§5)。(4) `fetch_failed` / `fetch_timeout` に git の stderr を載せない (remote URL が混ざりうる)。(5) `resolveDefaultBranchRef` (`src/git/default-branch.ts`、origin/HEAD を解決) を使わず `main` に固定するのは、fetch する ref と比べる ref を baseline の検査と一致させるためである (§3)。(6) digest の field は省略可能にし、SessionStart の呼び出し側が常に渡す (既存の digest のテストを動かさない)。(7) `CANDIDATE-U-SSOBS-001` のテストは文言を完全一致で見ているので、同じ実装 PR で新しい文言に合わせる (§6)。

- 2026-12-07、非著者 review (Codex、r1) の指摘: basename の `.git` だけでは `--separate-git-dir` や bare の repo を区別できない。§3 の 1 に候補の common dir の同一性と worktree であることの照合を足した。`fetch_timeout` と `fetch_failed` の分類を §5 で port と `isGitTimeout` に固定し、L7 で区別する。

- 2026-12-07、非著者 review (Codex、r2) の指摘: r1 の照合 (候補の common dir の同一性、inside、toplevel) は、`core.worktree` を設定しない `--separate-git-dir` の checkout を入力にすると候補 `<o>` が全部通る (実 git で確認)。§3 の 1 を、入力が主の checkout (`G === C`) なら入力の toplevel を使い、候補を推測するのは linked worktree のときだけにする判定に改め、layout ごとの実測値を載せた。git 自身も区別できない layout は既知の限界として明記した。

## 3. 観測 (`observeMainCheckoutLag`)

読み取りだけを行う。`ports` は git の読み取り (`runHookReadOnlyGit` を既定にする) と realpath を差し替えられる形にする。

1. **既定の checkout (main root)**: 入力の `repoRoot` で `git rev-parse` の `--path-format=absolute --git-common-dir`・`--path-format=absolute --git-dir`・`--show-toplevel` を読み、realpath したものをそれぞれ `C`・`G`・`T` とする。どれかが読めない、または `--is-inside-work-tree` が `true` でないときは `{ status: "unavailable", reason: "main_root_unresolved" }`。linked worktree から呼んでも、同じ repo なら main root は同じになる。
   1. **入力が repo の主の checkout のとき (`G === C`)**: main root は `T` (入力の作業ツリーそのもの) である。`C` の親の dir を推測しない。通常の clone、`--separate-git-dir` で作った checkout (`core.worktree` の有無にかかわらず) はここに入る。
   2. **入力が linked worktree のとき (`G !== C`)**: `C` の basename が `.git` のときだけ、その親の dir を候補 `M` とする (それ以外は `main_root_unresolved`)。`git -C <M> rev-parse --path-format=absolute --git-dir` の realpath が `C` と一致し、`--is-inside-work-tree` が `true` で、`--show-toplevel` の realpath が `M` と一致するときだけ `M` を main root とする。落ちたら `main_root_unresolved`。
   3. **実測 (git 2.52.0.windows.1、2026-12-07、一時 dir)**: 各 layout で読んだ値と判定を次に示す。L7 の `CANDIDATE-U-MAINLAG-015` はこの表を固定する。

      | layout (入力) | 入力の `G` / `C` | 候補 `M` の値 | 判定 |
      | --- | --- | --- | --- |
      | 通常の clone `<d>` そのもの | `<d>/.git` / `<d>/.git` (`G === C`) | (使わない) | main root = `<d>` |
      | 通常の clone の linked worktree | `<d>/.git/worktrees/<w>` / `<d>/.git` | `M = <d>`: git-dir `<d>/.git`、inside `true`、toplevel `<d>` | main root = `<d>` |
      | `git init --separate-git-dir <o>/.git <in>` の `<in>` (`core.worktree` 未設定。git は設定しない) | `<o>/.git` / `<o>/.git` (`G === C`)。toplevel `<in>` | (使わない。参考: `-C <o>` は inside `true`、toplevel `<o>` で、候補の照合だけなら通ってしまう) | main root = `<in>` |
      | 同上で `core.worktree` を `<in>` に明示設定 | 同上 (`G === C`)。toplevel `<in>` | (使わない。参考: `-C <o>` は inside `false`) | main root = `<in>` |
      | `git init --bare <p>/.git` から `worktree add` した `<w>` | `<p>/.git/worktrees/<w>` / `<p>/.git` | `M = <p>`: inside `false`、toplevel は失敗 | `main_root_unresolved` |
      | `core.worktree` 明示の separate-git-dir の checkout から `worktree add` した `<w>` | `<o>/.git/worktrees/<w>` / `<o>/.git` | `M = <o>`: inside `false` | `main_root_unresolved` |
      | `core.worktree` 未設定の separate-git-dir の checkout `<in>` から `worktree add` した `<w>` | `<o>/.git/worktrees/<w>` / `<o>/.git` | `M = <o>`: git-dir `<o>/.git`、inside `true`、toplevel `<o>` | main root = `<o>` (既知の限界。下記) |

      実測の layout では、候補の inside の照合と toplevel の照合は片方だけを外しても他方が拒否する多重防御である。L7 の 015 は両方を外した mutant だけを殺す対象にする。

   **既知の限界**: 最後の layout では、主の checkout `<in>` の場所は git の記録に残らず、git 自身の `git worktree list --porcelain` も先頭 (主の worktree) に `<o>` を出す。本書は git と同じ `<o>` を表示し、これ以上の推測をしない。HEAD と ref は `C` (`<o>/.git`) にあるので、数えた先行と遅れは `<in>` から数えた値と同じであり、誤るのは表示する path だけである。
2. **branch**: `git -C <mainRoot> rev-parse --abbrev-ref HEAD`。結果が `HEAD` なら `{ status: "detached", mainRoot }`。`main` 以外なら `{ status: "not_on_main", branch, mainRoot }` で、数えない (別の branch の HEAD と origin/main の差は意味を持たない)。失敗は `unavailable` (`main_root_unresolved`)。
3. **数える**: `git -C <mainRoot> rev-list --left-right --count HEAD...refs/remotes/origin/main`。出力の左が先行 (`ahead`)、右が遅れ (`behind`) である。成功なら `{ status: "compared", ahead, behind, mainRoot }`。失敗 (origin/main の ref の不在を含む) と、2 つの非負整数として読めない出力は `{ status: "unavailable", reason: "count_failed" }`。
4. 比べる ref は `refs/remotes/origin/main` に固定する。fetch する ref (§5、baseline の検査と同じ refspec) と一致させるためであり、origin/HEAD を解決する `resolveDefaultBranchRef` は使わない。
5. `src/git/hook-read-only-git.ts` の allowlist に、次の 1 形だけを足す: `rev-list --left-right --count HEAD...refs/remotes/origin/main` (`-C <path>` の前置きは従来どおり)。他の `rev-list` の形は拒否のままである。
6. 1〜5 の git の読み取りはすべて allowlist にある形 (`rev-parse --path-format=absolute --git-common-dir`、`rev-parse --path-format=absolute --git-dir`、`rev-parse --is-inside-work-tree`、`rev-parse --show-toplevel`、`rev-parse --abbrev-ref HEAD`) と 5 の 1 形だけである。
7. 例外を外へ投げない。予期しない例外も `unavailable` (`count_failed`) にする。

## 4. 表示 (`formatMainCheckoutLag`)

`context` が `pr-merge` のときは行頭に空白を付けず、`digest` のときは行頭に空白 2 つを付け、`compared` の行に `as of last fetch` を付ける。`<root>` は main root の path である。

| 状態 | `pr-merge` の行 | `digest` の行 |
| --- | --- | --- |
| `compared`、ahead 0、behind N (>0) | `main checkout: <root> is N commit(s) behind origin/main. ut-tdd does not pull; check that it has no uncommitted work from another runtime, then run: git -C "<root>" pull --ff-only` | `  main checkout: N behind origin/main as of last fetch (<root>)` |
| `compared`、ahead A (>0)、behind B (>0) | `main checkout: <root> has diverged from origin/main (A ahead, B behind). ut-tdd does not pull.` | `  main checkout: diverged from origin/main as of last fetch (A ahead, B behind) (<root>)` |
| `compared`、ahead A (>0)、behind 0 | `main checkout: <root> is A commit(s) ahead of origin/main.` | `  main checkout: A ahead of origin/main as of last fetch (<root>)` |
| `compared`、ahead 0、behind 0 | `main checkout: <root> is up to date with origin/main.` | `  main checkout: up to date with origin/main as of last fetch (<root>)` |
| `not_on_main` | `main checkout: not checked (<root> is on <branch>, not main)` | 左と同じ文言に空白 2 つを付ける |
| `detached` | `main checkout: not checked (<root> is in detached HEAD)` | 同上 |
| `unavailable` | `main checkout: not checked (<reason>)` | 同上 |

pull の案内は先行が 0 のときだけ出す。先行があるときに `pull --ff-only` を案内すると失敗するからである。どの状態でも自動の pull、checkout、reset はしない。

## 5. `ut-tdd pr merge` での表示 (fetch の位置)

- 変えるのは CLI の層 (`src/cli/pr-merge.ts`) だけである。merge の判定 (`runPrMerge`、`src/feedback/review-merge-gate.ts`) と receipt は変えない。
- `result.ok` が true のときだけ観測する。deny と `merge_failed` では観測も fetch もしない。
- **text 出力**: 従来の `pr merge — MERGED ...` の行を先に書く。その後に stderr へ `pr merge: [main-checkout] fetch origin/main` の進捗を 1 行書き、`git -C <repoRoot> fetch -q origin +refs/heads/main:refs/remotes/origin/main` を `GIT_TIMEOUT_MS.fetch` の上限で 1 回だけ実行する。fetch は CLI の依存として差し替えられる port (`fetchOriginMain(repoRoot): void`、既定は上の `execFileSync`) を通す。成功なら `observeMainCheckoutLag` の結果を `formatMainCheckoutLag(lag, "pr-merge")` で 1 行書く。fetch が例外を投げたら観測せず、例外を `isGitTimeout` (`src/shared/git-timeout.ts`、`code === "ETIMEDOUT"` または `killed` かつ signal あり) で分類して、時間切れは `main checkout: not checked (fetch_timeout)`、それ以外は `main checkout: not checked (fetch_failed)` を書く。git の stderr は載せない。再試行しない。
- **JSON 出力**: fetch しない (1 つの object なので、結果を先に書けない)。ローカルの ref で `observeMainCheckoutLag` を呼び、出力の object に `mainCheckout: { ...MainCheckoutLag, fetched: false }` を足す。`result.ok` が false のときは `mainCheckout` を足さない。既存の field は変えない。
- 観測と fetch のどの失敗も、`ok`、`reason`、終了コード (`process.exitCode`) を変えない (fail-open)。
- merge の直後は origin/main が進むので、main root を pull していない限り、毎回 `behind` の行が出る。これは意図どおりである (Pack #23 の 4 の事象を、その場で知らせる)。

## 6. session-start digest での表示と文言の修正

- `SessionStartDigest` に省略可能な `main_checkout?: MainCheckoutLag` を足し、`selectSessionStartDigest` の入力 `mainCheckout` をそのまま載せる。digest の側では観測しない (入力が無ければ行を出さない)。
- SessionStart の実経路 (`src/cli.ts` の `surfaceSessionStartDigestToStdout`) は、`observeMainCheckoutLag(repoRoot, 既定の ports)` を 1 回呼んで常に渡す。fetch しない (ネットワークを使わない)。ローカルの git の読み取りだけなので、`externalObservationsStatus === "not_checked"` の経路でも出す。
- `renderSessionStartDigest` は `[1/4 runtime-signals]` の中で、滞留の節 (`formatStallSection`) の行の後、gate の feedback の行の前に、`formatMainCheckoutLag(lag, "digest")` の 1 行を書く。post-merge backstop の行の直後に滞留の節が続く既存の順 (`CANDIDATE-U-STALL-023`) は変えない。
- DB の障害で出す劣化した digest (`renderDegradedSessionStartDigest`) には足さない (本書の範囲外)。
- **文言の修正**: `EXTERNAL_OBSERVATIONS_NOT_CHECKED` の `  post-merge backstop: not checked` を、`  post-merge backstop: not checked (scans bypass and no-verdict merges; not main checkout sync)` に改める。`post-merge backstop:` の前置きは保つ。件数を出す `formatPostMergeBackstop` の行は変えない。`dev/tests/session-start-project-identity-read.test.ts` の `CANDIDATE-U-SSOBS-001` は旧文言を完全一致で見ているので、実装 PR がその比較の文字列を新しい文言に改める (oracle の意味「未照合を示す」は変わらない)。

## 7. DbC

- pre: `repoRoot` は存在する dir である。git が使えない、repo でない場合も例外にせず `unavailable` を返す。
- post: `observeMainCheckoutLag` は §3 の 4 つの状態のどれかを返し、例外を投げない。git の呼び出しは §3 の 6 形 (`rev-parse --path-format=absolute --git-common-dir`、`rev-parse --path-format=absolute --git-dir`、`rev-parse --is-inside-work-tree`、`rev-parse --show-toplevel`、`rev-parse --abbrev-ref HEAD`、`rev-list --left-right --count HEAD...refs/remotes/origin/main`) だけで、`fetch`・`pull`・`checkout`・`reset`・`merge` を呼ばない。main root の作業ツリー、index、ref は変わらない。
- post: `ut-tdd pr merge` の text 出力では、`pr merge — MERGED` の行が `main checkout:` の行より先に出る。`fetch` は `result.ok` のときの text 出力でだけ、1 回だけ呼ばれる。fetch の失敗の表示は、時間切れなら `fetch_timeout`、それ以外なら `fetch_failed` であり、互いに入れ替わらない。
- invariant: SessionStart は `fetch` も `gh` も起動しない (`CANDIDATE-U-SSOBS-001` の予算を保つ)。merge の判定、receipt、終了コードは本書の観測で変わらない。pull の案内は先行が 0 で遅れが正のときだけ出る。
- oracle: `CANDIDATE-U-MAINLAG-001`〜`016`。

## 8. 受け入れ条件と後続

- 本書と対の L7 が非著者の review を経て freeze する。
- main root が origin/main より遅れているとき、`ut-tdd pr merge` の成功の表示と digest に遅れの件数が出る。SessionStart はネットワークを使わない。自動の pull をしない。digest の backstop の行が、何を検査しているかを誤解しない文言になっている (issue #2268 の完了条件)。
- 実装 PR は `docs/design/` と `docs/test-design/` を変えない。方式の変更が要るなら実装を止め、本書と対の L7 を同時に改訂する。

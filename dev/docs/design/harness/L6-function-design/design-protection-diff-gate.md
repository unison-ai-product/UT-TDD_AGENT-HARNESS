---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_design_protection_diff_gate
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 898
---

> **L6 contract marker**: `checkDesignProtection(input: DesignProtectionInput) => DesignProtectionResult` は unit-test-granularity contract である。DbC pre/post/invariant は §8 にまとめる。oracle の索引は共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` (§設計書保護 diff gate) に置き、詳細 (CANDIDATE-U-DPROT-001〜032。2026-12-08 の diff 基点の改訂で 051〜053 を足す) は専用の `dev/docs/test-design/harness/L7-unit/L7-design-protection-diff-gate-test-design.md` が固定する。**2026-12-07 改訂 (Issue #2344、草案・pair-freeze 前)**: 第 3 の分類「再編移動 PR」を足す。契約は `design-protection-restructure-move.md` (oracle は同じ L7 の U-DPROT-033〜050、U-DPROT-054〜060、U-DPROT-062〜066。U-DPROT-061 は #2494 の gate-module scope 追加後に昇格する)。**2026-12-08 改訂 (草案・pair-freeze 前)**: diff の基点を `git merge-base` に改めた (§2・§4。oracle は同じ L7 §3 の CANDIDATE-U-DPROT-051〜053) に分け、本書は §1・§3・§4・§5・§8・§9 の該当行だけを書き換えた (本書は doc-split の baseline で行と見出しを増やせない)。gate を緩める改訂で issue #898 の PO 決定を改訂する (PO 了承済み、#2344 に記録)。非著者 family の review を経て merge された時点で凍結する。

# 設計書保護 diff gate — 関数設計 (issue #898)

## 1. 目的

実装 PR の中で設計文書やテスト設計を書き換えられないようにする。
契約 (設計文書とテスト設計) は実装より先に freeze し、review を経てから実装する。
実装 PR がその契約を同時に書き換えると、review 済みの契約と実装が一緒に動き、契約が検証の正本でなくなる。
この gate は、PR の変更 path の集合だけを見て、その書き換えを CI で fail-close に止める。

方式は issue #898 の control コメント (案 D、2026-10-08) で決定済みである。
本書はその決定を関数契約に落とすだけで、方式を変えない。ただし 2026-12-07 の改訂 (Issue #2344) は、§4 の「例外経路は作らない」を再編移動 PR の分類の範囲で改訂する (#898 の PO 決定の改訂。PO 了承済み、#2344 に記録)。

## 2. 入力

入力は base commit と head commit の 2 つの ref である。
gate は base commit と head commit の merge-base `M` を `git merge-base <base> <head>` で求め、`git diff --name-status -z --find-renames M <head>` を pathspec なしで 1 回読む (2026-12-08 改訂、草案・pair-freeze 前: 旧記述は `<base> <head>` の二点差分で、枝を切った後に base 側が変えた保護対象を枝の変更と誤認していた)。CI は base に merge commit `H` の `^1`、head に `H` を渡すので `M` は `H^1` に一致し、CI の結果は変わらない。ローカルで `--base origin/main --head HEAD` を渡したときも、本体の diff (§3 の分類と §4 の拒否規則) は CI と同じ結果になる。この等価は本体の diff に限る。再編移動 PR の評価 (`design-protection-restructure-move.md` §3) の base `B` は、従来どおり入力 `baseRef` を解決した commit であり merge-base ではない。CI では `B = H^1` で本体の `M` と一致するが、ローカルで base が head の祖先でないときは `B` と `M` が食い違い、再編移動 PR の判定は CI と同じとは限らない。この差は本改訂では解消せず、#2344 の契約 (Codex) の課題として記録する。merge-base が無い (履歴が無関係な) 場合は `git-command-failed` で fail-close にする。
pathspec を付けない理由は、分類 (§3) に `src/` と `dev/scripts/` の変更も必要だからである。

各変更は次の 4 種に正規化する。

| git status | 正規化後 | 扱う path |
|---|---|---|
| `A` | added | head 側 path |
| `M` | modified | 同一 path |
| `D` | deleted | base 側 path |
| `R<score>` | renamed | base 側 `from` と head 側 `path` の両方 |

- rename は `--find-renames` の既定類似度で検出する。
- rename は「`from` の削除 + `path` の追加」として §4 の拒否規則にかける (control 決定の「変更 + 削除として扱う」)。
- 上の 4 種以外の status は不明として fail-close にする (§5 の `error`、code `git-status-unknown`)。共有の `parseNameStatusEntries` で判定する。
  - `C<score>` (copy): gate は `--find-copies` を付けないので、通常は出ない。git config `diff.renames=copies` などで出た場合も、copy を added として読み替えずに fail-close にする。PR 全体 (契約 PR を含む) が BLOCK になるが、CI の checkout に config は無いので通常の運用では起きない。
  - `T` (file と symlink などの type 変更) も fail-close にする。
- mode だけの変更 (例: `100644` → `100755`) は git が `M` として出す。gate は内容と mode を区別せず modified として扱う (保護対象なら §4 で拒否)。
- diff は merge-base `M` の tree と head tree の 2 点比較で、途中の commit 履歴を見ない (`M` は §2 のとおり `git merge-base` で求める)。break 検出 (`-B`) も使わない。
  したがって途中の commit で削除して同じ path に追加し直した変更は、内容か mode が `M` と違えば `M`、同一なら変更なしになる。
  「削除して作り直す」形で保護対象の書き換えを added に見せることはできない。
- path は git が出す POSIX 形式の相対 path をそのまま使う。`\`、絶対 path、`.` / `..` を含む path は不正として fail-close にする。
- path の比較は大文字と小文字を区別する (git tree の path と同じ)。

### 2.1 入力の型と全 tree の読み取り (issue #898、2026-10-13 の契約確認)

`checkDesignProtection` の入力は次の型である。

```ts
interface DesignProtectionInput {
  baseRef: string;
  headRef: string;
  git: GitCommandPort;
  paths?: { implementation: readonly string[]; protected: readonly string[] }; // 省略時は §3.1 の 2 定数
}
```

- 全 tree の読み取りは `src/github/design-protection.ts` が持つ。同 file に `readDesignProtectionChanges(git, baseRef, headRef) => GitChange[]` を置き、`resolveCommit` で base と head を解決し、`git merge-base` で `M` を求めてから、§2 の `git diff --name-status -z --find-renames M <head>` を pathspec なしで 1 回実行し、`splitNul` と `parseNameStatusEntries` で変更列にする。
- PLAN 専用の `readAdmissionGitDiff` は `-- docs/plans` に限定された別経路である。S7 で専用 adapter と共に退役する。設計書保護は `src/github/git-diff.ts` の全 tree 用部品を使う。
- `checkDesignProtection` は `GitDiffAdapterError` だけを捕まえ、その code を `error.code` にして `ok=false` を返す。それ以外の例外は捕まえない (CLI はそのまま非 0 で終わり、fail-close のまま)。
- ref の事前検査 (空文字、NUL / LF / CR) は `resolveCommit` が subprocess を起動する前に行う。違反なら git を 1 回も呼ばずに `git-ref-invalid` になる。NUL を含む文字列は OS のプロセス引数に載らないので、この検査は CLI ではなく入力境界の unit oracle で固定する (テスト設計の CANDIDATE-U-DPROT-031)。`resolveCommit` は事前検査を通った ref の `rev-parse` が失敗したとき (起動失敗を含む) も `git-ref-invalid` を返す。これは既存の挙動で、本 gate でも変えない (§6)。そのため、CLI に NUL などを渡して subprocess の起動が失敗した結果は、同じ code になっても事前検査の証拠に数えない。事前検査の証拠は、git を 1 回も呼んでいないこと (031 の fake port の呼び出し 0 回) で示す。

### 2.2 CLI handler の形

CLI は `runDesignProtectionCommand(argv, deps: { git: GitCommandPort; write: (line: string) => void }) => number` を通して動く。`src/cli.ts` は `deps.git` に `SystemGitCommandPort` を渡すだけにする。

- 終了 code は `checkDesignProtection` の結果の `ok` だけで決める (`ok=true` で 0、それ以外で 1)。違反の件数やエラーの種類から別に計算しない。
- この形にするのは、diff の実行失敗 (`git-command-failed`) を実 git では安定して起こせないためである。unit の結果 (CANDIDATE-U-DPROT-020) と CLI の終了 code (CANDIDATE-U-DPROT-032) を、注入した git port で別々に固定する。

## 3. 分類規則

PR の種別は変更 path の集合だけで決める。PLAN の kind、branch 名、PR 本文には依存しない。

- **実装 PR**: 変更 path (rename は `from` と `path` の両方) のどれか 1 つが判定 path (`src/` または `dev/scripts/`) で始まる PR。
- **非実装 PR**: それ以外の PR。この gate は何も拒否しない。

契約 PR (src も dev/scripts も含まず、設計文書だけを直す PR) は非実装 PR として通る。
src も docs も含まない PR も非実装 PR で、この gate の対象外である。第 3 の分類 **再編移動 PR** (`restructure-move`) は、実装 PR のうち §4 の違反があり、固定値 (pin) が有効で、`design-protection-restructure-move.md` の条件 (base に固定した codemod の出力との tree の一致、手編集の閉じた一覧、移動表の digest) をすべて満たした PR である。§4 の拒否規則を適用せず PASS にする。条件を 1 つでも満たさなければ実装 PR として §4 の違反で BLOCK のままにする。`classifyPullRequestChanges` の戻り値は 2 値のままである。

初版の分類対象は、PO が採用した `src/` と `dev/scripts/` に限る。`dev/scripts/` は再編後の置き場 `dev/scripts/` を含む (`logical-path-roots.md` §5.3)。
`.claude/hooks/`、`.claude/settings.json`、`.codex/`、`.github/workflows/` だけの実行系変更は、設計文書の変更を伴っても、この分類では非実装 PR となる。
この gate は、それらの単独変更による設計書の書き換えを防ぐ保証を持たない。workflow の内容を検査する §7 の CI policy とは別の境界である。
分類対象は実行系の設定へ広げない (issue #973、2026-11-02 決定)。広げれば、実行系の設定と設計文書を同じ PR で変えることを止める効果はあるが、今はその効果を見送る。`.claude/hooks/` の entrypoint の変更も、`src/` を含まなければ非実装 PR であり、対象外のまま残る (`src/` の本体の変更は対象である)。見送る理由は、工程 ④ で path の配置が動く前に判定表を増やすと移動 PR の差分が膨らむことである。再開するのは、工程 ④ の移動 PR で判定表を触るとき、または実行系の設定だけの PR で設計文書を変える例を実際に観測したときとする。

### 3.1 判定 path と保護 path の単一定義点 (issue #913)

判定 path (`src/`、`dev/scripts/`) と保護 path (§4) の正本は `dev/docs/governance/repository-structure.md` §3.1 の 2 つの表である。表と `PROTECTED_PATH_PREFIXES` は従来どおり論理 root `docs/design/`・`docs/test-design/` を保つ。dual-root 期間は runtime が `dualRootDirs` により各論理 root を旧 (`docs/...`) と新 (`dev/docs/...`) の2候補へ展開し、両方の path を保護する。各論理 root は旧・新のどちらか少なくとも一方に追跡 file が必要であり、両側に追跡 file があれば両方を保護する。片側が空でも他方に内容があれば有効で、両側とも空なら失敗する。保護判定は追跡 file 数に依存しないため、0件の新 root に追加された file も追加後の変更・削除では保護される。

- 実装は、この 2 つの一覧を `src/github/design-protection.ts` の export 定数 `IMPLEMENTATION_PATH_PREFIXES` と `PROTECTED_PATH_PREFIXES` の 1 か所にだけ置く。分類 (§3) と拒否 (§4) はこの定数だけを読み、関数の中に path の文字列を直接書かない。
- `classifyPullRequestChanges` と `checkDesignProtection` は、省略可能な引数 `paths: { implementation: readonly string[]; protected: readonly string[] }` を受け取る。省略時は上の 2 定数を使う。CLI は引数を渡さない (定数だけで動く)。この引数はテストで別の構成を与えるためだけにある。
- 各要素は `/` で終わる repository root からの相対 prefix である。CLI が使う標準定数は論理 root のまま維持し、dual-root 期間の標準経路だけで各保護 prefix を `dualRootDirs` により2候補へ展開する。テスト用に明示された `paths` は従来どおり文字どおり使い、暗黙に展開しない。比較は §2 と同じく大文字と小文字を区別する前方一致とする。
- テストは repository-structure.md §3.1 の 2 つの表を読み、2 定数と集合として一致することを確かめる。表が見つからない、または読めた行が 0 件なら、一致とみなさずに失敗する。
- 置き場を動かす PR (v4 工程 ④ など) は、repository-structure.md §3.1 の表と 2 定数を同じ変更で直す。片方だけ直すと上のテストが赤になる。移動だけを先に merge しない。

表と定数を両方とも据え置いたまま中身だけを動かす PR は、上の一致テストでは止まらない。次の 2 つで止める。

- **判定 path の外への rename の拒否 (gate)**: rename の `from` が判定 path の配下で、`path` がどの判定 path の配下でもない変更を、違反 `implementation-moved-out` (path = `path`、from = `from`) にする。`from` が判定 path なので、この PR は必ず実装 PR になる。移動先を判定 path に足す PR (表と定数を同時に直した移動 PR) では、移動先が判定 path の配下になるので違反にならない。
- **置き場が空でないことの確認 (テスト)**: テストは HEAD の `git ls-files` を読み、`IMPLEMENTATION_PATH_PREFIXES` の各 prefix に追跡 file があることと、`PROTECTED_PATH_PREFIXES` の各論理 root pair (旧 root + `dualRootDirs` の新 root) の少なくとも一方に追跡 file があることを確かめる。保護候補は追跡 file 数と独立に両方へ展開する。git が rename と検出しない移動でも、実装 root または論理保護 root pair が両方空になれば赤になる。

一部だけを rename と検出されない形で動かす PR は、どちらでも止まらない。これは既知の制約として §9 に記す。

## 4. 拒否規則

標準経路の保護対象は保護 path (§3.1) の論理 root を `dualRootDirs` で展開した旧・新候補配下の全 file である。追跡 file 数で候補 prefix を外してはならず、旧 root と新 root の両方に file がある間はいずれか一方を保護対象から外してはならない。明示 `paths` の保護 prefix はその値をそのまま適用する。
実装 PR でだけ、次の規則を適用する。

| 正規化後の変更 | 保護対象との関係 | 判定 |
|---|---|---|
| modified | path が保護対象 | 拒否 (`protected-modified`) |
| deleted | path が保護対象 | 拒否 (`protected-deleted`) |
| renamed | `from` が保護対象 | 拒否 (`protected-renamed`。保護対象の外へ出す rename も含む) |
| renamed | `from` が保護対象外かつ判定 path の外で、`path` だけが保護対象 | 許可 (保護対象への新規追加と同じ) |
| added | path が保護対象 | 許可 |
| renamed | `from` が判定 path の配下で、`path` がどの判定 path の配下でもない | 拒否 (`implementation-moved-out`、§3.1)。`path` が保護対象でも同じで、上の許可より優先する |

1 件の rename に当たる規則は高々 1 つである。`from` が保護対象なら `protected-renamed`、`from` が判定 path の配下で `path` が判定 path の外なら `implementation-moved-out`、それ以外で `path` だけが保護対象なら許可になる。判定 path と保護 path は重ならないので、最初の 2 つが同時に当たることはない。

人が開けられる例外経路は作らない。override の marker、PR label、環境変数、CLI option も作らない。2026-12-07 の改訂 (#2344) で足した再編移動 PR (§3) は、base 側に固定した移動表の digest・codemod・手編集の一覧と tree の一致だけで決まる分類で、人の入力では開かない。2026-12-09 の改訂 (#2344) は、期待 tree の対象に、契約に固定した 3 path の閉じた一覧 (記帳の path) だけ base の blob を重ねるが、入力は base 側のままで、人が開けられる入口は増えない (`design-protection-restructure-move.md` §4)。#898 の PO 決定「例外は作らない」はこの範囲で改訂する。
format の一括修正や文字化け修正のように src と docs を同時に直す変更も、PR を分けて出す。

## 5. 出力

`checkDesignProtection` は次の結果を返す。

| field | 内容 |
|---|---|
| `ok` | 違反 0 件かつ入力エラーなしのときだけ `true` |
| `classification` | `implementation` / `non-implementation` / `restructure-move` (再編移動 PR、`design-protection-restructure-move.md` §2) / `unknown` (入力エラー時) |
| `implementationPaths` | 分類の根拠になった `src/` / `dev/scripts/` の path (先頭から最大 5 件) |
| `violations` | `{ code, path, from? }` の配列。code は `protected-modified` / `protected-deleted` / `protected-renamed` / `implementation-moved-out` (§3.1) |
| `error` | 入力エラーのときだけ `{ code, detail }`。code は既存の `GitDiffAdapterErrorCode` をそのまま使う |

- 違反は全件を path の辞書順で返す。最初の 1 件で打ち切らない。
- base の解決失敗、diff の読み取り失敗、不明 status、不正 path はすべて `ok=false` にする (fail-close)。
  - ref の解決失敗は `resolveCommit` の既存の扱いどおり `git-ref-invalid` になる。
  - ref の解決後に `git merge-base` (merge-base が無い場合を含む) または `git diff` の実行自体が失敗した場合は `git-command-failed` になる。これを「変更 0 件」として扱ってはならない (空 diff の PASS と区別する)。
- 終了 code は `ok=true` で 0、それ以外で 1 とする。他の fail-close 系 CLI gate と同じ規約である。
- 人が読む出力は `design-protection: PASS` / `design-protection: BLOCK` の 1 行と、違反 1 件につき 1 行である。
  BLOCK の行には「契約の変更は src/scripts を含まない別 PR に分ける」旨を 1 行添える。
- `--json` で結果オブジェクトをそのまま出す。結果は再編移動 PR の評価の記録 `restructure` (`design-protection-restructure-move.md` §8) を持ち、評価しなかったときは `evaluated: false` である。

## 6. 実装方式と既存資産の再利用

新しい仕組みは最小にし、既存の git 読み取り層を再利用する。

| 部品 | 方式 |
|---|---|
| git の実行 | `src/github/git-diff.ts` の `GitCommandPort` / `SystemGitCommandPort` |
| commit の解決 | 同 file の `resolveCommit` |
| NUL 区切りの分解と path の検査 | 同 file の `splitNul` / `requirePath` |
| name-status の解釈 | 同 file の `parseNameStatusEntries(fields)` が全 tree の変更列を解釈する |
| 変更の型 | `src/github/git-diff.ts` の `GitChange` (added / modified / deleted / renamed) |
| エラーの型 | `GitDiffAdapterError` と `GitDiffAdapterErrorCode` をそのまま使う |
| path の一覧 | 同 file の export 定数 `IMPLEMENTATION_PATH_PREFIXES` / `PROTECTED_PATH_PREFIXES` (§3.1 の単一定義点) |
| 全 tree の読み取り | `src/github/design-protection.ts` の `readDesignProtectionChanges` (§2.1) |
| 判定 | 新規 `src/github/design-protection.ts` に純粋関数 `classifyPullRequestChanges(changes) => "implementation" \| "non-implementation"` と `checkDesignProtection(input) => DesignProtectionResult` を置く |
| CLI | `ut-tdd github design-protection --base <ref> --head <ref> [--json]` を `src/cli.ts` の既存 `github` command group に 1 つ足す |

再利用しないもの:

- `src/github/change-lane.ts` の `GitDiffNamesPort` は `--name-only` で status を持たない。追加と変更を区別できないので使わない。
- `src/lint/branch-kind.ts` は working tree の `git status` を読むので、CI の PR 差分を見られない。使わない。
- PLAN admission の receipt 照合 (`diff-fence.ts`) は PLAN 専用で、S7 の退役対象である。

S7 の `src/plan-admission/` 退役後も、設計書保護が import する `src/github/git-diff.ts` を維持する。
共有 Git 部品の ref・path・status の検証は、既存の設計書保護の oracle で継続する。

## 7. CI への接続点

既存の `.github/workflows/harness-check.yml` の `jobs.harness-check-linux.steps` に step を 1 つ足す。新しい workflow は作らない。
`harness-check-windows` と `node-generation-*` には足さない。

- 位置: `branch-type guard (commitlint / poc / hotfix)` step の直後、`typecheck (tsc --noEmit)` step の前。`plan admission-check` step は CI の契約から外した(#1168、方針は #1078 issuecomment-6265568869)ので、位置は admission に依存させない。以後も、直前は `branch-type guard`、直後は `typecheck` の順を固定する。
- 実行条件: step の `if` を `${{ github.event_name == 'pull_request' }}` にする。main への push の diff は複数 PR にまたがり、契約 PR と実装 PR が 1 つの diff に混ざって誤って拒否されるからである。lane (`steps.classify.outputs.lane`) による skip は付けない。
- 呼び出し: `env.BASE_SHA` に `${{ github.sha }}^1` を置き、`run` を `node src/cli.ts github design-protection --base "$BASE_SHA" --head "${{ github.sha }}"` にする。`shell`、`id`、`continue-on-error` は付けない。
- `github.sha` は PR の検証用 merge commit である。その第 1 親を比較元にし、その merge commit との 2 点 diff を「この PR が main に入れる変更」とする。第 1 親を解決できなければ既存の ref 解決で fail-close にする。event の `pull_request.base.sha` は merge commit の第 1 親と一致するとは限らないため使わない。main が先行して設計文書を更新しても、その変更を本 PR の変更へ混ぜない。一方、本 PR 自身の保護対象変更は拒否する。

workflow だけを直しても CI policy は通らない。`src/lint/github-ci-policy.ts` の `checkLaneSkipSafety` は、各 runtime leg の
`steps` を `RUNTIME_STEP_MANIFESTS` と、順序込みの完全一致 (`canonicalSemantic` で正規化した JSON の比較) で照合する。
一致しなければ `missing_runtime_leg` (detail `jobs.<leg>.steps must exactly match the ordered canonical semantic manifest`) になる。
そのため、同じ実装 PR で次の 2 つを workflow と同時に直す。

1. `RUNTIME_STEP_MANIFESTS["harness-check-linux"]` の、`branch-type guard` の `step(...)` と `typecheck` の `run(...)` の間に、
   上の step と同じ `name` / `if` / `env` / `run` を持つ `step(...)` を 1 つ足す。`if` と式は既存の `githubExpression(...)` で組む。
   `name` は workflow と manifest で同じ文字列にする (例: `design-protection (実装 PR の設計書書き換え拒否、fail-close)`)。
2. `SOURCE_REQUIRED_STEPS` に `{ label: "design protection", any: ["github design-protection"] }` を足す。step が消えたときに、
   manifest 不一致とは別に `missing_step` でも検出するためである。

workflow と manifest の片方だけを直す PR は、`missing_runtime_leg` で fail する。
- PLAN admission とは独立に動く。PLAN を含むかどうかで結果は変わらない。
- v4 では Ticket / Gate の同じ規則へ移す。分類と拒否は path 集合だけで決まるので、そのまま移せる。

## 8. 不変条件 (DbC)

| contract point | 不変条件 |
|---|---|
| pre | `baseRef` と `headRef` は空でなく、NUL / LF / CR を含まない (既存 `resolveCommit` の検査そのもの。違反は `git-ref-invalid`)。それ以外の文字 (tab など) は検査せずに `git rev-parse --verify` へ渡し、解決できなければ同じく `git-ref-invalid` になる |
| post (分類) | 分類は変更 path の集合と判定 path だけで決まる。PLAN kind、branch 名、PR 本文、変更の順序に依存しない |
| invariant (単一定義点・root存在) | 判定 path と保護 path は §3.1 の2定数にだけあり、repository-structure.md §3.1 の表と論理 root の集合として一致する。実装定数の各 prefixに HEAD の追跡 file があり、各論理保護 root pair は旧・新の少なくとも一方に追跡 file がある。dual-root 期間の保護候補は `dualRootDirs` で両方へ展開し、追跡 file 数0の候補も保護対象から外さない |
| post (移動) | 判定 path の配下から判定 path の外への rename 1 件につき違反 `implementation-moved-out` 1 件 |
| post (許可) | 非実装 PR では `violations=[]` かつ `ok=true` (入力エラーがなければ) |
| post (拒否) | 実装 PR で保護対象の既存ファイルを M / D / R した変更 1 件につき違反 1 件。再編移動 PR と判定された PR (§3) だけは違反を返さず `ok=true` |
| post (追加) | added と、保護対象外かつ判定 path の外から保護対象への rename は違反にしない。判定 path の配下から保護対象への rename は `implementation-moved-out` になる |
| invariant (fail-close) | 入力エラーは `ok=true` にならない。空の diff は「非実装 PR」で `ok=true` (読めた上で 0 件だから) |
| invariant (読み取り専用) | gate は repository の git object も ref も index も working tree も書き換えない。再編移動 PR の評価が書くのは一時 dir と一時の object dir だけである |
| invariant (例外なし) | override の入口 (marker、label、環境変数、CLI option) を持たない。再編移動 PR の分類は固定値 (pin) と tree だけで決まる |

## 9. 範囲外

- `dev/tests/` の oracle の保護。oracle ID の無い既存テスト (baseline 433 件) があるため初版では扱わない。oracle ID 付きテストに限る後続として扱う。
- 「新規追加は可」を使った実質的な上書き (既存と矛盾する設計文書を新しく足すこと)。本 gate の範囲外である。
- `docs/governance/` や `docs/plans/` の保護。PLAN の編集の検査は、PLAN 機構の撤去(#1168、方針は #1078 issuecomment-6265568869)に伴い CI の契約から外した。
- clean Pack の consumer workflow (`product/parts/templates/github/common/pack-harness-check.yml`) への展開。
- main への push event での検査。保護は PR の時点で効かせる (理由は §7)。
- `.claude/hooks/`、`.claude/settings.json`、`.codex/`、`.github/workflows/` の単独変更を実装 PR として分類すること。#898 の PO 決定どおり `src/` / `dev/scripts/` に限る。これらの変更を含めた全実行系の保護は保証しない。広げないことと再開の条件は §3 に書く (issue #973)。
- 判定 path の一部だけを、git が rename と検出しない形 (削除 + 内容を大きく変えた追加) で判定 path の外へ動かす PR。§3.1 の 2 つの仕組みはどちらも反応しない。全部を動かした時点で置き場が空になり、§3.1 のテストが赤になる。
- 工程 ④ の移動 PR そのものの検証。§3.1 は、移動 PR が表と定数を同時に直すこと、定数を差し替えれば別の構成でも gate が効くことまでを固定する。移動 PR が gate を通る条件は `design-protection-restructure-move.md` が定める (#2344)。移動後の実際の path で実装 PR が BLOCK になる Red→Green は、その移動 PR が自分の差分で示す (#913 の完了条件 2、同書 §9)。

## 10. テスト設計の確定と oracle 昇格の運用 (PO 決定)

### 10.1 実測

直近 60 件の merge のうち、src / scripts を含む実装 PR は 17 件だった。
そのうち 11 件が `docs/test-design/` の既存ファイルを M していた。`docs/design/` を M / D / R した実装 PR は 0 件だった。
test-design の書き換えの多くは、`CANDIDATE-*` を正式 ID へ昇格して共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` へ登録する編集である。
一部 (#870) は実装 PR の中で契約文そのものを書き換えていた。これはこの gate が止めたい形である。

測定は次の手順で再現できる。
`git log --first-parent --merges -n 60 main` の各 merge `m` について `git diff --name-status m^1 m` を取る。
`src/` か `dev/scripts/` を含むものの中で、`^(M|D|R\d*)\tdocs/design/` と `^(M|D|R\d*)\tdocs/test-design/` に当たる PR をそれぞれ数える。

### 10.2 決定 (issue #898 comment 6052938069、案 B)

- 保護対象は `docs/design/` と `docs/test-design/` の両方のままにする。例外は作らない。
- テスト設計の確定、`CANDIDATE-*` から正式 ID への昇格、Red のテストは、src/ も dev/scripts/ も含まない PR で入れる (契約 PR + Red)。
- 実装 PR (src/ か dev/scripts/ を含む PR) はテスト設計に触れない。先に入った Red のテストを Green にするだけにする。
- `dev/tests/` は gate の発火条件に入れない。契約 PR + Red が `dev/tests/` を変えても非実装 PR のままである (§3)。
- 契約 PR + Red で入れる Red のテストは、main の CI を赤にしないよう Vitest の `it.fails` で書く (失敗している間は pass 扱いになる)。実装 PR は `it.fails` を `it` に戻して Green にする。この戻しは `dev/tests/` の変更なので、この gate には当たらない。実装が先に通ってしまうと `it.fails` 自体が fail するため、Red が実際に赤だったことも CI で確かめられる。

この運用では、昇格と Red を入れる PR は src/ を含まないので、この gate を通る。

### 10.3 開発 repo 自身を読む Red テストの分け方 (issue #898、2026-10-13)

一部の oracle (現時点では 016、024〜027、030) は、テストが開発 repo 自身 (実 workflow、`RUNTIME_STEP_MANIFESTS`、`dev/docs/governance/repository-structure.md`、`git ls-files`) を読む。こうしたテストは、doctor の `test-repository-isolation` が `src/doctor/test-repository-isolation.ts` の `repositoryReadContracts` への登録行を要求する。登録行は読取を行うテストファイルと同じ変更でしか入れられない (登録だけを先に入れると `stale-contract` になる)。登録行は src/ にあるので、10.2 の「契約 PR + Red は src/ を含まない」と両立しない。そこで開発 repo を読むテストファイルがあるときは、10.2 の「昇格と Red を同じ PR で入れる」に代えて次の順序で分ける。

1. **登録 + Red (src/ は登録行だけ)**: Red のテスト (`it.fails`) を入れ、テスト名は候補 ID (`CANDIDATE-U-DPROT-*`) で引用する。開発 repo を読むテストファイルには、同じ PR に `repositoryReadContracts` の登録行だけを足す。この PR は src/ を含むので §3 では実装 PR になるが、保護対象 (`docs/design/` と `docs/test-design/`) を変えないので §4 の拒否には当たらない。src/ の変更は登録行に限り、gate の実装や他の src/ を含めない。
1'. **新規 module の登録 + Red での契約形 stub (手順 1 の例外、issue #1310、2026-10-27)**: Red のテストが、まだ存在しない新規 module (例: `src/lint/<topic>.ts`) を import するときに限り、手順 1 の PR に次の 2 つを足してよい。(a) 契約の shape (型・関数のシグネチャ・定数) だけを持つ stub module。(b) その stub を `src/lint/lint-wiring.ts` の `DEFERRED_LINTS` へ登録する行 (と、保留一覧を固定するテストの期待値の更新)。stub が無いと import が解決できず、`it.fails` が登録される前にファイル全体が collection で落ちる (assertion ではなく module-not-found で赤になる偽の Red)。stub が返してよい値は、oracle の期待を満たし得ない fail-close の値だけである: `ok: false`、`kind: "unreadable"`、`null`、空配列、0。`ok: true` や `kind: "found"` のような成功側の値は、成功を期待する oracle を偶然通すので禁止する。stub に判定・測定・I/O の実装を入れない。stub は手順 3 (Green) で実装に置き換え、`DEFERRED_LINTS` の行は同じ PR で撤去する。この例外は新規 module の stub と `DEFERRED_LINTS` 登録に限り、gate の実装や他の src/ を含めない。前例: PR #1341 (merge 87d81f6ff、doc-split の登録 + Red) は stub と `DEFERRED_LINTS` 登録を入れて merge されたが、契約には書かれていなかった。本項はそれを契約として明文化する。
2. **昇格 (src/ を含まない)**: テスト設計の昇格 (`CANDIDATE-U-DPROT-*` → `U-DPROT-*`、全件) と、テスト名の引用を候補 ID から正式 ID へ書き換える変更を同じ PR で入れる。src/ も dev/scripts/ も含まないので非実装 PR であり、test-design を変えてよい。
3. **実装 PR**: テストファイルの `it.fails` を `it` に戻して Green にする。

順序を 1 → 2 にする理由は、doctor の `oracle-test-trace` が正式 ID を宣言したら同じ変更でテストの引用を要求し (未引用の宣言は baseline 外の違反になる)、候補 ID には引用を要求しないためである (`src/lint/oracle-test-trace.ts` の `CANDIDATE-*` 除外)。昇格だけを先に入れると、引用するテストが無いので CI が赤になる (PR #985 の 3c30fced で実測)。
どのテストファイルが開発 repo を読むかは、実装レーンが `test-repository-isolation` の判定 (登録が要るか) で確定する。テストの subject や CLI の解決に `process.cwd()` を使うファイルも、この判定では読取ありになる (PR #985 で実測)。1 の新しいテストファイルの所有証拠は、test-design の宣言 (正式 ID または候補 ID) をテスト名で引用することで満たす。`deliverable-plan-trace` gate の `loadDeliverablePlanTraceInput` は、宣言と結合した引用を持つテストファイルを所有済みとして扱う。PLAN 凍結 (`CLAUDE.md` §PLAN Filing Rules) の間は、PLAN の `generates` へ `plan revise` で足す登録を所有証拠に使わない。同 gate は退役が確定しており (`oracle-test-citation-trace.md` §6)、退役の実装 PR の merge 後は所有証拠そのものが要らなくなる。
実装 PR は src/ を含むので、昇格や登録のために test-design を書き換えると §4 で拒否される。

## 11. 根拠

- v4 候補 `dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` の UTV4-FR-052 と、`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-064。
- `CLAUDE.md` §PR スコープ規律 (1 PR = 1 論点、契約 freeze が実装 PR の前提)。
- issue #898 の control コメント (案 D の決定) と PO 決定 (comment 6052938069、案 B、§10.2)。再編移動 PR の分類は issue #2344 (2026-12-07、#898 の PO 決定の改訂)。

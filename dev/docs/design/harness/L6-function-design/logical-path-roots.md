---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_logical_path_roots
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-logical-path-roots-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-22
issue: 2868
---

> **L6 contract marker**: `logicalRootDirs(repoRoot: string, root: LogicalRoot) => string[]` は unit-test 粒度の contract である。DbC は §7。oracle は `dev/docs/test-design/harness/L7-unit/L7-logical-path-roots-test-design.md` の `CANDIDATE-U-LOGPATH-001`〜`051` が固定する (欠番あり)。本書は契約だけであり、実装は別の実装 PR で入れる。

# 本体と導入先で同じ code が path を引く規則 - 機能設計 (Issue #2868)

## 1. 目的と範囲

再編で、本体 (harness の source repo) の `docs/`・`tests/`・`scripts/`・`skills/` は `dev/` や `product/parts/` の下へ移る。同じ `src/` は bundle として導入先でも動き、導入先の配置は変わらない。再編の変換が `src/` の path 文字列を新配置へ書き換えると、導入先の file を見なくなる。書き換えないと、本体の file を見なくなる。

本書は、本体と導入先の両方で使う path について、code に書く名前と、file に触れる境界での引き方を定める。

範囲外:

- 本体だけで使う path。再編の変換で書き換える。
- Node generation の入力 (`node-generation-input-placement.md`)、Pack のビルド入力と参照の投影 (`pack-build-inputs.md`)、導入先が gate の文書を上書きする場合の引き方 (`gate-asset-override-placement.md`)。
- 新配置を優先する既存の契約 (`template-governance-dual-root.md` §3.1、`vmodel-root-dual-candidate.md` §2)。変えない。

## 2. 用語

- **論理名**: 導入先での配置と同じ repo 相対 path (`dev/tests/a.test.ts`、`dev/docs/governance/roadmap.json`)。旧配置の名前と一致する。
- **本体**: `isHarnessSourceCheckout(repoRoot)` (`src/git/hooks-path.ts`) が真の repo。Pack の repo と導入先は偽になる。
- **移動先**: 既存の配置表の行で論理名を写した path。`placedRootDir` と `placedAuthoringSourcePath` (`src/shared/design-root.ts`) で引く。新しい対応表は作らない。

## 3. code に書く名前

本体と導入先の両方で使う path は、`src/` に論理名だけを書く。再編の変換では、その出現を解決表の `keep` にする。`src/` 全体を変換の対象から外すことはしない。

実際の配置への解決は、file を読む、走査する、分類する、書き込む境界だけで行う。呼び出し元ごとに新旧の条件分岐は書かない。

## 4. 引き方

| 種類 | 導入先・Pack | 本体 |
|---|---|---|
| 単一の文書を読む | 論理名 | `resolveUniqueDualRootDoc` で、旧・新のうち実在する 1 つに決める。両方にあれば、内容が同じでも例外 |
| `tests`・`scripts`・`skills` を走査する | 論理名の root だけ。偶然ある `dev/tests/` は混ぜない | 旧・新のうち実在する root の和集合 |
| path を分類する | 論理名のまま | 移動先の path を論理名に戻してから判定する |
| 書き込む・設定する | 論理名 | 実在する root が 1 つならそこ。両方にあれば例外 |

- **単一の文書**: `resolveUniqueDualRootDoc(repoRoot, path)` は `src/shared/dual-root-docs.ts` に置く。契約は `gate-asset-override-placement.md` が定め、本書は使うだけとする。導入先と Pack ではこの関数を呼ばず、論理名をそのまま読む。無いときの扱いは、読み手ごとの今までの契約に従う。
- **走査での重複**: 和集合の中に、論理名が同じ file が旧・新の両方にあれば、内容が同じでも例外にする。片方の古い copy を黙って数えないためである。
- **本体での 0 件**: 本体で、root がどちらの配置にも無い、または走査の結果が 0 件なら例外にする。移動で対象が消えたことを合格と取り違えないためである。導入先では 0 件を許し、今までの結果を変えない。
- **hook の互換の入口** (Issue #2868): 本体の `scripts/` の下の file が `scripts/git-hooks/commit-msg` と `scripts/git-hooks/pre-push` のちょうど 2 本で、`dev/scripts/git-hooks/` に同名の file が 2 本ともあるときだけ、`scripts/` を旧 root に数えない。この組を「互換の入口の組」と呼ぶ。`logicalRootDirs` は移動先だけを返し、走査・書き込み・設定はこの 2 本を対象にしない。Git の file 一覧から走査する読み手 (runtime-portability) と、配布のコピー元の解決も、同じ判定でこの 2 本を外す。2 本以外の file がある、1 本だけである、または転送先の同名 file が欠けるときは、組とみなさず、今までどおり旧 root に数える (書き込み・設定は `logical_root_ambiguous`、同名の file の走査は `logical_root_duplicate`)。判定と 2 path の定数は 1 か所に置く。
- **例外を握りつぶさない**: 走査の失敗を空の結果に変えている読み手 (`src/graph/loader.ts` の fail-open など) は、上の例外だけは伝搬させる。
- **表示**: finding、案内、DB の行に出す path は実際の path とする。照合に使う key は論理名とする。

`dualRootDirs` に渡せるのは、移動する root の論理名か、その移動先だけである。移動先を渡したときは先頭の `dev/` を外してから旧・新の候補を作るので、変換で書き換わった値を渡しても `dev/dev/...` にならない。論理名を渡したときの結果は変わらない。

`dualRootDirs` は path を分類せず、渡された値が移動表にあるかも調べない。移動表に無い `dev/` の下の path を渡さないことは、呼び出し側の責任である。出所が定数でない path を分類するときは `toLogicalPath` を使う。

## 5. 個別の契約

### 5.1 code-size (`code-size-gate.md` §2・§5)

- 種別、baseline の行、merge-base の実測は、論理名で照合する。`tests/x.test.ts` から `dev/tests/x.test.ts` への移動は種別の変更でも新規 file でもなく、baseline の行をそのまま引き継ぐ。
- `code-size-baseline.json` の key は論理名でも移動先の path でも読む。同じ論理名の行が 2 つあれば、解釈できない baseline として扱う。
- 移動と同時に行の値を引き上げた場合は、移動が無い場合と同じく `code-size-baseline-grown` にする。
- merge-base に baseline が旧・新の両方ある場合は、§5.6 に従い `code-size-baseline-base-unreadable` にする。

### 5.2 oracle の引用 (`oracle-test-citation-trace.md` §4)

引用と参照の収集は、どちらも同じ走査 (§4) を使う。返す path は実際の path とする。

### 5.3 設計書保護 (`design-protection-diff-gate.md` §3)

判定 path の `scripts/` は、`isHarnessSourceCheckout` の結果によらず `scripts/` と `dev/scripts/` の両方とする。この gate が調べるのは PR の差分で、本体の印 (`package.json`) も同じ PR で変えられる。印で狭めると、印を外す変更で検査を避けられる。広い側に倒しても、導入先で増えるのは `dev/scripts/` を持つ repo の実装 PR の判定だけである。

### 5.4 task classify の文書 path

`src/task/` の文書 path は論理名のまま出力する。実在の確認 (`src/lint/proposal-document-coverage.ts`) だけが `placedAuthoringSourcePath` で移動先へ写す。移動先が決まらない path は論理名で確かめる。

### 5.5 hook の位置と skill の出力先

- `core.hooksPath` に書く値は、§4 の「書き込む・設定する」で決めた root に `git-hooks` を続けた path とする。両方にあるときは設定せず、理由を付けて `skipped` を返す。ただし、§4 の「互換の入口の組」があり、値が未設定のときは `scripts/git-hooks` を書く。書く前に、旧側と転送先の両方の hook が git に追跡されていることを確かめ、未追跡があれば設定せずに `skipped` を返す。値は worktree 間で共有され、`scripts/git-hooks` なら移動の前と後のどちらの配置でも hook が動くためである。すでに `scripts/git-hooks` か `dev/scripts/git-hooks` なら `already` とし、書き換えない。
- 移動の前に設定した `core.hooksPath=scripts/git-hooks` は `.git/config` に残り、移動はこの値を変えない。そのため移動後の tree は、旧 path に `commit-msg` と `pre-push` の入口を 2 本だけ置く。入口は mode 100755、LF、Bash の shebang とし、repo の root を基準に移動先の同名 file を `exec` して、引数 (`"$@"`)・stdin・終了コードをそのまま渡すだけとする。
- `skill new` の出力先は、導入先では `product/parts/skills/`、本体では実在する root とする。

### 5.6 過去の commit から比較元を読む

縮小だけを許す検査は、過去の commit (merge-base、または merge commit の第一親) の baseline を比較元にする。その commit に旧・新の両方があるとき、一方を選ぶと引き上げを見逃す。例えば旧が 600 行、新が 800 行を許し、移動後の baseline と実測が 700 行なら、新を選んだ検査は縮小と判定する。

- `pathAtCommit` (`src/shared/path-at-commit.ts`) は、渡した path が commit にあっても、そこで探索を終えない。文書 ID が同じ path を旧・新の両方から集め、2 つ以上あれば、内容が同じでも `path_at_commit_ambiguous` で始まる例外にする。1 つならその path、無ければ null を返す。移動しない path の結果は変わらない。
- 呼び出し側は、この例外を「比較元が無い」に変えない。比較元を読めない場合の、今までの失敗として扱う。

| 検査 | 両方あるときの結果 |
|---|---|
| code-size、doc-split、privacy-scan、design-doc-owner | 比較元を `unreadable` とし、それぞれの base-unreadable の違反にする |
| oracle の引用の baseline (第一親と merge commit の両方) | `git_object_read_failed` |
| redteam の baseline | 検査を失敗させる。作業木の baseline で代用しない |
| dependency-registry の決定台帳 | 今までの「読めない」と同じく、採用の根拠が無いものとして扱う。新しい依存があれば違反になる |

- code-size が merge-base の file を測り直すときは、対象の `dev/tests/` の file も旧・新の両方を調べる。同じ論理名が両方にあれば、実測を `unreadable` とする。
- **設計書保護**: 比較元の file を 1 つ選んで読む処理は無い。機能退役の判定 (`design-protection-retirement.md`) は旧・新の両方から ID を集め、同じ文書の内容が違えば失敗する。変更は要らない。
- **対の退役** (`src/gate/pair-retirement.ts`): 2 つの commit を比べる gate の契約は §5.7 に置く。

### 5.7 設計とテスト設計の対の退役

`src/gate/pair-retirement.ts` は merge-base の対と head の対を比べ、宣言の無い喪失と余分な宣言を失敗にする。置き場の移動 (`dev/` の付け外しと、層の直下の文書の改番) は、喪失にも新しい対にもしない。

- **照合の key**: 設計とテスト設計の path をそれぞれ文書 ID (`placedDocId`) にし、`canonicalizeVModelPath` で揃えた組とする。merge-base の対、head の対、退役記録の `design`・`testDesign` に同じ関数を使う。記録に旧の path を書いても新の path を書いても同じ対を指す。1 つの比較で同じ対を 2 回宣言すれば、表記が違っても失敗する。
- **対象の文書**: 選んだ V-model root の下を読む。新 root を選んだときは、経過措置で旧 root に残る文書も読む (`isVModelDocPath`)。
- **喪失の検出**: merge-base にあって head に無い key は、移動を含む差分でも、宣言が無ければ失敗する。
- **同じ文書 ID が 2 つある tree**: merge-base と head のそれぞれで、旧・新の `docs/design`・`docs/test-design` の下の `.md` をすべて集める。照合の key にする値が同じ path が 2 つ以上あれば、`pair_document_ambiguous` で始まる失敗にする。同じ文書の旧・新の copy も、別の文書が同じ ID になる場合も、内容によらず失敗する。選んだ root の外にある copy も数える。一方を選ぶと、残した copy が対の喪失を隠すためである。
- **退役記録**: 旧・新の両方の置き場を引き、記録が新しく足されたかは実際の path ではなく文書 ID で決める。移動だけの記録は新しい宣言に数えない。merge-base か head の tree に同じ記録が旧・新の両方あれば、`retirement_record_ambiguous` で始まる失敗にする。
- **表示**: 失敗の message には、key ではなく tree の実際の path か、記録に書かれた path を出す。

## 6. 実装の分割

| 群 | 対象 | 候補 ID |
|---|---|---|
| 0 | `src/shared/logical-roots.ts` (新規)、`src/shared/dual-root-docs.ts` の `dualRootDirs` | `CANDIDATE-U-LOGPATH-001`〜`009` |
| 1 | 検査 (code-size、oracle、autofix、作業木と過去の commit の baseline の読み取り、設計書保護、退役記録と対の喪失、quality、task classify の実在確認) | `CANDIDATE-U-LOGPATH-010`〜`029`、`047`〜`051` |
| 2 | DB と relation graph | `CANDIDATE-U-LOGPATH-030`〜`035` |
| 3 | CLI、regenerate、roadmap、skill の出力先、hook の位置 | `CANDIDATE-U-LOGPATH-040`〜`046` |

群 1〜3 は同じ file に触れない。群 0 の合流後に並行で進める。

## 7. DbC

| 関数 | 区分 | 内容 |
|---|---|---|
| `logicalRootDirs(repoRoot, root)` | pre | `root` は論理名の root。 |
| | post | 導入先では `[root]`。本体では旧・新のうち実在する root を旧から順に返す。どちらも無ければ `logical_root_missing` で始まる例外。 |
| `listLogicalRootFiles(repoRoot, root, ext)` | post | `logicalRootDirs` の各 root にある file の実際の path を昇順で返す。本体で 0 件なら `logical_root_empty`、論理名の重複があれば `logical_root_duplicate` で始まる例外。 |
| | invariant | ENOENT 以外の読み取り失敗を空の結果にしない。 |
| `singleLogicalRoot(repoRoot, root)` | post | 導入先では `root`。本体では実在する 1 つ。両方にあれば `logical_root_ambiguous`、どちらも無ければ `logical_root_missing` で始まる例外。 |
| `toLogicalPath(path, harness)` | post | `harness` が真なら、移動先の root の下の path を論理名に戻す。偽、または当たらない path はそのまま返す。 |
| | invariant | 2 回適用しても結果が変わらない。`dev/` を無条件に外さない。 |
| `pathAtCommit(git, commit, path)` (変更分) | post | commit に文書 ID が同じ path が 2 つ以上あれば、`path` 自身があっても例外 (§5.6)。 |
| `dualRootDirs(rel)` | pre | `rel` は移動する root の論理名か、その移動先。呼び出し側が保証する。 |
| | post | `rel` が旧の形でも新の形でも、同じ `[旧, 新]` を返す。 |
| `checkPairRetirement(repoRoot, base, head)` | post | 宣言の無い喪失、余分な宣言、同じ文書 ID や記録が 2 つある tree、読めない入力のどれかがあれば `ok: false` (§5.7)。 |

どの関数も読み取りだけを行う。

## 8. 関数 signature

```ts
// src/shared/logical-roots.ts (新しい source module)
export type LogicalRoot = "tests" | "scripts" | "skills";
export function logicalRootDirs(repoRoot: string, root: LogicalRoot): string[];
export function listLogicalRootFiles(repoRoot: string, root: LogicalRoot, ext: RegExp): string[];
export function singleLogicalRoot(repoRoot: string, root: LogicalRoot): string;
export function toLogicalPath(path: string, harness: boolean): string;
```

## 9. 採らなかった案

| 案 | 採らない理由 |
|---|---|
| 書き換えた新配置の名前を正とし、導入先だけ旧名へ戻す | 導入先の配置が `src/` のどこからも読めなくなり、変換の漏れに気付けない |
| 既存の `resolveDualRootFile` をすべての境界で使う | 両方にあるときに旧を黙って選ぶ |
| 導入先でも旧・新の和集合を走査する | 導入先が別の目的で持つ `dev/tests/` を検査に混ぜる |
| path の先頭の `dev/` を無条件に外す | 移動表に無い `dev/` の下の file まで `dev/tests/` などと判定する |

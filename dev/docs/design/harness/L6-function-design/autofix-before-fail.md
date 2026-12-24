---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_autofix_before_fail
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-autofix-before-fail-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-11-30
issue: 2074
---

> **L6 contract marker**: `planAutofix(input: AutofixInput) => AutofixPlan` と `applyAutofixPlan(plan, io) => AutofixResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/lint/autofix.ts` (純粋関数) と `src/lint/autofix-io.ts` (git / Biome / file の I/O adapter)、CLI は `src/cli/autofix.ts`。

# 落とす前の自動修正 — 関数設計 (issue #2074、親 #530、UTV4-FR-084 / UTV4-AC-100)

## 1. 目的と範囲

UTV4-FR-084: 機械で直せる違反 (整形、lint の自動修正の対象、生成物の再生成) は、検査で落とす前に自動で直し、直せなかった違反だけを fail にする。直した file は変更として利用者に示す。出口 (UTV4-AC-100): (a) 整形だけが違う file を push すると自動で直り、検査は pass し、変わった file が示される。(b) 自動で直せない違反を含む file を push すると、その違反だけが fail として報告される。

実測 (origin/main、2026-11-30): 自動修正の実装は無い。`npm run format` (`biome check --write src dev/tests`) は手動、`dev/scripts/git-hooks/pre-push` は secret / PII の検査だけ、CI の `harness-check.yml` は `npm run lint` (書き込まない。workflow の `permissions` は `contents: read`)。直せる違反と直せない違反の区別が機械可読な形でどこにも無いので、本書がその区別を列挙で定める (§3)。

範囲外 (別担当・別 Issue): FR-083 (滞留の検出)、FR-064 (CI の job 分割)。UTV4-FR-080 の派生物の再生成コマンドは未実装であり、本書は接続点 (§3 のクラス D、予約) だけを置く。

## 2. 決定

| 論点 | 決定 | 根拠 |
|---|---|---|
| どこで直すか | **ローカルで書く**。CLI `ut-tdd autofix` を、tracked の `dev/scripts/git-hooks/pre-push` から呼ぶ。CI では同じ実装を `ut-tdd autofix --check` (読み取り専用、書かない) として呼び、直せる違反が残っていれば fail する | FR-084 本文は「push の前に」。`--check` が書かないことは本コマンドの仕様であり、CI の権限についての決定ではない (§9) |
| 誰が commit するか | **誰も自動では commit も stage もしない**。autofix は working tree へ書くだけで、変わった file を列挙する。利用者 (人または runtime) が明示 path で stage / commit し、push し直す | `CLAUDE.md` Git Rules (明示 file だけ stage、他 runtime の変更を壊さない) |
| 何を基準に直すか | push される commit の blob を基準にメモリ上で直し、検証してから書く (§4)。working tree を先に書き換えて後で戻す方式は取らない | 書いてから戻すと、その間に他 runtime が入れた編集を壊す |
| 他 runtime の変更 | 対象 file が clean (§4 の定義) のときだけ書く。そうでなければ `skippedDirty` と報告して触らない。書き込みは他者の編集を上書きしない手順 (§4 の 5) を取る | Hybrid commit 協調 |
| 直した後の push | pre-push は、直した file、または直した結果が commit 待ちの file があれば push を止める (終了コード 10)。修正は commit 前なので、そのままでは push に含まれないため | git の pre-push は commit を足せない |

## 3. 「整形だけ」の境界 (列挙)

自動で直すのは A、B、C だけである。ここに無い違反は直さない。AC-100 (a) の「整形だけの違い」は **A と B** を指す。

| クラス | 対象 | 検証 (直してよい証明) |
|---|---|---|
| A: バイト正規化 | 末尾改行の欠落 (text file の最後が改行で終わらない)。足す改行は、その file の checkout 時の行末 (`.gitattributes` の `eol`、既定は LF)。blob へ入る text は常に LF である | 直した text と元の text の差が、末尾の改行 1 つだけ |
| B: 構文を保つ整形 | `biome.json` の `files.includes` (`src/**/*.ts`、`dev/tests/**/*.ts`) に入る file の Biome format (`biome format --stdin-file-path`) | **構文署名 (§3.1) が直す前後で一致する** |
| C: Biome の safe な lint 修正 | 同じ file 集合に対する `biome check --write` (`--unsafe` を付けない)。Biome が safe と分類した fix と assist (import の並べ替えを含む) だけ | 構文署名は変わりうるので比較しない。修正後の text に対し、読み取り専用の `biome check` が safe な診断を 1 件も残さず、構文として parse できること。B を先に適用して検証し、その後に C を適用する |
| D: 派生物の再生成 (予約) | UTV4-FR-080 の再生成コマンド | 未実装。実装されたとき、本書を改訂して「再生成して差分が出ない」ことを検証に足す。v1 では対象にしない |

C は「整形だけ」ではない。結果は `classes` に `"C"` として出し、変わった file とともに利用者へ示す (整形ではなく lint 修正を含むと分かる)。Biome の `--unsafe` が要る fix は適用せず、残った診断を `biome-lint` で報告する。

### 3.1 構文署名 (クラス B の比較値)

`typescript` の `ts.createSourceFile` で parse し、次の列を比べる。

- 木を深さ優先で辿った `(SyntaxKind, 葉の値)` の列。葉の値は、識別子とキーワードは本文の text、数値 literal は **値** (`Number` / `BigInt` に変換した値。`0xFF` と `0xff`、`1` と `1.0`、`1_000` と `1000` は同じ。Biome の整形が 16 進の大文字小文字などを変えるため)、文字列 literal は **引用符を除いた値** (`'a'` と `"a"` は同じ)、テンプレート literal は raw text。
- `ParenthesizedExpression` は透過 (無いものとして子を辿る)。セミコロンと末尾カンマは木の節点ではないので比較に入らない (`semicolons: always` による追加と末尾カンマの増減は一致)。
- コメントは出現順の text 列 (行末の空白を除く) を別に比べる。
- いずれかが違えば不一致で、`autofix-not-format-only`。`return 1` と `return 2`、識別子の変更、literal の変更、コメントの変更は不一致になる。

### 3.2 直せない違反 (列挙)

いずれも書き込まず、`rule` つきで fail として報告する。

| rule | 内容 |
|---|---|
| `autofix-not-format-only` | クラス B の整形が構文署名を変えた (整形ツールの異常)。書かない |
| `biome-lint` | A、B、C を適用した後も残る Biome の診断 (`--unsafe` が要る fix の対象を含む) |
| `eol-blob-mismatch` | コミット済みの blob が CR を含む (blob は LF に正規化されている前提に反する)。working tree を書いても差分が出ないので直せない。手順 `git add --renormalize <path>` を案内する (autofix は stage しない)。`.gitattributes` が `eol=crlf` の file の blob が LF であることは正常で、違反ではない |
| `readability` | mojibake (`U+FFFD`)、制御文字、半角カナなど (`src/lint/readability.ts` の marker) |
| `autofix-tool-unavailable` | Biome を起動できない。fail-close で、何も書かない |
| `autofix-range-unavailable` | push / check の範囲を決められない (§4) |
| `autofix-write-failed` | 書き込みに失敗した。元の file は残る |
| `autofix-conflict` | 書く途中で他者の編集を検出し、上書きしなかった (§4 の 5)。退避した file の path を示す |

行末は blob と working tree で分けて考える。blob は常に LF。working tree の行末は `.gitattributes` が決める (`.ps1` / `.cmd` / `.bat` は CRLF)。

対象外の file: binary、symlink、削除された file、Biome の ignore 対象、Vitest snapshot (`__snapshots__`)、生成物 (先頭に「編集禁止」の生成元 marker を持つ file)、`.ut-tdd/` の runtime 状態。

## 4. 処理の流れ

1. **範囲**: `--base <sha>` があればそれ、無ければ pre-push の stdin (`<local ref> <local sha> <remote ref> <remote sha>`)、どちらも無ければ `origin/main` を起点にする。
   - stdin: local sha が全ゼロ (ref 削除) の行は skip。remote sha が全ゼロ (新規 branch) は `git merge-base <local sha> origin/main` を起点にする。merge-base が無ければ `autofix-range-unavailable` で fail-close。
   - 範囲は「起点..対象 sha」で、変わった file の集合が空であることは正常 (終了コード 0)。起点が解決できない場合は空とみなさず `autofix-range-unavailable` で fail-close。
   - CI の `--check` の起点は、pull request では PR の base sha (`--base`)、main への push では push 前の sha (`--base`) を呼び出し側が渡す。`origin/main..HEAD` に頼らない (main の更新後は空になり、`--no-verify` で入った違反を見逃すため)。どの job で呼ぶかは FR-064 の job 構造に従い、本書は決めない。
2. **対象 file**: 範囲で変わった (A / M / 名前変更の新側) file のうち §3 の対象外を除いたもの。
3. **評価**: 各 file の blob (`git show <対象 sha>:<path>`) を読み、メモリ上でクラス A、B、C をこの順に適用し、§3 の検証を満たすときだけ「直せる」とする。直した text に対して Biome の診断 (読み取り専用) と `readability` を実行し、残った違反を `unfixable` にする。評価は blob 基準なので、working tree が違っても結果は変わらない。
4. **書き込みの条件**: 対象 sha が HEAD で、かつ file が clean のときだけ書く。clean とは、`git` の正規化を通した比較 (`git status --porcelain` と同じ意味) で index と working tree がともに HEAD と一致することで、working tree の bytes の一致ではない (`eol=crlf` の file は working tree が CRLF でも clean)。それ以外は check-only に落とし、`wouldFix` / `skippedDirty` として報告する。blob が違反しているのに working tree が dirty の file は、直さないが **push は止める** (「触らない」と「通す」を混ぜない)。
   - **commit 待ち (`pending`)**: 評価で得た直した text が、すでに working tree の内容 (行末を属性どおりに戻した後) と一致し、index が HEAD と一致するなら、書かずに `pending` として報告する。直した後に commit する前の再実行がこれに当たる。
5. **書く** (他者の編集を上書きしない手順):
   1. 評価時の working tree の hash を取り直し、一致しなければ `skippedChanged` で書かない。
   2. 直した text を、working tree の行末に直して、同じ directory の一時 file へ書く。
   3. 対象 file を、**毎回新しい一意な退避名** (`<path>.autofix-orig.<評価時 hash の先頭 12 桁>.<乱数>`、既存と衝突したら乱数を替えて再試行。以前の conflict で残った退避は決して上書きしない) へ rename する (atomic)。
   4. 退避した file の hash を取り、評価時と一致しなければ、他者の編集が入っている。退避を元の path へ戻すときは **上書きしない方法** (hard link を作ってから退避を消す) を使い、対象 path に他者の file が既にあれば両方を残す。どちらでも `autofix-conflict` として退避名を報告し、一時 file は消す。上書きしない。
   5. 一致したら、一時 file を対象 path へ **既存を上書きしない** 方法 (hard link を作る) で置く。置けなければ (他者が先に作った) 4 と同じ `autofix-conflict`。置けたら、**退避はこの実行では消さない**。結果の `backups` に退避名を載せ、一時 file だけを消す。
   6. 退避の後始末は **write mode の次の実行の最初** (範囲の評価より前) にだけ行う。check-only (`--check`、および対象 sha が HEAD でない実行) は何も書かず消さない。残っている退避は検出して、標準エラーに 1 行 (退避の path と「次の write 実行で後始末される」旨) 報告するだけで、結果の型にも終了コードにも影響しない (退避は ignore 対象の local file で、CI の fresh checkout には存在しない)。write mode では、対象 path に対応する `<path>.autofix-orig.*` を探し、退避の内容の hash が名前に埋めた評価時 hash と一致するものだけを消す。一致しない退避 (他者が元のハンドルを開いたまま、置いた後に書いた編集が入っている) は消さず、`autofix-conflict` として退避名を報告する (対象 path は直した内容、他者の編集は退避に残る)。
   7. 書き込みの失敗は元の file を残し、`autofix-write-failed`。

   保証は「退避の hash を確認した時点までに入った編集を失わせない」であり、その時点より後に、他者が古いハンドルへ書いた編集までは保証しない (限界。§7)。退避を次の実行まで残すのは、この限界の窓を、書いた直後から次の実行の確認までへ広げて検出を確実にするためである。退避は untracked の file なので、Green で `.gitignore` に `*.autofix-orig.*` を足し、対象 file の選定 (§3 の対象外) にも含める。
6. **しないこと**: `git add`、`git commit`、`git stash`、`git checkout`、`git reset`。hook の中で `ut-tdd doctor` を呼ばない (singleton のため)。出力に file の中身を含めない (secret の混入を防ぐ)。

冪等性は 3 段で定める。(i) 直した text に対する `planAutofix` は、何も直さない。(ii) 直した後、commit 前の再実行は `pending` (終了コード 10) で、書き込みは 0 回。(iii) 直した file を commit した後の再実行は、終了コード 0。

## 5. 結果と終了コード

`AutofixResult = { schema_version: "autofix-result.v1"; mode: "write" | "check-only"; fixed: Fixed[]; pending: Fixed[]; backups: string[]; wouldFix: string[]; skippedDirty: string[]; skippedChanged: string[]; unfixable: { path: string; rule: string }[]; ok: boolean }`、`Fixed = { path: string; classes: ("A" | "B" | "C")[] }`。path は repo 相対 `/` 区切り、昇順。`ok` は `unfixable` が 0 件のときだけ true (直した file は fail ではない)。

終了コードは次の優先順で 1 つだけ決まる (上が優先)。

| 順 | 条件 | 終了コード | 意味 |
|---|---|---|---|
| 1 | `unfixable` が非空 | 1 | 直せない違反がある。**その違反だけ**を fail として列挙する。直した file があれば `fixed` として別に示す |
| 2 | `wouldFix`、`skippedDirty`、`skippedChanged` のどれかが非空 | 11 | 直せるのに autofix が書かなかった file が残っている (check-only、dirty、書く前の変化) |
| 3 | `fixed` または `pending` が非空 | 10 | 直した、または直した結果が commit 待ち。直せない違反と書けなかった file は無い |
| 4 | 上のどれでもない | 0 | 直すものも違反も無い |

pre-push と CI の扱い: 終了コードが 0 以外なら、どちらも止める (push を拒否する / job を fail にする)。違いは案内だけである。pre-push は 10 で変わった file を列挙し「明示 path で stage / commit して再 push」と案内する。CI の `--check` は書かないので 10 を返さず (`fixed` が空)、直せる違反が残っていれば 11 を返す。clean な checkout である CI で `skippedDirty` は出ない。

`--json` は上の型をそのまま標準出力へ出す。

## 6. 関数のシグネチャ

oracle ファミリは `U-AUTOFIX-*` (候補 ID `CANDIDATE-U-AUTOFIX-001`〜`028`。L7 の oracle ID と 1:1)。下表の `oracle` 列の数字は、この ID の末尾 3 桁。

| Function | Signature | oracle |
|---|---|---|
| `classifyTarget` | `classifyTarget(path: string, ctx: TargetContext) => { eligible: boolean; classes: ("A" \| "B" \| "C")[] }` | `012` |
| `fixClassA` | `fixClassA(text: string, eol: "lf" \| "crlf") => string` | `002`、`026` |
| `syntaxSignature` | `syntaxSignature(text: string) => string` (§3.1) | `025` |
| `verifyFormatOnly` | `verifyFormatOnly(before: string, after: string) => boolean` (署名の一致) | `001`、`006`、`025` |
| `planAutofix` | `planAutofix(input: AutofixInput) => AutofixPlan` | `001`〜`005`、`007`、`008`、`010`、`013`、`014`、`027` |
| `applyAutofixPlan` | `applyAutofixPlan(plan: AutofixPlan, io: AutofixIo) => AutofixResult` | `003`、`009`、`015`、`021`、`028` |
| `resolveRange` | `resolveRange(opts: { base?: string; stdin?: string }, mergeBase: (sha: string) => string \| null) => Range[] \| Failure` | `010`、`011`、`023` |
| `exitCodeOf` | `exitCodeOf(result: AutofixResult) => 0 \| 1 \| 10 \| 11` (§5 の優先順) | `017` |
| `renderAutofixResult` | `renderAutofixResult(result: AutofixResult, format: "text" \| "json") => string` | `016`、`017` |

`AutofixIo` は `readBlob`、`readWorktreeHash`、`renameAtomic`、`linkNoClobber`、`writeTemp`、`runBiomeFormat`、`runBiomeCheck`、`headSha`、`isClean` を持つ。純粋関数側は I/O を持たず、テストは fake の `AutofixIo` を渡す。

## 7. 不変条件と限界

- Pre: 入力は repo 相対 path の列、各 blob の text、`.gitattributes` の行末規則、clean / dirty の判定、対象 sha と `HEAD`、mode。
- Post: 書いた file はすべて §3 のクラス A、B、C の検証を満たす。stage、commit、他 file の書き換えは起きない。退避の hash を確認した時点までに入った他者の編集を失わせない (それより後の古いハンドルへの書き込みは §4 の 5 の限界)。同じ入力から同じ出力。
- 限界: `git push --no-verify` では hook は動かない。`core.hooksPath` が未設定でも動かないが、§8.1 のとおり `ut-tdd setup` が設定し、doctor が未設定を知らせる。ローカルは便利機能であり、本当の門は CI の `ut-tdd autofix --check` である (§8)。Biome の version が変わると整形結果が変わるので、`package.json` の固定 version (`2.4.15`) を使う。クラス C は Biome の safe 分類を信頼する (構文署名では証明しない)。型の整合は CI の typecheck が受け持つ。書く前の再確認と退避の間の窓は §4 の 5 のとおり。

## 8. 配線と段階

- `dev/scripts/git-hooks/pre-push` の改修: 既存の `collect_commits` は stdin を読み切るので、stdin を最初に 1 度だけ変数 (または一時 file) へ保持し、secret 検査と `ut-tdd autofix` の両方へ同じ内容を渡す。両方を実行し、どちらかが 0 以外なら 0 以外で終える (secret 検査の終了は autofix の実行を妨げない)。既存の「対象なしで先に exit 0」は、autofix の実行後に exit するよう改める。hook の許可 path は `src/lint/runtime-portability.ts` の `GIT_HOOK_*` に従い、新しい script file は足さない。
- CI: `ut-tdd autofix --check --base <sha>` を 1 step 足す。**置き場は FR-064 の job 構造に従う**。本書は job 構造も step の置き場も決めない。決めるのは、どこに置いても結果の意味が §5 のとおりであることと、起点 (§4 の 1) だけである。
- 段階 (`zero-trust-download-lint.md` §7 に倣う): (1) 契約 PR (本書と L7)、(2) Red PR (`dev/tests/autofix-red.test.ts`、AC-100 (a)(b) を判定)、(3) Green PR (純関数 + adapter + CLI + pre-push 改修 + CI step)。

### 8.1 hook の有効化と commit-msg (Issue #2074 の後続)

tracked hook は `core.hooksPath` が `dev/scripts/git-hooks` を指さないと動かない。実測 (2026-12-07) では local・global とも未設定で、未追跡の旧 `.git/hooks/*` (旧フレームワーク世代) が代わりに動いていた。旧 commit-msg は git 既定の merge message (`Merge branch ...`) を拒否して手戻りを生んでいた。次の 3 点で塞ぐ。

- 有効化: `ut-tdd setup` (dry-run でないとき) は、**明示的な有効化**がある repo に限り `git config --local core.hooksPath dev/scripts/git-hooks` を設定する (`ensureTrackedHooksPath`、`src/git/hooks-path.ts`)。path と追跡の有無だけでは設定しない (一般の Git repo が同じ path を追跡しているだけで config を変えない)。有効化は次のどちらか。(a) harness 自身の checkout の印: `package.json` の `utTdd.artifactProfile` が `source` (既存の印)。(b) 明示フラグ `ut-tdd setup --enable-git-hooks`。どちらも無ければ設定せず、理由を notice に出して見送る。有効化があっても、次の 3 条件をすべて満たすことを要求する: (1) `dev/scripts/git-hooks` がディレクトリである (通常ファイルや不在は対象外)、(2) `git ls-files --error-unmatch dev/scripts/git-hooks/pre-push` が成功する (git が追跡している。未追跡 directory は対象外)、(3) `git rev-parse --show-toplevel` が setup 対象の root と一致する (入れ子 root で親 repo の設定を書き換えない)。**既存の `core.hooksPath` が別の値なら上書きしない** (local・global を問わず、未設定のときだけ設定する)。見送った場合は setup の notice に理由を出す。local config は worktree 間で共有されるので、主 checkout で 1 度設定すれば `git worktree add` で作る worktree にも効く。global config と `.git/hooks` は書き換えない。
- 配置の移動と互換の入口 (Issue #2868): `core.hooksPath=scripts/git-hooks` を設定済みの checkout は、移動を取り込むと実体を失い、git は何も知らせずに hook を飛ばす。移動後の tree は `scripts/git-hooks/commit-msg` と `scripts/git-hooks/pre-push` を残し、`dev/scripts/git-hooks/` の同名 file を `exec` する (引数・stdin・終了コードを変えない)。設定を変えなくても、不正な message は拒否され、pre-push は従来の検査を呼ぶ。`.git/config` は worktree 間で共有されるので、移動の前後の worktree が混ざっても同じ値で両方が動く。`logical-path-roots.md` §4 の「互換の入口の組」を満たすとき、doctor の `git-hooks-path` は、互換の入口で hook が動くことと、この設定のまま使えることを示す。「動きません」とは表示せず、`core.hooksPath` を変える手順も案内しない。設定は worktree 間で共有されるので、移動前の配置の worktree が残る間に `dev/scripts/git-hooks` へ変えると、その worktree の hook が何も知らせずに止まるためである。設定の移行は、移動前の配置の worktree が無くなった後、入口を撤去する PR で扱う。組を満たさないとき (転送先の hook が欠けるなど) は、動くとは案内しない。置き場の扱いは `repository-placement.md` §4.1 の例外と `logical-path-roots.md` §4 が定める。
- 検査: doctor の `git-hooks-path` (`checkGitHooksPath`、`src/doctor/runtime-surface.ts`) が、設定が `dev/scripts/git-hooks` (相対、または同じ場所の絶対 path) を指すかを報告し、指していないときは有効化の手順 (`ut-tdd setup --enable-git-hooks`) を案内する。**advisory** であり、未設定でも `ok` は true のまま (CI の fresh checkout は未設定で、hook は CI の門ではない。本当の門は §8 の `--check`)。
- commit-msg: tracked の `dev/scripts/git-hooks/commit-msg` が 1 行目を Conventional Commits (`feat|fix|docs|style|refactor|perf|test|chore|ci|build|revert`、scope と `!` は任意) で検査する。git が自動で作る `Merge `、`Revert "`、`fixup! `、`squash! `、`amend! ` で始まる行は通す。それ以外の規則 (本文、長さ、footer) は `CLAUDE.md` が要求していないので検査しない。

## 9. 論点の決定と未決

- 決定 (advisor claude-fable-5-2 に design で相談、2026-11-30、および非著者 review r1 の指摘の反映): 検証の分類 (A / B / C)、blob 基準の評価、書く前の hash 再確認と退避による非上書き、push 範囲を stdin または `--base` から決める、対象 sha が HEAD でないときは check-only、終了コードの優先順。
- 決定 (r1 の指摘で改訂): FR-084 本文が「lint の自動修正の対象」を挙げているので、Biome の safe な lint 修正はクラス C として自動で直す。`--unsafe` が要る fix は直さない。
- 観測と未決を分ける: 現在の workflow は `permissions: contents: read` である (観測)。CI が自動修正を branch へ push するか、その権限と token を持たせるかは **本書では何も決めない**。`--check` が書かないのはコマンドの仕様であり、権限の決定ではない。必要になった場合は、別 Issue で PO 判断を仰ぐ (branch への書き込み権限と token (secret) に関わる)。
- FR-064 との調整: `--check` の step の置き場は FR-064 の job 構造に従い、本書は決めない。

## 10. 根拠

- `UTV4-FR-084`、`UTV4-AC-100`、`biome.json`、`package.json` の `lint` / `format`、`.gitattributes`、`dev/scripts/git-hooks/pre-push`、`src/lint/readability.ts`、`CLAUDE.md` Git Rules (明示 file の stage、他 runtime の変更を壊さない)。

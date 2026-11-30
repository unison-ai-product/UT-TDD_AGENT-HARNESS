---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_autofix_before_fail
pair_artifact: docs/test-design/harness/L7-autofix-before-fail-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-11-30
issue: 2074
---

> **L6 contract marker**: `planAutofix(input: AutofixInput) => AutofixPlan` と `applyAutofixPlan(plan, io) => AutofixResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/lint/autofix.ts` (純粋関数) と `src/lint/autofix-io.ts` (git / Biome / file の I/O adapter)、CLI は `src/cli/autofix.ts`。

# 落とす前の自動修正 — 関数設計 (issue #2074、親 #530、UTV4-FR-084 / UTV4-AC-100)

## 1. 目的と範囲

UTV4-FR-084: 機械で直せる違反は、検査で落とす前に自動で直し、直せなかった違反だけを fail にする。直した file は変更として利用者に示す。出口 (UTV4-AC-100): (a) 整形だけが違う file を push すると自動で直り、検査は pass し、変わった file が示される。(b) 自動で直せない違反を含む file を push すると、その違反だけが fail として報告される。

実測 (origin/main、2026-11-30): 自動修正の実装は無い。`npm run format` (`biome check --write src tests`) は手動、`scripts/git-hooks/pre-push` は secret / PII の検査だけ、CI の `harness-check.yml` は `npm run lint` (書き込まない)。直せる違反と直せない違反の区別が機械可読な形でどこにも無いので、本書がその区別を列挙で定める (§3)。

範囲外 (別担当・別 Issue): FR-083 (滞留の検出)、FR-064 (CI の job 分割)。UTV4-FR-080 の派生物の再生成コマンドは未実装であり、本書は接続点 (§3 のクラス D、予約) だけを置く。

## 2. 決定

| 論点 | 決定 | 根拠 |
|---|---|---|
| どこで直すか | **ローカルだけ**。CLI `ut-tdd autofix` を、tracked の `scripts/git-hooks/pre-push` から呼ぶ。CI は **書かない**。同じ実装を `ut-tdd autofix --check` (読み取り専用) で呼び、直せる違反が残っていれば fail する | FR-084 本文は「push の前に」。CI が branch へ push する権限は本書では決めない (§9) |
| 誰が commit するか | **誰も自動では commit も stage もしない**。autofix は working tree へ書くだけで、変わった file を列挙する。利用者 (人または runtime) が明示 path で stage / commit し、push し直す | `CLAUDE.md` Git Rules (明示 file だけ stage、他 runtime の変更を壊さない) |
| 何を書くか | push される commit の blob を基準にメモリ上で直し、検証してから書く (§4)。working tree を先に書き換えて後で戻す方式は取らない | 書いてから戻すと、その間に他 runtime が入れた編集を壊す |
| 他 runtime の変更 | 対象 file の working tree が HEAD と index の両方に一致する (clean) ときだけ書く。そうでなければ `skipped-dirty` と報告して触らない | Hybrid commit 協調 |
| 直した後の push | pre-push は、直した file があれば push を止める (終了コード 10)。修正は commit 前なので、そのままでは push に含まれないため | git の pre-push は commit を足せない |

## 3. 「整形だけ」の境界 (列挙)

自動で直せるのは、次の 2 クラスだけである。ここに無い違反は直さない。

| クラス | 対象 | 検証 (直してよい証明) |
|---|---|---|
| A: バイト正規化 | 末尾改行の欠落 (text file の最後が `\n` で終わらない) | 直した text と元の text の差が、末尾の `\n` 1 つだけ |
| B: 構文を保つ整形 | `biome.json` の `files.includes` (`src/**/*.ts`、`tests/**/*.ts`) に入る file の Biome format (`biome format --stdin-file-path`) | `typescript` の scanner が出す token 列 (コメントを含む。trivia の空白と改行は除く) が、直す前後で一致する |
| C: token が変わる修正 (自動では**直さない**) | Biome の lint の safe / unsafe fix、import の並べ替え (`organizeImports`)、未使用の削除、`--write` が行うその他の書き換え | 等価性を機械で証明できない。`ut-tdd autofix` は適用せず、違反として `biome-lint` で報告する |
| D: 派生物の再生成 (予約) | UTV4-FR-080 の再生成コマンド | 未実装。実装されたとき、本書を改訂して「再生成して差分が出ない」ことを検証に足す。v1 では対象にしない |

`biome check --write` は C の書き換えを含むので **使わない**。クラス B は `biome format` だけを使う。

直せない違反 (列挙。いずれも書き込まず、`rule` つきで fail として報告する):

| rule | 内容 |
|---|---|
| `autofix-not-format-only` | クラス B の整形が token 列を変えた (整形ツールの異常)。書かない |
| `biome-lint` | 整形後も残る Biome の診断 (C の対象を含む) |
| `eol-blob-mismatch` | `.gitattributes` が要求する行末と、コミット済みの blob の行末が合わない。working tree を書いても git の正規化で差分が出ないので、直せない。手順 `git add --renormalize <path>` を案内する (autofix は stage しない) |
| `readability` | mojibake (`U+FFFD`)、制御文字、半角カナなど (`src/lint/readability.ts` の marker) |
| `autofix-tool-unavailable` | Biome を起動できない。fail-close で、何も書かない |
| `autofix-range-unavailable` | push の範囲を決められない (§4) |
| `autofix-write-failed` | 書き込みに失敗した。元の file は残る |

`.ps1` / `.cmd` / `.bat` は CRLF が正 (`.gitattributes`)。行末の判定はこの属性に従う。

対象外の file: binary、symlink、削除された file、Biome の ignore 対象、Vitest snapshot (`__snapshots__`)、生成物 (先頭に「編集禁止」の生成元 marker を持つ file)、`.ut-tdd/` の runtime 状態。

## 4. 処理の流れ

1. **範囲**: pre-push の stdin (`<local ref> <local sha> <remote ref> <remote sha>`) から決める。local sha が全ゼロ (ref 削除) の行は skip。remote sha が全ゼロ (新規 branch) は `git merge-base <local sha> origin/main` を起点にする。merge-base が無ければ `autofix-range-unavailable` で fail-close。`--check` と手動実行 (stdin 無し) は `origin/main..HEAD` を範囲にする。
2. **対象 file**: 範囲で変わった (A / M / 名前変更の新側) file のうち §3 の対象外を除いたもの。
3. **評価**: 各 file の blob (`git show <local sha>:<path>`) を読み、メモリ上でクラス A、B を適用し、§3 の検証を満たすときだけ「直せる」とする。直した text に対して Biome の診断 (読み取り専用) と `readability` を実行し、残った違反を `unfixable` にする。評価は blob 基準なので、working tree が違っても結果は変わらない。
4. **書き込みの条件**: `local sha == HEAD` で、かつ file が clean (index と working tree の両方が HEAD の blob と一致) のときだけ書く。それ以外は check-only に落とし、`wouldFix` / `skippedDirty` として報告する。blob が違反しているのに working tree が dirty の file は、直さないが **push は止める** (「触らない」と「通す」を混ぜない)。
5. **書く**: 書く直前に working tree の hash を取り直し、評価時と一致したときだけ、同じ directory の一時 file へ書いてから rename する。不一致なら `skipped-changed` で書かない。書き込みの失敗は元の file を残す。
6. **しないこと**: `git add`、`git commit`、`git stash`、`git checkout`、`git reset`。hook の中で `ut-tdd doctor` を呼ばない (singleton のため)。出力に file の中身を含めない (secret の混入を防ぐ)。

直した後に同じ入力で再実行すると、差分は 0 になる (冪等)。

## 5. 結果と終了コード

`AutofixResult = { schema_version: "autofix-result.v1"; mode: "write" | "check-only"; fixed: string[]; wouldFix: string[]; skippedDirty: string[]; skippedChanged: string[]; unfixable: { path: string; rule: string }[]; ok: boolean }`。path は repo 相対 `/` 区切り、昇順。`ok` は `unfixable` が 0 件のときだけ true (直した file は fail ではない)。

| 終了コード | 意味 | pre-push |
|---|---|---|
| 0 | 直すものも違反も無い | 通す |
| 10 | 直した (`fixed` が非空)、直せない違反は 0 | 止める。変わった file を列挙し「明示 path で stage / commit して再 push」と案内 |
| 11 | 直せる file が残っている (`wouldFix` / `skippedDirty` が非空。check-only や dirty)、直せない違反は 0 | 止める (`--check` と CI ではこれが fail) |
| 1 | 直せない違反がある | 止める。**その違反だけ**を fail として列挙する。同時に直した file があれば `fixed` として別に示す |

`--json` は上の型をそのまま標準出力へ出す。

## 6. 関数のシグネチャ

| Function | Signature | oracle |
|---|---|---|
| `classifyTarget` | `classifyTarget(path: string, ctx: TargetContext) => { eligible: boolean; classes: ("A" \| "B")[] }` | `012` |
| `fixClassA` | `fixClassA(text: string) => string` | `002` |
| `verifyFormatOnly` | `verifyFormatOnly(before: string, after: string) => boolean` (token 列の一致) | `001`、`006` |
| `planAutofix` | `planAutofix(input: AutofixInput) => AutofixPlan` | `001`〜`005`、`007`、`008`、`010`、`013`、`014` |
| `applyAutofixPlan` | `applyAutofixPlan(plan: AutofixPlan, io: AutofixIo) => AutofixResult` | `003`、`009`、`015`、`021` |
| `resolvePushRange` | `resolvePushRange(stdin: string, mergeBase: (sha: string) => string \| null) => PushRange[] \| Failure` | `010`、`011` |
| `renderAutofixResult` | `renderAutofixResult(result: AutofixResult, format: "text" \| "json") => string` | `016`、`017` |

`AutofixIo` は `readBlob`、`readWorktreeHash`、`writeAtomic`、`runBiomeFormat`、`runBiomeCheck`、`headSha`、`isClean` を持つ。純粋関数側は I/O を持たず、テストは fake の `AutofixIo` を渡す。

## 7. 不変条件と限界

- Pre: 入力は repo 相対 path の列、各 blob の text、`.gitattributes` の行末規則、clean / dirty の判定、`local sha` と `HEAD`、mode。
- Post: 書いた file はすべて §3 のクラス A または B の検証を満たす。stage、commit、他 file の書き換えは起きない。同じ入力から同じ出力。
- 限界: `git push --no-verify` と `core.hooksPath` 未設定では hook は動かない。ローカルは便利機能であり、本当の門は CI の `ut-tdd autofix --check` である (§8)。Biome の version が変わると整形結果が変わるので、`package.json` の固定 version (`2.4.15`) を使う。

## 8. 配線と段階

- `scripts/git-hooks/pre-push` に `ut-tdd autofix` の呼び出しを足す (secret 検査の後)。hook の許可 path は `src/lint/runtime-portability.ts` の `GIT_HOOK_*` に従い、新しい script file は足さない (既存 file の呼び出しだけを足す)。
- CI: `ut-tdd autofix --check` を 1 step 足す。置き場は FR-064 (CI の分割) の job 構造に従う。本書は job 構造も step の置き場も決めない (どの job に載せても `--check` は読み取り専用で、結果の意味は §5 のとおり変わらない)。
- 段階 (`zero-trust-download-lint.md` §7 に倣う): (1) 契約 PR (本書と L7)、(2) Red PR (`tests/autofix-red.test.ts`、AC-100 (a)(b) を判定)、(3) Green PR (純関数 + adapter + CLI + pre-push + CI step)。

## 9. 論点の決定と未決

- 決定 (advisor claude-fable-5-2 に design で相談、2026-11-30): 3 クラス分け (A / B / C)、blob 基準の評価、書く前の hash 再確認、push 範囲を stdin から決める、`local sha != HEAD` は check-only、終了コードの分離。Biome の safe lint fix は v1 に入れない (クラス C)。
- 決定: 「CI に branch へ push する権限を持たせない」は現状維持であり権限は変わらないので、技術判断として記録する。
- FR-064 との調整: `--check` の step の置き場は FR-064 の PR で決まる。本書は決めない。
- 未決 (PO 判断が要る。本書では決めない): CI が自動修正を branch へ push する案。branch への書き込み権限と token (secret) に関わる。必要になった場合だけ、別 Issue で扱う。

## 10. 根拠

- `UTV4-FR-084`、`UTV4-AC-100`、`biome.json`、`package.json` の `lint` / `format`、`.gitattributes`、`scripts/git-hooks/pre-push`、`src/lint/readability.ts`、`CLAUDE.md` Git Rules (明示 file の stage、他 runtime の変更を壊さない)。

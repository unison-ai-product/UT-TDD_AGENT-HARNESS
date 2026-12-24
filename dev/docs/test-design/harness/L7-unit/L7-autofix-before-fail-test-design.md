---
title: "L7 autofix before fail test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/autofix-before-fail.md
parent_doc: dev/docs/design/harness/L6-function-design/autofix-before-fail.md
status: confirmed
updated: 2026-11-30
issue: 2074
---

# 落とす前の自動修正テスト設計 (issue #2074)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/autofix-before-fail.md` (未実装の目標契約)。本書はその §3 境界、§4 処理、§5 結果、§8 配線を検証する oracle を定義する。UTV4-AC-100 の (a) を `001`〜`003`、(b) を `004`、`005` が直接判定する (Red の test はこの 5 件から書く)。

候補 ID `CANDIDATE-U-AUTOFIX-001`〜`032` を宣言する (`029`〜`031` は L6 §8.1 の hook 有効化と commit-msg)。`032` は非 ASCII (U+26A0 `⚠`) を含む format-only の変更が、整形のみとして計画され文字が保たれることの oracle である (L6 §4 の literal は変更しない)。oracle ファミリ ID `U-AUTOFIX` は `git grep U-AUTOFIX` で未使用を確認済み。正式 ID への昇格は zero-trust-download-lint の L6 §7 と同じ三段階。

## 2. fixture

- 純粋関数の oracle は、`{ path, blob text, 行末規則, clean 判定, 対象 sha, HEAD, mode }` と fake の `AutofixIo` を直接渡す。ファイルは書かない。
- `009`、`015`、`021`、`024` は temp directory に作った最小の git repo (`src/a.ts`、`biome.json`、`.gitattributes`) を読む。実 repo を読む oracle は `test-repository-isolation` への登録が要る。
- 1 行は mutation を 1 本だけ殺すように、入力を 1 か所だけ変える。

## 3. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-AUTOFIX-001` (AC-100 a) | `src/a.ts` の blob が、引用符とインデントとセミコロンの有無だけ Biome の規則と違う (構文署名は同じ)。clean、対象 sha == HEAD、write | `fixed = [{ path: "src/a.ts", classes: ["B"] }]`、`unfixable = []`、`ok = true`、終了コード 10。書かれた text は Biome format 済みで、`verifyFormatOnly` が true | 整形だけの違いを `unfixable` や fail にしない |
| `CANDIDATE-U-AUTOFIX-002` (AC-100 a) | text file の最後が改行で終わらない | クラス A で改行を 1 つ足し、`fixed` に `classes: ["A"]` で出る | 改行以外を変えない。末尾以外の空白を触らない |
| `CANDIDATE-U-AUTOFIX-003` (AC-100 a) | `001` の実行後、(i) 直した text を入力にした `planAutofix`、(ii) commit 前の再実行 (working tree が直した text と一致、index == HEAD)、(iii) その file を commit した後の再実行 | (i) 何も直さない。(ii) `pending` に出て書き込み 0 回、終了コード 10。(iii) 終了コード 0 | (ii) を `skippedDirty` や 11 にしない。(iii) で再び直さない |
| `CANDIDATE-U-AUTOFIX-004` (AC-100 b) | file に `U+FFFD` を含む (自動で直せない)。整形は済み | `unfixable = [{ path, rule: "readability" }]`、`ok = false`、終了コード 1、file は書かれない | 直せない違反を黙って直さない・通さない |
| `CANDIDATE-U-AUTOFIX-005` (AC-100 b) | A は整形だけ違い、B は `U+FFFD` を含む | A は `fixed`、`unfixable` には B だけが `rule` つきで出る。終了コード 1 | A を fail として報告しない (直せなかった違反だけが fail) |
| `CANDIDATE-U-AUTOFIX-006` | 整形ツールが構文署名を変える (fake の `runBiomeFormat` が `return 1` を `return 2` にする) | 書かない。`unfixable` に `autofix-not-format-only` | 検証に落ちた修正を適用しない |
| `CANDIDATE-U-AUTOFIX-007` | blob は整形違い。working tree が HEAD と違う (他 runtime の未 commit の編集) | `skippedDirty` に出る。working tree の bytes は不変。終了コードは 11 (push は止める) | dirty な file を書かない。dirty を理由に通さない |
| `CANDIDATE-U-AUTOFIX-008` | blob は整形違い。index だけ HEAD と違う (staged の編集) | `skippedDirty`。書かない | staged だけの file を clean とみなさない |
| `CANDIDATE-U-AUTOFIX-009` | 実 repo (temp) で、(a) hash の再確認の前に他者が working tree を編集、(b) 再確認の後・退避の前に他者が編集、(c) 退避の後・置く前に他者が対象 path へ新しい file を作った、(d) 他者が元の file のハンドルを開いたまま、退避後の hash 確認が済んでから書く (編集は退避側に入る)、(e) 前回の conflict で残った `<path>.autofix-orig.*` が既にある状態で再実行、(f) 復元の rename の直前に他者が対象 path に file を作る | (a) `skippedChanged`、他者の編集が残る。(b) 退避後の hash 不一致を検出し、退避を元へ戻し、他者の編集が残り `autofix-conflict`。(c) 他者の file を上書きせず、退避と他者の file の両方が残り `autofix-conflict`。(d) 置いた直後は退避を消さず `backups` に載せる。次の実行の最初に、退避の hash が名前の評価時 hash と違えば消さず `autofix-conflict` (他者の編集は退避に残る)、一致すれば消す。退避の確認より前に古いハンドルへ書かれた編集は失われない。(e) 既存の退避を上書きせず、新しい一意名で退避する。(f) 復元は上書きしない link で行い、他者の file を壊さない | (g) `--check` では退避を消さない (oracle 028 が判定する)。退避の hash を確認した時点までに入った他者の編集の bytes を、どの順序でも失わせない (確認より後の古いハンドルへの書き込みは L6 §4 の 5 の限界で、本 oracle の対象外と明記する) |
| `CANDIDATE-U-AUTOFIX-010` | pre-push の対象 sha が HEAD と違う (別 branch を push) | mode は `check-only`。`wouldFix` に出し、書かない。終了コード 11 | HEAD の working tree を、別の ref の push のために書き換えない |
| `CANDIDATE-U-AUTOFIX-011` | stdin が (a) ref 削除 (local sha 全ゼロ)、(b) 新規 branch (remote sha 全ゼロ)、(c) 新規 branch で merge-base が無い、(d) 複数 ref | (a) skip、終了コード 0。(b) merge-base を起点にする。(c) `autofix-range-unavailable` で fail-close、書かない。(d) 各 ref を個別に評価する | (c) を「対象なし」で通さない |
| `CANDIDATE-U-AUTOFIX-012` | binary、symlink、削除された file、Biome の ignore、`__snapshots__`、生成元 marker つきの生成物、`.ut-tdd/` | どれも `eligible = false` で対象にならない | 対象外 file を整形しない |
| `CANDIDATE-U-AUTOFIX-013` | (a) blob に CR を含む (`\r\n`)。(b) `eol=crlf` の `.ps1` の blob が LF (git が正規化した通常の状態)、working tree は CRLF | (a) `unfixable` に `eol-blob-mismatch` (案内に `git add --renormalize` を含む)。(b) 違反にせず、clean と判定する | (b) を blob の CR 欠如で違反にしない。(a) で working tree だけ書き換えて「直した」と言わない |
| `CANDIDATE-U-AUTOFIX-014` | Biome の `--unsafe` が要る fix でしか直らない診断 | 書かない。`unfixable` に `biome-lint` | unsafe の fix を自動適用しない (`--unsafe` を使わない) |
| `CANDIDATE-U-AUTOFIX-015` | 実行の前後で `git diff --cached`、HEAD、無関係な dirty file の bytes を比べる | すべて不変。`git add` / `commit` / `stash` / `checkout` / `reset` を fake の git が一度も呼ばれない | 自動で stage・commit しない |
| `CANDIDATE-U-AUTOFIX-016` | file に secret 風の文字列を含み、整形違いで `fixed` になる | 標準出力と JSON に file の中身が含まれない (path と rule だけ) | 診断に行の内容を出さない |
| `CANDIDATE-U-AUTOFIX-017` | `exitCodeOf` に結果の組み合わせを渡す: 空、fixed だけ、pending だけ、wouldFix だけ、skippedDirty だけ、skippedChanged だけ、fixed と wouldFix、fixed と skippedDirty、unfixable だけ、unfixable と fixed | 順に 0、10、10、11、11、11、11、11、1、1 (§5 の優先順: unfixable、次に wouldFix / skippedDirty / skippedChanged、次に fixed / pending、次に 0)。`--json` は `autofix-result.v1` の型どおり、path 昇順 | `skippedChanged` だけで 0 を返さない。fixed と wouldFix が共存して 10 にならない |
| `CANDIDATE-U-AUTOFIX-018` | Biome を起動できない (fake が失敗) | `autofix-tool-unavailable` で fail-close、書き込み 0 回 | ツール不在を「違反なし」とみなさない |
| `CANDIDATE-U-AUTOFIX-019` | `--check` で整形違いの file | 書かない。`wouldFix`、終了コード 11。10 は返さない | `--check` が書き込まない |
| `CANDIDATE-U-AUTOFIX-020` | 静的検査: (a) `dev/scripts/git-hooks/pre-push` が `ut-tdd autofix` を呼ぶ。(b) CI workflow のどこかの job に `autofix --check` の step がある (置き場は FR-064 の job 構造に従い、本 oracle は job 名を固定しない) | (a)(b) とも真。`--no-verify` で hook が通らなくても CI が止める構造であることを示す | CI step が無いのに hook だけで「門」と主張しない |
| `CANDIDATE-U-AUTOFIX-021` | 書き込み中に失敗 (fake の `writeTemp` が例外) | 元の file の bytes が残る。`autofix-write-failed` で報告 | 書きかけの file を残さない |
| `CANDIDATE-U-AUTOFIX-022` | 静的検査: pre-push と `src/cli/autofix.ts` が `doctor` を起動しない | 起動しない | hook の中で singleton の doctor を呼ばない |
| `CANDIDATE-U-AUTOFIX-028` | 退避 (`<path>.autofix-orig.*`) が残った状態で `--check --base <有効な sha>` を実行する (退避の内容は名前の評価時 hash と一致する場合と、しない場合の 2 通り) | 退避は残る (削除されない)。作業 tree の bytes は不変。標準エラーに 1 行、退避の path と「次の write 実行で後始末される」旨が出る。終了コードと `AutofixResult` は、退避が無い同じ入力と同じ。write mode の次の実行では、一致する退避だけが消え、一致しない退避は `autofix-conflict` | `--check` で退避を消さない。退避の存在を理由に終了コードを変えない (CI の fresh checkout に退避は無い) |
| `CANDIDATE-U-AUTOFIX-023` | `--check` の起点: (a) `--base <PR の base sha>` で、範囲内に整形違反の commit がある。(b) main への push で `--base <push 前の sha>`。(c) `origin/main == HEAD` で `--base` が無い。(d) 起点が解決できない。(e) 範囲が空 | (a)(b) 違反を検出し終了コード 11。(c) CI の呼び出し (`--check`) は `--base` が必須で、無ければ空範囲として通さず `autofix-range-unavailable` で fail-close (終了コード 1)。ローカルの手動実行 (`--check` なし) は `origin/main` 起点で、空なら 0。(d) `autofix-range-unavailable`。(e) 正当な空は 0 | `--no-verify` で入った違反を、`origin/main == HEAD` の空範囲で通さない |
| `CANDIDATE-U-AUTOFIX-024` | temp の git repo に実際の `dev/scripts/git-hooks/pre-push` を置き、(a) 別 ref の push、(b) 複数 ref の push、(c) 削除 push、(d) secret 検査が失敗し autofix は成功、(e) 検査は成功し autofix が 10 | stdin が secret 検査と autofix の両方へ同じ内容で渡る。(d)(e) は 0 以外で終わり、(d) でも autofix は実行される。(c) は 0 | stdin を片方が消費して、もう片方が空の入力で動かない。先に exit して autofix を飛ばさない |
| `CANDIDATE-U-AUTOFIX-025` | `syntaxSignature` / `verifyFormatOnly`: (a) `'a'` と `"a"`、(b) セミコロンの追加、(c) 末尾カンマの増減、(d) 冗長な括弧、(e) `return 1` と `return 2`、(f) 識別子の変更、(g) コメントの変更、(h) 数値 literal `1` と `2`、(i) `0xFF` と `0xff`、`1` と `1.0`、`1_000` と `1000` | (a)〜(d)、(i) は一致 (値が同じ)。(e)〜(h) は不一致 | (e)〜(h) を「整形」として通さない。(a)〜(d)、(i) を異常として落とさない (Biome 2.4.15 は `0xFF` を `0xff` に整形する) |
| `CANDIDATE-U-AUTOFIX-026` | クラス A の行末: (a) `eol=lf` の file、(b) `eol=crlf` の `.ps1` の末尾改行が無い | (a) LF を足す。(b) CRLF を足す。どちらも blob へ入る text は LF | (b) に LF だけを足さない |
| `CANDIDATE-U-AUTOFIX-027` | `useConst` のように Biome が safe と分類する fix でしか直らない違反 (整形は正しい) | クラス C で直り、`fixed` に `classes` が `"C"` を含む。修正後の `biome check` に safe な診断が残らない。AC-100 (a) の「整形だけ」には数えない (A / B の oracle と別) | C を整形として報告しない。unsafe (`014`) と混ぜない |
| `CANDIDATE-U-AUTOFIX-029` | `checkGitHooksPath(repoRoot, read)` / `pointsAtTrackedHooks`: (a) `dev/scripts/git-hooks`、`./dev/scripts/git-hooks/`、`dev/scripts\git-hooks`、同じ場所の絶対 path、(b) 未設定、`.git/hooks`、`dev/scripts/git-hooks-old`、`other/scripts/git-hooks`、(c) `dev/scripts/git-hooks` を持たない repo | (a) は `git-hooks-path - OK`。(b) は `advisory` を出し、`ok` は true のまま。(c) は対象外で advisory を出さない (`dev/tests/git-hooks-path.test.ts`、temp repo) | (b) を OK にしない。advisory を fail にして CI の fresh checkout を落とさない。接頭辞だけ似た path を通さない |
| `CANDIDATE-U-AUTOFIX-030` | `ensureTrackedHooksPath(repoRoot, { explicit })` (L6 §8.1 の明示的な有効化、適用条件 3 つ、「既存の異なる設定は上書きしない」): 有効化 (explicit) の下で (a) `dev/scripts/git-hooks` が無い、(b) 通常ファイル、(c) 未追跡 directory、(d) 親 repo の中の入れ子 root、(e) 既存の `core.hooksPath` が別の値、(f) tracked の hook directory を持ち未設定、(g) 設定済みで 2 回目。有効化の判定として (h) 一般の repo が `dev/scripts/git-hooks` を追跡していても印 (`package.json` の `utTdd.artifactProfile=source`) もフラグも無い (`package.json` が別の `utTdd` を持つ場合を含む)、(i) 印 (`utTdd.artifactProfile=source`) があり明示フラグは無い | (a)〜(e) は `skipped` で何も書かない。(c) の理由に「追跡されていません」、(e) の理由に既存値が出て既存値は不変、(d) は親 repo の config が不変。(f) は `set` で local config が `dev/scripts/git-hooks`、(g) は `already`。(h) は `skipped` で理由に `--enable-git-hooks` が出て config は不変。(i) は `set` (`dev/tests/git-hooks-path.test.ts`) | global config を書かない。consumer repo や他用途の hook 構成、path と追跡の有無だけが同じ一般の repo に設定を持ち込まない。既存の異なる設定を黙って上書きしない |
| `CANDIDATE-U-AUTOFIX-031` | `dev/scripts/git-hooks/commit-msg`: (a) Conventional の 1 行目 (scope、`!`、CRLF を含む)、(b) `Merge branch`、`Merge remote-tracking branch`、`Merge pull request`、`Revert "`、`fixup!`、`squash!`、(c) `update stuff`、大文字の `Feat:`、空白なし、subject 空、1 行目が空、`Mergex:`。実 git で `core.hooksPath` 経由の commit と `merge --no-ff` | (a)(b) は 0。(c) は 1 で標準エラーに Conventional Commits の説明。実 git では非 conventional の commit が止まり、既定の merge message の merge は通る (`dev/tests/commit-msg-hook.test.ts`) | git 既定の merge message を拒否しない。非 conventional を通さない |
| `CANDIDATE-U-AUTOFIX-032` | `planFile` (`dev/tests/autofix.test.ts`): 既存の行に U+26A0 (`⚠`) を含み、整形だけで直る `src/a.ts` (`export const warn   =  "⚠ x"`、余分な空白)。整形の変更は biome の format 結果だけで、lint の違反は無い | 計画の unfixable は空。クラス B に入る。`verifyFormatOnly` は format-only と判定し `autofix-not-format-only` の finding を出さない。修正後の本文に U+26A0 が残る (`"⚠ x"` を含む) | U+26A0 を `!` などに書き換えない (字形の置換は整形ではない)。`autofix-not-format-only` を出さない。非 ASCII を含む行を unfixable にしない |

## 4. Red と Green の割り当て

- Red PR (`dev/tests/autofix-red.test.ts`): `001`〜`005` を AC-100 (a)(b) の判定として書き、未実装なので失敗する。`007`、`015` (他 runtime を壊さない) と `017` (終了コードの優先順) も Red に含める。
- Green PR: 残りを実装と同時に通す。`020` と `024` は CI step の追加、pre-push の改修と同じ PR で通る。

## 5. 未決

- CI が自動修正を branch へ push する案、およびその権限と token は本書の範囲外で、何も決めていない (L6 §9)。扱うなら別 Issue で PO 判断を仰ぐ。
- CI の `--check` の置き場は FR-064 の job 構造に従う。本書は決めない。

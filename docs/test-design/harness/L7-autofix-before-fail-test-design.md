---
title: "L7 autofix before fail test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/autofix-before-fail.md
parent_doc: docs/design/harness/L6-function-design/autofix-before-fail.md
status: draft
updated: 2026-11-30
issue: 2074
---

# 落とす前の自動修正テスト設計 (issue #2074)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/autofix-before-fail.md` (未実装の目標契約)。本書はその §3 境界、§4 処理、§5 結果を検証する oracle を定義する。UTV4-AC-100 の (a) を `001`〜`003`、(b) を `004`、`005` が直接判定する (Red の test はこの 5 件から書く)。

候補 ID `CANDIDATE-U-AUTOFIX-001`〜`022` を宣言する。oracle ファミリ ID `U-AUTOFIX` は `git grep U-AUTOFIX` で未使用を確認済み。正式 ID への昇格は zero-trust-download-lint の L6 §7 と同じ三段階。

## 2. fixture

- 純粋関数の oracle は、`{ path, blob text, 行末規則, clean 判定, local sha, HEAD, mode }` と fake の `AutofixIo` を直接渡す。ファイルは書かない。
- `009`、`015`、`021` は temp directory に作った最小の git repo (`src/a.ts`、`biome.json`、`.gitattributes`) を読む。実 repo を読む oracle は `test-repository-isolation` への登録が要る。
- 1 行は mutation を 1 本だけ殺すように、入力を 1 か所だけ変える。

## 3. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-AUTOFIX-001` (AC-100 a) | `src/a.ts` の blob が、引用符とインデントだけ Biome の規則と違う (token 列は同じ)。clean、`local sha == HEAD`、write | `fixed = ["src/a.ts"]`、`unfixable = []`、`ok = true`、終了コード 10。書かれた text は Biome format 済みで、`verifyFormatOnly` が true | 整形だけの違いを `unfixable` や fail にしない |
| `CANDIDATE-U-AUTOFIX-002` (AC-100 a) | text file の最後が `\n` で終わらない | クラス A で `\n` を 1 つ足し、`fixed` に出る | `\n` 以外を変えない。末尾以外の空白を触らない |
| `CANDIDATE-U-AUTOFIX-003` (AC-100 a) | `001` の実行後に同じ入力で再実行 | 終了コード 0、`fixed = []`、書き込み 0 回 (冪等) | 直した file を毎回「直した」と報告しない |
| `CANDIDATE-U-AUTOFIX-004` (AC-100 b) | file に `U+FFFD` を含む (自動で直せない)。整形は済み | `unfixable = [{ path, rule: "readability" }]`、`ok = false`、終了コード 1、file は書かれない | 直せない違反を黙って直さない・通さない |
| `CANDIDATE-U-AUTOFIX-005` (AC-100 b) | A は整形だけ違い、B は `U+FFFD` を含む | A は `fixed`、`unfixable` には B だけが `rule` つきで出る。終了コード 1 | A を fail として報告しない (直せなかった違反だけが fail) |
| `CANDIDATE-U-AUTOFIX-006` | 整形ツールが token を 1 つ変える (fake の `runBiomeFormat` が識別子を書き換える) | 書かない。`unfixable` に `autofix-not-format-only` | 検証に落ちた修正を適用しない |
| `CANDIDATE-U-AUTOFIX-007` | blob は整形違い。working tree が HEAD と違う (他 runtime の未 commit の編集) | `skippedDirty` に出る。working tree の bytes は不変。直せる違反が残るので終了コードは 11 (push は止める) | dirty な file を書かない。dirty を理由に通さない |
| `CANDIDATE-U-AUTOFIX-008` | blob は整形違い。index だけ HEAD と違う (staged の編集) | `skippedDirty`。書かない | staged だけの file を clean とみなさない |
| `CANDIDATE-U-AUTOFIX-009` | 評価の後、書く前に他者が working tree を編集した (hash が変わる) | `skippedChanged`。他者の編集は残る | hash 不一致で上書きしない |
| `CANDIDATE-U-AUTOFIX-010` | pre-push の `local sha` が HEAD と違う (別 branch を push) | mode は `check-only`。`wouldFix` に出し、書かない。終了コード 11 | HEAD の working tree を、別の ref の push のために書き換えない |
| `CANDIDATE-U-AUTOFIX-011` | stdin が (a) ref 削除 (local sha 全ゼロ)、(b) 新規 branch (remote sha 全ゼロ)、(c) 新規 branch で merge-base が無い | (a) skip、終了コード 0。(b) merge-base を起点にする。(c) `autofix-range-unavailable` で fail-close、書かない | (c) を「対象なし」で通さない |
| `CANDIDATE-U-AUTOFIX-012` | binary、symlink、削除された file、Biome の ignore、`__snapshots__`、生成元 marker つきの生成物、`.ut-tdd/` | どれも `eligible = false` で対象にならない | 対象外 file を整形しない |
| `CANDIDATE-U-AUTOFIX-013` | (a) `eol=lf` の file の blob が CRLF。(b) `.ps1` の blob が CRLF | (a) `unfixable` に `eol-blob-mismatch` (案内に `git add --renormalize` を含む)。(b) 違反にしない | (a) working tree だけを書き換えて「直した」と言わない |
| `CANDIDATE-U-AUTOFIX-014` | import の順序だけ違反 (整形は正しい)。Biome の fix なら直せる | 書かない。`unfixable` に `biome-lint` | クラス C を自動適用しない (`biome check --write` を使わない) |
| `CANDIDATE-U-AUTOFIX-015` | 実行の前後で `git diff --cached`、HEAD、無関係な dirty file の bytes を比べる | すべて不変。`git add` / `commit` / `stash` / `checkout` / `reset` を fake の git が一度も呼ばれない | 自動で stage・commit しない |
| `CANDIDATE-U-AUTOFIX-016` | file に secret 風の文字列を含み、整形違いで `fixed` になる | 標準出力と JSON に file の中身が含まれない (path と rule だけ) | 診断に行の内容を出さない |
| `CANDIDATE-U-AUTOFIX-017` | 結果の組み合わせ: 何も無い、fixed だけ、wouldFix だけ、unfixable あり、unfixable と fixed の両方 | 終了コードは順に 0、10、11、1、1。`--json` は `autofix-result.v1` の型どおり、path 昇順 | 終了コードを混ぜない |
| `CANDIDATE-U-AUTOFIX-018` | Biome を起動できない (fake が失敗) | `autofix-tool-unavailable` で fail-close、書き込み 0 回 | ツール不在を「違反なし」とみなさない |
| `CANDIDATE-U-AUTOFIX-019` | `--check` で整形違いの file | 書かない。`wouldFix`、終了コード 11 | `--check` が書き込まない |
| `CANDIDATE-U-AUTOFIX-020` | 静的検査: (a) `scripts/git-hooks/pre-push` が `ut-tdd autofix` を呼ぶ。(b) CI workflow のどこかの job に `autofix --check` の step がある (置き場は FR-064 の job 構造に従い、本 oracle は job 名を固定しない) | (a)(b) とも真。`--no-verify` で hook が通らなくても CI が止める構造であることを示す | CI step が無いのに hook だけで「門」と主張しない |
| `CANDIDATE-U-AUTOFIX-021` | 書き込み中に失敗 (fake の `writeAtomic` が例外) | 元の file の bytes が残る。`autofix-write-failed` で報告 | 書きかけの file を残さない |
| `CANDIDATE-U-AUTOFIX-022` | 静的検査: pre-push と `src/cli/autofix.ts` が `doctor` を起動しない | 起動しない | hook の中で singleton の doctor を呼ばない |

## 4. Red と Green の割り当て

- Red PR (`tests/autofix-red.test.ts`): `001`〜`005` を AC-100 (a)(b) の判定として書き、未実装なので失敗する。`007`、`015` (他 runtime を壊さない) も Red に含める。
- Green PR: 残りを実装と同時に通す。`020` は CI step の追加と同じ PR で通る。

## 5. 未決

- CI が自動修正を branch へ push する案は本書の範囲外 (L6 §9)。権限と secret に関わるので、扱うなら別 Issue で PO 判断を仰ぐ。

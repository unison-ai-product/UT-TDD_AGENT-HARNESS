---
title: "L7 設計文書の owner frontmatter lint テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/design-doc-owner-lint.md
status: confirmed
updated: 2026-12-10
issue: 2479
owner: PM
---

# 設計文書の owner frontmatter lint テスト設計 (issue #2479)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/design-doc-owner-lint.md` である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には行を足さない (shared file の直列化規律)。本書が oracle の正本であり、`CANDIDATE-U-DOWN-001`〜`019` を候補として宣言する。昇格・実装は別 PR である。Red は `it.fails` で先に入れ、Green で `it` に戻す (設計書保護 gate)。

## 2. Issue #2479 の受入項目との対応

| 受入項目 | oracle |
| --- | --- |
| `owner:` の frontmatter lint (無い・2 名以上は fail)。negative / positive test | 001〜010 (区切りは 004、017、018) |
| lint の対象範囲 (L0〜L4 を含む全層。凍結中の既存文書は猶予の一覧で受け、一覧は増やせない)。設定と test | 011〜014、017〜019 |
| doctor での報告 (実 repo で main が赤にならない) | 015、016、019 |

## 3. fixtures

メモリ上の `{ path, text }` の配列で作る使い捨ての入力 (015、016 だけが実 file を読む)。`down-ok` は `dev/docs/design/harness/L6-function-design/a.md` (`owner: PO` を持つ) 1 件、`config` は `grandfathered = []`、`previous_grandfathered = null`、`base_tree_docs = [a.md の path]` である。各 oracle は `down-ok` に 1 つだけ変更を加える。

## 4. 候補の oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-DOWN-001` | `owner: PO` | count 1、`ok` | 1 名を fail にする |
| `CANDIDATE-U-DOWN-002` | `owner:` key が無い frontmatter | count 0 | key が無くても通す |
| `CANDIDATE-U-DOWN-003` | `owner: ""` と `owner: []` | どちらも count 0 | 空文字を 1 名と数える |
| `CANDIDATE-U-DOWN-004` | `owner: PO / TL`、`owner: PO, TL`、`owner: PO、TL` | count 2 | 区切りを 1 種類だけ見る |
| `CANDIDATE-U-DOWN-005` | `owner: [PO, TL, QA]` | count 3 | 配列を数えない |
| `CANDIDATE-U-DOWN-006` | `owner: PM (Opus)` | count 1 | 丸括弧の中を別の名と数える |
| `CANDIDATE-U-DOWN-007` | frontmatter が無い文書。本文だけに `owner: PO` と書いた文書 | どちらも count 0 | 本文の owner を数える |
| `CANDIDATE-U-DOWN-008` | frontmatter の YAML が壊れた文書 | `unreadable: true`。例外を投げない | 壊れた入力で例外を投げる / 0 名として黙って通す |
| `CANDIDATE-U-DOWN-009` | `down-ok` の owner を除く | `down.owner_missing` を含み path を持つ。`ok` は false | 無い owner を見逃す |
| `CANDIDATE-U-DOWN-010` | `down-ok` の owner を `PO / TL` にする | `down.owner_multiple` を含む。猶予に入れても残る。`ok` は false | 猶予が 2 名も許す |
| `CANDIDATE-U-DOWN-011` | `dev/docs/design/harness/L3-functional/x.md` と `L0-planning/y.md` の owner が無い。一覧に入れる場合と入れない場合 | 入れない場合は両方 `down.owner_missing` (L0〜L4 を免除しない)。入れた場合は finding なし。L3 の文書の `owner: [PO, TL]` は一覧に入れても `down.owner_multiple` | 凍結中の層を検査対象から外す |
| `CANDIDATE-U-DOWN-012` | path が L6 の dir で frontmatter の `layer: L2` の文書の owner が無い。一覧に入れない | `down.owner_missing` (layer の値で免除しない) | frontmatter の layer を見て対象外にする |
| `CANDIDATE-U-DOWN-013` | owner が無い文書を `grandfathered` に入れる | finding なし。入れない新規文書は `down.owner_missing` | 新規文書も猶予する / 猶予が効かない |
| `CANDIDATE-U-DOWN-014` | `grandfathered` の文書が `owner: PO` を持つ。入力に無い path が一覧に残る。別に、merge-base で owner があった一覧の文書 (`owned_at_base`) から owner を外す | 前の 2 つは finding なし。owner を外した文書は `down.owner_missing` | owner を足しただけで赤にする / 一度付けた owner を外せる |
| `CANDIDATE-U-DOWN-015` | doctor check `design-doc-owner` を、(a) 実 repo、(b) finding のある一時 repo、(c) 一覧が無い一時 repo、(d) 比較元を解決できない一時 repo (git が無い・`origin/main` が無い) で実行する | (a) `ok: true`。(b) finding ごとに `design-doc-owner - violation:` で `ok: false`。(c) `baseline could not be read`。(d) `previous baseline could not be read` で `ok: false` | 読めないのに pass する / 例外で doctor を落とす / 比較元を読めないのに現在の一覧を信じる |
| `CANDIDATE-U-DOWN-016` | 実 repo の対象 file 全部に `checkDesignDocOwners` を実行し、doctor の full group の定義を調べる | finding なし。`design-doc-owner` が full group に 1 件登録されている。同じ入力の再実行で出力は同一 | check を登録しない / 実 repo の既存文書で main を赤にする |
| `CANDIDATE-U-DOWN-017` | `owner: PO + TL`、`owner: PO & TL`、`owner: PO and TL`、`owner: Brand` | 前の 3 つは count 2、最後は count 1 (`and` は語の一部では区切りにならない) | `+`・`&`・` and ` を区切りに見ない / 語中の and で割る |
| `CANDIDATE-U-DOWN-018` | `owner: PM (Opus / Sonnet)`、`owner: PM（Opus、Sonnet）`、`owner: PM (Opus) / TL` | 1、1、2 | 丸括弧の中の区切りで割る / 全角の括弧を見ない / 括弧の外の区切りを落とす |
| `CANDIDATE-U-DOWN-019` | owner が無い新規文書 `n.md` を `grandfathered` に足す。(a) `previous_grandfathered` に `n.md` が無い (比較元あり)。(b) 導入 PR: `previous_grandfathered = null` で `base_tree_docs` に `n.md` が無い。(c) 導入 PR で `base_tree_docs = null` (tree を読めない)。別に、(d) 導入 PR で `base_tree_docs` に `n.md` がある、(e) 一覧から path を除く、(f) 比較元と同じ一覧 | (a)(b)(c) は `n.md` が `down.baseline_grew` で `ok: false`。(d)(e)(f) は `grew` を出さない。doctor は (b) を `violation: down.baseline_grew`、tree を読めなければ `previous baseline could not be read` にする | 一覧への追加で owner 必須を迂回できる (導入 PR を含む) / 縮小まで拒否する / 導入 PR で既存文書の猶予ができない / tree を読めないのに通す |

## 5. 範囲と実行

- 001〜014、017〜019 は純関数の fixture テストで、file も git もネットワークも使わない。015 は一時ディレクトリの repo、016 は実 file を読む。
- 実行環境による分岐 (`skipIf` など) は置かない。
- 各 oracle の「反例」を通す実装は、Red の段階で `it.fails` にしたとき緑になってはならない。
- 猶予の一覧は導入 PR (L0〜L4 の既存文書を含む) で、`owner:` を持たない対象文書の全 path から作る (手書きしない)。

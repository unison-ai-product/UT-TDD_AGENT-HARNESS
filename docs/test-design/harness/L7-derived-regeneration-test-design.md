---
title: "L7 derived regeneration test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/derived-regeneration.md
parent_doc: docs/design/harness/L6-function-design/derived-regeneration.md
status: draft
updated: 2026-12-01
issue: 2087
---

# 派生一覧の再生成 テスト設計 (issue #2087、UTV4-AC-096)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/derived-regeneration.md` (未実装の目標契約)。本書はその §2 決定、§3 印、§4 決定性、§5 違反、§6 「1 本に定まらない」、§7 結果、§8 FR-084 との接続を検証する oracle を定義する。

UTV4-AC-096 の手段欄は、判定の置き場を `docs/test-design/harness/L7-unit-test-design.md` としている。本書は #2042・#2073 と同じ慣習で独立の文書として oracle を宣言し、共有の `L7-unit-test-design.md` への索引行は正式 ID への昇格 PR で足す (その時に AC-096 の手段欄の参照先も更新する)。

候補 ID `CANDIDATE-U-DERIVE-001`〜`026` を宣言する。oracle ファミリ ID `U-DERIVE` は `git grep U-DERIVE` で未使用を確認済み (2026-12-01、`2e9a7a96c`)。正式 ID への昇格は #2042 の L7 §1 と同じ三段階 (昇格 PR で 1:1)。

## 2. fixture の共通の約束

- 001〜024、026 は、`RegenerateInput` (登録簿・注入した `read`・fake の `generators`・`scan`・`commandSurface`) と fake の `io` を直接渡す。ファイルも `git` も使わない。
- 共通の登録簿 `E1 = { id: "ac-coverage", output: "docs/trace/AC_COVERAGE.md", sources: ["docs/acceptance.md"], generator: "ac-coverage@1", format: "markdown" }`。fake の generator は source の行を `| AC-n | FR-n |` の表 (本文) に直す純粋関数。
- 「期待値 X」は、L6 §3 の印の行 + 空行 + 本文 (LF、末尾の改行 1 つ) で `planRegenerate` が作る text。
- 1 行は mutation を 1 本だけ殺すように、入力を 1 か所だけ変える。
- 025 だけが実 repo の workflow と登録簿を読む。`test-repository-isolation` への登録が要る (L6 §9 の Green)。

## 3. AC-096 との対応

| AC-096 | 内容 | oracle |
| --- | --- | --- |
| (a) | 派生物を手で編集して commit する → 再生成で差分が出て CI が fail する | 001〜008、025 |
| (b) | 再生成のコマンドが 1 本に定まらなければ受け付けない | 009〜013、026 |
| (c) | 生成元 identity または「編集禁止」を持たなければ派生物として受け付けない | 014〜018 |
| 期待 (a) | 再生成すると差分が出て CI が fail する | 002、003、004、025 |
| 期待 (b) | 1 本に定まらなければ受け付けない | 009〜011 |
| 期待 (c) | 派生物として受け付けない | 014〜016、018 |
| FR-080 本文の決定性・連鎖・単一の登録簿 | 補完 | 006、019、020、013、012 |
| FR-084 (#2074) のクラス D との接続 | 補完 | 023、024 |

## 4. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-DERIVE-001` | **AC-096 (a) の基準**。E1 の output が期待値 X と byte で一致 (`--check`) | `findings` 0 件、`changed` 空、`unchanged = [E1.output]`、`ok = true`、終了コード 0 | 差分が無いのに stale にしない (偽陽性) |
| `CANDIDATE-U-DERIVE-002` | **AC-096 (a)**。X の本文の 1 セル (`| AC-1 | FR-1 |` → `FR-9`) を手で書き換えた output、印は X と同じ。(i) `--check`、(ii) write | (i) `derived-stale` が 1 件 (`subject = docs/trace/AC_COVERAGE.md`)、`ok = false`、終了コード 1。(ii) `changed` に output (`overwrittenManualEdit = true`) が載り、書かれた text は X と byte で一致 | 手編集を通さない。write が手編集を黙って温存しない。`overwrittenManualEdit` を欠かさない |
| `CANDIDATE-U-DERIVE-003` | (a) の byte 厳密。X に対し (i) 行末に空白 1 つ、(ii) 本文の LF を CRLF に、(iii) 末尾に空行 1 行を足す、(iv) 末尾の改行を落とす、(v) 本文の表の列の並びを入れ替える | いずれも `derived-stale` (`ok = false`、終了コード 1) | 空白・改行・空行を「見た目が同じ」として通さない。正規化した比較で通さない |
| `CANDIDATE-U-DERIVE-004` | (a) の source 側。`docs/acceptance.md` の行を 1 つ足した (source が変わった) のに output を再生成していない | 印の `source_digest` が期待値と違うので、主たる違反は `derived-source-identity-mismatch` の 1 件だけ (`derived-stale` は重ねない、L6 §5)。終了コード 1。write で X' (新しい digest を含む) になる | source の変更を見逃さない。同じ output に stale と mismatch を二重に出さない |
| `CANDIDATE-U-DERIVE-005` | (a) の偽装。本文を手編集し、印の `source_digest` は期待値と同じに保った output | 印が期待値と一致するので `derived-stale` (byte 比較だけが正。L6 §2 の「stale の正」)。`ok = false` | 印が正しいことを理由に本文を信用しない |
| `CANDIDATE-U-DERIVE-006` | 冪等。X と違う output に (i) write、(ii) 続けて `planRegenerate`、(iii) 続けて write | (i) `changed = [E1]`。(ii) `changed` 空、`findings` 空。(iii) `io` の書き込み 0 回 | 再生成のたびに output が変わる (時刻・順序の混入) 実装を許さない |
| `CANDIDATE-U-DERIVE-007` | output が存在しない。(i) `--check`、(ii) write、(iii) `--check` で `io` の書き込み回数 | (i) `derived-stale` (`reason = "output-absent"`)、`ok = false`。(ii) output を作り、X と一致。(iii) 書き込み 0 回 | `--check` が file を作らない。欠けた派生物を通さない |
| `CANDIDATE-U-DERIVE-008` | 優先と保護。(i) 印の無い手書きの output (中身は手編集の表)。(ii) (i) と同時に、別の entry E2 の `generator` が表に無い | (i) 主たる違反は `derived-marker-missing` の 1 件だけ (stale を重ねない)。write してもその output は byte 不変 (`io` の書き込み 0 回)。(ii) 登録簿・entry の違反があるので write は**何も書かない** (E1 も書かない)、`derived-generator-unknown` と `derived-marker-missing` を出す | 手書きの表を黙って上書きしない (部分導出の禁止)。壊れた登録簿のまま一部だけ書かない |
| `CANDIDATE-U-DERIVE-009` | **AC-096 (b)**。E1 に (i) `command: "node scripts/x.mjs"`、(ii) `script: "x"`、(iii) `run: "x"` の欄 | いずれも `derived-multiple-commands` (`subject = E1.id`)、`ok = false`、write は何も書かない。`command` 欄の無い登録簿は通る | entry ごとに実行方法を持たせない。AC-096 (b) の「1 本に定まらない」を受け付けない |
| `CANDIDATE-U-DERIVE-010` | `commandSurface.cliCommands` が (i) `["regenerate"]`、(ii) `["regenerate", "regen"]`、(iii) `["regenerate", "derive"]` (後者 2 つは派生物を書く別名・別 command)、(iv) `["regenerate"]` で `--only <id>` の呼び出し | (i)(iv) 違反なし (`--only` は別 command ではない)。(ii)(iii) `derived-multiple-commands` (`subject` に余分な command 名)、`ok = false` | `--only` を別名として落とさない。別名・複数の書き込み command を通さない |
| `CANDIDATE-U-DERIVE-011` | `packageScripts` と `workflowTexts` が (i) `{ "regen:trace": "node src/derive/generators.ts" }`、(ii) workflow の step が `node src/derive/generators.ts` を直接呼ぶ、(iii) `ut-tdd regenerate --check`、(iv) `ut-tdd regenerate --only ac-coverage --json`、(v) `ut-tdd regenerate` | (i)(ii) `derived-multiple-commands` (`subject` = 該当 script 名か workflow 名)。(iii)(iv)(v) 違反なし | `regenerate` を通る呼び出しを落とさない。generator の直接呼び出しを見逃さない |
| `CANDIDATE-U-DERIVE-012` | entry の違反。(i) `output = "../x.md"`、(ii) `output = "/etc/x.md"`、(iii) `sources` に `.ut-tdd/state.json`、(iv) 2 つの entry が同じ output、(v) `generator = "ac-coverage@9"` (版が表に無い)、(vi) source が `read` で null | (i)〜(iii) `derived-path-invalid`、(iv) `derived-duplicate-output`、(v) `derived-generator-unknown`、(vi) `derived-source-missing`。どの場合も write は**何も書かない** (`io` の書き込み 0 回)。違反の `subject` は互いに異なる | repo の外・runtime の状態を書かない。壊れた登録簿を黙って一部実行しない |
| `CANDIDATE-U-DERIVE-013` | 連鎖。E2 の `sources` に E1 の output | `derived-source-is-derived` (`subject = E2.id`)、write は何も書かない | 派生物を別の派生物の source にして順序の問題を持ち込まない |
| `CANDIDATE-U-DERIVE-014` | **AC-096 (c)**。既存の output が (i) 印を持たない、(ii) 印はあるが `編集禁止` を欠く、(iii) 印が 6 行目にある (先頭 5 行の外) | (i)(ii)(iii) とも `derived-marker-missing`、`ok = false`。write はその output を書かない | 印が無い・先頭に無い file を派生物として受け付けない |
| `CANDIDATE-U-DERIVE-015` | (c) の出自の欠落。印が (i) `source_digest` を欠く、(ii) `id` を欠く、(iii) `generator` を欠く、(iv) `source_digest=sha256:` の hex が 63 桁、(v) `ut-tdd:derived v1` ではなく `v2` | (i)〜(v) とも `derived-source-identity-missing` (`ok = false`)。write は印を完全な形に直した X で置き換える | 生成元 identity が欠けた派生物を受け付けない |
| `CANDIDATE-U-DERIVE-016` | (c) の不一致。印の (i) `id` が entry と違う、(ii) `generator` の版が違う (`@1` → `@2`)、(iii) `source_digest` が違う | いずれも `derived-source-identity-mismatch` (`ok = false`)。write は X へ直す | 他の entry や古い generator の印を持つ file を、この entry の派生物として受け付けない |
| `CANDIDATE-U-DERIVE-017` | 印の中身。write で作った output (i) の印、(ii) `sources` を含むか、(iii) `parseDerivedMarker` の往復 | (i) `ut-tdd:derived v1`、`id`、`generator`、`source_digest`、リテラルの `編集禁止` がすべて同じ 1 行に載り、先頭 5 行以内。(ii) 印に source の path を含まない。(iii) `parseDerivedMarker` が同じ値を返す | 印に `sources` を二重に持たせない。FR-084 が探す「編集禁止」の marker (`ut-tdd:derived` と `編集禁止` が同じ行) を欠かさない |
| `CANDIDATE-U-DERIVE-018` | `derived-unregistered`。`scan` に (i) 登録簿に無い `docs/x.md` が先頭 5 行に有効な印、(ii) 別の文書が本文の 20 行目の code fence の中に印の形の文字列を引用 | (i) `derived-unregistered` (`subject = docs/x.md`)、`ok = false`。(ii) 違反にしない (先頭 5 行の外) | 登録されていない派生物を見逃さない。印を引用しただけの文書 (この L6 自身など) を誤検出しない |
| `CANDIDATE-U-DERIVE-019` | 決定性 (L6 §4)。(i) 同じ入力で `planRegenerate` を 2 回、(ii) source の改行が CRLF の入力と LF の入力、(iii) 登録簿の entry の順と `sources` の順を逆にした入力、(iv) source の path が `docs/B.md`、`docs/a.md`、`docs/é.md` | (i)(ii)(iii) 出力と `source_digest` が完全に同じ。(iv) path の並びは code point 順 (`docs/B.md` < `docs/a.md` < `docs/é.md`)。`findings`・`changed` も code point 昇順 | 時刻・環境・OS の改行・入力の順で出力が変わらない。`localeCompare` で並べる実装 (大文字小文字や locale で順が変わる) を殺す |
| `CANDIDATE-U-DERIVE-020` | 非決定の generator。fake が 1 回目と 2 回目で違う text を返す | `derived-nondeterministic` (`subject = E1.id`)、write は何も書かない | 非決定な generator の出力を書き込まない |
| `CANDIDATE-U-DERIVE-021` | 書き込みの安全。write で、fake の `io` が受けた操作を記録する | 書かれたのは期待値と違った output だけ。source への書き込み 0 回、output 以外への書き込み 0 回、`git` の操作 (`add` / `commit` / `stash` / `checkout` / `reset`) 0 回。`--check` は書き込み 0 回 | source を書き換えない。stage や commit をしない |
| `CANDIDATE-U-DERIVE-022` | 終了コードと JSON。(i) 違反なし、(ii) `--check` で stale、(iii) entry の違反、(iv) 未知の flag、(v) `--only` に存在しない id、(vi) `--json` の出力 | (i) 0。(ii)(iii) 1。(iv)(v) 2 (使い方の error。`findings` ではない)。(vi) `schema_version = "regenerate-result.v1"`、`mode`、`changed`、`unchanged`、`findings`、`ok` を持つ JSON | 差分ありを 0 にしない。使い方の誤りを 1 (違反) と混ぜない。doctor の singleton の 2 とは別の意味であることを docs が書く |
| `CANDIDATE-U-DERIVE-023` | **FR-084 のクラス D との接続** (L6 §8)。(a) write の適用後に `planRegenerate` を再実行、(b) `isDerivedFile` の真偽表: 登録簿の output だが印が無い、印が先頭 5 行にあるが登録簿に無い、普通の markdown、印が 8 行目で登録簿に無い、(c) autofix の A / B / C の対象選定が `isDerivedFile` を呼ぶ (spy) | (a) `changed` 空、`findings` 空。(b) 順に true、true、false、false。(c) `isDerivedFile = true` の file は A / B / C の対象から外れる (spy で呼び出しを確認) | 印が消えた派生物を autofix が整形して手編集扱いにしない。D の検証 (「再生成して差分が出ない」) を (a) で判定する |
| `CANDIDATE-U-DERIVE-024` | 末尾の改行。fake の generator が (i) 末尾の改行なし、(ii) 末尾に空行 2 つ、(iii) 末尾に LF 1 つ の text を返す | `planRegenerate` が作る output は (i)(ii)(iii) とも末尾の改行がちょうど 1 つ。FR-084 のクラス A (`fixClassA`) をその output に適用しても text は変わらない | 派生物が autofix のクラス A と衝突して往復しない |
| `CANDIDATE-U-DERIVE-025` | CI の配線と実 repo (Green 後に有効)。(a) `.github/workflows/harness-check.yml` に `ut-tdd regenerate --check` を実行する step がいずれかの job に 1 つ以上あり、`--check` を伴わない `ut-tdd regenerate` が無い、(b) 実 repo の `docs/governance/derived-registry.json` が登録簿の schema に合い、`ut-tdd regenerate --check` が差分 0、(c) 登録された output を 1 バイト手編集した実 repo のコピーで (b) が `derived-stale` になる | (a)〜(c) の記述どおり。job の置き場は問わない (FR-064 の job 構造に従う) | CI が書き込みの `regenerate` を呼ばない。登録簿が実 repo と食い違わない。(c) の手編集を CI が見逃さない |
| `CANDIDATE-U-DERIVE-026` | `--only`。entry E1 と E2 があり、E2 だけが stale。(i) `--only E1 --check`、(ii) `--only E2 --check`、(iii) E1 に登録簿の entry の違反 (E3 の `derived-duplicate-output`) があるとき `--only E1` | (i) E2 の stale は報告しない (`ok = true`)。(ii) E2 の `derived-stale` を出す。(iii) 登録簿全体の違反は `--only` でも出し、write は何も書かない | `--only` が登録簿の検査を黙って飛ばさない。`--only` が絞った entry の外を書かない |

## 5. 変異 (mutation) と oracle の対応

| 変異 (誤った実装) | 殺す oracle |
| --- | --- |
| 差分があっても pass にする (比較をしない) | 002、003、005、007 |
| 正規化 (空白・改行・空行) した比較で通す | 003 |
| 印の `source_digest` だけで stale を判定する | 004、005 |
| 手書きの (印の無い) output を write が上書きする | 008、014 |
| 壊れた登録簿で一部だけ書く | 008、012、013、020 |
| entry ごとに実行方法を許す・別名を許す | 009、010 |
| generator の直接呼び出し (scripts / workflow) を見逃す、`regenerate` を通る呼び出しを落とす | 011 |
| repo の外・runtime の状態に書く | 012、021 |
| 印が無い・先頭 5 行の外・`編集禁止` 欠落を受け付ける | 014 |
| 出自 (id / generator / digest) の欠落・不一致を受け付ける | 015、016 |
| 印に sources を載せる、FR-084 が探す marker の形を崩す | 017 |
| 登録簿に無い派生物を見逃す、引用だけの文書を誤検出する | 018 |
| 時刻・環境・locale・OS の改行・入力順で出力が変わる | 006、019、020 |
| `--check` が書く、source や git に触れる | 007、021 |
| 差分ありを 0 で返す、使い方の誤りを 1 と混ぜる | 022 |
| `isDerivedFile` が印だけ、または登録簿だけを見る | 023 |
| 末尾の改行が一定でなく autofix と往復する | 024 |
| CI が書き込みの `regenerate` を呼ぶ、手編集を見逃す | 025 |
| `--only` が登録簿の検査を飛ばす | 026 |

## 6. Red の判定の形

- 001〜024、026 は純粋関数と fake の `io` の unit test。実装前は module 不在で fail する (Red)。025 は Green 後に有効化する (登録簿と workflow の step が Green PR で入るため)。
- AC-096 の合格条件「(a) 再生成すると差分が出て CI が fail する」は 002・003・025 (c)、「(b) 1 本に定まらなければ受け付けない」は 009・010・011、「(c) 派生物として受け付けない」は 014・015・016 の assertion で判定する。

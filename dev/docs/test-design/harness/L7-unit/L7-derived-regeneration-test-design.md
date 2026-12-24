---
title: "L7 derived regeneration test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/derived-regeneration.md
parent_doc: dev/docs/design/harness/L6-function-design/derived-regeneration.md
status: confirmed
updated: 2026-12-04
issue: 2087
---

# 派生一覧の再生成 テスト設計 (issue #2087、UTV4-AC-096)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/derived-regeneration.md` (未実装の目標契約)。本書はその §2 決定、§3 印、§4 決定性、§5 違反、§6 「1 本に定まらない」と CI の伝播、§7 公開関数と結果、§8 FR-084 との接続を検証する oracle を定義する。

UTV4-AC-096 の手段欄は、判定の置き場を `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` としている。本書は #2042・#2073 と同じ慣習で独立の文書として oracle を宣言し、共有の `L7-unit-test-design.md` への索引行は正式 ID への昇格 PR で足す (その時に AC-096 の手段欄の参照先も更新する)。

候補 ID `CANDIDATE-U-DERIVE-001`〜`029` を宣言する。oracle ファミリ ID `U-DERIVE` は `git grep U-DERIVE` で未使用を確認済み (2026-12-01、`2e9a7a96c`)。正式 ID への昇格は #2042 の L7 §1 と同じ三段階 (昇格 PR で 1:1)。

## 2. fixture の共通の約束

- 001〜024、026〜029 は、`RegenerateInput` (登録簿・注入した `read`・fake の `generators`・`scan`・`commandSurface`) と fake の `RegenerateIo` を直接渡す。 022 の (iv)(vi) は CLI 層の `runRegenerateCli(argv, deps)` を呼び、`{ exitCode, stdout }` を観測する (process は起動しない。L6 §7)。ファイルも `git` も使わない。025 だけが実 repo を読む (Green 後)。027 は、集約の script を実際の `bash -e` (L6 §6.1。GitHub Actions の既定と同じ) で実行する唯一の oracle である (ほかの oracle は process を起動しない)。`-e` を外した `runScript` は 027 (xxv) で落ちる。
- **独立に算出した固定の例 F** (被検関数から作らない。期待値はリテラル):
  - source `docs/acceptance.md` = `"AC-1 FR-1\nAC-2 FR-2\n"` (LF。sha256 は `27e569eadbfeb4a02edf784370fffdf6471c7d4cc48aaf5341f8886e70d853b4`)。
  - fake の generator `ac-coverage@1` が返す本文 = `"| AC | FR |\n|---|---|\n| AC-1 | FR-1 |\n| AC-2 | FR-2 |\n"`。
  - L6 §3 の式で算出した `source_digest` (generator `ac-coverage@1` + 上の source 1 件) = `335e4147e57eedbe6eb77781413cbe526f8a203117f44caf4d4a82a152093764`。
  - したがって **期待値 X** (E1 = `{ id: "ac-coverage", output: "docs/trace/AC_COVERAGE.md", sources: ["docs/acceptance.md"], generator: "ac-coverage@1", format: "markdown" }` の output) は、L6 §3 の組立式 (`marker + "\n\n" + body`) による次の byte 列である。

    ```
    "<!-- ut-tdd:derived v1 | id=ac-coverage | generator=ac-coverage@1 | source_digest=sha256:335e4147e57eedbe6eb77781413cbe526f8a203117f44caf4d4a82a152093764 | 編集禁止: `ut-tdd regenerate` で再生成する -->\n\n| AC | FR |\n|---|---|\n| AC-1 | FR-1 |\n| AC-2 | FR-2 |\n"
    ```

    (上は JavaScript の文字列リテラルの記法で、`\n` は LF 1 バイト。全体は 6 行で、1 行目が印、2 行目が空行、3〜6 行目が本文。末尾の LF は 1 つ。)
  - 版だけを変えた digest (`ac-coverage@2`、同じ source) = `c6e1d9b41044c2fdfec7d6e1bd595a5640f9c920984f31ee1cce7287ffb9fa78`。path だけを変えた digest (source を `docs/acceptance2.md` に置き、中身は同じ) = `9771a62cbdb83b0a6fb1646c2d74a10722ab78dd69925c965dd50dc23844348d`。
- **同居の E0**: 違反の fixture には、単独なら必ず書かれる正常な entry E0 (`id: "e0"`、`output: "docs/trace/E0.md"`、source と generator は E1 と同じ、output は完全で正しい印を持ち本文だけが X と違う = `derived-stale`) を同居させ、「壊れた登録簿でも E0 を書かない」を判定する。「E0 同居」と書いた行がこれに当たる。
- 1 行は mutation を 1 本だけ殺すように、入力を 1 か所だけ変える。

## 3. AC-096 との対応

| AC-096 | 内容 | oracle |
| --- | --- | --- |
| (a) | 派生物を手で編集して commit する → 再生成で差分が出て CI が fail する | 001〜008、027、025 |
| (b) | 再生成のコマンドが 1 本に定まらなければ受け付けない | 009〜013、026 |
| (c) | 生成元 identity または「編集禁止」を持たなければ派生物として受け付けない | 014〜018 |
| 期待 (a) | 再生成すると差分が出て CI が fail する | 002、003、004、027 (失敗の伝播)、025 (c) |
| 期待 (b) | 1 本に定まらなければ受け付けない | 009〜011 |
| 期待 (c) | 派生物として受け付けない | 014〜016、018 |
| FR-080 本文の決定性・連鎖・単一の登録簿 | 補完 | 006、019、020、028、029、013、012 |
| FR-084 (#2074) のクラス D との接続 | 補完 | 023、024 |

## 4. oracle 宣言の一覧

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-DERIVE-001` | **AC-096 (a) の基準**。固定の例 F。E1 の output が、リテラルの期待値 X と byte で一致 (`--check`) | `findings` 0 件、`changed` 空、`unchanged = ["docs/trace/AC_COVERAGE.md"]`、`ok = true`、終了コード 0。かつ `planRegenerate` が作る `entries[0].expected` が X のリテラルと byte で一致 | 差分が無いのに stale にしない。期待値を被検関数からだけ作って自己一致させない |
| `CANDIDATE-U-DERIVE-002` | **AC-096 (a)**。X の本文の 1 セル (`| AC-1 | FR-1 |` → `FR-9`) を手で書き換えた output、印は X と同じ。(i) `--check`、(ii) write | (i) `derived-stale` が 1 件 (`subject = docs/trace/AC_COVERAGE.md`)、`ok = false`、終了コード 1。(ii) `changed = [{ id: "ac-coverage", output: "docs/trace/AC_COVERAGE.md", overwrittenManualEdit: true }]`、書かれた text は X と byte で一致、`findings` は空、`ok = true`、終了コード 0 | 手編集を通さない。write が手編集を黙って温存しない。`overwrittenManualEdit` を欠かさない |
| `CANDIDATE-U-DERIVE-003` | (a) の byte 厳密。X に対し (i) 行末に空白 1 つ、(ii) 本文の LF を CRLF に、(iii) 末尾に空行 1 行を足す、(iv) 末尾の改行を落とす、(v) 本文の表の行の並びを入れ替える | いずれも `--check` で `derived-stale` (`ok = false`、終了コード 1) | 空白・改行・空行を「見た目が同じ」として通さない。正規化した比較で通さない |
| `CANDIDATE-U-DERIVE-004` | (a) の source 側。`docs/acceptance.md` に `AC-3 FR-3\n` を足した (source が変わった) のに output は X のまま (再生成していない)。(i) `--check`、(ii) write | (i) 印の `source_digest` が期待値と違うので、主たる違反は `derived-source-identity-mismatch` の 1 件だけ (`derived-stale` は重ねない、L6 §5)、終了コード 1。(ii) 新しい source から作った X' に書き換え、`changed` に載り、`findings` は空 | source の変更を見逃さない。同じ output に stale と mismatch を二重に出さない |
| `CANDIDATE-U-DERIVE-005` | (a) の偽装。本文を手編集し、印は X と同じ (digest も正しい) output | 印が期待値と一致するので `derived-stale` (byte 比較だけが正。L6 §2 の「stale の正」)、`ok = false` | 印が正しいことを理由に本文を信用しない |
| `CANDIDATE-U-DERIVE-006` | 冪等。X と違う output (本文のみ手編集) に (i) write、(ii) 続けて `planRegenerate`、(iii) 続けて write | (i) `changed = [{ id: "ac-coverage", output: "docs/trace/AC_COVERAGE.md", overwrittenManualEdit: true }]`。(ii) `entries[0].status = "unchanged"`、`findings` 空。(iii) `RegenerateIo.writeFile` の呼び出し 0 回、`changed` 空 | 再生成のたびに output が変わる (時刻・順序の混入) 実装を許さない |
| `CANDIDATE-U-DERIVE-007` | output が存在しない。(i) `--check`、(ii) write、(iii) `--check` で書き込み回数 | (i) `findings = [{ rule: "derived-stale", subject: "docs/trace/AC_COVERAGE.md", reason: "output-absent" }]`、`ok = false`。(ii) output を X として作り、`changed` に載り (`overwrittenManualEdit = false`)、`ok = true`。(iii) `writeFile` 0 回 | `--check` が file を作らない。欠けた派生物を通さない |
| `CANDIDATE-U-DERIVE-008` | 優先と保護。(i) 印候補の無い手書きの output (中身は手編集の表)。(ii) E0 同居で、さらに別の entry E2 の `generator` が表に無い | (i) 主たる違反は `derived-marker-missing` の 1 件だけ (stale を重ねない)。write してもその output は byte 不変 (`writeFile` 0 回)、`findings` に `derived-marker-missing` が残り `ok = false`。(ii) 登録簿・entry の違反なので `plan.writable = false`、write は**何も書かない** (E0 も E1 も書かない、`writeFile` 0 回)。`derived-generator-unknown` と `derived-marker-missing` を出す | 手書きの表を黙って上書きしない (部分導出の禁止)。壊れた登録簿のまま、単独なら書ける E0 だけを書かない |
| `CANDIDATE-U-DERIVE-009` | **AC-096 (b)**。E0 同居。E1 に (i) `command: "node dev/scripts/x.mjs"`、(ii) `script: "x"`、(iii) `run: "x"` の欄 | いずれも `derived-multiple-commands` (`subject = "ac-coverage"`)、`ok = false`、`writable = false`、write は何も書かない (E0 も書かない、`writeFile` 0 回)。`command` 欄の無い登録簿は通る | entry ごとに実行方法を持たせない。1 本に定まらない状態を受け付けない |
| `CANDIDATE-U-DERIVE-010` | `commandSurface.cli` が (i) `[{ name: "regenerate", derivedWriter: true }, { name: "status", derivedWriter: false }]`、(ii) (i) に `{ name: "regen", derivedWriter: true }`、(iii) (i) に `{ name: "derive-all", derivedWriter: true }`、(iv) (i) で `--only <id>` を付けた呼び出しの表現 | (i)(iv) 違反なし (通常の `status` は無関係、`--only` は別 command ではない)。(ii)(iii) `derived-multiple-commands` (`subject = "regen"` / `"derive-all"`)、`ok = false` | 通常の command を派生物を書く command と取り違えない。別名・追加の書き込み command を通さない |
| `CANDIDATE-U-DERIVE-011` | 直接呼び出し。(i) `scripts = [{ path: "dev/scripts/x.mjs", text: "import { gen } from '../src/derive/generators.ts'" }]` だけに直接呼び出し、(ii) `workflows = [{ name: "harness-check.yml", text: "run: node src/derive/generators.ts" }]`、(iii) `packageScripts = { "regen:trace": "node src/derive/generators.ts" }`、(iv) 正例: `ut-tdd regenerate --check`、`ut-tdd regenerate --only ac-coverage --json`、`ut-tdd regenerate` | (i) `derived-multiple-commands` (`subject = "dev/scripts/x.mjs"`)。(ii) `subject = "harness-check.yml"`。(iii) `subject = "regen:trace"`。(iv) 違反なし | `dev/scripts/` の直接呼び出しを見逃さない。`regenerate` を通る呼び出しを落とさない。違反の `subject` が入口ごとに異なる |
| `CANDIDATE-U-DERIVE-012` | entry の違反。E0 同居。(i) `output = "../x.md"`、(ii) `output = "/etc/x.md"`、(iii) `sources` に `.ut-tdd/state.json`、(iv) 2 つの entry が同じ output、(v) `generator = "ac-coverage@9"` (版が表に無い)、(vi) source が `read` で null | (i)〜(iii) `derived-path-invalid`、(iv) `derived-duplicate-output`、(v) `derived-generator-unknown`、(vi) `derived-source-missing`。どの場合も `writable = false`、write は**何も書かない** (E0 も書かない、`writeFile` 0 回)。違反の `subject` は互いに異なる | repo の外・runtime の状態を書かない。壊れた登録簿を一部だけ実行しない |
| `CANDIDATE-U-DERIVE-013` | 連鎖。E0 同居。E2 の `sources` に E1 の output | `derived-source-is-derived` (`subject = E2.id`)、`writable = false`、write は何も書かない (E0 も書かない) | 派生物を別の派生物の source にして順序の問題を持ち込まない |
| `CANDIDATE-U-DERIVE-014` | **AC-096 (c)**。既存の output が (i) 先頭 5 行に印候補 (`ut-tdd:derived`) が無い、(ii) 印候補はあるが `編集禁止` を欠く、(iii) 印候補が 6 行目にあり先頭 5 行には無い | (i)(ii)(iii) とも `derived-marker-missing`、`ok = false`。write はその output を書かない (`writeFile` 0 回、`entries[0].status = "protected"`) | 印が無い・先頭に無い file を派生物として受け付けない |
| `CANDIDATE-U-DERIVE-015` | (c) の出自の欠落 (印候補に `編集禁止` あり)。印が (i) `source_digest` を欠く、(ii) `id` を欠く、(iii) `generator` を欠く、(iv) `source_digest=sha256:` の hex が 63 桁、(v) `ut-tdd:derived v2` | (i)〜(v) とも `--check` で `derived-source-identity-missing` (`ok = false`、終了コード 1)。write は印を完全な形に直した X で置き換え、`changed` に載り、`findings` は空、`ok = true` | 生成元 identity が欠けた派生物を受け付けない。v2 や id 欠落を「印なし」(`derived-marker-missing`、書き込み禁止) と取り違えない |
| `CANDIDATE-U-DERIVE-016` | (c) の不一致 (印は完全)。印の (i) `id` が entry と違う、(ii) `generator` の版が違う (`@1` → `@2`)、(iii) `source_digest` が違う | いずれも `--check` で `derived-source-identity-mismatch` (`ok = false`)。write は X へ直し、`changed` に載る | 他の entry や古い generator の印を持つ file を、この entry の派生物として受け付けない |
| `CANDIDATE-U-DERIVE-017` | 印の中身。write で作った output (i) の印、(ii) `sources` を含むか、(iii) `parseDerivedMarker` の往復、(iv) FR-084 の現行の除外規則との整合 | (i) `ut-tdd:derived v1`、`id`、`generator`、`source_digest`、リテラルの `編集禁止` がすべて同じ 1 行に載り、先頭 5 行以内。(ii) 印に source の path を含まない。(iii) `parseDerivedMarker` が `complete` と同じ値を返す。(iv) その行は FR-084 の「先頭に『編集禁止』の生成元 marker を持つ file」の条件 (先頭 5 行以内で `編集禁止` を含む) を満たす | 印に `sources` を二重に持たせない。FR-084 が探す marker の形を欠かさない |
| `CANDIDATE-U-DERIVE-018` | `derived-unregistered`。`scan` に (i) 登録簿に無い `docs/x.md` が先頭 5 行に有効な印、(ii) 別の文書が本文の 20 行目の code fence の中に印の形の文字列を引用 | (i) `derived-unregistered` (`subject = docs/x.md`)、`ok = false`。(ii) 違反にしない (先頭 5 行の外) | 登録されていない派生物を見逃さない。印を引用しただけの文書 (この L6 自身など) を誤検出しない |
| `CANDIDATE-U-DERIVE-019` | 決定性 (L6 §4)。(i) 同じ入力で `planRegenerate` を 2 回、(ii) source の改行が CRLF の入力と LF の入力 (例 F)、(iii) 登録簿の entry の順と `sources` の順を逆にした入力、(iv) source の path が `docs/B.md`、`docs/a.md`、`docs/é.md` | (i)(ii)(iii) 出力と `source_digest` が完全に同じ (ii は例 F のリテラルと一致)。(iv) path の並びは code point 順 (`docs/B.md` < `docs/a.md` < `docs/é.md`)。`findings`・`changed` も code point 昇順 | 入力の順・OS の改行で出力が変わらない。`localeCompare` で並べる実装を殺す |
| `CANDIDATE-U-DERIVE-020` | 非決定の generator。E0 同居。fake が 1 回目と 2 回目で違う text を返す | `derived-nondeterministic` (`subject = E1.id`)、`writable = false`、write は何も書かない (E0 も書かない) | 非決定な generator の出力を書き込まない |
| `CANDIDATE-U-DERIVE-021` | 書き込みの安全。write で、fake の `RegenerateIo` が受けた操作を記録する | 書かれたのは期待値と違った output だけ。source への書き込み 0 回、output 以外への書き込み 0 回、`git` の操作 (`add` / `commit` / `stash` / `checkout` / `reset`) 0 回。`--check` は書き込み 0 回 | source を書き換えない。stage や commit をしない |
| `CANDIDATE-U-DERIVE-022` | 終了コードと JSON。(i) 違反なし、(ii) `--check` で stale、(iii) entry の違反、(iv) 未知の flag、(v) `--only` に存在しない id、(vi) `--json` の出力 | (i) 0。(ii)(iii) 1。(iv)(v) 2 (使い方の error。`findings` ではない)。(vi) `schema_version = "regenerate-result.v1"`、`mode`、`changed`、`unchanged`、`findings`、`ok` を持つ JSON | 差分ありを 0 にしない。使い方の誤りを 1 (違反) と混ぜない |
| `CANDIDATE-U-DERIVE-023` | **FR-084 (#2074) との接続** (L6 §8)。**(a)(b) は現在の FR-084 だけで有効**: (a) write の適用後に `planRegenerate` を再実行する、(b) `isDerivedFile` の真偽表 (登録簿の output だが印が無い、印が先頭 5 行にあるが登録簿に無い、普通の markdown、印が 8 行目で登録簿に無い)。**(c) は FR-084 の L6 が D と和集合の対象外判定を取り込む PR の merge 後に有効** (それまで skip): autofix の A / B / C の対象選定が `isDerivedFile` を呼ぶ (spy) | (a) 全 entry の `status` が `unchanged`、`findings` 空。(b) 順に true、true、false、false。(c) `isDerivedFile = true` の file は A / B / C の対象から外れる (spy で呼び出しを確認) | 印が消えた派生物を autofix が整形して手編集扱いにしない。D の検証 (「再生成して差分が出ない」) を (a) で判定する。本 slice の合格条件を、未 merge の FR-084 改訂に依存させない |
| `CANDIDATE-U-DERIVE-024` | 末尾の改行。fake の generator が (i) 末尾の改行なし、(ii) 末尾に空行 2 つ、(iii) 末尾に LF 1 つ の本文を返す | `planRegenerate` が作る output は (i)(ii)(iii) とも末尾の改行がちょうど 1 つ。FR-084 のクラス A (`fixClassA`) をその output に適用しても text は変わらない | 派生物が autofix のクラス A と衝突して往復しない |
| `CANDIDATE-U-DERIVE-025` | 実 repo (Green 後に有効、`test-repository-isolation` に登録)。(a) 実 repo の `dev/docs/governance/derived-registry.json` が登録簿の schema に合う、(b) 実 repo で `ut-tdd regenerate --check` が差分 0、(c) 登録された output を 1 バイト手編集した実 repo のコピーで (b) が `derived-stale`、(d) 実 repo の workflow に `analyzeRegenerateCiWiring` (027) を適用して違反 0。実 repo の `--check` の job は `harness-check-static` で、評価可能な step (L6 §6.1) は集約 job の `require derived regenerate check (FR-080)` だけである。その script を `harness-check-static` の結果 `failure` で実行して 0 以外、`success` で実行して 0 になることを含み、`runScript` の呼び出しはその 2 回だけ (集約 job の `CLASSIFY_LANE`・`EVENT_NAME`・`NEEDS_JSON` の式を持つ step は対象外で、実行しない) (2026-12-04 改訂、#2159) | (a)〜(d) の記述どおり | 登録簿が実 repo と食い違わない。(c) の手編集を見逃さない。(d) で workflow の配線が壊れていない |
| `CANDIDATE-U-DERIVE-026` | `--only`。entry E1 と E2 があり、E2 だけが stale。(i) `--only E1 --check`、(ii) `--only E2 --check`、(iii) E1 を対象にしつつ、登録簿に E3 (E1 と同じ output の `derived-duplicate-output`) があるとき | (i) E2 の stale は報告しない (`ok = true`)。(ii) E2 の `derived-stale` を出す。(iii) 登録簿全体の違反は `--only` でも出し、`writable = false` で write は何も書かない | `--only` が登録簿の検査を黙って飛ばさない。`--only` が絞った entry の外を書かない |
| `CANDIDATE-U-DERIVE-027` | **CI の失敗の伝播** (L6 §6.1。AC-096 (a) の「CI が fail」)。`analyzeRegenerateCiWiring(workflows, runScript)` に workflow の YAML text と、実際の `bash -e` を起動する `runScript` を渡す。**共通 fixture**: job `classify` と job `regen-check` (step `run: ut-tdd regenerate --check`) と、集約 job `harness-check` (`needs: [classify, regen-check]`、`if: ${{ always() }}`、step の `env: { CLASSIFY_RESULT: ${{ needs.classify.result }}, REGEN_RESULT: ${{ needs.regen-check.result }} }`、`run: test "$CLASSIFY_RESULT" = "success" && test "$REGEN_RESULT" = "success"`)。以下は共通 fixture を 1 か所だけ変える。(i) 変更なし (正例)、(ii) `regen-check` から `regenerate --check` の step を消す、(iii) step を `run: ut-tdd regenerate` (`--check` なし) にする、(iv) その step に `continue-on-error: true`、(v) その job に `continue-on-error: true`、(vi) その step に `if: github.event_name == 'push'`、(vii) `regen-check` を集約の `needs` から外す、(viii) `regen-check` に `if: ${{ always() }}` を足す (正例)、(ix) step を `run: ut-tdd regenerate --check \|\| true` にする、(x) step を `run: ut-tdd regenerate --check; true` にする、(xi) 集約の結果参照 (`REGEN_RESULT`) を env と `run:` の両方から取り除く (参照の除去という 1 つの変異。`run: test "$CLASSIFY_RESULT" = "success"` だけが残る)、(xii) 集約の `run:` だけを `echo "$CLASSIFY_RESULT $REGEN_RESULT"` に変える (結果を参照するが使わない)、(xiii) 集約の `CLASSIFY_RESULT` を literal `success` に、`run:` を `test "$CLASSIFY_RESULT" = "success" && echo "$REGEN_RESULT"` にする (literal の保持と、結果を使わない script の組み合わせという 1 つの変異)、(xiv) 集約の env に `REGEN_RESULT: ${{ needs.regen-check.result }}` に加えて `X: ${{ github.sha }}` を足す、(xv) 集約の env を step ではなく job の `env:` に置き、step には持たせない (正例。ほかは共通 fixture)、(xvi) `regen-check` の command を `ut-tdd regenerate --check --only ac-coverage` にする、(xvii) job `regen-check-a` と `regen-check-b` がそれぞれ `ut-tdd regenerate --check` の step を持ち、集約の `needs` と env に両方を接続し `run: test "$A_RESULT" = success \|\| test "$B_RESULT" = success` にする、(xviii) 集約の共通 step の env に `LANE: ${{ needs.classify.outputs.lane }}` を足し、その後に専用 step (`env: { REGEN_RESULT: ${{ needs.regen-check.result }} }`、`run: test "$REGEN_RESULT" = "success"`) を足す (正例)、(xix) (xviii) の専用 step に `if: github.event_name == 'push'` を足す、(xx) 共通 fixture の集約の `run:` を `test "${{ needs.regen-check.result }}" = "success"` にする (env はそのまま)、(xxi) 集約に参照しない step (`if: ${{ always() }}`、`env: { NEEDS_JSON: ${{ toJSON(needs) }} }`、`run: exit 0`) を足す (正例)、(xxii) 共通 fixture の集約の step に `shell: sh` を足す、(xxiii) 集約の step に `continue-on-error: true` を足す、(xxiv) 集約 job に `continue-on-error: true` を足す、(xxvi) 集約の `run:` を `test -n "$GITHUB_RUN_ID" && test "$REGEN_RESULT" = "success"` にする (GitHub の既定の環境変数に依存する)。続けて env に literal `GITHUB_RUN_ID: fixture-run` を明示する (正例)、(xxv) 集約の `run:` を 2 行にし、`test "$CLASSIFY_RESULT" = "success" && test "$REGEN_RESULT" = "success"` の次の行に `echo done` を置く (`runScript` は script と env を記録し、同じ script を `bash` (`-e` なし) でも実行して比べる) ((xviii)〜(xxvi) は 2026-12-04 改訂、#2159) | (i)(viii)(xv) 違反 0 (集約の script を `REGEN_RESULT=failure`・`CLASSIFY_RESULT=success` で実行すると終了値 1、成功側の対照として全 `success` で実行すると終了値 0。`runScript` の呼び出しは失敗側・成功側の順に 2 回)。(ii) `derived-ci-missing`。(iii) `derived-ci-write-mode` と `derived-ci-missing` の両方。(iv)(v) `derived-ci-continue-on-error`。(vi) `derived-ci-skippable`。(vii) `derived-ci-not-required`。(ix)(x) `derived-ci-swallowed`。(xi) `derived-ci-aggregate-ignores` だけ (`passes-on-failure` は抑制されて出ない)。(xii) `derived-ci-aggregate-passes-on-failure` だけ。(xiii) `derived-ci-aggregate-passes-on-failure` だけ (literal の `CLASSIFY_RESULT` を保持するので script は `REGEN_RESULT=failure` でも exit 0 になる)。(xiv) `derived-ci-unsupported-expression` だけ (script を実行しない)。(xvi) `derived-ci-partial` だけ (全 entry を検査しない check を通さない)。(xvii) `derived-ci-multiple-check` だけ (分割した check の一部だけが失敗しても集約が通る配線を、各 job の独立な失敗の検査ではなく「1 本に限る」で排除する)。(xviii)(xxi) 違反 0 で、`runScript` の呼び出しは専用 step または共通 step の失敗側・成功側の 2 回だけ (式を持つ参照 step と参照しない step は実行しない)。(xix)(xx) `derived-ci-unsupported-expression` だけ (評価可能な step が無く、式を持つ参照 step がある。script を実行しない)。(xxii) `derived-ci-aggregate-passes-on-failure` だけ (shell を上書きした step は評価可能でない)。(xxiii)(xxiv) `derived-ci-aggregate-passes-on-failure` だけ (`continue-on-error` を持つ集約の step・job では評価可能な step が無い。script を実行しない)。(xxvi) `derived-ci-aggregate-fails-on-success` だけ (成功側でも 0 以外。env を明示した正例は違反 0)。(xxv) 違反 0。`runScript` は失敗側・成功側の 2 回呼ばれ、失敗側の `bash -e` での終了値は 1 (`-e` なしの `bash` では 0 になる。`-e` を外した `runScript` では `derived-ci-aggregate-passes-on-failure` になる) | step の存在だけで「CI が fail する」と見なさない。`continue-on-error` や `if` で失敗が伝わらない配線を通さない。集約に繋がっていない job、結果を参照しない集約、結果を参照しても使わない集約 (`echo` だけ) を通さない。literal の env を取り除いて、他の変数の未設定による早期失敗で偽の合格にしない。解釈できない式を黙って実行しない。評価可能な step を `if:` で実行しないまま通さない。`run:` 本文の式を bash の展開エラーで「落ちる」と取り違えない。集約の参照しない step の式で、正しい配線を違反にしない。Red の段階から判定できる (実 repo を読まない) |
| `CANDIDATE-U-DERIVE-028` | **環境・時刻・乱数の不変** (L6 §4)。(a) `planRegenerate` を、`process.env` の `TZ` / `LANG` / `USER` / `HOME` を変え、`process.cwd()` を変え、`Date` を異なる時刻に固定して 3 通りで呼ぶ。(b) `src/derive/regenerate.ts` の import と識別子を構文解析する | (a) 3 通りとも出力 (X のリテラルと)、`source_digest`、`findings` が完全に同じ。(b) `process.env`、`process.cwd`、`node:os`、`Date`、`Math.random`、`crypto.randomUUID` への参照が 0 | 環境変数・cwd・時刻・乱数を本文に埋める実装 (同じ環境の 2 回実行では見えない) を殺す |
| `CANDIDATE-U-DERIVE-029` | **digest の独立検証** (L6 §3 の式)。例 F について (i) `source_digest` がリテラル `335e4147…3764`、(ii) generator を `ac-coverage@2` にすると `c6e1d9b4…fa78`、(iii) source の path を `docs/acceptance2.md` にすると `9771a62c…348d`、(iv) source 1 件を足す (path 昇順で並べた連結が変わる)、(v) 登録簿の `sources` の記載順を逆にしても (i) と同じ | (i)〜(v) の記述どおり。(ii)(iii) は (i) と異なる | generator の版を digest に入れない実装 (source が変わるときだけ digest が変わる実装) を殺す。path (rename) を入れない実装を殺す。順序依存を殺す |

## 5. 変異 (mutation) と oracle の対応

| 変異 (誤った実装) | 殺す oracle |
| --- | --- |
| 差分があっても pass にする (比較をしない) | 002、003、005、007 |
| 期待値を被検関数から作り、自己一致で pass にする | 001、029 |
| 正規化 (空白・改行・空行) した比較で通す | 003 |
| 印の `source_digest` だけで stale を判定する | 004、005 |
| digest に generator の版・path を入れない、順序に依存する | 029、019 |
| 手書きの (印の無い) output を write が上書きする | 008、014 |
| 壊れた登録簿で、正常な entry だけ書く | 008、009、012、013、020 |
| entry ごとに実行方法を許す・別名や追加の書き込み command を許す | 009、010 |
| `dev/scripts/` や workflow の generator 直接呼び出しを見逃す、`regenerate` を通る呼び出しを落とす、通常の command を誤検出する | 010、011 |
| repo の外・runtime の状態に書く | 012、021 |
| 印が無い・先頭 5 行の外・`編集禁止` 欠落を受け付ける | 014 |
| 出自 (id / generator / digest / v1) の欠落・不一致を受け付ける、v2 や id 欠落を印なしと取り違える | 015、016 |
| 印に sources を載せる、FR-084 が探す marker の形を崩す | 017 |
| 登録簿に無い派生物を見逃す、引用だけの文書を誤検出する | 018 |
| 並べ替えが locale 依存、入力順・OS の改行で出力が変わる | 019 |
| 環境変数・cwd・時刻・乱数を出力に埋める | 028 |
| 非決定な generator を書き込む | 020 |
| `--check` が書く、source や git に触れる | 007、021 |
| 差分ありを 0 で返す、使い方の誤りを 1 と混ぜる | 022 |
| `isDerivedFile` が印だけ、または登録簿だけを見る | 023 |
| 末尾の改行が一定でなく autofix と往復する | 024 |
| CI の step の存在だけを見て、失敗が伝わらない配線 (`continue-on-error`、`if`、集約に未接続、結果の未参照、参照しても使わない集約、`\|\| true`) を通す、CI が書き込みの `regenerate` を呼ぶ | 027 |
| 集約の検査を参照 step に絞らず、参照しない step の式で正しい配線を違反にする、評価可能な step が実行されないまま通す、`run:` 本文の式・shell の上書き・集約の step / job の `continue-on-error` を見逃す、`runScript` が `-e` なしで最後の行の終了値だけを見る、環境の欠落による失敗を伝播と取り違える (成功側の対照が無い) | 027 (xviii)〜(xxvi)、025 (d) |
| 実 repo の登録簿・手編集の検知が壊れる | 025 |
| `--only` が登録簿の検査を飛ばす | 026 |

## 6. Red の判定の形

- 001〜024、026〜029 は純粋関数と fake の `RegenerateIo` の unit test (027 は workflow の YAML text を入力にする純粋関数)。実装前は module 不在で fail する (Red)。025 は Green 後に有効化する (登録簿と workflow の step が Green PR で入るため)。023 の (c) は、FR-084 の L6 が D と和集合の対象外判定を取り込む PR の merge 後に有効化する (それまで skip)。
- AC-096 の合格条件「(a) 再生成すると差分が出て CI が fail する」は 002・003・027、「(b) 1 本に定まらなければ受け付けない」は 009・010・011、「(c) 派生物として受け付けない」は 014・015・016 の assertion で判定する。

---
title: "L7 L8 食い違い register とリリース前 gate テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/l8-discrepancy-register.md
status: confirmed
created: 2026-12-10
issue: 2481
owner: PM
---

# L8 食い違いの振り分け register とリリース前 gate テスト設計 (issue #2481)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/l8-discrepancy-register.md` である。共有の `L7-unit-test-design.md` には行を足さない。本書は oracle を `CANDIDATE-U-DSR-001`〜`015` として宣言する (対応する test が main に入るまで接頭辞 `CANDIDATE-` を付ける。正式 ID への昇格は、test が main に入った後の別 PR で行う)。この宣言は実行済み・Green を主張しない。

## 2. UTV4-AC-080 の合格条件との対応

| 合格条件 (`ut-tdd-concept-v4-acceptance.md:150`) | oracle |
| --- | --- |
| (a) 食い違いが残り、振り分けの済んでいない L8 の gate を通す → deny | 003、004、012 |
| (b) 1 件の食い違いを 2 つの行き先へ振り分ける → deny | 005、006 |
| (c) 作者と同じ family が振り分けを判定する → deny | 007、008 |
| (d) 成熟度の段 | 対象外 (W0 で撤回) |
| 正常系・schema・fail-close の報告 | 001、002、009〜011、013〜015 |

## 3. fixtures

すべてメモリ上の parse 済みの値で作る使い捨ての入力 (014 の (c) と 015 だけが一時ディレクトリの repo を使う)。`dsr-ok` は 2 件 (author claude / triager codex、行き先は `fix_implementation` と `backfill_design`) を持つ基準の入力で、各 oracle は `dsr-ok` に**1 つだけ**変更を加えた入力を使う。

## 4. oracle

| ID | 入力 | 期待 | 反例 (検出したい誤実装) |
| --- | --- | --- | --- |
| `CANDIDATE-U-DSR-001` | `dsr-ok` | `ok` は true、`findings` は空、`count` は 2 | 正しい入力で finding を出す |
| `CANDIDATE-U-DSR-002` | `discrepancies: []` | `ok` は true、`count` は 0 (食い違い 0 件は通る) | 0 件を gate 違反にする |
| `CANDIDATE-U-DSR-003` | 1 件の `disposition` を `pending` にする | `dr.unresolved:<id>` を含む。`ok` は false | 未振り分けのまま gate を通す |
| `CANDIDATE-U-DSR-004` | 4 値の enum (`pending` 以外の 3 値) を全件に使った入力 | finding なし | 正当な行き先を unresolved にする |
| `CANDIDATE-U-DSR-005` | 1 件の `disposition` を配列 `[fix_implementation, backfill_design]` にする | `dr.multiple_destinations:<id>` を含む。`dr.schema_invalid` は出ない (L6 §3: 複数の行き先を示す値は schema を通る) | 配列の先頭だけを見て通す / 配列を型違いとして schema_invalid にする |
| `CANDIDATE-U-DSR-006` | 1 件の `disposition` を `fix_implementation,backfill_design` (複合文字列) にする | `dr.multiple_destinations:<id>` を含む。`dr.schema_invalid` ではない | 複合値を未知の値として `dr.schema_invalid` に倒す / 別の finding に埋もれさせる |
| `CANDIDATE-U-DSR-007` | 1 件の `triager_family` を `author_family` と同じにする | `dr.same_family_triage:<id>` を含む | 作者と同じ family の判定を受理する |
| `CANDIDATE-U-DSR-008` | (a) 振り分け済みの行から `triager_family` を除く。(b) `pending` の行で `triager_family` が `author_family` と同じ | (a) `dr.triager_missing:<id>`。(b) `dr.unresolved:<id>` だけで `dr.same_family_triage` は出ない | 判定者の無い振り分けを通す / 未振り分けの行に family の検査を重ねて原因を隠す |
| `CANDIDATE-U-DSR-009` | 同じ `id` を 2 件にする | `dr.duplicate_id:<id>` を含む | 重複を後勝ちにする |
| `CANDIDATE-U-DSR-010` | (a) `schema_version` を別の値にする。(b) `discrepancies` を文字列にする。(c) 行に未知の key を足す。(d) `disposition` を enum 外の値 (`ignore`) にする。(e) `author_family` を enum 外 (`gemini`) にする。(f) `disposition` を要素に enum 外が混ざる複合 (`ignore,backfill_design`、縦棒区切りの `ignore|backfill_design`) にする | どれも `dr.schema_invalid` を含み、他の検査の finding は出ない。例外を投げない | 不正な入力で例外を投げる / schema の不正を他の finding に混ぜる |
| `CANDIDATE-U-DSR-011` | (a) `unresolved`・`multiple_destinations`・`same_family_triage` が別々の 3 件に出る入力。(b) `discrepancies` の並びを変えた同じ入力 | (a) 3 件の finding を全て返す (最初の 1 件で止めない)。(b) 出力は同一で入力は不変。`findings` は辞書順 | 最初の finding で止める / 入力を書き換える / 並び順で結果が変わる |
| `CANDIDATE-U-DSR-012` | gate の判定 (`ok`) を、全件振り分け済みの入力と、1 件だけ `pending` の入力で比べる | 前者は true、後者は false (リリース前 gate は未振り分け 1 件で fail) | 件数の多数決や割合で通す |
| `CANDIDATE-U-DSR-013` | `register` に `null`・配列・文字列を渡す | `dr.schema_invalid` を含み、例外を投げない | 入力の型を仮定して落ちる |
| `CANDIDATE-U-DSR-014` | `loadDiscrepancyRegister` を、(a) 正しい repo、(b) file が無い repo、(c) YAML として不正な file で呼ぶ | (a) 値を返す。(b)(c) `DiscrepancyRegisterUnreadable` を投げる。(a) で読んだ file は `dev/docs/process/l8-discrepancy-register.yaml` だけ | 読めないのに空の register を返す (silent green) / 他の file を読む |
| `CANDIDATE-U-DSR-015` | doctor check `l8-discrepancy-gate` を、(a) 実 repo、(b) finding が出る register、(c) register の file が無い repo で実行する | (a) `ok: true` で `l8-discrepancy-gate - ok:` の 1 行。(b) finding ごとに `l8-discrepancy-gate - violation:` で `ok: false`。(c) `l8-discrepancy-gate - violation: register could not be read` で `ok: false`。check は `check-definition-groups` の full group に登録され、`FULL_DOCTOR_OUTPUT_IDS` に含まれる | 読めないのに pass する / check を登録しない |

## 5. 範囲と実行

- 001〜013 は純関数の fixture テストで、file も git もネットワークも使わない。014 と 015 の (b)(c) は一時ディレクトリの repo、015 の (a) は実 file を読む。
- 実行環境による分岐 (`skipIf` など、win32 を除く分岐) は置かない。
- Red の段階で `it.fails` にしたとき、反例の実装が緑になってはならない。

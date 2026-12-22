---
title: "L7 Codex model series resolution test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/codex-model-series-resolution.md
status: draft
updated: 2026-12-22
issue: 2939
owner: PM
---

# Codex モデルの系列指定と最新世代への解決 テスト設計 (Issue #2939)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/codex-model-series-resolution.md` である。本書は候補の oracle `CANDIDATE-U-CXSER-001`〜`020` を記録する。正式 ID への昇格は、引用する test が main に入った後の docs PR で行う。

## 2. fixture

- 実 Codex CLI、実ネットワーク、実 `~/.codex` は使わない。一覧の取得、cache、保存先、時計は port の差し替えで渡す。
- 一覧 A (最新): L6 §2 の実測と同じ構成。`gpt-6.3-astra`、`gpt-6.2-astra`、`gpt-6.2-sol`、`gpt-6.1-sol`、`gpt-6.1-terra`、`gpt-6-luna`、`gpt-5.6-luna` を表示、`gpt-5.6-sol`、`gpt-reserve`、`codex-auto-review` を非表示とする。
- 一覧 B (同梱): Sol の最新が `gpt-6.1-sol`、Astra の最新が `gpt-6-astra` の古い一覧とする。
- 起動の観測は、stub の provider が受けた引数で行う。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-CXSER-001` | ID の解析 | 入力: `gpt-6.2-sol`、`gpt-6-luna`、`gpt-reserve`、`codex-auto-review`、`gpt-6-sol-preview`、`gpt-6-toString`、空文字。期待: 前の 2 つだけが系列と版を返す。反例: 部分一致で系列を拾う実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-002` | 版の比較 | 入力: 同じ系列の `6`、`6.2`、`6.3`、`6.9`、`6.10` を順不同で並べた一覧。期待: `6.10` を選び、それを除くと `6.9`、`6.3`、`6.2`、`6` の順に選ぶ。反例: 小数や文字列で比べる実装、`priority` の順で選ぶ実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-003` | 4 系列の解決 | 入力: 一覧 A。期待: astra、sol、terra、luna が順に `gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna` になる。一覧に `gpt-7-luna` を足すと、コードを変えずに luna がそれになる。反例: 世代を固定した実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-004` | 非表示と提供終了 | 入力: 最大の版が (a) 非表示、(b) `visibility` 無し、(c) `retirement_at` が現在以前、(d) `retirement_at` が未来。期待: (a)〜(c) は次の版、(d) はその ID を選ぶ。反例: 表示の有無や終了日を見ない実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-005` | 鮮度の判定 | 入力: 一覧 A の出力に対し、cache が (a) 10 分以内で同じ集合、(b) 10 分より古い、(c) 集合が違う、(d) 無い、(e) JSON 不正。期待: (a) だけが `refreshed`、他は `unverified`。反例: 終了コード 0 を最新とみなす実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-006` | 最新を確かめられないとき | 入力: 出力は一覧 B で `unverified`、最後の解決結果は `gpt-6.2-sol`。期待: `gpt-6.2-sol` で続け、stderr に ID と最後の解決時刻が出て、保存済みの記録は変わらない。最後の解決結果が無ければ `gpt-6.1-sol` で続ける。反例: 古い一覧へ後退する実装、記録を古い値で上書きする実装、黙って続ける実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-007` | 最後の解決結果が使えないとき | 入力: `unverified` で、最後の解決結果の ID が今回の出力では非表示または提供終了。期待: その ID を使わず、今回の候補の最大を使う。反例: 記録を無条件に優先する実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-008` | 系列が一覧に無い | 入力: `refreshed` の一覧から sol をすべて除き、最後の解決結果には sol がある。期待: `codex_model_series_not_listed` で止まり、provider は起動しない。反例: 別系列へ替える実装、古い記録へ戻る実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-009` | 一覧を取れない | 入力: 取得が (a) 非 0 終了、(b) 時間切れ、(c) JSON 不正。それぞれ最後の解決結果の有無を組み合わせる。期待: 有れば `unverified` で続け、無ければ `codex_model_list_unavailable` で止まる。反例: 例外で落ちる実装、固定の ID で続ける実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-010` | 最後の解決結果の保存 | 入力: `refreshed` の解決、壊れた保存 file、書き込みの失敗。期待: git common dir の下に保存され、別の worktree から読める。壊れた file は無い扱いになり、書き込みの失敗で委譲は止まらない。反例: worktree ごとに保存する実装。レベル: integration。 |
| `CANDIDATE-U-CXSER-011` | 1 要求 1 ID | 入力: review の委譲を `--execute` で実行し、取得の port は 2 回目以降に別の世代を返す。期待: 取得は 1 回で、provider の引数、attempt、verdict の metadata、receipt、audit がすべて同じ世代付き ID になる。反例: 段階ごとに解決し直す実装、系列名を記録する実装。レベル: integration。 |
| `CANDIDATE-U-CXSER-012` | 起動経路の網羅 | 入力: worker の委譲、review の委譲、advisor の一次と fallback、`task route`、live review の consume。期待: Codex を起動する経路はどれも解決後の ID を引数に持つ。系列名のまま `buildAdapterPlan` に `execute` で渡すと `codex_model_unresolved` になる。反例: 解決を通らない経路が残る実装。レベル: integration。 |
| `CANDIDATE-U-CXSER-013` | dry-run | 入力: `--execute` 無しの委譲と advisor。期待: 取得の port は呼ばれず、系列名と未解決の表示が出る。反例: dry-run で CLI を起動する実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-014` | 明示の `--model` | 入力: 解決結果が `gpt-6.2-sol` のとき、判断ゲート role に `gpt-6.2-sol`、`gpt-6.1-sol`、`gpt-7-luna`、`terra`、`astra` を渡す。worker に `gpt-6.1-sol` を渡す。期待: 1 つ目と `astra` は通り、`gpt-6.1-sol` は `reviewer_model_not_latest`、luna と terra は `reviewer_model_below_floor`。worker はそのまま通る。解決できないとき、判断ゲート role の世代付き ID は拒否される。反例: 系列をまたいで版を比べる実装、旧世代の reviewer を通す実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-015` | 過去の ID | 入力: `gpt-6.1-sol` と `gpt-5.6-sol` を、rank、下限、author model の検査、curation ledger の検証に渡す。期待: どちらも `sol` として有効で、`gpt-6-luna` は ledger と下限で拒否、`gpt-reserve` は未知として拒否される。反例: 現行の ID だけを通す実装、`gpt-` で始まれば通す実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-016` | author model の導出 | 入力: 同じ head に (a) `gpt-6.1-sol` と `gpt-6.2-sol`、(b) `gpt-6.2-sol` と `gpt-6-luna` の記録。期待: (a) は `gpt-6.2-sol`、(b) は `review_author_model_record_ambiguous`。反例: 世代の違いで止まる実装、系列の違いを見逃す実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-017` | tier と family の分離 | 入力: author が Fable、Opus、astra、sol、terra、luna。期待: reviewer は順に sol、sol、選べない (`reviewer_model_unselectable`)、Fable、Opus、Opus。同じ family の reviewer は拒否される。反例: Astra の成果物を下位の reviewer に回す実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-018` | effort | 入力: 両 family の全モデルの既定と、`escalateShallowResponse` の連鎖。期待: 既定はすべて `middle`、次は `high`、その次は L6 §6.1 の表の相手の `middle`。どのモデルから始めても連鎖は有限で終わり、`xhigh` は現れない。Codex の引数は `model_reasoning_effort=medium`、Claude は `medium`。UI/UX の intent だけ `xhigh`。反例: 一部のモデルに low や high の既定が残る実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-019` | 価格 | 入力: 価格表に無い `gpt-6.2-sol` の使用量。期待: 費用は `null` で、`gpt-6.1-sol` の単価を使わない。反例: 系列で単価を引く実装。レベル: unit。 |
| `CANDIDATE-U-CXSER-020` | 世代固定の再混入 | 入力: L6 §8 の対象を走査し、さらに各対象の写しに `gpt-6.2-sol` を 1 つ入れる。期待: 現物は違反 0、写しはそれぞれ失敗する。系列の表に 1 行足すと、rank、ラダー、`--model` の受理がその系列にも効く。役割の表の `frontier` を 1 行変えると、review、advisor、引き上げ先がすべて変わる。反例: 対象の一部しか見ない検査、系列を別の場所に列挙する実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `tests/model-id-ssot.test.ts`、`tests/model-id-ssot-drift.test.ts` | 値が系列名になる。drift の対象を L6 §8 まで広げる |
| `tests/delegation-routing.test.ts`、`tests/live-review-reviewer-selection.test.ts` | effort の既定と、系列での選定に合わせて期待値を改める |
| `tests/memory-curation-ledger.test.ts` | 過去の ledger が有効なままであることの回帰 |

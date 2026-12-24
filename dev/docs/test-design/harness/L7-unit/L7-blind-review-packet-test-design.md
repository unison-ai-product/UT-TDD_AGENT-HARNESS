---
title: "L7 blind review packet test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/blind-review-packet.md
status: confirmed
updated: 2026-12-23
issue: 2480
owner: PM
---

# blind review の packet 生成と反証の検査 テスト設計 (issue #2480)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/blind-review-packet.md` の §4 方式、§5 不変条件、§6 単体契約である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書は候補の oracle `CANDIDATE-U-BLPKT-001`〜`020` を記録する。正式 ID `U-BLPKT-*` への昇格は、citing test が main に入った後の docs PR で行う。

## 2. fixture

- 純粋関数の test であり、実 repo・実ネットワーク・実 provider CLI は使わない。
- 抽出の入力は文字列のログ、packet の入力は object literal、tier の入力は `MODEL_IDS` の model 文字列を使う。
- 配線 (008) は `validCrossReviewSource` に最小の `ReviewReceiptSource` を組んで渡す。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-BLPKT-001` | 自由欄が入らない | 入力: `{ diff, oracle, exactHead, claim: "x" }` と `{ diff, oracle }` (鍵が足りない)。期待: どちらも `blind_packet_free_field` で拒否され、reason に `claim` の鍵名は出るが値 `x` は出ない。反例: 余分な鍵を黙って捨てる実装、値を reason に出す実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-002` | packet の中身 | 入力: 正しい 3 項目。期待: 本文に 3 項目の値が含まれる。空の diff / oracle は `blind_packet_input_empty`、16 進でない head は `blind_packet_head_invalid`。固定部分に行頭 `ATTACK:` / `VERDICT:` が無い。反例: 本文に author 識別を足す実装、行頭の `VERDICT:` を持つ実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-003` | ATTACK 行の計数 | 入力: 行頭 `ATTACK: a`、`ATTACK:` (空)、字下げ `    ATTACK: b`、`ATTACK: c` を含むログ。期待: `attackTrials` は 2。反例: 字下げや空の行を数える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-004` | 反証 0 件の PASS を降格 | 入力: `VERDICT: PASS` で `ATTACK:` 行が無い抽出結果。期待: `applyAttackDemotion` が `PASS-WEAK` を返し、入力 object は変わらない。反例: PASS のまま返す実装、入力を書き換える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-005` | 降格しない場合 | 入力: (a) `ATTACK:` 1 件の PASS、(b) PASS-WEAK、(c) FLAG (`attackTrials` 0)。期待: いずれも verdict は不変。反例: FLAG や PASS-WEAK を別の値へ変える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-006` | tier の比較 | 入力: `reviewerTierAtLeastAuthor(authorModel, reviewerModel)` に (author, reviewer) の順で (fable, fable)、(fable, opus)、(luna, sol)、(sol, luna)、(opus, 未知の model)、(`toString`, `toString`)、(`__proto__`, `__proto__`)、(`toString`, opus)、(opus, `constructor`) を渡す。期待: 順に true、false、true、false、false、false、false、false、false。rank は fable/sol=4、opus=3、luna=2。反例: 未知を通す実装、継承キーを rank として扱う実装 (own property でなければ未知)、族をまたぐ比較を除外する実装、引数の順を逆に読む実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-007` | 入口の検査 | 入力 (author は codex、検査順は族分離、model の下限、tier): (a) `reviewerAdmissionDenial` で reviewer が claude sonnet、authorModel が sol。(b) reviewer が opus、authorModel が sol。(c) reviewer が fable、authorModel が sol。(d) reviewer が opus、authorModel が luna。(e) authorModel なし。(f) `reviewAdmissionDenial` の lane が `blind-review` で authorModel なし、または未知 (`toString`)。期待: (a) `reviewer_model_below_floor` (tier の比較より先)、(b) `reviewer_tier_below_author`、(c) と (d) は undefined (成功例)、(e) は従来の結果、(f) は `review_author_model_required` と `reviewer_tier_below_author`。反例: blind-review で authorModel の不在を通す実装 (本番の呼び出し元が渡さず検査が働かない)、未指定でも拒否する実装 (blind-review 以外)。レベル: unit。 |
| `CANDIDATE-U-BLPKT-008` | attackTrials の配線 | 入力: 有効な `ReviewReceiptSource` の `attackTrials` に、(a) 降格した PASS-WEAK の抽出結果 (0)、(b) 反証 1 件の PASS の抽出結果 (1) をそれぞれ渡す。期待: (a) は `validCrossReviewSource` が false、(b) は true。反例: 降格しても true になる実装、閾値を変える実装。配線の判断は L6 §4.4。レベル: unit。 |
| `CANDIDATE-U-BLPKT-009` | 既存規則の不変 | 入力: `VERDICT: FLAG` の後に `ATTACK:` 行があり `FINDING:` が無いログ、`VERDICT: PASS` の後に `FINDING:` があるログ。期待: `flag_without_findings` と `findings_on_pass` のまま。反例: `ATTACK:` 行で FLAG が成立する実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-010` | live の author model の出どころ | 入力: authorModel を持つ persisted request と envelope で `consumeLiveReview` を実行する。期待: `runReview` の args に `--review-author-model=<request の authorModel>` が入り、固定値 (luna) は入らない。authorModel の無い request では `review_author_model_required` で止まり `runReview` は呼ばれない。反例: 固定値・仮定値を渡す実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-011` | reviewer の選定 | 入力: `selectReviewerModel` に (codex, sol)、(codex, luna)、(claude, fable)、(claude, opus)、(claude, 未知) を渡し、consume の args を観測する。期待: 順に fable、opus、sol、sol、undefined。consume は選定結果を `--model` で渡す。反例: lane の既定 (opus) をそのまま使う実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-012` | Sol 著への opus | 入力: authorModel が sol で reviewer の model を opus に明示した `reviewerAdmissionDenial`。期待: `reviewer_tier_below_author`。反例: authorModel を見ない実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-013` | family の不一致 | 入力: authorFamily が codex で authorModel が claude の model。期待: `review_author_model_family_mismatch` で拒否する。反例: family を検査しない実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-014` | 複数 model の最上位 | 入力: `highestRankModel` に (luna, sol)、(sol, luna)、(opus, fable)、(fable, opus)、(luna, 未知)、(未知, sol)。期待: sol、sol、fable、fable、undefined、undefined。最大の rank が先頭にあるケース ((sol, luna)、(fable, opus)) と末尾にあるケースの両方を持つ。反例: 先頭や最後を返す実装、未知を無視する実装、未知を拒否して末尾を返す実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-015` | 利用上限で降格しない | 入力: `runReview` が最初の呼び出しで失敗を返す consume。期待: `runReview` は 1 回だけ呼ばれ、model は選定結果 (fable) のまま、失敗がそのまま返る。opus での再実行は無い。反例: 失敗時に別の model で再試行する実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-016` | 実経路での降格 | 入力: `projectReviewVerdict` に blind 系 role (`blind-reviewer`) の attestation と、`VERDICT: PASS` のみで `ATTACK:` 行が無い verdict file を渡す。同じ入力で ATTACK 行が 1 件ある場合も実行する。期待: 前者の receipt の verdict は `PASS-WEAK`、後者は `PASS`。receipt の鍵集合は変わらない。反例: 抽出値をそのまま記録する実装、`attackTrials` を receipt に足す実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-017` | blind 以外では降格しない | 入力: role が `blind` で始まらない (`reviewer`) の attestation と、ATTACK 行が無い `VERDICT: PASS` の verdict file。期待: receipt の verdict は `PASS` のまま。blind 系 role でも FLAG は降格で変わらない。反例: 全 role に降格を適用する実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-018` | blind role の出力契約 | 入力: `reviewOutputContract` に role `blind-reviewer` と `reviewer` を渡す。期待: blind の契約は行頭 `ATTACK:` の行で実際に試した反証を書く指示と、試みなかった PASS が PASS-WEAK になる旨と、字下げした `ATTACK:` の例を含む。`reviewer` の契約と role を渡さない契約は、どちらも通常の契約本文を固定した test fixture (`dev/tests/fixtures/review-output-contract-non-blind.txt`、同じ verdict file path を埋め込んだもの) と byte 単位で一致し、`ATTACK` を含まない。通常の契約本文は、`U-REFACTORGATE-055` が求める共通の指示 (`REFACTOR:` の指示と 5 種の値、`dev/docs/governance/coding-rules.md` への参照) を含む。比較先を変更後の同じ関数の出力にせず、fixture を関数の出力から自動で作り直さない (両方を同時に変える変更を検出するため)。反例: 全 role に `ATTACK:` の指示を足す実装、例を行頭に置く実装、非 blind の契約も一緒に書き換える実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-019` | 契約の echo は反証に数えない | 入力: blind の契約の本文と、その後に `VERDICT: PASS` だけを書いた verdict file を `projectReviewVerdict` (role `blind-reviewer`) に渡す。期待: 契約本文の `extractAttackTrials` は 0、receipt の verdict は `PASS-WEAK`。反例: 契約の例を行頭に置き echo で反証 1 件になる実装。レベル: unit。 |
| `CANDIDATE-U-BLPKT-020` | 契約の例の round-trip | 入力: `reviewOutputContractExample("blind-reviewer")` (dedent 済みの例)。期待: 例は行頭 `ATTACK:` の行を 1 件持つ。例全体の `extractRoleVerdict(..., "blind-reviewer")` は `{ ok: true, value: { verdict: "FLAG", blockingFindings: ["blocking finding summary"] } }` と一致する (2 つの parser の一致だけでは判定しない。両方が失敗する例も通さないため)。例の `ATTACK:` 行に `VERDICT: PASS` を続けたログは `extractRoleVerdict` で ok かつ PASS のまま。反例: parser が受理しない書式 (型の無い `FINDING:` 等) を例に示す実装。レベル: unit。 |

## 4. 既存テストとの関係

| 既存 | 関係 |
|---|---|
| `dev/tests/review-verdict-contract.test.ts` | `extractVerdict` の既存 case は不変。`attackTrials` の追加で退行しないことを確認する |
| `dev/tests/agent-guard-delegation-boundary.test.ts` の `U-AGBOUND-036` | model の下限の検査。本書は author との比較を足し、下限の検査は変えない |
| `dev/tests/review-request-admission.test.ts` | `reviewerAdmissionDenial` の既存 case。`authorModel` 無しの挙動が不変であることを確認する |

---
title: "L7 PoC merge admission test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
owner: PM
pair_artifact: docs/design/harness/L6-function-design/poc-merge-admission.md
created: 2026-12-15
issue: 2470
---

# PoC の成果物を main へ merge する条件 テスト設計 (Issue #2470、AC-027)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/poc-merge-admission.md` である。本書はその §2 対象の判定、§4 判定記録、§5 判定、§6 `runPrMerge` への組み込みを検証する oracle を定義する。

この pair-freeze では候補 ID (`CANDIDATE-U-POCADM-*`) だけを宣言する。実装は設計書保護 gate の順序で入れる: Red のテスト (`it.fails`) を候補 ID で引用して入れ、正式 ID `U-POCADM-*` への昇格を src/ を含まない PR で入れ、実装 PR で Green にして Refactor を続ける。

## 2. fixture

- `parseDecisionRecord` と `evaluatePocMergeAdmission` は純粋関数なので、Issue 本文の文字列と `PocAdmissionFacts` を直接組んで渡す。実 repo も GitHub も使わない。
- adapter (`readPocAdmissionFacts`) は `execFileSync` を fake にして `gh pr view` / `gh issue view` の応答 (JSON 文字列) と例外を返させ、呼ばれた引数も記録する。
- `runPrMerge` の行は既存の `tests/review-merge-gate.test.ts` と同じ isolated fixture を使い、fake の `GhPrMergePorts` に `readPocAdmissionFacts` を足す。merge port が呼ばれた回数と `.ut-tdd/logs/review-merge-gate.jsonl` の receipt を観測する。
- 既定値: `headRef` = `feat/x`、`baseRef` = `main`、`linkedIssues` は PoC Issue (#10、`poc`、`closed`、`## 判定` 節に `結論: 採用` と `根拠: 実測した`) と production Issue (#11、ラベルなし、本文に行頭 `PoC: #10`) の 2 件。行ごとに 1 点だけ変える。

## 3. Candidate oracle matrix

「落とす mutation」は、その行の規則を 1 本だけ壊した変異である。行の oracle はその mutation で fail する。

### 3.1 判定記録 (L6 §4)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-001` | `## 判定` 節に `結論: 採用` と `根拠: 実測した` | `adopted: true` | 節の読取を削除する |
| `CANDIDATE-U-POCADM-002` | 結論が `不採用` / `保留` / `採用予定` (別ケース) | 各ケース `adopted: false` | 前方一致で `採用` を受理する |
| `CANDIDATE-U-POCADM-003` | `結論: 採用` で `根拠:` が空 / `根拠:` 行なし (別ケース) | 各ケース `adopted: false` | 根拠を見ない |
| `CANDIDATE-U-POCADM-004` | `結論: 採用` が `## 判定` 節の外 (別見出しの下) にだけある / 節なし (別ケース) | 各ケース `adopted: false` | 全行を候補にする |
| `CANDIDATE-U-POCADM-005` | `結論: 不採用` と `結論: 採用` の 2 行が節の中にある (順序を入れ替えた 2 ケースも) | どちらも `adopted: false` | 最初の行だけ / 最後の行だけを採る |

### 3.2 対象の判定と admission (L6 §2 / §5)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-006` | head `feat/x`、linked Issue に `poc` ラベル無し (PoC と無関係の PR) | `{ target: false, ok: true, reasons: [] }` | 全 PR を対象にする |
| `CANDIDATE-U-POCADM-007` | 既定値 (採用済み・production Issue あり) | `{ target: true, ok: true, reasons: [] }` | 合格を deny にする |
| `CANDIDATE-U-POCADM-008` | PoC Issue が `open` のまま / 結論が `保留` (別ケース) | 各ケース `poc_adoption_missing` | 採用前を通す (AC-027 (a)) |
| `CANDIDATE-U-POCADM-009` | production Issue 無し (linked は PoC Issue だけ) | `poc_production_issue_missing` | 別 Issue の有無を見ない (AC-027 (b)) |
| `CANDIDATE-U-POCADM-010` | production Issue の本文に `PoC: #99` (別の番号) / `PoC: #10` が行頭でなく文中 (別ケース) | 各ケース `poc_production_issue_missing` | 番号を照合しない / 行頭 anchor を外す |
| `CANDIDATE-U-POCADM-011` | `poc` ラベルを持つ 2 件の linked Issue。1 件目は採用済みで production Issue あり、2 件目は production Issue 無し (並べ替えた 2 ケースも) | どちらも `poc_production_issue_missing` | 最初の PoC Issue だけを見る |
| `CANDIDATE-U-POCADM-012` | head `poc/x`、base `main`。他の条件は既定値 | `poc_head_to_main` を含む | head の検査を削除する |
| `CANDIDATE-U-POCADM-013` | head `poc/x`、base `main`、PoC Issue 未採用 / production Issue 無し | reasons = `poc_adoption_missing`、`poc_head_to_main`、`poc_production_issue_missing` (昇順、1 回の判定で全部) | 最初の違反で止める / 並べ替えない |
| `CANDIDATE-U-POCADM-014` | head `refs/heads/poc/x` と `origin/poc/x` (別ケース)。base `main` | 各ケース `poc_head_to_main` | 正規化を外し接頭辞で迂回できる |

### 3.3 adapter (L6 §3 / §8)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-015` | PR 本文が `Closes #11` と `Refs #10`、`Refs #10` を重複して書く | `gh issue view` は 10 と 11 を 1 回ずつ。`linkedIssues` は 2 件 | 重複を除かない / 参照を 1 件で止める |
| `CANDIDATE-U-POCADM-016` | `gh issue view #10` が `HTTP 404` で throw (11 は成功) | `readPocAdmissionFacts` が throw する。一部だけを返さない | 読めた分だけで返す |
| `CANDIDATE-U-POCADM-017` | 応答の `labels` が配列でない / `state` が `open` / `closed` 以外 (別ケース) | 各ケース `invalid_response` で throw | 型検査を削除する |

### 3.4 `runPrMerge` への組み込み (L6 §6)

| ID | 入力 | 期待 | 落とす mutation |
|---|---|---|---|
| `CANDIDATE-U-POCADM-018` | review は `merge_ready`、PoC Issue が未採用 | DENY、merge port 0 回、`merge_intent` receipt なし、`merge_result` receipt の reason = `poc_adoption_missing` | admission を merge の判定に使わない (配線の欠落) |
| `CANDIDATE-U-POCADM-019` | `readPocAdmissionFacts` が throw / 既定値 (別ケース) | 前者は DENY `poc_admission_unavailable:<detail>`、merge port 0 回。後者は MERGED | 例外を握りつぶして対象外にする |
| `CANDIDATE-U-POCADM-020` | review が deny (`FLAG`)、かつ PoC Issue が未採用 | reason = review の token と `poc_adoption_missing` の和集合、昇順、`,` 区切り | review が deny のとき admission を呼ばない |

## 4. 既存 oracle との関係

`tests/github-ops-guard.test.ts` の `poc-no-main-merge` の行と `U-RVMG-*` は変えない。`runPrMerge` の fake port に `readPocAdmissionFacts` を足す必要があるため、既存テストの fixture は「対象でない」facts を返す既定の fake を持つ。これは fixture の追加であって oracle の改訂ではない。

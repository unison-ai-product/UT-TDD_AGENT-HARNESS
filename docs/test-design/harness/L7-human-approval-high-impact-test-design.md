---
title: "L7 human approval high impact test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/human-approval-high-impact.md
parent_doc: docs/design/harness/L6-function-design/human-approval-high-impact.md
status: confirmed
updated: 2026-12-11
issue: 2474
owner: PM
---

# 高影響の変更に対する人間 approve (exact HEAD 束縛) テスト設計 (issue #2474、UTV4-AC-001)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/human-approval-high-impact.md` (未実装の目標契約)。本書はその §2 高影響の判定、§3 設定、§4 人間 approve の証拠、§5 fail-close、§6 入力の置き換えを検証する oracle を定義する。共有の `L7-unit-test-design.md` には索引行を足さない。

候補 ID `CANDIDATE-U-HUMAPR-001`〜`012` を宣言する。正式 ID への昇格は、citing test が main に入った後の昇格 PR で 1:1 に行う。AC-071 (freeze 遷移) の oracle は本書に含めない (L6 §8)。

## 2. fixture

- `classifyHighImpact` / `evaluateHumanApproval` / `parseHighImpactConfig` は値を直接渡す純粋関数の入力で作る。
- `runPrMerge` の fixture は注入した `GhPrMergePorts` だけを使い、review は `merge_ready` になる既存の fixture を使う。`gh` と実 repo は読まない。`mergePullRequest` の呼び出し回数を記録する。
- reviews は `{ id, user: { login, type }, state, commit_id, submitted_at }` の配列を手で書く。

## 3. 候補行

| ID | 入力 | 期待 (oracle) |
|---|---|---|
| `CANDIDATE-U-HUMAPR-001` | rule.paths `[".github/workflows/**"]`。変更が (a) `.github/workflows/ci.yml` (b) `docs/readme.md` のみ (c) `src/a.ts` を `.github/workflows/x.yml` へ改名 (旧 path が一致) (d) 一致 path の削除 | (a) `highImpact: true` (b) `false` (c) `true` (d) `true`。反例: head 時点の path だけを見て (c) (d) を通す |
| `CANDIDATE-U-HUMAPR-002` | 変更は rule に一致しない path のみ。ラベルが (a) `high-impact` (b) `High-Impact` (c) 無し | (a) `highImpact: true`、`viaLabel: true` (b) (c) は `false`。ラベルは完全一致 |
| `CANDIDATE-U-HUMAPR-003` | 変更 path が `ut-tdd.high-impact.json` のみ。rule.paths に含まれない | `highImpact: true` (設定ファイル自身は常に対象)。反例: 設定の書き換えで要求を外せる |
| `CANDIDATE-U-HUMAPR-004` | (positive) head `H1`。reviews に人間 `po` (type `User`、registry 内、author と別) の `APPROVED`、`commit_id: H1` | `ok: true`。`record` は approver `po`、headSha `H1`、source `github_review` |
| `CANDIDATE-U-HUMAPR-005` | (negative、stale) head `H2`。`po` の `APPROVED` は `commit_id: H1` のみ | `ok: false`、reasons に `high_impact_approval_stale_head`。反例: 先頭一致・祖先・最新 review の commit を無視して通す |
| `CANDIDATE-U-HUMAPR-006` | (negative、bot) `APPROVED`、`commit_id` 一致で、(a) type `Bot` (b) login が `x[bot]` (c) type `User` だが registry に無い login | すべて `ok: false`、reasons に `high_impact_approver_not_human` |
| `CANDIDATE-U-HUMAPR-007` | (negative、自己 approve) author `po`、reviews は `po` の `APPROVED` (commit 一致、registry 内)。(b) login の大文字小文字違い `PO` | `ok: false`、`high_impact_self_approval`。(b) も同じ |
| `CANDIDATE-U-HUMAPR-008` | 同じ reviewer `po` の review が時系列で `APPROVED` (H) → `CHANGES_REQUESTED`、(b) `APPROVED` → `DISMISSED`、(c) `CHANGES_REQUESTED` → `APPROVED` (H)。配列は新しい順・古い順の両方で与える | (a) (b) は `ok: false` (`high_impact_approval_missing`) (c) は `ok: true`。配列の並びに依存しない。同時刻は `id` の大きい方が最新 |
| `CANDIDATE-U-HUMAPR-009` | 複数の候補が別々の理由で外れる: stale の人間、bot の同 head、self (author) の同 head、が同時に存在。reviews 0 件の fixture も用意する | 理由は 3 件すべてが重複なしで出る (1 件目で止まらない、順序の入れ替えでも同じ集合)。0 件は `high_impact_approval_missing` のみ |
| `CANDIDATE-U-HUMAPR-010` | `parseHighImpactConfig` に (a) `null` (b) 有効 JSON (c) 壊れた JSON (d) `humanApprovers` が空配列 (e) `paths` が string 以外を含む (f) 余分な key | (a) `not_configured` (b) `ok` (c)〜(f) `invalid`。`invalid` は設定なしにしない |
| `CANDIDATE-U-HUMAPR-011` | `runPrMerge`。review は `merge_ready`。(a) 高影響で承認なし (b) 高影響で有効な承認 (c) 高影響でない PR で承認なし (d) 高影響で review 一覧の取得が例外 (e) 変更ファイルの取得が失敗 (f) 高影響で `readHumanApproval` ポートが無い (g) 設定ファイルの読み取りが失敗 | (a) `high_impact_approval_missing` で deny、`mergePullRequest` 呼び出し 0、intent receipt なし (b) merge 成功、receipt に approver・reviewId・headSha (c) 通る (非高影響は要求しない) (d) (f) `high_impact_approval_unreadable` で deny (e) `high_impact_files_unreadable` で deny (g) `high_impact_config_invalid` で deny。反例: 取得の失敗を「対象外」「承認あり」にする |
| `CANDIDATE-U-HUMAPR-012` | 入力の置き換え。(a) `evaluateGateReview` に `humanApproved: true` を渡す (b) `humanApproval` に `source` が `github_review` でない record (c) `headSha` が現在と異なる record (d) `ut-tdd issue mark-created --approved-by alice` | (a) 型で拒否され、真偽値では承認にならない (b) (c) は承認にならない (d) 自由文字列では `approved_by` を書かず失敗する。有効な `--approval-review` の fixture では record から書く |

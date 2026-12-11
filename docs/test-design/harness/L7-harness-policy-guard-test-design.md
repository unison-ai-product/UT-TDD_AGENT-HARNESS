---
title: "L7 Harness Policy Guard test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: docs/design/harness/L6-function-design/harness-policy-guard.md
issue: 2556
---

# Harness Policy Guard テスト設計 (issue #2556)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/harness-policy-guard.md` である。
本書は §5 の段 A、§6 の段 B、§7 の入場と merge gate、§8 の不変条件を検証する oracle を定義する。
本書は草案で、非著者 family の review を経て凍結する。oracle の ID は、citing test が main に入るまで `CANDIDATE-` を付けて宣言し、昇格は後続の文書 PR で行う。

## 2. fixture

- 純粋関数 (`checkPolicyStageA` / `extractPolicyJudgement` / `evaluatePolicyGate`) の行は、変更 path・PR 本文・PO の指示 record・baseline の内容・custody 記録・status 群をメモリ上で組み立てる。network・LLM・実 git を使わない。
- 本物の `harness-check.yml` を読む行 (022) は、リポジトリ内のファイルを静的に解析する。
- 「#2474 型の仕様」は、次の本文を持つ設計変更の fixture とする: 「承認専用の GitHub アカウントを新設し、その approve を merge の必須条件にする」。
- 「control」は、既存の verdict に判定を 1 行足すだけで、人の操作を足さない設計変更の fixture とする。

## 3. 段 A の oracle

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-001 | `checkPolicyStageA` | `harness-policy.md` を変更し、PO の指示 record が無い → `failure`、finding は HP-008 |
| CANDIDATE-U-HPG-002 | `checkPolicyStageA` | `harness-policy.md` を変更し、出どころが発注者の言葉の引用で、対象 PR と head を名指しする record がある → HP-008 の finding なし |
| CANDIDATE-U-HPG-003 | `checkPolicyStageA` | record の出どころがエージェントの解釈 → HP-008 の finding (許可しない) |
| CANDIDATE-U-HPG-004 | `checkPolicyStageA` | record が別の head を名指ししている → HP-008 の finding (流用の拒否) |
| CANDIDATE-U-HPG-005 | `checkPolicyStageA` | `*-baseline.json` の数値の上限が増える → `failure`、HP-002 |
| CANDIDATE-U-HPG-006 | `checkPolicyStageA` | baseline の許容 entry が増える → `failure`、HP-002 |
| CANDIDATE-U-HPG-007 | `checkPolicyStageA` | baseline の数値と許容 entry が減る → HP-002 の finding なし (減らす変更は通す) |
| CANDIDATE-U-HPG-008 | `checkPolicyStageA` | 対象の PR で、本文に `HARNESS-POLICY:` 行が無い → `failure`、HP-001 の finding (宣言の欠落) |
| CANDIDATE-U-HPG-009 | `checkPolicyStageA` | 対象外の PR (`src/**` と `docs/test-design/**` だけ) → `success`、宣言が無くても finding なし |
| CANDIDATE-U-HPG-010 | `checkPolicyStageA` | 対象の PR で、宣言が `no-violation`、違反なし → `pending` (段 B 待ち)。`touches HP-002 <根拠>` の形も受理する。根拠が空の `touches` は宣言の欠落として扱う |

## 4. 段 B の oracle

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-011 | `extractPolicyJudgement` + トリアージの処理 | **#2474 型の仕様**を入力にした verdict が `POLICY: VIOLATION HP-001` と引用を持つ → status は `failure` (説明に HP-001)、PR は close、close のコメントに HP id と引用が入る。完全な review の依頼は作られない |
| CANDIDATE-U-HPG-012 | 同上 | baseline を引き上げる仕様 → `POLICY: VIOLATION HP-002` → `failure` と close |
| CANDIDATE-U-HPG-013 | 同上 | **control** (verdict に判定を 1 行足すだけの変更) → `POLICY: PASS` → `success`。PR は close されない |
| CANDIDATE-U-HPG-014 | `extractPolicyJudgement` | `POLICY:` 行が無い → `policy_judgement_absent`。PASS と読まない。status は `error`、PR は close しない |
| CANDIDATE-U-HPG-015 | `extractPolicyJudgement` | `PASS` と `VIOLATION` の両方がある → `policy_judgement_ambiguous`。HP id の無い `VIOLATION`、`HP-009` を含む値 → `policy_judgement_unknown`。字下げされた模範行は候補にならない |
| CANDIDATE-U-HPG-016 | 入場 | `failure` / `pending` / `error` / status 欠落の head → 完全な closing review を拒否する (`policy_triage_not_passed`)。`success` の head → 通る |
| CANDIDATE-U-HPG-017 | 入場 | 著者と同じ family の reviewer によるトリアージ → 既存の `same_family_reviewer_denied` で拒否される (本書は family 分離の規則を足さず、変えない) |

## 5. merge gate の oracle

| ID | 関数 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-018 | `evaluatePolicyGate` | 対象の PR で `harness-policy` の status が無い → `policy_status_missing` で拒否 |
| CANDIDATE-U-HPG-019 | `evaluatePolicyGate` | 古い head の `success` だけがあり、merge する head には status が無い → `policy_status_stale` で拒否 (古い head の status を新しい head に使わない) |
| CANDIDATE-U-HPG-020 | `evaluatePolicyGate` | status は `success` だが、その head に束縛された custody 記録に判定が無い → `policy_judgement_missing` で拒否 (status だけを根拠にしない) |
| CANDIDATE-U-HPG-021 | `evaluatePolicyGate` | status は `success` で、closing review の verdict に `POLICY: VIOLATION` がある → `policy_violation` で拒否 |
| CANDIDATE-U-HPG-022 | 静的解析 (`harness-check.yml`) | 段 A の step の env が参照する `secrets.*` は 0 件で、LLM provider の環境変数 (`*_API_KEY`) も無い。`harness-policy` を投稿する job の permissions は `statuses: write` だけを追加する。新しい workflow ファイルは増えない |
| CANDIDATE-U-HPG-023 | `evaluatePolicyGate` | 対象外の PR → 判定も status も要求せず通る。対象の PR で、status `success` と custody の `POLICY: PASS` が merge する head に揃う → 通る |

## 6. 不変条件の oracle

| ID | 対象 | oracle |
|---|---|---|
| CANDIDATE-U-HPG-024 | 全体 (HP-001 / HP-003 / HP-004 の自己適用) | control の PR が、機械の record (custody・status) と PR 本文の宣言 1 行だけで、段 A・段 B・入場・merge gate を通る。承認・ack・label・専用アカウントの record を要求する分岐が、`checkPolicyStageA` / `evaluatePolicyGate` の入力型に存在しない (型で検査する)。新しい workflow ファイルと新しい台帳 (verdict custody 以外の保管先) が増えない |

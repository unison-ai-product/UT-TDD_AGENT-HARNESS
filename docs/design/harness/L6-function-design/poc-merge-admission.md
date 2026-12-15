---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_poc_merge_admission
pair_artifact: docs/test-design/harness/L7-poc-merge-admission-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-15
issue: 2470
---

> **L6 contract marker**: `evaluatePocMergeAdmission(facts: PocAdmissionFacts) => PocAdmissionDecision`、`parseDecisionRecord(issueBody: string) => DecisionRecord`、`readPocAdmissionFacts(pr: number, runGh: ExecFileSync) => PocAdmissionFacts` は unit-test 粒度の contract である。DbC は §8 にまとめる。oracle は `docs/test-design/harness/L7-poc-merge-admission-test-design.md` の `CANDIDATE-U-POCADM-001`〜`020` が固定する。本書は契約だけであり、実装は別の実装 PR (Red → Green → Refactor) で入れる。

# PoC の成果物を main へ merge する条件 - 機能設計 (Issue #2470、AC-027 / FR-018)

## 1. 目的と範囲

FR-018 は「PoC の成果物 (branch / path) は、判定記録が採用を示し、production 側の作業が別の Issue として発行されるまで main へ merge しない」と定める。AC-027 は (a) 採用の前の merge と (b) 採用の後でも production 側の別 Issue が無い merge を、merge admission が deny することを求める。

現状 (2026-12-15 実測) は `src/github/ops-guard.ts` の `poc-no-main-merge` が、head が `poc/*` で base が `main` の PR を無条件で拒否するだけである。この guard は CI の branch-type guard から呼ばれるが、`runPrMerge` (`src/feedback/run-pr-merge.ts`、`ut-tdd pr merge` の中核) は呼ばない。判定記録 (FR-017 の Issue「判定」欄) も production 側の Issue も読まない。

本書が足すのは、`runPrMerge` が merge の前に呼ぶ admission の関数 1 つと、その入力を読む adapter である。

範囲外:

- **`poc-no-main-merge` の変更**: head が `poc/*` の PR を無条件で拒否する既存 guard は変えない。PoC の成果を production へ昇格する経路は、production 側の別 Issue から切った feature branch である。本書の admission はその feature branch の PR が、PoC を参照するときに見る。
- **path による検出**: PoC 成果物の path を表す規約が repo に無いため、path 単位の検出はしない。対象は §2 の 2 つの印だけである。印を付けずに PoC の内容を feature branch へ持ち込む迂回は、本 admission では検出できず、reviewer の判断に残る (§7)。
- **判定欄の記入の強制**: PoC Issue を close するときの lint は FR-017 / AC-026 の範囲であり、本書は扱わない。ここでは「採用」の記録を読むだけである。

## 2. 対象の判定

PR が PoC admission の対象になるのは、次のどちらかのときである。

1. PR の base が `main` で、head の先頭 segment が `poc` (`normalizeBranchRef` と同じ正規化)。
2. PR 本文の closing / reference keyword (`Closes` / `Fixes` / `Resolves` / `Refs` / `Related` の後ろの `#<n>`) が指す Issue のうち 1 件以上が、ラベル `poc` を持つ。

どちらでもなければ `{ target: false, ok: true, reasons: [] }` を返す。

## 3. 入力 (`PocAdmissionFacts`)

`headRef`、`baseRef`、`linkedIssues: LinkedIssue[]`。`LinkedIssue` は `number`、`state` (`open` / `closed`)、`labels: string[]`、`body: string`。`linkedIssues` は PR 本文が指す Issue を重複なしで全件並べたもので、`readPocAdmissionFacts` が `gh issue view <n> --json number,state,labels,body` で 1 件ずつ読む。

## 4. 判定記録 (`DecisionRecord`)

PoC Issue の本文の `## 判定` 見出しの節を読む。節の中の行頭 `結論:` の値が `採用` で、行頭 `根拠:` の値が空でないとき、記録は採用を示す (`adopted: true`)。`不採用` / `保留` / 他の値 / 節なし / 欄が複数 (値が食い違うものを含む) は `adopted: false` である。節の外の同名行は読まない。

## 5. 判定

対象 (§2) のとき、次の順に reason を集める。

| reason | 条件 |
|---|---|
| `poc_head_to_main` | §2 の 1 に当たる (head が `poc/*` で base が `main`)。既存 guard と同じ結論を `runPrMerge` でも出す |
| `poc_adoption_missing` | `poc` ラベルの linked Issue が 0 件、または 1 件でも `state` が `closed` でない、または `adopted: false` |
| `poc_production_issue_missing` | `poc` ラベルを持たない linked Issue のうち、本文に `PoC: #<poc Issue の番号>` の行 (行頭) を持つものが、`poc` ラベルの linked Issue ごとに 1 件も無い |

reason が 0 件なら `{ target: true, ok: true, reasons: [] }`。reasons は重複なしの昇順。

## 6. `runPrMerge` への組み込み

1. `getPullRequest` と hold の判定は既存のまま。その直後に `readPocAdmissionFacts(pr)` (`GhPrMergePorts.readPocAdmissionFacts`、必須の port。省略は型で許さない) を呼ぶ。throw したら `poc_admission_unavailable:<detail>` で deny する。「分からない」を対象外にしない。
2. `evaluatePocMergeAdmission` が deny なら、review gate の結果に関わらず merge port を呼ばず、`merge_result` receipt (`decision: "deny"`) に reasons を記録する。review gate の reason がある場合は両方の和集合 (昇順、`,` 区切り)。
3. ok のときだけ、既存の review gate・merge に進む。既存の判定と reason (`U-RVMG-*`) は変えない。

## 7. 残る限界

§1 のとおり path 検出はしない。PoC Issue を参照せず、`poc/*` でもない feature branch に PoC の内容を持ち込む PR は対象にならない。これは FR-018 の「(branch / path)」のうち path を機械で見る規約が無いための限界であり、非著者 reviewer が PR 本文と diff で確かめる。`PoC: #<n>` の行は production Issue 側の自己申告であり、番号の実在と `poc` ラベルの付与だけを機械で見る。

## 8. DbC

| 関数 | 区分 | 内容 |
|---|---|---|
| `parseDecisionRecord(issueBody)` | pre | `issueBody` は文字列。 |
| | post | §4 の規則で `{ adopted: boolean }` を返す。 |
| | invariant | `## 判定` 節の外を読まない。純粋関数。 |
| `evaluatePocMergeAdmission(facts)` | pre | `facts.linkedIssues` は番号の重複が無い。 |
| | post-1 | §2 に当たらなければ `{ target: false, ok: true, reasons: [] }`。 |
| | post-2 | 対象で §5 の reason があれば `ok: false` と reasons (昇順、重複なし)。 |
| | post-3 | 対象で reason が無ければ `{ target: true, ok: true, reasons: [] }`。 |
| | invariant | 他の PR の facts や網羅できない入力を安全側 (ok) に倒さない。純粋関数。 |
| `readPocAdmissionFacts(pr, runGh)` | pre | `pr` は正の整数。 |
| | post | PR 本文の参照を全件読み、`LinkedIssue[]` にする。Issue の取得失敗・型不一致は throw する (一部だけ読んで返さない)。 |
| `runPrMerge` (変更分) | post | §6 の順に動く。`readPocAdmissionFacts` の throw は deny。 |

## 9. 関数 signature

```ts
// src/github/poc-merge-admission.ts (新しい source module)
export interface LinkedIssue { number: number; state: "open" | "closed"; labels: string[]; body: string }
export interface PocAdmissionFacts { headRef: string; baseRef: string; linkedIssues: LinkedIssue[] }
export interface PocAdmissionDecision { target: boolean; ok: boolean; reasons: string[] }
export function parseDecisionRecord(issueBody: string): { adopted: boolean };
export function evaluatePocMergeAdmission(facts: PocAdmissionFacts): PocAdmissionDecision;
export function readPocAdmissionFacts(pr: number, runGh: ExecFileSync): PocAdmissionFacts;
```

## 10. 採らなかった案

| 案 | 内容 | 採らない理由 |
|---|---|---|
| A | 無条件拒否を 1.0.0 の挙動とし、AC-027 の文面を「PoC branch は直接 merge しない」へ改訂する | 受入文の (a)(b) は判定記録と別 Issue の確認を求めており、文面の改訂は PO の承認が要る (#2471)。本書は文面どおりに実装する案を採る |
| B | PoC 成果物の path 規約を新設し、path 単位で検出する | 規約が repo に無く、新設は範囲が大きい。印 (branch と Issue のラベル) で足りる範囲に絞り、限界を §7 に書く |

## 11. oracle 対応

`CANDIDATE-U-POCADM-001`〜`020` を `docs/test-design/harness/L7-poc-merge-admission-test-design.md` に置く。実テストは `tests/poc-merge-admission.test.ts` (判定・adapter) と `tests/review-merge-gate.test.ts` (`runPrMerge` への組み込み) に置く。

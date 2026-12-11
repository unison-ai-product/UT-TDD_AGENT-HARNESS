---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_human_approval_high_impact
pair_artifact: docs/test-design/harness/L7-human-approval-high-impact-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 2474
owner: PM
---

> **L6 contract marker**: `classifyHighImpact(facts: HighImpactFacts, rule: HighImpactRule) => HighImpactClassification`、`evaluateHumanApproval(input: HumanApprovalInput) => HumanApprovalDecision`、`parseHighImpactConfig(raw: string | null) => HighImpactConfigResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/feedback/human-approval.ts` (純粋関数)、`src/feedback/human-approval-github.ts` (`gh` の取得) である。oracle は `docs/test-design/harness/L7-human-approval-high-impact-test-design.md` の候補 ID `CANDIDATE-U-HUMAPR-001`〜 が固定する。

# 高影響の変更に対する人間 approve (exact HEAD 束縛) の機械検査 — 関数設計 (issue #2474、親 #2470、UTV4-FR-001)

## 1. 目的と範囲

UTV4-AC-001 は「高影響境界の変更を、人間の承認 record なしに実行できない (fail-close)」ことを求める。AI が memory・session summary・コメント文字列から「PO 承認済み」を作ることも、`ut-tdd issue approve --approved-by <name>` の自由文字列や `humanApproved` 真偽値の入力で通すことも許さない。本書は `ut-tdd pr merge` が、高影響の PR を「exact HEAD に束縛した、人間の GitHub approve」なしに deny する規則を、GitHub の状態の fixture だけで判定できる関数の契約にする。

**範囲外**: UTV4-AC-071 (要求 record の frozen への遷移は人間だけ) の検査 (§8 に境界だけを記す)。branch protection の設定。`merge-gate-consumer.md` の CI 状態、`merge-receipt-admission.md` の自己 admission の印、`label-control-hold-backflow.md` の hold の規則は変えない。

**前提 (未解決、§9)**: 人間の GitHub アカウントが lane のアカウントと区別できること。区別できない運用では本検査は「人間」を機械で確かめられない。本書は区別できる運用 (人間の login を registry に列挙する) を契約とし、区別できないときは §5 で fail-close する。

## 2. 高影響の判定 (path と label)

`classifyHighImpact(facts, rule)` は PR が高影響かを機械で決める。判定は次の 2 つの和で、どちらかに当たれば高影響である。

1. **path**: PR の変更ファイルのどれかが `rule.paths` のいずれかに一致する。変更ファイルは、PR の head 時点の path に加えて、改名・移動の旧 path (`previous_filename`) と削除された path を含める。ファイルの改名や削除で一致を逃れる経路を作らない。
2. **label**: PR のラベルに `high-impact` がある (完全一致。大文字小文字を区別する)。ラベルは path の判定を広げるだけで、外す手段にはならない。

| 論点 | 決定 |
|---|---|
| path の書式 | `/` 区切り、`*` は 1 階層、`**` は階層をまたぐ。`\` は `/` に正規化して比較する。大文字小文字は区別する |
| 一致なし・分類不能 | 一致しない path は高影響ではない (許可は §3 の設定が列挙した path だけ)。変更ファイルを読めなかったときは高影響として扱い §5 で deny する (「分からない」を「対象外」にしない) |
| 設定ファイル自身 | `ut-tdd.high-impact.json` は常に高影響 path に含める (設定の書き換えで要求を外せないようにする) |
| 複数一致 | 一致した path を昇順・重複なしで `matched` に返す。理由の表示用で、判定には影響しない |

```ts
interface HighImpactFacts { changedPaths: string[]; labels: string[] } // changedPaths は旧 path・削除を含む
interface HighImpactRule { paths: string[] }
interface HighImpactClassification { highImpact: boolean; viaLabel: boolean; matched: string[] }
```

## 3. 設定 (`ut-tdd.high-impact.json`)

repo root の tracked ファイル `ut-tdd.high-impact.json` を置く。形は strict v1 で、key は次の 2 つだけにする。

```json
{ "paths": [".github/workflows/**", "docs/governance/**"], "humanApprovers": ["po-login"] }
```

- `paths`: 空でない string の配列 (§2)。`humanApprovers`: 空でない string (GitHub login) の配列。大文字小文字を無視して比較する。
- 読む場所は、既定ブランチの remote の先端である (PR のブランチ・作業ツリー・fetch 前の古い ref からは読まない)。手順と失敗時の扱いは `merge-gate-consumer.md` §3 の 1〜4 と同一で、PR 自身が要求を緩められないようにする。
- ファイルが無い (§3 の手順 3 で不存在を確かめた) 場合は設定なしとし、判定を行わずに結果へ `humanApproval: "not_configured"` を出す。pass (承認を確認した) とは区別し、「承認あり」と書かない。本体 repo は本書の実装と同じ PR 系列でこのファイルを置く。
- 読めない・JSON として不正・key の過不足・空配列・string 以外を含む: `high_impact_config_invalid` で deny する。取得の失敗を「設定なし」として扱わない。

`parseHighImpactConfig(raw)`: `raw` が `null` なら `{ kind: "not_configured" }`、有効なら `{ kind: "ok", rule, humanApprovers }`、それ以外は `{ kind: "invalid" }`。

## 4. 人間 approve の証拠

受け入れる証拠は、GitHub の PR review のうち次を **すべて** 満たす 1 件以上である。memory、session summary、PR・Issue のコメント文字列、`Approved-by:` 等の本文、`--approved-by` の自由文字列、`humanApproved` の真偽値は根拠にしない。

| 条件 | 内容 | 満たさないときの理由 |
|---|---|---|
| state | 同じ reviewer の **最新の** review が `APPROVED` (後に `CHANGES_REQUESTED` か `DISMISSED` が続けば無効) | `high_impact_approval_missing` |
| exact HEAD | review の `commit_id` が、merge 判定が使う `headSha` と完全に一致する (先頭一致・短縮・祖先関係は認めない) | `high_impact_approval_stale_head` |
| 人間 | reviewer の account type が `User` で、login が `[bot]` で終わらず、かつ設定の `humanApprovers` に含まれる | `high_impact_approver_not_human` |
| 非著者 | reviewer の login が PR の author と (大文字小文字を無視して) 異なる | `high_impact_self_approval` |

`evaluateHumanApproval(input)`: `input = { pr, headSha, author, reviews, humanApprovers }`。`reviews` は GitHub の `pulls/<N>/reviews` を **全ページ** 読んだ配列で、各要素は `{ id, user: { login, type }, state, commit_id, submitted_at }`。reviewer ごとに `submitted_at` が最も新しい 1 件 (同時刻は `id` の大きい方) を残し、その state が `APPROVED` のものだけを候補にする。候補のうち 4 条件を満たすものが 1 件でもあれば `{ ok: true, record }` を返す。

```ts
interface HumanApprovalRecord { pr: number; headSha: string; approver: string; reviewId: number; submittedAt: string; source: "github_review" }
interface HumanApprovalDecision { ok: boolean; reasons: string[]; record: HumanApprovalRecord | null }
```

1 件も満たさないとき、`reasons` には、候補が 0 件なら `high_impact_approval_missing`、候補があるなら候補ごとに最初に外れた条件の理由を、優先順 `high_impact_approval_stale_head` > `high_impact_approver_not_human` > `high_impact_self_approval` で並べた **重複なしの全件** を返す。1 件目で止めず、順序に依存しない。`record` は merge 結果 receipt の `humanApproval` 欄へ記録する (reviewId と approver と headSha)。

## 5. fail-close

次はすべて deny で、`gh pr merge` を呼ばず、intent receipt も書かない。

| 状態 | deny の理由 |
|---|---|
| 設定が不正・取得失敗 (§3) | `high_impact_config_invalid` |
| 変更ファイル一覧またはラベルを読めない (取得の失敗、ページの欠け、件数が上限で打ち切られた疑い) | `high_impact_files_unreadable` |
| 高影響で、review 一覧を読めない・応答が不正・例外 | `high_impact_approval_unreadable` |
| 高影響で、`readHumanApproval` ポートが無い (型を迂回した注入) | `high_impact_approval_unreadable` |
| 高影響で、承認が §4 を満たさない | §4 の理由 |

高影響でない PR は承認を要求せず、既存の review 判定だけで通る (本検査は緩めも厳しくもしない)。評価の位置は `runPrMerge` で hold の評価の後、review の入力を読む前とする。review が `merge_ready` でも、高影響の承認なしは覆らない。

## 6. 入力の置き換え (AC-001)

`evaluateGateReview` (`src/gate/review-tier.ts`) の `humanApproved?: boolean` の入力と、`ut-tdd issue approve` / `issue mark-created` の `--approved-by <name>` 自由文字列は、検査可能な record に置き換える。

- `humanApproved: boolean` は削除し、`humanApproval: HumanApprovalRecord | null` を受ける。record は `source: "github_review"` で、`pr` と `headSha` を持つものだけを有効とし、`approver` が `humanApprovers` に含まれることを呼び出し側が §4 で確かめた後でなければ作れない。真偽値や名前だけの入力は型で受けない。
- `--approved-by` は `--approval-review <url>` に置き換える。URL の PR 番号と review id から §4 の取得で record を作り、取得できないか条件を満たさなければ `approved_by` を書かずに失敗させる。自由文字列は DB に書かない。
- 既存の DB の `approved_by` の過去の値は読み取り専用の履歴として残し、承認の根拠として使わない。

## 7. `ut-tdd pr merge` の deny の表示

deny したとき、`merge_result` の receipt に `reason` として §4・§5 の理由を並べる (複数あれば全件)。標準エラー出力には `high_impact: matched=<path 昇順> via_label=<bool>` を 1 行出す。承認の根拠となった `record` は、成功時の receipt にだけ残す。

## 8. 後続: freeze 遷移 (AC-071)

要求・設計 record の `status` が frozen / confirmed へ変わる差分の検出と、その遷移に人間 approve を要求する規則は、本書の範囲外である。`src/github/design-protection*` に触れ、現行の docs PR の運用 (review PASS を凍結の根拠にする) と衝突するため、方針の確定後に別の契約で定める (§9 Q3)。本書の `evaluateHumanApproval` は、その規則からも再利用できるよう `HighImpactFacts` に依存しない形にしてある。

## 9. 未解決の点 (認証・認可に関わるため PO の判断が要る)

- Q1: 人間 (PO) の GitHub アカウントが lane のアカウントと別か。別でなければ AC-001 / AC-071 は機械では検査できず、本検査は高影響 PR を常に deny する。
- Q2: `humanApprovers` の正本を repo の tracked ファイル (本書の案) にするか、GitHub の CODEOWNERS や team 権限にするか。承認者の範囲の決め方は認可の設計である。
- Q3: 設計書の status を confirmed にする PR (AI が review PASS で凍結する現行運用) を、高影響に含めるか。含めると全 docs PR に人間 approve が要る。
- Q4: 初期の `paths` に何を含めるか (CLAUDE.md の高影響境界: production infrastructure、destructive data operation、authentication / authorization、payment、PII、secret、licensing、外部 API 前提の変更に対応する path の列挙)。

## 10. 制約

- 純粋関数 (`human-approval.ts`) は fs / network / 時計を読まない。
- `gh` の取得は `human-approval-github.ts` に閉じ、実行器を注入できる。テストは実 repo と実ネットワークを読まない。
- 既存の merge gate の review 判定、exact HEAD 束縛、第二観測、check run の選択規則、hold、admission の印は変えない。

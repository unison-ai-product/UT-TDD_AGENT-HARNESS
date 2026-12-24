---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_review_dispatch_orphan_check
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-review-dispatch-orphan-check-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-17
issue: 2472
---

> **L6 contract marker**: `checkReviewDispatchOrphans(repoRoot: string, now?: string) => { ok: true; messages: string[] }` は unit-test-granularity contract である。置き場は `src/feedback/review-dispatch-orphan.ts` (既存の `analyzeReviewDispatch` を呼ぶだけの薄い adapter)。doctor の check id は `review-dispatch-orphan`。oracle は `dev/docs/test-design/harness/L7-unit/L7-review-dispatch-orphan-check-test-design.md` の候補 ID `CANDIDATE-U-RVORPH-001`〜 が固定する。

# review 依頼と受領の対応欠落を doctor が出す - 関数設計 (issue #2472、UTV4-AC-022 (e))

## 1. 目的と範囲

UTV4-AC-022 (e) は「受領の無い依頼」と「依頼に対応しない受領」を doctor が finding として出すことを求める。2026-12-17 の実測 (origin/main `6600c2b5b`) では、検出の本体である `analyzeReviewDispatch` (`src/feedback/review-dispatch.ts`) が `orphan_receipt:*` を既に出している一方、これを呼ぶのは `review-merge-gate.ts` と `post-merge-backstop.ts` だけで、doctor からは見えない。`dev/tests/stall-detection-red.test.ts` の `review-unanswered` は閾値超過の滞留表示であり、doctor finding ではない。

本書は、既存の検出を doctor の 1 check として公開する契約だけを定める。検出の規則は複製しない。

範囲外:

- `orphan_pr_observation:*`: PR の観測 (GitHub) が要るので、offline の doctor では扱わない (`prs` は空で呼ぶ)。merge 後の検出は `post-merge-backstop` が持つ。
- SLA 超過 (`breaches`)、`reasons`、`progressDiagnostics`: merge gate と stall 検出の領分。本 check は見ない。
- 新しい保存先、新しい state、PR の取得。

## 2. 入力

`.ut-tdd/review/requests/*.json` と `.ut-tdd/review/receipts/*.json` を、`post-merge-backstop.ts` の `readReviewInputs` (既存。export して再利用) で読む。ディレクトリが無ければ空として扱う。

## 3. 判定

`analyzeReviewDispatch({ requests, receipts, prs: [], now })` を 1 回呼ぶ。

| finding | 条件 | メッセージの印 |
| --- | --- | --- |
| 受領の無い依頼 | `entries[]` のうち `state = "requested"` (受理できる `acknowledged` / `in_review` / `verdict` の受領が 1 件も無い) | `受領の無い依頼: PR #N <memoryId>@<reviewRevision>#<exactHead>` |
| 依頼に対応しない受領 | `diagnostics[]` のうち `orphan_receipt:` で始まるもの | `依頼に対応しない受領: <diagnostic>` |

`state = "requested"` は、同 family の受領しか無い依頼や、依頼より前の受領しか無い依頼も含む (受理されない受領は受領ではない)。

## 4. 重大度と出力

- **warning 水準**: 常に `ok: true`。finding があっても doctor を fail させない。過去の孤児で doctor が恒久的に壊れることを避けるため (control 決定 2026-12-17)。
- finding が無ければ `review-dispatch-orphan — OK` の 1 行。
- finding があれば、種別ごとの件数を示す `review-dispatch-orphan — warn: 受領の無い依頼 N 件、依頼に対応しない受領 M 件` の 1 行と、続けて個別行を最大 10 件ずつ。超えた分は `ほか K 件` の 1 行にまとめる。並びは `analyzeReviewDispatch` の決定的な並び (PR 番号、head、memoryId の昇順。診断は文字列昇順) に従う。
- 入力ファイルが壊れていて読めないとき、または JSON としては正しいが形が依頼・受領でない (`null` など) ため `analyzeReviewDispatch` が例外を投げるときは、例外にせず `review-dispatch-orphan — warn: 入力を読めない (<理由>)` の 1 行で `ok: true`。「問題なし」とは表示しない。

## 5. doctor への登録

`src/doctor/check-definition-groups.ts` に独立した `review-dispatch` 群を置き、その中に `full("review-dispatch-orphan", ...)` を 1 件登録する。群は `dependencyAndReviewGroups` (`dependency-and-db` 群と本群を返す補助関数) が返し、`buildDoctorCheckDefinitionGroups` はそれを展開する。あわせて `src/doctor/profiles.ts` の `FULL_DOCTOR_OUTPUT_IDS` に id を足す。登録は `full` profile のみで、toolchain と source-doc-lane には入れない。

既存の `workflow-and-final` 群へ足さず独立群にした理由は、`buildDoctorCheckDefinitionGroups` の関数サイズ上限 (#1684) との兼ね合いである。`workflow-and-final` 群と `buildDoctorCheckDefinitionGroups` 本体にこれ以上定義を足さず、補助関数側で群を増やす。群の分け方は profile の絞り込みに影響しない (`full` profile の出力 id は `FULL_DOCTOR_OUTPUT_IDS` が決める)。

## 6. DbC

- 事前: `repoRoot` は repo の root。`now` は ISO 時刻で、省略時は現在時刻。
- 事後: 例外を投げない。`ok` は常に `true`。呼び出しをまたぐ状態を持たない。ファイルを書かない。
- 不変: 検出の規則 (`orphan_receipt` の判定、受領の対応づけ) は `analyzeReviewDispatch` だけが持つ。

## 7. 採らなかった案

- **fail にする**: 過去の孤児が残る限り doctor が恒久的に落ちる。却下 (control 決定)。
- **PR 観測も読む (`gh`)**: doctor は offline で動く規則であり、外部 API の前提を足さない。却下。
- **`.ut-tdd/state/` に集計を保存する**: 新しい保存先を作らない。却下。

## 8. oracle 対応

`CANDIDATE-U-RVORPH-001`〜`006` が本書の §3〜§5 を固定する。対応は L7 の matrix にある。

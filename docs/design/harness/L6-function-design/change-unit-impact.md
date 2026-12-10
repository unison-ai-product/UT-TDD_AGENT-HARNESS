---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_change_unit_impact
pair_artifact: docs/test-design/harness/L7-change-unit-impact-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2483
---

> 状態: 草案 (2026-12-10、Issue #2483)。対の L7 と組で非著者 family の review を受け、PASS の後に confirmed へ上げる。

> **L6 contract marker**: 本書は UTV4-AC-102 (UTV4-FR-086) の「要件変更を 1 つの単位 (Issue) として扱い、影響一覧を添付し、一覧に未対応が残る間は閉じさせない」仕組みの契約である。対応 oracle は対の L7 の `CANDIDATE-U-CHGUNIT-001`〜`006`。

# 要件変更の単位と閉じる前の検査 — 関数設計 (Issue #2483)

## 1. 範囲と所有境界

- 対象: AC-102 の (a) 変更の単位 (GitHub Issue) に影響一覧を添付する command、(b) 影響一覧が無い単位は閉じられない、(c) 未対応の影響が 1 件でも残る単位は閉じられない、と、実際の要件変更を 1 件流す受入。
- 材料は既存の `analyzeTraceImpact(db, specId)` (`src/trace/impact.ts`) の上流・下流・test。trace の走査は作り直さない。`src/lint/change-impact.ts` はファイル集合の検査で、変更の単位ではないため触れない。
- 影響一覧の保存先は **Issue 本文の管理ブロック**とする。理由は、(1) FR-086 が「変更ごとの文書を正本の外に残さない」ため、リポジトリに変更ごとの file を足さない。(2) 閉じる検査が CI や別 clone から同じ本文を読める。`.ut-tdd/` 配下は未追跡の runtime 状態で、他者と共有できないため使わない。
- 範囲外: Issue を自動で close/reopen する GitHub 設定、CI workflow への組み込み (`.github/workflows/**` は触らない。組み込みは別 Issue)。

## 2. 管理ブロックの形式

Issue 本文に、次の目印で囲んだ 1 ブロックを置く。ブロックは最大 1 つ。

```
<!-- ut-tdd:change-impact root=<specId> -->
- [ ] <specId> | <kind> | <layer> | <direction> | <owner_path>
- [x] <specId> | ...
- [-] <specId> | ... | 対象外: <理由>
<!-- /ut-tdd:change-impact -->
```

`direction` は `upstream` / `downstream` / `test`。状態は `[ ]` 未対応、`[x]` 更新済み、`[-]` 対象外 (理由が空でないこと) の 3 つ。

## 3. 振る舞い

1. **添付 (`ut-tdd change attach --issue <N> --id <specId>`)**: DB を `analyzeTraceImpact` で引き、root が無い・projection が空なら exit 1 で添付しない。一覧は、上流・下流・test を重複なく並べる。本文に既にブロックがあれば置換し、同じ specId の既存の状態 (`[x]`・`[-]` と理由) は引き継ぐ (再添付で対応済みを失わない)。ブロックの外の本文は 1 byte も変えない。`--body-file` を渡すと GitHub へ書かず、結果の本文を標準出力へ出す (検査と test 用)。
2. **検査 (`ut-tdd change check --issue <N>`)**: 本文を取り出し、判定関数に渡す。閉じてよいのは次を全て満たすときだけ (exit 0)。(a) ブロックがある。(b) 項目が 1 件以上ある (一覧が空のブロックは「影響ゼロ」の主張になるため、root だけの要件変更でも root 自身を 1 項目として含める)。(c) 全項目が `[x]` か、理由つきの `[-]`。それ以外は exit 1 で、理由 (`no-impact-block` / `empty-impact-list` / `pending-impact` / `waiver-without-reason` / `malformed-block`) と該当項目を出す。
3. 判定関数は本文の文字列だけを入力にする純関数で、GitHub と DB に触れない。I/O は CLI 層だけが持つ。

## 4. 関数の契約 (DbC)

- `renderImpactBlock(result, prior?) => string`: 影響一覧のブロックを作る。`prior` は既存ブロックの解析結果で、同じ specId の状態を引き継ぐ。
- `attachImpactBlock(body, block) => string`: ブロックを置換または末尾に追加する。ブロックの外は不変。
- `parseImpactBlock(body) => ParsedBlock | undefined`: ブロックを解析する。目印が不揃い・複数なら `malformed`。
- `evaluateChangeClosure(body) => { ok, findings[] }`: §3.2 の判定。

| contract point | 条件 |
|---|---|
| pre | `attach` は `analyzeTraceImpact(...).ok === true` |
| post | `check` が exit 0 のとき、本文のブロックの全項目が `[x]` か理由つき `[-]` |
| invariant | ブロックの外の本文を変えない。`check` は何も書かない |

## 5. 未決

- Issue の close を実際に止める経路 (CI の job や GitHub の設定) は、本書の範囲外。閉じる前に `change check` を通す運用で始め、組み込みは別 Issue で決める。

## 6. 手順と oracle の対応

| 振る舞い | oracle |
|---|---|
| 添付の描画と再添付の引き継ぎ | `CANDIDATE-U-CHGUNIT-001`、`CANDIDATE-U-CHGUNIT-002` |
| 添付の失敗 (root 無し) | `CANDIDATE-U-CHGUNIT-003` |
| 検査: ブロック無し・空 | `CANDIDATE-U-CHGUNIT-004` |
| 検査: 未対応・理由なしの対象外 | `CANDIDATE-U-CHGUNIT-005` |
| 検査: 全て対応済みで通る | `CANDIDATE-U-CHGUNIT-006` |

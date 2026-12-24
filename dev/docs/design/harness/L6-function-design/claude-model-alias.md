---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_claude_model_alias
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-claude-model-alias-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-22
issue: 733
---

> **L6 contract marker**: `canonicalModelId(model: string) => string` は unit-test-granularity contract である。本書は Claude の model 指定を世代に依存させない規則と、版付き ID の表引きを定める。oracle は `dev/docs/test-design/harness/L7-unit/L7-claude-model-alias-test-design.md` が固定する。

# Claude の model 指定の alias 化 - 機能設計 (Issue #733)

## 1. 目的と範囲

Claude の model は、常に各 family の最新世代を使う。新しい世代が出てもコードを変えない。

範囲外: Codex / GPT の model ID、effort の既定値、価格表 (`src/state-db/token-tracker.ts`)、記録の検証定数 (`src/memory/curation-ledger.ts`)。

## 2. 指定値

`MODEL_IDS.claude` と `CLAUDE_MODEL_FAMILY_CATALOG` の値は family の alias (`fable` / `opus` / `sonnet` / `haiku`) とする。routing・advisor・blind review・adapter テンプレート・共通ルール文も alias で書く。alias をどの世代へ解決するかは、起動する Claude CLI が決める。`fable` は provider 判定と team schema でも受理する。

## 3. 版付き ID の表引き

`src/team/canonical-model-id.ts` の `canonicalModelId` は、`claude-<family>-<N>[-<M>][-<日付 8 桁>]` の形と family の alias だけを、family の alias へ写す。末尾の `[1m]` は Claude Code が文脈長の指定に付ける印で、model の系列を変えないので、外してから照合する。rank 表、effort ラダー、author model の一覧は、写した値で引く。

- 記録済みの author model・receipt・session は、世代に依らず同じ family と tier になる。以前は表に無かった版も、同じ family の tier になる。
- 形が一致しないもの (`[1m]` 以外の接尾語、未知の family、`best`、Codex の ID) は写さない。`[1m]` を外しても形が一致しなければ、入力のまま返す。表に無ければ、従来どおり未知として拒否する。
- 記録と verdict の文字列は書き換えない。正規化は表引きだけに使う。`--model` に渡せる文字の範囲 (`provider-invocation-input-validation.md` §2) は変えない。

## 4. 証跡の model ID

runtime が解決後の ID を報告する経路 (transcript など) は、その値を残す。委譲の指定しか分からない経路は alias のまま記録し、版を推測して書かない。委譲の経路で解決後の ID を取得する仕組みは本書の範囲外である。

## 5. 単体契約 (unit contract)

### DbC

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `canonicalModelId` | model の文字列 | 版付きの Claude ID と alias は、末尾の `[1m]` の有無によらず family の alias、それ以外は入力のまま | 純粋関数。部分一致で family を推測しない |

### oracle (L7 pair で固定する)

| ID | 検査 |
|---|---|
| CANDIDATE-U-MODELALIAS-001 | 正本: L7 |
| CANDIDATE-U-MODELALIAS-002 | 正本: L7 |
| CANDIDATE-U-MODELALIAS-003 | 正本: L7 |
| CANDIDATE-U-MODELALIAS-004 | 正本: L7 |

## 6. 実装順序 (別 PR)

1. 本書と L7 pair (この docs PR)。
2. 実装と `dev/tests/model-id-ssot-drift.test.ts` の追加 oracle。

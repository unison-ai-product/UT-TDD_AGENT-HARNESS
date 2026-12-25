---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_backfill_pairing
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1360
---

> **L6 contract marker**: `parsePlan(file, content) => ParsedPlan` と `analyzeBackfill(plans, glossaryText, auditedLegacyIds?) => BackfillResult` は unit-test-granularity contract である。DbC pre/post/invariant は `U-BACKFILL-001..005` と `U-BACKFILL-004a..004c` で固定する。U-BACKFILL-006 は退役済みである。
<!--
① 設計 (L6 機能設計) — backfill-pairing lint (駆動モデルの設計ドキュメント back-fill 完全性検証)。
PLAN 対応: IMP-051 (back-fill pairing lint、add-feature)。
pair (③): dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md §1.11 U-BACKFILL を対応先とする。
実装 (②): src/lint/backfill-pairing.ts の純関数。doctor / CLI への配線は本契約に含めない。
ADR-001 準拠: 旧 Python コードを port せず TypeScript (Node) で全面再実装。
-->

# UT-TDD Agent Harness — L6 機能設計: backfill-pairing lint (IMP-051)

> 本改訂 R1038 (2026-12-24、Issue #1038、Codex / GPT-6): `parent` を含む PLAN pairing を実装と U-BACKFILL-004a に合わせ、退役済み U-BACKFILL-006 の現行宣言を除いた。既存の conditional backfill 改訂は commit `docs: align conditional backfill contract` (Author model: gpt-6-luna) の内容を維持している。

## §0 位置づけ・動機

本設計は `src/lint/backfill-pairing.ts` の PLAN backfill 判定とメッセージ生成の契約を記録する。実装済みの純関数を V-pair として整合させる。実 `docs/plans/` corpus を入力する回帰 oracle U-BACKFILL-006 の正式宣言は #1358 A4 PR-1 で退役した。loader / doctor guard の物理的な扱いは L7 の退役 2/2 記録に従い、本書の現行関数契約には含めない。

**動機**: Add-feature (bottom-up 駆動) で実装 (②) した後、上位設計/governance への **Reverse 合流** + **§6 用語更新の L0 §10 用語集 back-merge** を agent 記憶に頼ると漏れる。本 harness 開発で impl 後 Reverse 放置 → PO 指摘の実績あり。V-model pair 完全性 (`[[feedback_vmodel_state_db_completeness]]`) を **impl ⇔ Reverse / impl ⇔ glossary** へ拡張し、「Reverse 無き impl」「glossary 未 merge な PLAN」を機械が surface する。

**判定方針**: `analyzeBackfill` は `reverseOrphans`、`reverseLinkMissing`、`legacyAuditGaps`、`conditionalDecisionMissing`、`glossaryGaps` のいずれかが 1 件でもあれば `BackfillResult.ok=false` とする。`conditionalPending` は pre-enforcement または legacy allowlist の note であり、単独では `ok` を落とさない。doctor 配線の完了は本契約から主張しない。

**設計原則**: 純関数 (`analyze*` / `parse*`) と I/O 境界を分ける。現行 L6 pair は `src/lint/backfill-pairing.ts` の純関数だけを対象にする。

## §1 責務分離

| コンポーネント | 責務 | 失敗方針 |
|---|---|---|
| `parseRequires` | frontmatter `dependencies.requires` の YAML list を path 文字列配列として抽出 | **純関数**。マッチなし・`[]` → `[]` |
| `parseParent` | frontmatter の `parent` を読む | **純関数**。無い場合と `null` は空文字にする |
| `parseGlossaryTerms` | `§6 用語更新` section の太字 term (`- **term**: ...`) を抽出 | **純関数**。section なし → `[]` |
| `parseConditionalBackfillAuditPlanIds` | legacy audit table から PLAN ID を抽出 | **純関数**。先頭列の PLAN ID を set にする |
| `normalizeTerm` | 複合ラベル (`" / "` / `"("` / `"（"` 前) の先頭コア語を取り出す | **純関数**。表記ゆれ吸収 |
| `parsePlan` | 1 ファイル分の frontmatter (`parent` を含む) + requires + glossaryTerms を `ParsedPlan` に構造化 | **純関数** |
| `analyzeBackfill` | `ParsedPlan[]` + L0 §10 用語集本文 から `BackfillResult` を算出 | **純関数**。archived は除外 |
| `backfillMessages` | `BackfillResult` から判定の 1 行サマリ群を生成 | **純関数**。violation / note / OK message を生成 |

## §2 型 / schema (D-CONTRACT)

### §2.1 型定義

```ts
/** 駆動モデル (kind) → back-fill (設計ドキュメントへ戻す) 要否。 */
export type BackfillReq = "required" | "conditional" | "none";

export interface ParsedPlan {
  file: string;
  plan_id: string;
  kind: string;
  status: string;
  updated: string;
  backpropDecision: string;
  backpropDecisionReason: string;
  /** frontmatter の parent。`null` は空文字として扱う。 */
  parent: string;
  /** dependencies.requires の path 群 (Reverse が impl を requires する向きを辿る)。 */
  requires: string[];
  /** §6 用語更新 で宣言された用語 (太字 **term** の先頭)。 */
  glossaryTerms: string[];
}

export interface BackfillResult {
  /** back-fill required (add-impl 等) なのに requires する Reverse PLAN が無い (status≠archived)。 */
  reverseOrphans: { plan_id: string; kind: string }[];
  /** required add-impl と Reverse の片方向リンク不足。 */
  reverseLinkMissing: { plan_id: string; reverse_plan_id: string }[];
  /** legacy conditional debt の allowlist と audit 集合の差分。 */
  legacyAuditGaps: { plan_id: string; location: "allowlist" | "audit" }[];
  /** 判断を必須にする日付より前、または legacy allowlist にある conditional の未解決分 (note)。 */
  conditionalPending: { plan_id: string; kind: string }[];
  /** enforcement date 以後の conditional に有効な no-backprop 判断が無い。 */
  conditionalDecisionMissing: { plan_id: string; kind: string }[];
  /** §6 用語更新 で宣言したが L0 §10 用語集に未 merge な (plan_id, term)。 */
  glossaryGaps: { plan_id: string; term: string }[];
  ok: boolean;
}

```

### §2.2 KIND_BACKFILL マトリクス

kind の key と分類値の正本は [`src/lint/backfill-pairing.ts`](../../../../../src/lint/backfill-pairing.ts) の `KIND_BACKFILL` 定義とする。この文書および対応する L7 テスト設計では key 一覧や件数を複製せず、分類の意味と期待動作を定義する。`required` は対応 Reverse が無いと孤児、`none` は back-fill 対象外とする。`conditional` は未リンク時に判断の記録を確認する。`updated` が `CONDITIONAL_BACKFILL_DECISION_ENFORCEMENT_DATE` (2026-06-22) より前、または `LEGACY_CONDITIONAL_BACKFILL_DEBT_PLAN_IDS` にある場合は `conditionalPending` の note にとどまる。有効な `backprop_decision: not_required` と trim 後 10 文字以上の理由があれば back-propagation 不要として通る。それ以外で enforcement date 以後の conditional は `conditionalDecisionMissing` になり、`ok` を false にする。allowlist の ID 一覧は source 定義を正本とし、ここでは複製しない。

### §2.3 関数 signature / DbC

| 関数 | signature | DbC |
|------|-----------|-----|
| `normalizeTerm` | `(term: string) => string` | **純関数**。`" / "` / `"("` / `"（"` の手前を split し先頭コア語を trim して返す |
| `parseRequires` | `(content: string) => string[]` | **純関数**。`requires:\n  - <path>` の YAML list を抽出。`requires: []` / section 無し → `[]` |
| `parseGlossaryTerms` | `(content: string) => string[]` | **純関数**。`§6 用語更新` 見出し以降〜次 heading or EOF を section とし `- **term**:` の term を返す。**`/m` を付けず `$` を文字列末尾の意味で使う** (`/m` だと section が空になる罠) |
| `parseParent` | `(content: string) => string` | **純関数**。frontmatter の `parent` を返す。無い場合と `null` は空文字にする |
| `parseConditionalBackfillAuditPlanIds` | `(content: string) => Set<string>` | **純関数**。legacy audit table の先頭列にある PLAN ID を set にする |
| `parsePlan` | `(file: string, content: string) => ParsedPlan` | **純関数**。frontmatter の `plan_id`/`kind`/`status`/`updated`/`backprop_decision`/`backprop_decision_reason`/`parent` + `parseRequires` + `parseGlossaryTerms` を合成。`updated` 不在時は `created`、`parent` 不在時または `null` は空文字、`plan_id` 不在時はファイル名 (拡張子除く) で代替 |
| `analyzeBackfill` | `(plans: ParsedPlan[], glossaryText: string, auditedLegacyIds?: Set<string>) => BackfillResult` | **純関数**。① `status === "archived"` を除外 → active。② active な reverse PLAN の `parent` と `requires` が指す path 集合を構築 (`reverseRequires`)。③ required の未リンク PLAN を `reverseOrphans`、更新日が双方向 enforcement date 以後の片方向 pairing を `reverseLinkMissing` にする。Reverse の `parent` が impl PLAN を指す場合は、単独で許可する。Reverse の `requires` が impl を指す場合は、impl の `requires` も Reverse PLAN を指さなければ `reverseLinkMissing` とする。④ conditional の未リンク PLAN は有効な `not_required` 判断なら通す。判断 enforcement date 以後で非 legacy allowlist なのに判断が無いものは `conditionalDecisionMissing`、それ以外は `conditionalPending` にする。⑤ supplied `auditedLegacyIds` と `LEGACY_CONDITIONAL_BACKFILL_DEBT_PLAN_IDS` の差分を `legacyAuditGaps` にする。⑥ active の `glossaryTerms` を照合し `glossaryGaps` にする。`ok` は `reverseOrphans` / `reverseLinkMissing` / `legacyAuditGaps` / `conditionalDecisionMissing` / `glossaryGaps` がすべて空の場合だけ true。 |
| `backfillMessages` | `(result: BackfillResult) => string[]` | **純関数**。reverseOrphans / reverseLinkMissing / legacyAuditGaps / glossaryGaps / conditionalDecisionMissing は violation 文言、conditionalPending は note 文言。finding がすべて 0 の場合だけ OK 文言。複数メッセージを配列で返す |

### §2.4 DbC 補足

**`parseGlossaryTerms` の `/m` 罠**: section 抽出に `/m` フラグを付けると `$` が行末になり look-ahead が先頭行で止まり section が空配列になる。正しくは `/m` なしで `$` を文字列末尾として使う。

**`normalizeTerm` 複合ラベル**: `"agent-slot / peak_parallel"` → `"agent-slot"`、`"handover discipline (規律) surface"` → `"handover discipline"` のようにコア語を取り出し、表記ゆれを吸収する。

**`analyzeBackfill` 向き**: Reverse PLAN が impl PLAN を **`parent` または `requires` で参照する向き** を正とする (`reverse → impl`)。required の双方向 enforcement date 以後、Reverse が impl を `requires` で参照する場合は impl の `requires` に Reverse PLAN が必要。Reverse の `parent` が impl を指す形は、その parent pairing 単独で許可する。impl の `parent` は逆向きリンクとして数えない。

**`ok` 判定**: `reverseOrphans` / `reverseLinkMissing` / `legacyAuditGaps` / `conditionalDecisionMissing` / `glossaryGaps` がすべて空の場合だけ true。`conditionalPending` は pre-enforcement または legacy allowlist の note なので ok を落とさない。enforcement date 以後の conditional は valid な `not_required` decision を持つか、Reverse へ backfill 済みであることを要する。

## §3 テスト指針 (V-pair)

generates pair: `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` **§1.11 U-BACKFILL-001〜005 と U-BACKFILL-004a〜004c**。本書 §2.3 の全関数を被覆 (孤児 0)。trace は G7 で双方向凍結。

| U-ID | 対象関数 | 観点 |
|------|----------|------|
| U-BACKFILL-001 | `parseRequires` / `parseGlossaryTerms` | YAML list 抽出 / 無し → `[]` / 太字 term 抽出 / section なし → `[]` |
| U-BACKFILL-002 | `parsePlan` | frontmatter の `parent` を含む PLAN field + requires + glossaryTerms の構造化 |
| U-BACKFILL-003 | `KIND_BACKFILL` | key set は §2.2 のソース定義を参照。分類値の期待と代表 key の検出範囲は対応 L7 §1.11 に定義 |
| U-BACKFILL-004 | `analyzeBackfill` | Reverse 有 → 孤児なし ok=true / Reverse 無 → orphan + ok=false / pre-enforcement conditional → note のみ ok=true / glossary gap → ok=false / archived 除外 |
| U-BACKFILL-004a〜004c | `analyzeBackfill` / `parseConditionalBackfillAuditPlanIds` | required pairing は Reverse `parent` を単独許可し、Reverse `requires` には impl `requires` の逆リンクを要求 / conditional no-backprop decision enforcement / legacy conditional audit sync を対応 L7 §1.11 で検証 |
| U-BACKFILL-005 | `backfillMessages` | 孤児なし (空 plans) → OK 文言 / reverseOrphan あり → `without Reverse backfill` を含む warn 文言 |

> **歴史的退役**: `U-BACKFILL-006` の正式 oracle 宣言は #1358 A4 PR-1 で退役した。L7 §1.11 の 001..005 と 004a..004c が現行 oracle であり、実 repo の PLAN corpus を固定する oracle として 006 を復活させない。

## §4 carry / 次工程

- **実 repo PLAN corpus guard**: U-BACKFILL-006 の正式 oracle 宣言は #1358 A4 PR-1 で退役した。loader / doctor guard と test body の物理削除は L7 の退役 2/2 記録に従う。現行の pure-function contract は U-BACKFILL-001..005 と U-BACKFILL-004a..004c である。doctor または CLI への新規配線はこの文書の完了条件に含めず、別の設計判断と L7 pair を要する。
- **PLAN-REVERSE back-fill 自己適用**: 本 IMP-051 (add-impl) 自体が KIND_BACKFILL=required の対象。対応 PLAN-REVERSE-* で L3 要件 back-fill が必要 (IMP-051 完了後の後続 PLAN)。

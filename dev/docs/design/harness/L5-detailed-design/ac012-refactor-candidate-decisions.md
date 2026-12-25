---
layer: L5
sub_doc: physical-data
artifact_role: topic_ac012_refactor_candidate_decisions
status: confirmed
owner: PM
pair_artifact: dev/docs/test-design/harness/L9-integration/L9-ac012-refactor-candidate-decisions-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_br: dev/docs/design/harness/L1-requirements/business-requirements.md
next_pair_freeze: L8
issue: 1128
---

# AC-012 リファクタ候補判断 receipt — 物理設計

## 1. 目的と範囲

本書は、既存の確定済み L5 物理設計 §9.3.1 および §9.10 に対する AC-012 の改訂案を定義する草案である。対応する L8 結合テスト設計が draft の間は、既存 aggregate 文書の確定済み契約を置き換えず、実装済みや受入済みとも主張しない。

`refactor_candidates` は候補検出結果から再生成する projection とする。判断の正本は追跡下の個別 receipt (`docs/governance/refactor-candidate-decisions/<candidate-key-suffix>/<decision-digest-hex>.json`) であり、DB 行だけから判断を復元しない。`candidate-key-suffix` は `candidate_key` の `refactor-candidate:` prefix 後の 16 lowercase hex とする。

## 2. 候補 projection と receipt

| table | 主キー | columns | 目的 |
|---|---|---|---|
| `refactor_candidates` | `candidate_key` | `kind`, `path`, `subject`, `confidence`, `score`, `threshold`, `state`, `linked_plan_id`, `reason`, `first_seen_at`, `last_seen_at`, `decided_at` | detector fields は現行ソースから再計算し、`state` / `linked_plan_id` / `decided_at` は decision receipt から再投影する。現在の検出集合にない決定済み候補も receipt から terminal row として投影し、再検出時に `open` へ戻さない。 |

State semantics:

- `open`: 検出済みで判断 receipt がない。
- `accepted`: 対応を承認した状態。`linked_plan_id` が必須。
- `rejected`: false-positive または現時点で対応しない判断済み。`linked_plan_id` は null。
- `implemented`: 対応済み。`linked_plan_id` が必須。

Receipt は exact field set `schema_version = "ut-tdd.refactor-candidate-decision/v1"`, `candidate_key`, `kind`, `subject`, `decision` (`accepted|rejected|implemented`), `linked_plan_id`, `decided_at`, `supersedes`, `decision_digest` を持つ。`decided_at` は ISO 8601 UTC、`supersedes` は重複なしの昇順 receipt digest 配列とする。accepted / implemented は `linked_plan_id` を必須とし、rejected は null とする。

Digest は `decision_digest` 自身を除く exact field set を `src/forward/domain/evidence-canonical.ts` の `canonicalJson` と同じ規則 (compact JSON、object key は UTF-8 byte order、array order は保持、string は JSON.stringify、number は safe integer のみ、null は明示) で serialize した UTF-8 bytes の SHA-256 (`sha256:<lowercase hex>`) とする。Path の file name は `sha256:` を除いた lowercase hex + `.json` とし、receipt 内の full digest と一致させる。Reducer は exact keys、receipt path suffix、digest、現行 `refactorCandidateKey({ kind, subject })` から導出した `candidate_key`、state 条件を照合する。

- 初回 decision は `supersedes: []`。後続 decision は現在の未 supersede receipt digest をすべて列挙する。
- 同じ内容・同じ digest の重複は idempotent とする。
- 異なる decision branches が残る、supersede 先が存在しない / 別候補、digest・identity・path が一致しない、または cycle がある場合は fail-close する。時刻順・git 更新順で winner を選ばない。
- 同じ候補に対する並行 worktree の異なる decision は receipt として両方残し、全 current leaf digest を列挙した明示 supersede receipt まで conflict とする。既存 receipt を上書き・削除しない。
- Detector observation fields と既存 `reason` は検出器から再生成する。Receipt に decision rationale は追加せず、`kind` / `subject` と triage fields を保持する。

## 3. 既存 DB 行と rebuild の境界

既存 `refactor_candidates` 行の判断を receipt 化する migration が別 implementation PR で行われるまでは、既存行を直接削除・truncate しない。Migration は旧 projection の非 `open` row ごとに candidate identity / state / linked plan / decision time が一致する receipt を要求し、source と receipt の集合・digest の両方向一致を確認する。欠落、重複、衝突、不一致があれば fail-close し、既存行を保全する。検証成功後も、receipt projection と既存 DB 行の decision values が一致した証跡まで既存行を保全し、schema/table の削除を行わない。旧 key と新 key の自動 decision 移送は行わない。

AC-012 の deterministic local projection では、次の扱いを独立して照合する。

| 表 | 正本入力 / rebuild での扱い |
|---|---|
| `refactor_candidates` | candidate detection fields は source scan、triage state は tracked decision receipts から再投影する。Receipt がない legacy decision は migration validation まで保全し、rebuild を fail-close する。 |
| `github_object_bindings` / `github_project_item_projection` | GitHub の remote observation を binding / observation facts に限る authoritative reconciliation input とする。Repository-only rebuild は remote authority を模擬せず現行観測 projection を保持する。明示 remote reconcile は取得 snapshot で projection を置換する。固定 remote fixture または同一 remote snapshot が無い場合は reconciled と報告しない。 |
| `github_projection_outbox` | Dispatch intent / retry state は durable operational state。rebuild clear 対象外とし、AC-012 の index comparison と分けて完全な行内容を照合する。DB の外に再生成 source があるとは主張しない。 |
| `review_evidence_registry` | retirement candidate。AC-012 では現行 row を削除しない。正規 source と既存行保全数が別 disposition で確定するまで clear 対象にしない。 |

`review_evidence_registry` の書き込み元監査 (基準 commit `7206d0d455cd3e0d51fb9646343c6ba2d803baec`): `rg -n "review_evidence_registry" src --glob '*.ts'` は table definition、index、rebuild exemption (`src/schema/harness-db-tables-evaluation.ts:52`, `src/schema/harness-db-indexes.ts:169`, `src/state-db/sqlite-projection-rebuild.ts:9`) のみを返し、runtime writer / projector を返さなかった。`dev/tests/guardrail-invariant-advisory.test.ts:98-106` は test 内 DB fixture であり production writer ではない。この検索は既存 DB の行数や runtime activity の証明ではない。別 disposition が正本と保全数を確認するまで既存 row を削除しない。

本書は aggregate L5 §9.3.1 / §9.10 の改訂案であり、pair freeze が完了するまで現行の確定内容は aggregate 文書が保持する。

---
layer: L5
sub_doc: physical-data
status: draft
pair_artifact: docs/test-design/harness/L8-integration-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_br: docs/design/harness/L1-requirements/business-requirements.md
next_pair_freeze: L8
plan: docs/plans/PLAN-L5-01-physical-data.md
v2_import: docs/migration/v2-import-ledger.md
---

> **SSoT 参照**: 論理モデル = [data.md](../L4-basic-design/data.md) (L4) / 実装 enum SSoT = `src/schema/index.ts` / 永続化方針 = `.ut-tdd/` YAML/JSON state + `.ut-tdd/harness.db` SQLite projection DB ([ADR-001](../../../adr/ADR-001-ut-tdd-harness-redesign-and-language.md))。本 doc は data.md §8 の論理 state schema を **物理 schema (フィールド型/必須任意/default/file レイアウト + projection table)** に詳細化する (D-DB)。
>
> **用語更新 (G.9) / 機能要求更新 (G.10) の所在**: per-工程 delta は生成元 [PLAN-L5-01](../../../plans/PLAN-L5-01-physical-data.md) の §6/§7 に記録 (L4 sub-doc と同規約)。
> **V-pair**: `pair_artifact = L8-integration-test-design.md` は L5 sub-doc 群の集合 pair (PLAN-L5-00-master 経由、L5↔L8)。

# UT-TDD Agent Harness — L5 詳細設計: 物理データ設計 (Physical-Data)

data.md (論理ドメインモデル) の §8 state schema を、`.ut-tdd/` YAML/JSON state と `.ut-tdd/harness.db` SQLite projection DB の **物理 schema** に詳細化する (PLAN-L5-01-physical-data)。各 file は `src/schema` の zod で読込時 validate し、projection DB は V-model 製本・別駆動 model run・trace/coverage/finding 照合に使う。

## §1 state file レイアウト

```
.ut-tdd/
├── plan_registry/<plan_id>.json          # Plan 集約 (本文は docs/plans/*.md)
├── artifact/
│   ├── <artifact_id>.json                # Artifact 集約
│   └── trace/<plan_id>.json              # trace edge list (双方向 12 edge)
├── phase.yaml                            # Workflow 集約 (現工程位置)
├── gate_runs/<gate_id>-<ts>.json         # gate 判定証跡 (append)
├── mode.yaml                             # 実行 mode (値オブジェクト)
├── handover/CURRENT.json                 # Handover 集約 (最新 1 件)
├── audit/
│   ├── failure_log.jsonl                 # 監査 (append-only)
│   ├── agent-invocations/<ts>.json       # agent-guard 記録
│   └── *.jsonl                           # Evaluation (Phase B、invocation_log 等)
└── drive/<drive>/                        # drive 別区画 (FR-L1-40、be/fe/...)
    └── plan_registry/<plan_id>.json      # 区画隔離された Plan state
```

> `<ts>` = ISO8601 timestamp。`.ut-tdd/` の大半は gitignored (runtime state)。本文 doc (`docs/plans/*.md`) は git 追跡、registry JSON は state。

## §2 集約別 物理 schema (JSON フィールド)

### §2.1 Plan (`plan_registry/<plan_id>.json`)

| フィールド | 型 | 必須/任意 | default | 制約 / zod |
|---|---|---|---|---|
| `plan_id` | string | 必須 | — | PlanId パターン (§4)。primary key |
| `title` | string | 必須 | — | 1 文字以上 |
| `kind` | enum | 必須 | — | `kindSchema` (12 種) |
| `layer` | enum | 必須 | — | `layerSchema` (16 種) |
| `sub_doc` | enum\|null | 条件付き | null | design+L1-L6 で必須、`VALID_SUB_DOCS[layer]` (IMP-026) |
| `drive` | enum | 必須 | — | `driveSchema` (5 種、専門職のみ: be/fe/fullstack/db/agent。mode 値除去済 = PLAN-DISCOVERY-04 V7 / PLAN-REVERSE-01 R3。SSoT = data.md §3 / `src/schema/index.ts`) |
| `status` | enum | 省略可 | `"draft"` (運用既定) | `statusSchema.default("draft")` (draft/confirmed/completed/archived) |
| `route_mode` | string | 省略可 (created>=2026-07-01 は route certificate lint で必須) | `""` | 駆動モデル宣言の正本 (mode 第一級化、PLAN-L7-243)。`drive_runs.mode` は route_mode → plan_id prefix → kind の順で導出 (`src/schema/mode-catalog.ts`) |
| `workflow_phase` | enum\|null | 条件付き | null | kind=poc/reverse で必須、`workflowPhaseSchema` (10) |
| `decision_outcome` | enum\|null | 条件付き | null | kind=poc+S4 で必須、`decisionOutcomeSchema` (3) |
| `confirmed_reverse_type` | enum\|null | 条件付き | null | kind=reverse で必須、`reverseTypeSchema` (5) |
| `forward_routing` | enum\|null | 条件付き | null | reverse+R4 で必須、`forwardRoutingSchema` (5) |
| `promotion_strategy` | enum\|null | 条件付き | null | reverse+R4 で必須、`promotionStrategySchema` (4) |
| `agent_slots` | array<{role,slot_label}> | 任意 | `[]` | `agentSlotSchema` = {role:`roleSchema`, slot_label} のみ (frontmatter.ts 実装)。**model フィールドは持たない** — subagent の model 明示は agent-guard (別経路、`.claude/hooks/agent-guard.ts`) が管理。plan_registry に model を二重保存しない |
| `generates` | array<{artifact_path,artifact_type}> | 任意 | `[]` | artifact_type=`artifactTypeSchema` (19) |
| `dependencies` | {parent?,requires[],blocks[]} | 任意 | `{}` | 循環依存禁止 (§7) |
| `carry` | array<string> | 任意 | `[]` | child entity |
| `created`/`updated` | string(date) | 必須 | — | ISO date |

### §2.2 Artifact (`artifact/<artifact_id>.json` + `trace/<plan_id>.json`)

| フィールド | 型 | 必須/任意 | 制約 |
|---|---|---|---|
| `artifact_id` | string | 必須 | primary key |
| `artifact_type` | enum | 必須 | `artifactTypeSchema` (19) |
| `path` | string | 必須 | repo 相対 path |
| `pair_artifact` | string\|null | 任意 | V-model pair (6 組、§7) |
| `trace.edges` | array<{from,to,kind}> | 必須 | 双方向 12 directed edge (G7) |
| `acceptance_criteria` | array<{ac_id,...}> | 任意 | AcId パターン (§4) |
| `acceptance_tests` | array<{at_id,...}> | 任意 | AtId、AC↔AT 被覆 |

### §2.3 Workflow (`phase.yaml` + `gate_runs/`)

| フィールド | 型 | 必須/任意 | 制約 |
|---|---|---|---|
| `current_phase` | enum | 必須 | `layerSchema` (L0-L14) |
| `gates.<gate_id>.status` | enum | 必須 | `pending`/`passed`/`failed`/`bypassed` |
| `gates.<gate_id>.evidence` | string(path) | 任意 | `gate_runs/<gate_id>-<ts>.json` |
| (gate_runs file) `gate_id` | string | 必須 | GateId パターン (§4)。primary key |
| (gate_runs file) `timestamp` | string(ts) | 必須 | ISO8601、ファイル名 `<ts>` と一致 |
| (gate_runs file) `plan_id` | string\|null | 任意 | 関連 Plan への参照 (foreign key) |
| (gate_runs file) `checks` | array<{name,result}> | 必須 | 決定論 check 結果 (FR-05) |

### §2.4 mode (`mode.yaml`、値オブジェクト state)

| フィールド | 型 | 必須/任意 | 制約 |
|---|---|---|---|
| `mode` | enum | 必須 | `orchestrationModeSchema` (`VALID_ORCHESTRATION_MODES` 5 種) |
| `runtime` | object | 任意 | detect 結果 (claude/codex 検出、standalone/claude-only/codex-only/hybrid) |
| `drive` | enum\|null | 任意 | 既定 drive (`driveSchema`) |
| `updated` | string(ts) | 必須 | ISO8601 |

### §2.5 Handover (`handover/CURRENT.json`)

| フィールド | 型 | 必須/任意 | 制約 |
|---|---|---|---|
| `state` | enum | 必須 | `current`/`consumed`/`stale` |
| `next_action` | string | 必須 | — |
| `context` | object | 任意 | session 引継ぎ |
| `created` | string(ts) | 必須 | stale 判定基準 |

### §2.6 評価 (`audit/*.jsonl`、Phase B)

| フィールド | 型 | 必須/任意 | 制約 |
|---|---|---|---|
| `batch_id` | string | 必須 | primary key |
| `invocation_log` | array | 任意 | AI 呼び出し記録 (FR-L1-20、append-only) |
| `scores` | object | 任意 | accuracy_score / kpi (Phase B) |

### §2.7 SQLite projection DB の定義 (`harness.db`)

`harness.db` は legacy DB schema を流用せず、YAML/JSON state と docs を正規化して V-model feedback loop に使う projection DB。Node runtime では `node:sqlite` を第一候補とし、Node 互換が必要な adapter のみ `better-sqlite3` を検討する。

#### §2.7.1 canonical ledgerファイル正本registry

| ファイル | physical ownership | rebuild / migration / backup |
|---|---|---|
| `.ut-tdd/harness.db` | rebuildable projection only | docs/stateとcanonical ledgerのread-only入力からrebuild可能。truncate/deleteはprojection ownerだけが実行し、canonical receiptを保持しない |
| `.ut-tdd/ledger/harness-ledger.db` | PLAN asset/revision/admission canonical ledger | PLAN ledger migration registryだけがschemaを変更する。projection rebuild/deleteから隔離し、欠落・未知version・digest不整合はfail-close |
| `.ut-tdd/ledger/cutover-ledger.db` | cutover head/transition/typed object/ref canonical ledger | cutover固有`user_version`・migration registry・online backup/restoreだけが変更する。unknown newer、downgrade、migration failureはcanonical bytes不変でfail-close |

cutover tablesを`.ut-tdd/harness.db`又はPLAN ledgerへ作成してはならない。projection writerは
`cutover-ledger.db`をread-only transactionで投影し、rebuild/truncate/delete/migrationを伝播しない。
backup/restoreはcutover DB全体とhead/refs/object digestを同一snapshotとして扱い、projection backupで代替しない。
本registryは[architecture.md](../L4-basic-design/architecture.md)の3 DB boundaryと
[internal-processing.md](internal-processing.md)のcutover writer/CAS契約を物理正本として双方向に拘束する。

| table | primary key | 主な列 | 入力 |
|---|---|---|---|
| `artifact_registry` | `artifact_id` | `artifact_type`, `path`, `pair_artifact`, `status`, `updated_at` | docs/test-design、source catalog、trace state を入力とする。 |
| `model_runs` | `run_id` (TEXT) | `runtime` (TEXT), `model` (TEXT), `role` (TEXT), `drive` (TEXT), `plan_id` (TEXT), `started_at` (TEXT), `completed_at` (TEXT), `evidence_path` (TEXT), `input_tokens` (INTEGER), `output_tokens` (INTEGER), `cached_input_tokens` (INTEGER), `reasoning_tokens` (INTEGER), `cost_usd` (REAL) | Codex / Claude / worker / reviewer の execution evidence を記録する。token telemetry 5 列 (FR-L1-38、PLAN-L7-57) は review-evidence 由来行で NULL、token-tracker がセッションログから投入した行のみ非 NULL。`cached_input_tokens`/`reasoning_tokens` は runtime により欠ける (Claude=cache_read、Codex=cached_input/reasoning)。`cost_usd` は Claude のみ算出可 (Codex は pricing source 未取得で NULL)。 |
| `trace_edges` | `edge_id` | `from_artifact`, `to_artifact`, `edge_kind`, `plan_id`, `status` | artifact trace state |
| `coverage` | `coverage_id` | `scope`, `subject_id`, `metric`, `value`, `threshold`, `status` | test coverage / trace coverage / plan coverage を保存する。 |
| `findings` | `finding_id` (TEXT) | `kind` (TEXT), `severity` (TEXT), `subject_id` (TEXT), `source` (TEXT), `status` (TEXT), `evidence_path` (TEXT), `next_action` (TEXT) | doctor / vmodel lint / review findings を保存する。 |
| `gate_runs` | `gate_run_id` | `gate_id`, `plan_id`, `status`, `checked_at`, `evidence_path` | `.ut-tdd/gate_runs/*.json`, CI evidence |
| spec IR tables | §9.9 | `spec_defs`, `spec_relations`, `document_catalog_entries`, `spec_rag_closure_entries`, `detector_route_candidates` | 仕様 IR / 文書カタログ / spec 閉包 RAG / 起票候補 projection。§2.7 基礎表を正本化せず、詳細は §9.9 で定義する。 |

doctor / vmodel lint は `trace_edges` の orphan 0、`coverage.status=fail` の gate fail-close、`findings.status=open` の severity 別 gate 判定を検証する。projection と入力 state の不一致は `findings` に保存する。

S7 で PLAN 用の表と索引を現行の schema registry から外す。登録対象の正本は L6「PLAN 機構退役」§3。既存 DB の表・索引・行は保持し、migrate と rebuild は登録外になった旧表を変更しない。新規投影は旧表を読み書きせず、互換列として持つ `plan_id` には NULL を記録する。

telemetry provenance invariant (PLAN-L7-188): 「fired」「used」「executed」「works」を主張するために使う populated telemetry table は、runtime provenance と deterministic projection を区別する。provenance-enforced mode では、`skill_invocations`、`test_runs`、`guardrail_decisions`、`model_runs` が projection-only row (`runtime_rows=0` かつ `projection_rows>0`) だけで populated されている場合は fail-close する。default doctor は runtime capture 配線まで partial migration state として surface してよいが、verification-strategy close は projection-only telemetry を substance として扱えない。doctor は in-memory rebuild に runtime Claude/Codex session usage を overlay し、JSONL token/cost telemetry から値付き `model_runs` row を project する。deterministic `db rebuild` は source projection のままであり、user runtime log は scan しない。session-log `forced_stop` event は runtime safety decision であり、non-empty `session_id`、`mode=runtime-hook`、session JSONL evidence を持つ `guardrail_decisions` へ project する。通常の `tool_use` event は guardrail telemetry を fabricate してはならない。session-log `Bash (skill)` event は runtime skill suggestion/use telemetry であり、non-empty `session_id` と `source=runtime-hook:skill-suggest` を持つ `skill_invocations` へ project する。generic `Bash (bash)` event は invocation metrics を fabricate しないように ignore する。

## §3 値オブジェクトの物理表現 + SubDoc zod 化 (IMP-026)

data.md §3 の 12 値オブジェクトは全て **enum string** で物理表現 (JSON では文字列)。

| 値オブジェクト | 物理表現 | src/schema 状態 |
|---|---|---|
| Kind/Layer/Drive/WorkflowPhase/ArtifactType/DecisionOutcome/PromotionStrategy/ForwardRouting/Role/OrchestrationMode/ReverseType | enum string | **実装済** (11 zod enum) |
| Status (lifecycle) | enum string (`VALID_STATUSES` 4 種) | **実装済** (data.md §5 lifecycle の物理) |
| **SubDoc** | enum string (層別) | **実装済** (`VALID_SUB_DOCS` / `subDocSchema` / layer×sub_doc superRefine、IMP-026) |

**SubDoc zod 化方針 (IMP-026 解消済み)** — 値域は **requirements §1.10.G.1 が SSoT** で、`src/schema/index.ts` / `src/schema/frontmatter.ts` に実装済み:
```
// src/schema/index.ts (実装値と同期、PLAN-L7-459 H7 で snapshot 更新):
export const VALID_SUB_DOCS = {
  L1: ["business", "functional", "nfr", "technical", "screen"],              // 5
  L2: ["screen-list", "screen-flow", "ui-element", "wireframe"],             // 4
  L3: ["business", "functional", "nfr", "screen-functional"],                // 4
  L4: ["data", "architecture", "function", "external-if", "security",
       "ui-standard", "report", "batch", "notification", "code-value"],      // 10
  L5: ["physical-data", "module-decomposition", "internal-processing",
       "if-detail", "ui-detail"],                                            // 5
  L6: ["function-spec", "class-design", "edge-case", "screen-spec"],         // 4
} as const;
// subDocSchema + frontmatter superRefine で layer×sub_doc 整合を fail-close
```
> 値域の実装 SSoT は `src/schema/index.ts` (`sub-doc-catalog-drift` doctor gate が requirements
> §1.10.G.1 表との drift を fail-close 検証)。本 snapshot は説明用であり、正は常に schema 実装。
> 旧 snapshot の不整合注記 (IMP-029) は IMP-026 実装で解消済 (L3 は実態値 `functional` 等へ
> 正規化され `screen-functional` / L5 `ui-detail` / L6 `screen-spec` 等が追加された)。

## §4 ID 採番 / index / 参照整合

| ID 型 | 物理パターン (regex) | 採番 | index |
|---|---|---|---|
| PlanId (**設計仕様**) | `^PLAN-L\d+-\d{2}-[a-z0-9-]+$` (層別) / `^PLAN-\d{3}-[a-z0-9-]+$` (cross) | 起票時 (layer×sub-doc 通し連番) | filename = plan_id |
| FrL1Id | `^FR-L1-\d{2}$` | 要求定義時 | registry 内 key |
| FrId | `^FR-\d{2}$` | L3 詳細化時 | — |
| AcId | `^AC-(FR\|NFR\|UX)-\d{2}-\d{2}$` 等 | AC 設計時 | artifact 内 |
| AtId | `^AT-.+$` | テスト設計時 | artifact 内 |
| ImpId | `^IMP-\d{3}$` | backlog 観測時 | backlog table |
| GateId | `^G\d+(\.\d+)?$` (G0.5-G14) | 固定 | phase.yaml key |

- **参照整合 (物理)**: 集約間は ID 文字列参照のみ (data.md §2)。孤児検出 = 参照先 file/key の存在確認 (`ut-tdd doctor`)。
- **採番衝突防止**: 同一 layer+sub_doc の status∉archived 2 重起票は plan lint で exit 1 (requirements §G.1)。
- **⚠ 実装 regex との乖離 (IMP-004)**: 上記「設計仕様」regex (層別 `PLAN-L\d+-\d{2}-slug`) に対し、`src/schema/frontmatter.ts` の現 `planIdSchema` = `^(PLAN-\d{3}(-[a-z0-9-]+)?|PLAN-MM-\d{3})$` は **3 桁形式のみ**で層別 ID を通さない。現行 PLAN (PLAN-L4-01-data 等) は plan lint 有効化で全件 reject される。**SSoT decision (層別を正本とし frontmatter.ts regex を拡張) を plan-id-schema lint 実装前に確定** (IMP-004、§8 carry)。

## §5 state file ↔ `src/schema` zod 1:1 対応

| state file | zod スキーマ (src/schema) | 検証タイミング |
|---|---|---|
| `plan_registry/*.json` (frontmatter 部) | `frontmatter.ts` (frontmatterBaseSchema + kind 別 superRefine) | PLAN 起票 / lint |
| 各 enum フィールド | `kindSchema`/`layerSchema`/`driveSchema`/... (index.ts、11) | 読込時 |
| sub_doc | `subDocSchema` (**実装済、IMP-026**) | 読込時 |
| status | `statusSchema` | 読込時 |
| `gate_runs/*.json` の command | `recommendedCommandV1Schema` | gate 実行時 |

> **読込原則**: state file は読込時に必ず zod で `parse` し、不正な state を早期 fail-close (ADR-001 enum drift 根絶)。書込時は型付きオブジェクト → JSON serialize。

## §6 drive 別区画 (FR-L1-40)

- 物理: `.ut-tdd/drive/<drive>/plan_registry/<plan_id>.json` (`<drive>` ∈ `VALID_DRIVES` 5 種)
- 隔離不変条件: 同一 plan_id が複数 drive 区画に存在 → fail-close (data.md §6、`ut-tdd doctor` 検出)
- `skip_sub_doc` 機械強制: drive×sub_doc 整合 (requirements §G.1: fe/fullstack/agent で L2/L10 skip → exit 1)

## §7 不変条件の物理検証点

| data.md §6 不変条件 | 物理検証点 | 実装 |
|---|---|---|
| 逆ピラミッド禁止 | artifact trace に design+impl あれば test_design+test_code edge 必須 | G6/G7 (trace file 検証) |
| pair = V-model 6 組 | `pair_artifact` ↔ `V_MODEL_PAIRS` 照合 | zod refine (実装済 enum) |
| **ペア未充足 = back-fill 未完の機械検知 (A-84)** | 設計 artifact に対し対のテスト設計 artifact が state に不在、または `placeholder_deps` 未解消 → fail-close。back-fill 完了まで error 継続 (V-model 最終整合=孤児0 を DB 側で保証、人手非依存) | **doctor / vmodel lint (L7)**、FR-L1-49 drift lint も同機構 (IMP-033 rule) |
| kind=poc → S0-S4 ∧ cross | frontmatter superRefine | **実装済** (frontmatter.ts) |
| kind=design+L1-L6 → sub_doc ∈ VALID_SUB_DOCS | frontmatter superRefine | **実装済** (IMP-026) |
| agent_slot.model allowlist | agent-guard (別経路) | **実装済** |
| 集約間参照整合 | doctor / lint hard gates (backfill、impl-plan-trace、tracked-canonical、dependency-drift、descent-obligation) | 実装済 |

> **back-fill の整合保証 (PO 確定 2026-06-01)**: 上位設計 (L4 等) が仕様未確定で対のテスト設計を書けない項目は Artifact に `placeholder_deps` (依存: どの層で何が確定したら書けるか) を持たせる。L6 機能設計で仕様確定 → テスト設計を back-fill → `placeholder_deps` 解消。最終形では **未解消の placeholder / pair edge 欠落は doctor が孤児として fail-close**し、V-model 状態が最終的に整う (孤児 0) ことを **DB(state) 側から機械保証**する。「入るべきところが入っていなければ DB 側からも検知」(PO)。Current status: dedicated `placeholder-deps` doctor gate is implemented in `src/lint/placeholder-deps.ts` and active design/test-design docs with stale L7 waiting placeholders fail-close.

## §8 carry → L7 単体テスト

- **SubDoc zod 化** (IMP-026): `src/schema/index.ts` に `VALID_SUB_DOCS` + `subDocSchema` 追加、`frontmatter.ts` superRefine 拡張 (layer×sub_doc) + テスト実装済み
- **state 読込/書込 module**: `.ut-tdd/` file ↔ zod parse/serialize の実装 (architecture.md runtime/state)
- **doctor check_business_entity_coverage**: state file ↔ src/schema 齟齬検出の実装 (data.md §8 / L1 §10.2 carry)
- **`placeholder_deps` + ペア未充足検知** (A-84、PO back-fill 整合保証): Artifact schema に `placeholder_deps: array<{waiting_layer, waiting_spec}>` を追加し、doctor / vmodel lint で「設計 artifact に対の test_design artifact 不在 or `placeholder_deps` 未解消 → fail-close」を実装する。back-fill 完了で解消、V-model 最終整合 (孤児0) を DB 側で機械保証。FR-L1-49 drift lint と同じ IMP-033 rule engine に rule 型として登録。**Current status**: active design/test-design docs の L7 待ち `placeholder_deps` と旧「未実装」記述は `src/lint/placeholder-deps.ts` + doctor hard gate で fail-close 済み。**`waiting_layer` の2類型 (A-85 self-review I-3)**: ① **spec back-fill 型** (`waiting_layer` = 設計層、例 L6) = 対のテスト設計を*書く*のに上位仕様 (関数 signature 等) 確定待ち (例 ST-ASSET-04)。② **実装状態解消型** (`waiting_layer` = L7) = テスト設計は書けているが検証対象の状態が実装/コンテンツ整備で初めて materialize する (例 ST-ASSET-05 skill curate 完了 / ST-ASSET-07 guard→roster 切替)。**2類型認識の機械化 (IMP-107、2026-06-19)**: `src/lint/placeholder-deps.ts` が両類型を構造認識する — 型② (L7) の active doc 残存は **hard-fail** (repo は L7 到達済ゆえ解消されるべき)、型① (L1-L6) は item 単位の正当な carry でありうるため **検出数のみ surface** (band freeze ≠ item spec 確定、false-positive 回避)、未知 `waiting_layer` (L0-L14 外) は typo として hard-fail。**型①の threshold** (= IT-ASSET-07「waiting_layer 到達後の未解消 = failure」) は `descent-obligation` lint の impl-ahead 検査 (defer ledger: impl 未着地=deferred carry / 着地済+未 discharge=unmet 違反) が**正本担当**し重複させない。green message は「L7 waits=0 / spec-backfill waits=N [threshold=descent-obligation]」と coverage を明示し、「green = placeholder_deps 完全 fail-close」の誤読を塞ぐ。oracle U-PHDEPS-001..006。
- **物理 schema の object 型詳細** (agent_slots/generates/dependencies の入れ子型) は L7 実装時に zod object で確定
- evaluation_batch (Phase B) の物理 schema は Phase B telemetry 着手時に詳細化
## §9 Harness DB 参照フィードバック projection (PLAN-L5-08)

PLAN-L5-08 は、SQLite を単なる storage ではなく reference-feedback mechanism とする user requirement に対し、欠けていた L5 slice を追加する。DB は docs/state/logs の projection であり、governance docs の authoring source ではない。

外部根拠: SQLite FTS5 は external/contentless index pattern を support するため、`search_index` は primary content storage ではなく rebuildable projection として指定する。OpenTelemetry semantic conventions は logs/traces/metrics correlation のために attribute 付き named event を使える。W3C PROV は provenance を entity/activity/agent で捉えるため、ここでは artifact/run/agent または skill に map する。

### §9.1 projection table 拡張

**型表記の凡例 (PLAN-RECOVERY-12)**: 本節・§2.7・§9.4 の列名直後の `(TYPE)` は
`src/schema/harness-db-tables-core.ts` (`col()`/`pk()`) の実装型を正本として転記した
SQLite 型 (`TEXT`/`INTEGER`/`REAL`)。列名を `db-projection-coverage` gate
(`src/lint/db-projection-coverage.ts`) が backtick 単位で厳密突合するため、型は
backtick の**外側**に丸括弧で付記し、列名の backtick 内容は schema の列名と完全一致させる
(型を同じ backtick 内に混在させると機械突合が壊れるため、意図的にこの表記にしている)。

| table | 主キー | 必須 columns | 目的 |
|---|---|---|---|
| `drive_runs` | `drive_run_id` | `plan_id`, `session_id`, `drive`, `mode`, `layer`, `kind`, `started_at`, `completed_at`, `status` | V-model 以外の mode を含む drive/model 実行 lane を記録する。 |
| `hook_events` | `event_id` | `session_id`, `plan_id`, `hook_name`, `event_type`, `occurred_at`, `digest`, `evidence_path` | SessionStart/PostToolUse/Stop、gate、PLAN event を state projection へ結合する。 |
| `skill_invocations` | `skill_invocation_id` | `session_id`, `plan_id`, `skill_id`, `layer`, `drive`, `fired_at`, `source`, `accepted` | 実際に発火した skill event を永続化する。 |
| `skill_recommendations` | `skill_recommendation_id` | `session_id`, `plan_id`, `skill_id`, `rank`, `score`, `reason`, `recommended_at` | skill firing rate と recommendation quality の denominator を永続化する。 |
| `feedback_events` | `feedback_event_id` (TEXT) | `finding_id` (TEXT), `plan_id` (TEXT), `source_table` (TEXT), `source_id` (TEXT), `source_generation` (TEXT), `source_color` (TEXT), `signal_type` (TEXT), `severity` (TEXT), `status` (TEXT), `next_action` (TEXT), `created_at` (TEXT) | 再構築可能なsource観測をreplanning inputへ変換する。`source_generation`は意味状態から決定論的に生成し、同一観測のrebuildでは変えない。`source_color`は`artifact_progress.color`(red/yellow/green)をfeedback入力へ運ぶ列で、§9.5の`feedback_events.source_table/source_id/source_color`prose記述と本表を一本化する。 |
| `feedback_lifecycle` | `lifecycle_id` | `feedback_event_id`, `source_generation`, `state`, `occurred_at`, `reason` | `.ut-tdd/logs/feedback-lifecycle.jsonl` のappend-only消化履歴を投影する。同一generationのterminal stateをrebuildで再openしない。 |
| `memory_entries` | `memory_id` | `kind`, `title`, `body`, `tags`, `source_path`, `updated_at`, `content_hash` | `.ut-tdd/memory/*.md` の authored memory を Claude/Codex 共有の **metadata index** として project する。**本文の正本はファイルであり、読み手 (SessionStart surface / recall) は `MemoryService` 経由でファイルから本文を読む**。本 table の役割は `content_hash` による鮮度照合で、`body` 列は後方互換のため残置 (読み路では参照しない、PLAN-L7-189 §5)。 |
| `quality_signals` | `signal_id` | `source`, `subject_id`, `metric`, `value`, `threshold`, `status`, `computed_at` | orphan count、coverage、stale approval、gate-confirm coupling、schedule lint などの machine-check metrics を保存する。 |
| `search_index` | `search_id` | `subject_type`, `subject_id`, `path`, `title`, `tokens`, `summary`, `updated_at` | PLAN/artifact/finding/skill/model/session query の lookup cost を下げる。 |
| `workflow_runs` | `workflow_run_id` | `plan_id`, `drive_run_id`, `workflow`, `phase`, `ready_status`, `blocked_reason`, `human_required`, `checked_at` | workflow automation readiness を query 可能かつ data-backed にする。 |
| `guardrail_decisions` | `guardrail_decision_id` | `plan_id`, `session_id`, `guardrail`, `decision`, `mode`, `human_signoff_required`, `evidence_path`, `decided_at` | agent-guard、review evidence、escalation、same-model approval check の safety decision を永続化する。 |
| `automation_assets` | `asset_id` (TEXT) | `asset_type` (TEXT), `path` (TEXT), `trigger` (TEXT), `role` (TEXT), `capability` (TEXT), `skill_type` (TEXT), `category` (TEXT), `applies_layers` (TEXT), `applies_drive_models` (TEXT), `drift_status` (TEXT), `indexed_at` (TEXT) | skill/roster/command docs を automation input と search subject として catalog 化する。`skill_type`/`category`/`applies_layers`/`applies_drive_models` は skill 資産の適用範囲 (層/drive_model) を machine-queryable にする。 |
| `issue_queue` | `issue_queue_id` (TEXT) | `source_event_id` (TEXT), `plan_id` (TEXT), `target` (TEXT), `title` (TEXT), `body` (TEXT), `status` (TEXT), `human_approval_required` (INTEGER), `approved_by` (TEXT), `approved_at` (TEXT), `external_issue_id` (TEXT), `external_issue_url` (TEXT), `created_at` (TEXT) | trouble/retry/detector 由来の feedback signal を GitHub issue dry-run queue として保持し、human approval 前の外部 mutation を防ぐ (由来: PLAN-L3-05)。§9.15 engine-swap 世代からは互換 read model に降格し (`execution_episodes` 系が正本)、新規 episode の正本にはしない。 |
| `trouble_events` | `trouble_event_id` (TEXT) | `source_event_id` (TEXT), `plan_id` (TEXT), `category` (TEXT), `severity` (TEXT), `summary` (TEXT), `status` (TEXT), `created_at` (TEXT) | `hook_events` の `forced_stop`/`error`/`failed` 系 event と `quality_signals.metric=trouble_event_rate` を trouble taxonomy row として永続化する (由来: PLAN-L3-05)。 |
| `retry_events` | `retry_event_id` (TEXT) | `plan_id` (TEXT), `workflow` (TEXT), `phase` (TEXT), `attempt_count` (INTEGER), `status` (TEXT), `created_at` (TEXT) | 同一 `plan_id`/`workflow`/`phase` の `workflow_runs` 複数回 attempt を retry/bottleneck signal として集計する (由来: PLAN-L3-05)。 |
| `improvement_log` | `improvement_log_id` (TEXT) | `source_event_id` (TEXT), `plan_id` (TEXT), `category` (TEXT), `summary` (TEXT), `next_action` (TEXT), `status` (TEXT), `created_at` (TEXT) | `issue_queue`/`retry_events` から self-improvement backlog row を派生させ、feedback loop の closure evidence にする (由来: PLAN-L3-05)。 |

§2.7 の登録表を必須とする。source ID が存在する場合は `artifact_registry`、`model_runs`、`findings`、`gate_runs` を参照する。必要な join key が欠けた場合は `findings` に記録する。

### §9.2 skill/model metrics の定義

skill firing rate は chat memory ではなく persisted row から計算する。

- `skill_firing_rate = count(skill_invocations where fired) / count(skill_recommendations)`
- `skill_acceptance_rate = count(skill_invocations where accepted=true) / count(skill_invocations)`
- provenance 分離 (PLAN-L7-262): 上記 2 metric の分子 (invocations) は
  `source LIKE 'runtime-hook:%'` の実 runtime 発火のみを数える。`auto-projection:*` の
  間接推定行は監査参照用に保持するが metrics へ混ぜない。算出 signal の `source` は
  `skill-metrics:runtime` で算出元を明示する。session_id は空文字を許さず、rebuild 由来行は
  `rebuild:indirect`、session 不明の CLI 経路は `cli:unknown-session` を明示する。
  skill context 注入の成功/skip は session JSONL の `skill_injection` event として記録する
  (silent fail-open の禁止)。
- `model_selection_trace = model_runs.plan_id + drive_runs.drive_run_id + skill_recommendations.reason`
- `automation_readiness = workflow_runs.ready_status + open findings by plan/workflow + guardrail_decisions.decision`
- `guardrail_block_rate = count(guardrail_decisions where decision=block) / count(guardrail_decisions)`

DB が保存するのは ID、reason、score、redacted summary のみにする。raw provider transcript、secret、credential、PII は scope 外とする。

### §9.3 index と invariant

必須 index:

- `idx_trace_from_to(from_artifact, to_artifact)`
- `idx_findings_subject_status(subject_id, status, severity)`
- `idx_hook_session_plan(session_id, plan_id, occurred_at)`
- `idx_skill_plan_skill(plan_id, skill_id, fired_at)`
- `idx_memory_kind_updated(kind, updated_at)`
- `idx_feedback_source(source_table, source_id)`
- `idx_feedback_lifecycle_event(feedback_event_id, source_generation, occurred_at)`
- `idx_search_subject(subject_type, subject_id)`
- `idx_issue_queue_plan_status(plan_id, status, created_at)`
- `idx_trouble_events_plan_category(plan_id, category, created_at)`
- `idx_retry_events_plan_phase(plan_id, workflow, phase)`
- `idx_improvement_log_status(status, created_at)`

不変条件:

- すべての `drive_runs`、`hook_events`、`skill_*`、`feedback_events`、`quality_signals` row は `plan_id` または `session_id` を持つ。
- すべての `workflow_runs`、`guardrail_decisions`、`automation_assets` row は source path または evidence path のいずれかを持ち、non-ready automation は closing finding なしに ready として現れない。
- すべての non-green lint/doctor/vmodel/gate result は `findings` と optional `quality_signals` で表現できる。
- `search_index` は docs/state/logs から rebuild 可能であり、authoritative state を変更せず delete/rebuild できる。
- `feedback_events`は観測projection、`feedback_lifecycle`はdurableな消化履歴projectionである。current generationの最新transitionだけがsurface可否を決め、terminal eventのsourceをfinding/signal fallbackで再表示しない。
- `issue_queue.human_approval_required=1` の row は `external_issue_id`/`external_issue_url` が確定するまで `status=queued_dry_run` を維持し、human approval なしに GitHub へ外部 mutation しない (`guardrail_decisions.guardrail=external-github-issue-approval` と 1:1、由来: PLAN-L3-05)。
- `trouble_events`/`retry_events`/`improvement_log` は `hook_events`/`quality_signals`/`workflow_runs`/`issue_queue` から再構築可能な projection であり、authoring source ではない (由来: PLAN-L3-05)。

### 9.3.1 リファクタ候補 lifecycle 投影

`refactor_candidates` は候補検出結果の rebuild 可能な projection とする。triage 判断の正本は
追跡下の個別 receipt (`docs/governance/refactor-candidate-decisions/<candidate-key-suffix>/<decision-digest>.json`)
とし、DB 行は receipt を含む authoring source から再生成する。decision receipt の file name と内容は
同じ `decision_digest` に束縛する。`candidate-key-suffix` は `candidate_key` の
`refactor-candidate:` prefix 後の 16 lowercase hex である。

| table | 主キー | columns | 目的 |
|---|---|---|---|
| `refactor_candidates` | `candidate_key` | `kind`, `path`, `subject`, `confidence`, `score`, `threshold`, `state`, `linked_plan_id`, `reason`, `first_seen_at`, `last_seen_at`, `decided_at` | detector fields は現行ソースから再計算し、`state` / `linked_plan_id` / `decided_at` は decision receipt から再投影する。検出されなくなった候補の判断も receipt から再投影し、再検出時に `open` へ戻さない。 |

State semantics は次の通り。

- `open`: detector が現在も検出しており、まだ triage されていない。
- `accepted`: Refactor PLAN へ進める判断済み。`linked_plan_id` が必須。
- `rejected`: false-positive または現時点で対応しない判断済み。再検出されても `open` に戻さない。
- `implemented`: 対応済み。`linked_plan_id` が必須。

#### AC-012 decision receipt 契約 (draft)

Receipt は次の exact field を持つ tracked JSON object とする: `schema_version = "ut-tdd.refactor-candidate-decision/v1"`,
`candidate_key`, `kind`, `subject`, `decision` (`accepted|rejected|implemented`), `linked_plan_id` (accepted /
implemented では必須、rejected では null), `decided_at` (ISO 8601 UTC), `supersedes` (receipt digest の重複なし昇順配列),
`decision_digest`。Digest は `decision_digest` 自身を除く exact field set を `src/forward/domain/evidence-canonical.ts`
`canonicalJson` と同じ規則 (compact JSON、object key は UTF-8 byte order、array order は保持、string は JSON.stringify、
number は safe integer のみ、null は明示) で serialize した UTF-8 bytes に対する SHA-256 (`sha256:<lowercase hex>`) とする。
Path の file name は prefix `sha256:` を除いた lowercase hex + `.json` とし、receipt 内の full digest と一致させる。Reducer は
exact keys、receipt path suffix、digest、現行 `refactorCandidateKey({ kind, subject })` から導出した `candidate_key`、state 条件を照合する。

- 初回 decision は `supersedes: []`。後続 decision は現在の未 supersede receipt digest をすべて列挙する。
- 同じ内容・同じ digest の重複は idempotent。異なる decision branches が残る、supersede 先が存在しない / 別候補、
  digest・identity・path が一致しない、または cycle がある場合は fail-close する。複数の現在 leaf は、全 leaf digest
  を明示して supersede する新 receipt が追跡下へ加わるまで conflict のままとする。時刻順・git 更新順で winner を選ばない。
- 同じ候補に対する並行 worktree の異なる decision はそれぞれ別 receipt として残り、reducer は conflict として拒否する。
  どちらかを捨てる / 上書きするのではなく、全現在 leaf を列挙した明示 supersede receipt でのみ解決する。
- Detector observation fields は検出器から再生成する。既存 `reason` は detector rationale のままとし、receipt field として解釈
  しない。現行 decision API は決定理由を記録しないため、本契約は decision rationale を追加しない。Receipt は決定された候補の
  `kind` / `subject` と triage fields を保持し、現在の検出集合に無い決定済み候補も terminal projection row として維持する。

#### 既存 DB 行から receipt への検証境界 (draft)

既存 `refactor_candidates` 行の判断を receipt 化する migration が別 implementation PR で行われるまでは、既存行を直接削除・
truncate しない。Migration は旧 projection の非 `open` row ごとに、candidate identity / state / linked plan / decision time
に一致する receipt があることを検査し、source と receipt の集合・digest の両方向一致を確認する。1 件でも欠落、重複、
衝突、不一致があれば migration を fail-close し、既存行を保全する。検証が成功した後も、receipt projection と既存 DB 行の
decision values が一致した証跡を得るまで既存行は保全し、schema/table の削除は行わない。旧 key と新 key の自動 decision
移送は行わず、別 candidate identity として扱う。

必要 index:

- `idx_refactor_candidates_state(state, confidence, last_seen_at)`.
- `idx_refactor_candidates_plan(linked_plan_id, state)`.

不変条件:

- DB は projection であり authoring source ではない。`refactor_candidates` は triage state だけを保持し、
  Refactor PLAN 本文や設計差分を生成・承認しない。
- `quality_signals.status=warn` と `feedback_events` は `state=open` の high-confidence 候補だけに限定する。
- DB は decision authority ではない。rebuild は検証済 receipt を唯一の triage decision input とし、既存 DB row だけから
  decision を復元しない。
- `accepted` / `rejected` / `implemented` は rebuild で上書きしない。Receipt conflict は rebuild transaction 開始前に検出し、
  prior projection を rollback / 保全する。

### §9.4 UT evidence history projection の定義 (A-122 / IMP-109)

Phase 2 close review では、DB design が workflow、guardrail、skill、quality signal を既に project できる一方で、UT-specific feedback question にはまだ答えられないことが判明した。Phase 4 DB implementation 開始前に、以下の projection table を追加する。これらは derived data のままであり、authoring source は test file、PLAN artifact、vitest output、CI log、`.ut-tdd/` evidence とする。

| table | 主キー | 必須 columns | 目的 |
|---|---|---|---|
| `test_cases` | `test_case_id` (TEXT) | `test_run_id` (TEXT), `test_file` (TEXT), `test_name` (TEXT), `plan_id` (TEXT), `fr_id` (TEXT), `artifact_id` (TEXT), `kind` (TEXT), `oracle_id` (TEXT), `name` (TEXT), `first_seen_at` (TEXT), `last_seen_at` (TEXT), `status` (TEXT), `duration_ms` (REAL), `evidence_path` (TEXT) | 各 UT oracle を PLAN/FR/artifact で query 可能にする。 |
| `test_runs` | `test_run_id` (TEXT) | `session_id` (TEXT), `plan_id` (TEXT), `command` (TEXT), `runner` (TEXT), `runtime` (TEXT), `os` (TEXT), `shell` (TEXT), `scope` (TEXT), `started_at` (TEXT), `completed_at` (TEXT), `exit_code` (INTEGER), `evidence_path` (TEXT), `output_digest` (TEXT), `green_definition_id` (TEXT), `status` (TEXT) | 実行済みの定量 test command を 1 run として記録する。主対象は vitest/doctor/lint run である。`review_evidence.green_commands[]` は PLAN-local green command projection の frontmatter source とする。 |
| `test_results` | `test_result_id` (TEXT) | `test_run_id` (TEXT), `test_case_id` (TEXT), `oracle_id` (TEXT), `status` (TEXT), `duration_ms` (REAL), `failure_digest` (TEXT), `started_at` (TEXT), `completed_at` (TEXT), `message` (TEXT), `evidence_path` (TEXT) | case と run ごとの pass/fail/skip/todo を追跡する。 |
| `test_artifact_edges` | `edge_id` (TEXT) | `test_artifact_edge_id` (TEXT), `test_case_id` (TEXT), `test_run_id` (TEXT), `artifact_id` (TEXT), `plan_id` (TEXT), `source_path` (TEXT), `artifact_path` (TEXT), `edge_kind` (TEXT), `oracle_id` (TEXT), `evidence_path` (TEXT) | `trace_edges` を過負荷にせず、test evidence を V-model trace へ戻す。 |
| `test_flake_events` | `flake_event_id` | `test_case_id`, `window`, `pass_count`, `fail_count`, `flake_score`, `computed_at`, `evidence_path` | 不安定 test と duration regression を quality signal として surface する。 |

必須 UT-derived metrics:

- `ut_oracle_coverage = count(test_cases where oracle_id is not null) / expected U-* oracle count by plan`。
- `ut_plan_green_rate = count(test_runs where plan_id=X and exit_code=0) / count(test_runs where plan_id=X)`。
- `ut_flake_score` は alternating pass/fail history から計算し、`test_flake_events` に保存する。non-zero score は `quality_signals` row を作る。
- `green_definition_compliance = every test_runs.green_definition_id resolves and every required command in that definition has exit_code=0`。
- `review_green_command_compliance = every 2026-06-23-or-later confirmed/completed review_evidence entry has at least one projected test_runs row with exit_code=0, evidence_path, and output_digest`。

現在の実装注記 (2026-06-29): `projectReviewEvidenceRegistry` は deterministic harness.db rebuild 中に `review_evidence.green_commands[]` を empty `session_id` の `test_runs` へ project する (projection-only evidence)。さらに `projectHookEvents` は、sanitized Bash target が recognized verification verb (`vitest`、`test`、`tsc`、`doctor`、`lint`、`eslint`) の場合、session-log `tool_use` event から runtime-provenance `test_runs` row を derive し、non-empty `session_id` と session JSONL `evidence_path` を保持する。general UT runner ingestion、flake history、duration regression projection は別の IMP-109 scope に残す。

実装制約:

- Node を default execution runtime とする。collector は利用可能な場合 vitest JSON output を読み、individual case data が利用できない場合は command/evidence digest へ fallback する。
- DB write は core runtime で `node:sqlite` を使う。external adapter は同じ schema と rebuild semantics を維持する場合だけ compatibility layer を使ってよい。
- raw provider transcript、secret、PII は挿入しない。`failure_digest` は persistence 前に redaction を適用した bounded digest とする。
- missing `plan_id`、unresolved `oracle_id`、green definition mismatch は silent drop ではなく `findings` row にする。

### §9.5 cross-artifact relation graph と diagram projection (A-124 / IMP-118..120)

DB は cross-cutting impact analysis を query 可能にしなければならない。authoring sources は docs、source files、test files、PLAN frontmatter、audit records、logs、state files のままとする。relation graph は rebuildable projection であり、「これが変わった場合、他に何を review / fix / test / redraw すべきか」に harness が答えられるようにする。

| table | 主キー | 必須 columns | 目的 |
|---|---|---|---|
| `graph_nodes` | `node_id` | `node_type`, `subject_id`, `section_id` (nullable), `path`, `name`, `layer`, `kind`, `status`, `source`, `indexed_at` | source file、module、docs、PLAN、FR/AC/AT ID、DB table、test、finding、diagram を graph node に正規化する。`section_id` は doc 内 section granularity を保ち、impact expansion が section-level change を whole-doc node に潰さないようにする (A-128 F-3 / IMP-129①)。 |
| `dependency_edges` | `edge_id` | `from_node_id`, `to_node_id`, `edge_kind`, `strength`, `source`, `evidence_path`, `is_expected`, `is_actual`, `indexed_at` | import/reference/test/projection/implementation edge を保存し、design-declared expected edge と observed actual edge を区別する。 |
| `impact_rules` | `impact_rule_id` | `trigger_edge_kind`, `trigger_node_type`, `required_node_type`, `required_action`, `severity`, `gate`, `enabled` | relation edge を required co-change、review、test、Reverse、diagram-refresh action へ変換する。 |
| `impact_results` | `impact_result_id` | `change_set_id`, `root_node_id`, `impacted_node_id`, `required_action`, `status`, `reason`, `evidence_path`, `computed_at` | diff/session/PLAN ごとに算出した impact expansion を 1 件として永続化する。 |
| `artifact_progress` | `artifact_path` | `artifact_type`, `artifact_hash`, `state`, `color`, `linked_test_ids`, `linked_test_paths`, `linked_test_count`, `passed_test_run_ids`, `passed_test_run_count`, `dependency_checked`, `dependency_check_run_id`, `dependency_checked_at`, `dependency_check_source`, `open_dependency_impacts`, `recovery_plan_ids`, `reason`, `indexed_at` | rebuildable な artifact progress を永続化する。依存未検査または残存 impact があれば red、依存検査後の未検証は yellow、passing test run に link した artifact は green とする。S7 後は `recovery_plan_ids` を互換列として保持し、新規行は NULL とする。 |
| `artifact_progress_events` | `artifact_progress_event_id` | `artifact_path`, `artifact_type`, `previous_color`, `color`, `state`, `trigger`, `test_run_ids`, `dependency_check_run_id`, `recovery_plan_ids`, `reason`, `occurred_at` | artifact progress row から派生した workflow trigger 用の rebuildable event view。 |
| `tool_runs` | `tool_run_id` | `tool_name`, `tool_version`, `command`, `input_scope`, `exit_code`, `started_at`, `completed_at`, `evidence_path` | dependency-cruiser、Knip、Madge、Graphviz、Mermaid、D2 など optional adapter run を記録する。 |
| `diagram_artifacts` | `diagram_id` | `graph_snapshot_id`, `format`, `path`, `renderer`, `scope`, `created_at`, `evidence_path` | generated Mermaid/DOT/D2/SVG/PNG diagram output を traceable artifact として保存する。 |
| `graph_snapshots` | `graph_snapshot_id` | `scope`, `node_count`, `edge_count`, `hash`, `created_at`, `source_digest` | diagram と impact result を stable graph snapshot から再現可能にする。 |

必須 edge kind:

- `imports`: TS/JS import relation。
- `references`: Markdown/YAML/JSON path または ID reference。
- `declares_module`: design artifact が source module/building block を declare する。
- `implements`: source module が PLAN/FR/artifact を implement する。
- `tests`: test case/file が source module、artifact、FR、oracle を exercise する。
- `projects_to`: source doc/state/log が DB table へ project する。
- `visualizes`: diagram artifact が graph snapshot または scope を visualize する。

`artifact_progress` color semantics (FR-L1-51 / PLAN-L7-56 / PLAN-REVERSE-56):

- `red`: `dependency_checked = 0`、`open_dependency_impacts > 0`、または changed artifact が impact expansion 上の required design/requirement/test back-propagation を欠く状態。これには「implementation は存在するが L1/L3/L4/L5 registration が欠落する」を含む。
- `yellow`: 依存検査は済んでいるが、linked test evidence または passing `test_runs` 行が無い状態。
- `green`: `passed_test_run_count > 0`、`passed_test_run_ids` が passing `test_runs` row を特定する、`dependency_checked = 1`、`open_dependency_impacts = 0` を満たす状態。
- `dependency_check_run_id` / `dependency_checked_at` は dependency state を正当化した relation-impact check を記録する。`dependency_checked=1` は「row がない」ことだけから infer しない。
- S7 で recovery PLAN の検索を退役する。dependency impact と linked test の検証結果から色を決める。
- `feedback_events.source_table/source_id/source_color` は red/yellow `artifact_progress` row を workflow trigger input として記録し、recovery/reverse/refactor work を prose handover ではなく DB state から開始できるようにする。

必須 index:

- `idx_graph_node_type_subject(node_type, subject_id)`.
- `idx_graph_path(path)`.
- `idx_dependency_from_kind(from_node_id, edge_kind)`.
- `idx_dependency_to_kind(to_node_id, edge_kind)`.
- `idx_impact_change_status(change_set_id, status)`.
- `idx_artifact_progress_color(color, state)`.
- `idx_artifact_progress_tests(passed_test_run_count, dependency_checked)`.
- `idx_artifact_progress_events_path(artifact_path, occurred_at)`.
- `idx_feedback_source(source_table, source_id)`.
- `idx_tool_name_scope(tool_name, input_scope)`.
- `idx_diagram_scope_format(scope, format)`.

不変条件:

- すべての edge は既存の `graph_nodes` を参照する。
- すべての non-local source change は、`impact_results` row か impact expansion を実行できなかった理由を示す `findings` row のいずれかを生成する。
- expected-vs-actual mismatch は `findings` row になり、silent repair しない。
- diagram artifact は `graph_snapshots` から派生する。diagram を delete しても graph state は delete しない。
- external tool output は gate 利用前に正規化する。tool-specific JSON/DOT/Mermaid/D2 output は evidence であり、gate source of truth ではない。

tool adapter profile:

- core parser: TypeScript/Node AST と Markdown/YAML scanner。これを default SSoT path とする。
- optional dependency rule/graph は `dependency-cruiser` とする。
- optional unused dependency/export/file detector は `knip` とする。
- optional circular graph helper は `madge` とする。
- optional renderer: large SVG/PDF/PNG には Graphviz DOT、GitHub-readable Markdown diagram には Mermaid、presentation-quality architecture diagram には D2 を使う。

初期 impact rule:

- changed `src/**` node は、related design artifact、test/test-design artifact、reverse dependencies の review を要求する。
- changed design/test-design doc は、paired V-model artifact と trace edge review を要求する。
- changed DB projection table は、対応する `projects_to` source docs/state/logs と dependent quality/impact query の review を要求する。
- changed relation graph snapshot は、同じ scope の diagram artifact refresh または stale marking を要求する。

### §9.6 MCP と external verification profile projection (A-125 / IMP-121..124)

A-125 は relation graph を externally installed MCP servers、plugins、test foundations へ拡張する。これらは authoring source ではない。environment-dependent verification profiles として、discovery、probe result、invocation、normalized findings を query 可能にしなければならない。

| table | 主キー | 必須 columns | 目的 |
|---|---|---|---|
| `mcp_server_profiles` | `mcp_profile_id` | `name`, `package_ref`, `source_url`, `transport`, `command`, `args_digest`, `allowed_tools`, `read_only`, `requires_network`, `requires_docker`, `requires_auth`, `risk_tier`, `enabled`, `source`, `indexed_at` | Playwright、GitHub read-only、filesystem-workspace、git-workspace、fetch、sqlite、Docker MCP gateway などの allowed MCP profile を catalog 化する。 |
| `mcp_profile_triggers` | `trigger_id` | `mcp_profile_id`, `signal`, `workflow`, `layer`, `gate`, `reason`, `enabled` | agent memory に依存せず、workflow signal を profile recommendation へ map する。 |
| `mcp_server_runs` | `mcp_run_id` | `mcp_profile_id`, `session_id`, `plan_id`, `command`, `method`, `tool_name`, `started_at`, `completed_at`, `exit_code`, `evidence_path`, `normalized_status` | MCP Inspector、profile probe、allowed MCP tool invocation を永続化する。 |
| `verification_profiles` | `verification_profile_id` | `name`, `profile_type`, `package_refs`, `requires_docker`, `requires_browser`, `requires_network`, `green_definition_id`, `trigger_signals`, `enabled` | Vitest browser + Playwright、Testcontainers、MSW などの external test foundation を catalog 化する。 |
| `verification_recommendations` | `verification_recommendation_id` | `change_set_id`, `plan_id`, `profile_id`, `profile_kind`, `reason`, `source_rule`, `accepted`, `created_at` | relation-graph impact expansion が change に対して推奨した MCP/test profile を保存する。 |
| `external_tool_findings` | `external_finding_id` | `source_run_id`, `source_kind`, `finding_type`, `severity`, `subject_id`, `path`, `status`, `digest`, `created_at` | MCP、browser、container、mock/test profile output を gate-queryable finding へ正規化する。 |

必須 index:

- `idx_mcp_profile_name(name)`.
- `idx_mcp_triggers_signal(signal, workflow, gate)`.
- `idx_mcp_runs_profile_plan(mcp_profile_id, plan_id, started_at)`.
- `idx_verification_profile_type(profile_type, enabled)`.
- `idx_verification_recommendations_change(change_set_id, profile_kind, accepted)`.
- `idx_external_tool_findings_subject(subject_id, status, severity)`.

不変条件:

- enabled MCP profile はすべて allow-list と explicit `risk_tier` を持つ。
- `requires_auth=true` の profile は repo-tracked config だけでは enable できない。
- workspace filesystem/git profile は mount または repository path を workspace root に scope しなければならない。
- browser と Docker profile は利用不能でも recommendation され得る。absence は silent pass ではなく `findings` row にする。
- external command が実際に走った場合、`mcp_server_runs` と `verification_recommendations` は `tool_runs` (§9.5) または `test_runs` (§9.4) に join する (cross-section reference made explicit, A-128 F-3 / IMP-129⑤)。
- gate decision は normalized profile/run/finding row を使う。raw MCP output、screenshot、trace、log は bounded evidence artifact に留める。

初期 trigger rule:

- `ui_flow`, `web_target`, `browser_regression` -> `playwright-mcp` と `vitest-browser-playwright` を推奨する。
- `ci_failure`, `pr_review`, `backlog_sync` -> `github-mcp-readonly` を推奨する。write-capable GitHub profile は human approval を要求する。
- `db_integration`, `migration`, `service_contract` -> `testcontainers-node` と DB projection review を推奨する。
- `api_mock_gap`, `flaky_external_api` -> `msw` を推奨する。
- `mcp_server_added`, `mcp_profile_changed` -> accept 前に MCP Inspector `tools/list` smoke を要求する。

### §9.7 canonical document export projection の定義 (A-126 / IMP-126)

A-126 は canonical UT-TDD document に対する generated spreadsheet / Excel / PPTX conversion を追加する。これらの output は authoring source ではない。concept/planning docs、requirements、detailed design、PLAN、ADR、test-design、trace rows、normalized evidence links から派生する。

| table | 主キー | 必須 columns | 目的 |
|---|---|---|---|
| `document_export_profiles` | `document_export_profile_id` | `name`, `source_doc_family`, `format`, `renderer`, `package_ref`, `source_url`, `built_in`, `requires_package`, `requires_d2`, `enabled`, `risk_tier`, `trigger_signals` | canonical document family 向けの CSV、Markdown summary、XLSX、PPTX、D2-PPTX export profile を catalog 化する。 |
| `document_export_runs` | `document_export_run_id` | `profile_id`, `session_id`, `plan_id`, `source_doc_family`, `source_paths_digest`, `source_snapshot_hash`, `redaction_profile`, `started_at`, `completed_at`, `exit_code`, `evidence_path`, `normalized_status` | document conversion attempt と、その build に使った source snapshot を 1 件として記録する。 |
| `document_export_datasets` | `document_export_dataset_id` | `export_run_id`, `dataset_kind`, `row_count`, `column_digest`, `source_paths`, `source_section_digest`, `created_at`, `hash` | renderer output を reproduce / audit できるよう、render 前の document matrix/deck dataset summary を永続化する。 |
| `document_export_artifacts` | `document_export_artifact_id` | `export_run_id`, `format`, `path`, `renderer`, `byte_size`, `hash`, `created_at`, `evidence_path`, `stale_status` | generated CSV/Markdown/XLSX/PPTX artifact metadata を traceable document conversion evidence として保存する。 |
| `document_export_triggers` | `trigger_id` | `document_export_profile_id`, `signal`, `workflow`, `layer`, `gate`, `reason`, `enabled` | export trigger signal (requirements §6.8.11、`document_export_profile_changed` を含む) を export profile recommendation へ map する。これは `mcp_profile_triggers` と対称である (A-128 F-3 / IMP-129④)。 |

必須 index:

- `idx_document_export_profile_family(source_doc_family, format, enabled)`.
- `idx_document_export_run_family(source_doc_family, plan_id)`.
- `idx_document_export_run_snapshot(source_snapshot_hash)`.
- `idx_document_export_artifact_format(format, stale_status)`.
- `idx_document_export_triggers_signal(signal, workflow, gate)`.

不変条件:

- export artifact はすべて `document_export_run` を参照する。
- export run は source document paths、source snapshot hash、redaction profile を持つ。
- built-in CSV / Markdown table export は external package なしで利用可能とする。
- XLSX / PPTX / D2-PPTX profile は renderer readiness が証明されるまで disabled とする。renderer availability 欠落は finding にする。
- export dataset は、存在する source section ID、FR/AC/AT ID、PLAN ID、ADR ID、trace ID、status field、evidence link を保持する。
- export dataset は rendering 前に redact する。raw provider transcript、credential、secret、PII、raw MCP payload、screenshot、browser trace は export row に保存しない。
- generated file は evidence に限る。canonical Markdown/docs は source of truth のままとする。

初期 export profile:

- `doc-csv-matrix`: requirements、design、PLAN、ADR、trace、test-design の matrix rows。
- `doc-markdown-summary`: source links 付きの GitHub-readable conversion summary。
- `doc-xlsx-workbook`: ExcelJS または SheetJS optional renderer による multi-sheet workbook。
- `doc-pptx-deck`: PptxGenJS optional renderer による concept/requirements/design/ADR/PLAN/test-design deck。
- `doc-d2-pptx-diagram`: D2 optional renderer による graph/architecture/workflow diagram deck output。

### §9.8 screen entity と FR/BR→screen trace projection (IMP-140)

IMP-140: 15 screens (PM/HM/GD) と FR/BR→screen trace は `screen-list.md` / `screen-requirements.md` doc source のみに存在し、harness.db には存在しなかった。この projection により、HM-04 (DB browse)、HM-01 (feature-list → screen-requirement)、PM-06 (design-doc viewer) は doc-only ではなく DB-driven になる。screens は not-implemented とする (NFR-08、src/web は Phase B)。

| table | 主キー | 必須 columns | 目的 |
|---|---|---|---|
| `screens` | `screen_id` | `name`, `category`, `url`, `l1_ref`, `status`, `implemented`, `indexed_at` | 15 screens projected from `screen-list.md` §1 (画面 ID / 名 / カテゴリ / URL / L1 参照). `implemented=0` / `status=not-implemented` (NFR-08). |
| `screen_trace` | `screen_trace_id` | `screen_id`, `requirement_id`, `requirement_kind`, `relation`, `source` | `screen-requirements.md` §5.5 から FR/BR/UX → screen reverse-trace edge を project する。`requirement_kind` ∈ {fr, br, ux}。HM-01 feature-list → screen-requirement navigation を DB から支える。 |

必須 index:

- `idx_screens_category(category, screen_id)`.
- `idx_screen_trace_screen(screen_id, requirement_kind)`.

不変条件:

- `screens` row count は screen-requirements §1 の declared count (15 = PM 6 + HM 8 + GD 1) と一致する。`doc-consistency` gate も同じ doc source を数える。
- すべての `screen_trace.screen_id` は `screens.screen_id` を参照する (orphan trace edge なし)。
- `screens.implemented=0` は src/web (Phase B) まで維持する。反転には NFR-08 implementation-truthfulness evidence を要求する。
- source of truth は docs のままとする。この projection は `ut-tdd db rebuild` で deterministic に rebuild される derived read model であり、別の authoring surface ではない。

### §9.9 Vモデル spec IR / 文書カタログ / 起票候補 projection (PLAN-L5-13)

PLAN-L4-19 の宣言型 spec IR は、検出系と起票補助の read-model である。設計文書・テスト設計文書と参照文書から再構築し、不足と孤児を検出する。FilingTarget は L4 function §3.2.1 の正本から導出する。

| table | 主キー | 必須 columns | 入力 | 目的 |
|---|---|---|---|---|
| `spec_defs` | `spec_id` | `spec_kind`, `layer`, `sub_doc`, `owner_artifact_id`, `owner_path`, `section_anchor`, `title`, `lifecycle_status`, `plan_id`, `source_path`, `source_hash`, `indexed_at` | 所有 artifact 本文の `spec.defines` / `docs/governance/vmodel-typed-spec-definitions.md` bootstrap / design docs / PLAN frontmatter / test-design headings | 要件・設計要素・テスト設計要素を安定 ID と章 anchor で検索可能にする。typed spec 宣言は `section_anchor=spec.defines:<id>` として格納し、見出し推測より優先する。 |
| `spec_relations` | `relation_id` | `from_spec_id`, `to_spec_id`, `relation_kind`, `plan_id`, `status`, `source`, `evidence_path`, `indexed_at` | `spec.defines[].traces_from` / `traces_to` / `tests` / pair 宣言 / design-to-test 参照 / PLAN dependencies | `defines` / `requires` / `verifies` / `pairs` / `derives` / `supersedes` / `traces_from` / `traces_to` / `tests` を edge として保存し、未定義・未参照・双方向不一致・test backlink 欠落・missing-test・ledger mismatch を検出する。 |
| `document_catalog_entries` | `document_catalog_entry_id` | `doc_type_id`, `layer`, `sub_doc`, `category`, `requirement_class`, `applicability`, `default_status`, `source_doc_family`, `authoring_source_path`, `projection_table`, `profile_controlled`, `skip_reason_required`, `source_path`, `indexed_at` | `docs/governance/vmodel-document-catalog.md` | ZIP `catalog.yaml` 相当の文書種別カタログを投影する。`document-system-map.md` は意味定義、本 table は検出・検索が読む機械可読 read-model。 |
| `spec_rag_closure_entries` | `spec_rag_entry_id` | `spec_id`, `spec_kind`, `layer`, `sub_doc`, `rag`, `closure_status`, `requires_test`, `upstream_count`, `downstream_count`, `test_count`, `finding_count`, `impact_summary`, `source_path`, `indexed_at` | `spec_defs` × `spec_relations` × typed-spec closure findings | 要求・設計 ID がテストまで到達しているかを RAG read-model として保持する。 |
| `detector_route_candidates` | `route_candidate_id` | `source_table`, `source_id`, `detector_id`, `finding_kind`, `severity`, `subject_kind`, `subject_id`, `filing_target_id`, `target_layer`, `target_sub_doc`, `candidate_status`, `reason`, `evidence_path`, `computed_at` | findings / quality_signals / spec_relations | 検出結果を起票候補として保持する。`target_layer` / `target_sub_doc` は function §3.2.1 から再導出した snapshot であり、DB 独自の決定ではない。 |
| `agent_contracts` | `agent_contract_id` | `target_path`, `defines`, `read_first`, `done_when`, `source_path`, `source_hash`, `indexed_at` | `docs/governance/vmodel-agent-contracts.md` の `agent_contracts` 宣言 | ZIP の doc-local agent 契約を HARNESS の authoring source 契約として query 可能にする。`defines` / `read_first` / `done_when` は pipe-serialized TEXT で保持し、projection は source doc を更新しない。 |

必須 index:

- `idx_spec_defs_owner(owner_path, section_anchor)`.
- `idx_spec_defs_kind_layer_status(spec_kind, layer, lifecycle_status)`.
- `idx_spec_defs_plan(plan_id)`.
- `idx_spec_relations_from_kind(from_spec_id, relation_kind)`.
- `idx_spec_relations_to_kind(to_spec_id, relation_kind)`.
- `idx_document_catalog_layer_subdoc(layer, sub_doc, applicability)`.
- `idx_document_catalog_doc_type(doc_type_id, default_status)`.
- `idx_spec_rag_closure_rag_status(rag, closure_status)`.
- `idx_spec_rag_closure_spec(spec_id, requires_test)`.
- `idx_detector_candidates_source(source_table, source_id)`.
- `idx_detector_candidates_filing(filing_target_id, severity, candidate_status)`.
- `idx_detector_candidates_subject(subject_id)`.
- `idx_agent_contracts_target(target_path)`.

不変条件:

- すべての `spec_relations.from_spec_id` / `to_spec_id` は `spec_defs.spec_id` を参照する。orphan relation は `findings.kind=spec-ir-orphan-relation` として fail-close する。
- `spec_defs.layer` / `sub_doc` は `VALID_SUB_DOCS` と frontmatter schema に従う。未知 layer/sub_doc は projection で補正せず `findings` にする。
- typed spec 宣言の ID 形式、kind 欠落、重複 ID は `typed-spec-invalid-id` / `typed-spec-kind-missing` / `typed-spec-duplicate-id` finding にする。
- typed spec 宣言の `traces_from` / `traces_to` は双方向に閉じる。片側欠落は `typed-spec-trace-reverse-missing` finding にする。
- typed spec 宣言の `tests` は test spec 側の `traces_from` と閉じる。片側欠落は `typed-spec-test-backlink-missing` finding にし、test を要求する kind に test edge が無い場合は `typed-spec-test-missing` finding にする。
- typed spec 宣言は本文実体、台帳行、V-model phase と突合する。本文実体欠落は `typed-spec-body-missing`、台帳行欠落は `typed-spec-ledger-row-missing`、台帳ID未知は `typed-spec-ledger-unknown-id`、台帳ID重複は `typed-spec-ledger-duplicate-id`、phase 欠落は `typed-spec-ledger-phase-missing`、phase 逆流は `typed-spec-phase-direction-invalid` finding にする。
- typed spec 宣言の `source_path` が台帳 `ledger_sources` に含まれない場合は `typed-spec-owned-source-mismatch` finding にする。これは central bootstrap に残った所有外宣言、または誤った artifact への宣言移動を検出する。
- typed spec 宣言元 artifact から owner phase を解決できない場合は `typed-spec-owner-phase-missing`、台帳 `v_phase` と owner phase が食い違う場合は `typed-spec-phase-layer-mismatch` finding にする。owner phase は `typed_spec_phase_owner`、`executed_at_layer`、`layer`、path 由来 layer の順で解決する。
- agent contract は `target_path` / `defines` / `read_first` / `done_when` を必須とする。`target_path` または `read_first` 参照先欠落は `agent-contract-target-missing` / `agent-contract-read-first-missing`、空 `defines` / `done_when` は `agent-contract-defines-missing` / `agent-contract-done-when-missing`、`done_when` の未知 doctor gate は `agent-contract-doctor-gate-unknown` finding にする。
- `document_catalog_entries` は `vmodel-document-catalog.md` からのみ作る。`document-system-map.md` の本文表を直接 scrape して正本化せず、意味定義と機械可読一覧を分離する。
- `spec_rag_closure_entries` は typed spec 宣言と trace closure finding から作る派生 read-model であり、source doc を保持する。`green` は test 到達済みかつ closure finding なし、`yellow` は test 到達済みだが closure finding あり、`red` は test を要求する spec が test 到達 0 の状態を表す。
- `detector_route_candidates` は FilingTarget 決定表ではない。candidate row は signal / subject / evidence / current_location を提供し、`route eval` は L4 function §3.2.1 の FilingTarget SSoT を読んで `allowed_kinds` / `layer_band` / `sub_doc_hint` / `pairing_obligation` を決定する。
- raw provider transcript、secret、credential、PII、未redact payload はいずれの table にも保存しない。
- `spec_relations` は仕様 IR の semantic edge であり、§9.5 `dependency_edges` は横断 impact graph の edge である。両者を同じ table に畳まず、後続 U4 では join で接続する。

実装 carry:

- U3 L7 では `src/schema/harness-db-tables-spec-ir.ts` を新設し、`harness-db-catalog.ts` / `harness-db-indexes.ts` へ registry 連結する。新 table 追加時は `SCHEMA_VERSION` を 19 から bump し、migration は append-only / rebuildable projection とする。
- `src/state-db/projection-writer.ts` は rebuild transaction 内で `projectSpecIr(...)` 系を呼ぶ。parser/projection は `src/state-db/spec-ir-projections.ts` などへ分離し、projection-writer は orchestration に留める。
- candidate は `findings` / `quality_signals` / spec IR から導出する。
- `recordProjectionEvent` は schema にない列を保持しないため、列名 typo は U3 L7 の test で検出する。単一 PLAN を表さない値は `plan_id` に入れず、複数 plan は専用 serialized field または relation table へ逃がす。
- L8 は IT-SPECIR-01..04 で、projection の冪等性、orphan fail-close、FilingTarget 非創作、raw payload 非保存を検証する。

#### S7 で退役する旧表

`schedule_entries`、`activation_entries`、`activation_schedule_reviews` と対応する6索引は、S7 で registry から外す。旧 DB の表定義・索引・行は再構築後も保持する。保存範囲は L6 の PLAN 退役設計 §3 に従う。

## §9.15 Vモデル engine-swap 物理データ群 (PLAN-L5-16〜19 / 21〜22)

### §9.15.1 authoring source と projection 境界

engine-swap の正本は `docs/governance/**`、`docs/process/vmodel-contract.yaml`、PLAN、test-designに置く。
以下のDB tableは検索・join・rebuild用projectionであり、未記入disposition、semantic verdict、profile override、
workflow transition、evidence、doc監査判断を補完してはならない。

| 物理データ群 | 主キー / identity | authoring source | 不変条件 |
|---|---|---|---|
| source/item/target | `source_id`, `item_id`, `edge_id` | source manifest / item catalog / source-target edges / `vmodel-item-target-ledger.md` | manifest宣言件数=record件数、orphan 0。checked fixtureは109/163/21。item targetをsource edgeから推論しない |
| profile | `profile_id`, `override_id` | 規模profile catalog | manifest宣言件数=record件数、unknown/同優先度競合 fail-close。checked fixtureはsize 3 + product 5 |
| PLAN Asset | `asset_id`, `(asset_id, revision)` | PLAN Asset v2 / migration ledger | renameでidentity不変、revision単調増加 |
| workflow/evidence | `event_id`, `evidence_id` | append-only ledger | subject revision/commit/digest/expiry拘束 |
| Vモデルcontract | `(contract_revision, rule_id)` | `vmodel-contract.yaml` | L0-L14/G0.5-G14を重複なく1回ずつ定義 |
| docs disposition | `(baseline_id, path)` | manifest + zone shard | baseline path exactly once、delta明示、pending 0 |
| semantic assessment | `(item_id, assessment_revision)` | self-assessment catalog | verified 3面証拠、partial/gap debt route必須 |
| 自己証明 | `(rule_id, contract_revision, verifier_version)` | 追記専用receipt/corpus | registry/receiptを重複なく1回ずつ定義、mutation survivor 0 |

### §9.15.2 repository文書snapshot / shard schema

`docs/governance/repository-document-disposition/manifest.yaml`は`schema_version`、baseline/final snapshot、
`selection_revision=repository-documents-v1`、selector digest、commit、リポジトリroot tree OID、
zone別tree evidence、追跡件数、raw NUL stream SHA-256、shard digest、delta chain digestを持つ。
snapshot IDはrepository identity、commit、root tree、selection revision/digest、count、path hash、
zone集合digest、member集合digestのcanonical frameだけから作り、時刻・working tree・OSを含めない。

`repository-documents-v1`のzoneは次に固定する。

| zone | Git object selector | baseline規則 |
|---|---|---|
| `docs_tree` | `docs/**`の全tracked blob | `3d232e9c`で921件、docs subtree OID=`310ec6de57cf8313096ea4c0fd95e1cff3db5a48`、raw NUL path hash=`02b618ce268ca68a7b6636b9aa9216d157c21da45a633b0fbab73126e0f47382` |
| `root_policy` | rootの`AGENTS.md`、`CLAUDE.md`、`README.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`SECURITY.md`、`CODE_OF_CONDUCT.md`、`LICENSE*`のうちtracked blob | 921件へ混ぜずcoverage expansion deltaとして全実在pathを登録 |
| `runtime_policy` | `.claude/**/*.md`、`.codex/**/*.md`、`.ut-tdd/**/*.md`のtracked blob | 同上 |
| `skills` | `skills/**/*.md`のtracked blob | 同上 |
| `github_policy` | `.github/**/*.md`のtracked blob | 同上 |

上記zone外のtracked `*.md|*.mdc|*.rst|*.adoc`は`doc-selection-unclassified` findingとし、
暗黙除外しない。`docs_tree`以外を欠いたsnapshotを「全repository documents」と表示してはならない。
`path_stream_algorithm=git-ls-tree-name-only-z-v1`は、full commitと上記selectorから
`git ls-tree -r -z --name-only`が返すGit byte順の`path\0...`そのものとする。終端NULを必須とし、
改行join、文字列再encode、OS sortを禁止する。member集合digestはstable path順でfield名を含む
length-prefixed frame `(path, blob_oid, content_sha256, file_mode, zone)`を連結して計算する。

`canonical-frame-v1`の各fieldは`uint32be(name_utf8_length) + name_utf8 +
uint64be(value_byte_length) + value_bytes`とし、数値も10進ASCII bytesで表す。snapshot field順は
識別子列は`repository_identity, commit_oid, repository_tree_oid, selection_revision, selection_digest,
tracked_count, path_stream_hash, zone_set_digest, member_set_digest`、member field順は前段の定義順へ固定する。
zone field順は`zone, selector_digest, tree_oid, member_count, member_set_digest`とし、
全5 zoneをzone IDのunsigned UTF-8 byte順に連結して`zone_set_digest`を作る。treeを持たないzoneも
空bytes fieldをframeへ含め、欠落と空を混同しない。
集合はpathのunsigned UTF-8 byte順で並べ、SHA-256 hexは小文字64桁、snapshot IDは
`document-snapshot:sha256:<snapshot_digest>`とする。JSON stringify、locale sort、native endianを禁止する。

zone shardの全recordは`path`、baseline blob OID/content SHA-256、zone、disposition、reason、targets、plan IDs、
impact tags、authoring provenance、application statusを必須とする。selectorはauthoring CLIの入力に使えるが、
同一transactionで921 recordへ展開し、selector自体やrelation graphのnode数を正本にしない。baseline後の
`add|modify|delete|rename`はsequenceとprevious digestを持つappend-only deltaであり、add recordにも同じ
disposition fieldを要求する。

pathはrepo-relative、`/`区切り、Unicode NFCでcanonical化し、`.`/`..`、absolute path、NUL、空segmentを拒否する。
casefold pathは衝突検出専用でidentityに使わない。row digestはfield名を含むlength-prefixed UTF-8 frameを
SHA-256化し、意味上unorderedなtarget/PLAN/tagをstable identity順へsortする。YAML表記順、改行、取得時刻を
digestへ含めない。Markdown ledgerは生成view、DBはprojectionである。

### §9.15.3 索引 / rebuild / 保持

- source/item/target/profileはIDと逆引きtarget、PLAN Assetはalias/revision、workflowはsubject+sequence、evidenceはsubject+revisionへindexを張る。
- docs ledgerはpath/zone/disposition/impact tag、semantic assessmentはverdict/debt PLAN、self-proofはrule/surface/mutationへindexを張る。
- append-only event/receipt/reviewを更新・削除で上書きせず、supersessionを新eventとして記録する。
- projection全削除/rebuild後にrow countだけでなくidentity集合、digest、reduction verdict、finding IDが一致しなければfail-closeする。
- docs ledger rebuildは固定Git objectとauthoring bundleをpreflightし、temporary table群への1 transaction
  materialize、PK/FK/digest/delta reduction/final member/reference照合、transactional swapの順に行う。
  parse/write/swap faultでは旧Green projectionを保持し、部分commitとauthoring source書戻しを0件にする。
- raw ZIP本文、provider transcript、secret、credential、PIIをDB/receiptへ保存しない。

### §9.15.4 column / FK / 並び順 / migration契約

| table | 必須columnと型 | key / FK / nullability | index / ordering |
|---|---|---|---|
| `vmodel_sources` | `source_id TEXT`, `ordinal INTEGER`, `source_title TEXT`, `disposition TEXT`, `target_ref TEXT`, `reason TEXT`, `row_digest TEXT`, `manifest_digest TEXT` | PK=`source_id`、`ordinal` UNIQUE、全列NOT NULL。ordinalは`ZIP-DOC-NNN`のNNNだけから導出 | `ordinal`順 |
| `vmodel_categories` | `category_id TEXT`, `category_name TEXT`, `row_digest TEXT` | PK=`category_id`、全列NOT NULL | category index |
| `vmodel_meta_source_mappings` | `meta_source_ref TEXT`, `allowed_source_status TEXT`, `source_file_policy TEXT`, `reason TEXT`, `row_digest TEXT` | PK=`meta_source_ref`、全列NOT NULL | status/policy index |
| `vmodel_semantic_items` | `item_id TEXT`, `item_name TEXT`, `category_id TEXT`, `source_status TEXT`, `source_ref TEXT`, `source_file TEXT`, `row_digest TEXT` | PK=`item_id`、category/source FK、全列NOT NULL | category/source/item index |
| `vmodel_source_item_edges` | `edge_id TEXT`, `source_id TEXT`, `item_id TEXT`, `source_status TEXT`, `source_file TEXT`, `row_digest TEXT` | PK=`edge_id`、source/item FK、全列NOT NULL | source/item双方index |
| `vmodel_source_target_edges` | `edge_id TEXT`, `source_id TEXT`, `disposition TEXT`, `target_type TEXT`, `target_ref TEXT`, `row_digest TEXT` | PK=`edge_id`、source FK、全列NOT NULL | source/target index |
| `vmodel_item_target_edges` | `edge_id TEXT`, `item_id TEXT`, `target_status TEXT`, `target_kind TEXT?`, `target_ref TEXT?`, `issue TEXT?`, `reason TEXT`, `source_digest TEXT` | PK=`edge_id`、item FK。`plan_id` 列と `plan_registry.plan_id` への FK は持たない (退役契約 §3、S3 の版つき再作成)。全判断でreason/source digest必須。pendingはtarget NULL、adopt/merge/reference/deferはtyped target必須。DB CHECK: `defer`なら`issue IS NOT NULL`。`issue` は判断status/targetとは独立した Issue URL (`parseIssueUrl` が解析できる形) で、存在確認はしない | item/status/target index |
| `document_scale_profiles` | `profile_id TEXT`, `profile_axis TEXT`, `profile_rank INTEGER`, `description TEXT`, `default_status TEXT`, `default_detail TEXT`, `scope_policy TEXT`, `row_digest TEXT` | PK=`profile_id`、axis=`size|product`、全列NOT NULL | axis+rank index |
| `document_scale_profile_entries` | `document_scale_profile_entry_id TEXT`, `profile_id TEXT`, `doc_type_id TEXT`, `decision TEXT`, `detail_override TEXT`, `status_override TEXT`, `reason TEXT`, `required_plan_id TEXT?`, `row_digest TEXT` | PK=`document_scale_profile_entry_id`、profile/doc type FK、同一profile/slot UNIQUE | profile+doc type index |
| `plan_assets` | `asset_id TEXT`, `created_at TEXT`, `created_source_commit TEXT`, `identity_algorithm TEXT` | PK=`asset_id`、全列NOT NULL。aliasを保持せずidentity rootだけを所有 | `created_at` / `created_source_commit` index |
| `plan_alias_events` | `alias_event_id TEXT`, `asset_id TEXT`, `sequence INTEGER`, `command_id TEXT`, `command_payload_digest TEXT`, `event_kind TEXT`, `alias TEXT`, `revision INTEGER`, `reason TEXT`, `occurred_at TEXT`, `event_digest TEXT` | PK=`alias_event_id`、`(asset_id,sequence)`/`command_id` UNIQUE、asset/revision composite FK。`event_kind=assigned|retired`、retiredは既存active alias必須、assignedは同alias active禁止 | asset+sequence / alias index |
| `plan_aliases` | `alias_id TEXT`, `asset_id TEXT`, `alias TEXT`, `valid_from_revision INTEGER`, `valid_to_revision INTEGER?`, `last_event_digest TEXT` | alias event reductionから再構築するalias interval projection。PK=`alias_id`、asset/revision composite FK、`valid_to_revision IS NULL`のactive aliasだけpartial UNIQUE | asset+revision / alias partial index |
| `plan_revisions` | `asset_id TEXT`, `revision INTEGER`, `canonical_payload_json TEXT`, `canonical_payload_digest TEXT`, `body_digest TEXT`, `source_path TEXT`, `source_commit TEXT`, `actor TEXT`, `reason TEXT`, `created_at TEXT` | PK=`(asset_id,revision)`、asset FK、全列NOT NULL。canonical payloadはdependency/artifact/workflow/evidence policy/unknown v1 fieldをlossless保持 | revision単調増加 / payload digest index |
| `plan_id_reservation_events` | `reservation_event_id TEXT`, `reservation_id TEXT`, `sequence INTEGER`, `command_id TEXT`, `command_payload_digest TEXT`, `event_kind TEXT`, `namespace TEXT`, `ordinal INTEGER`, `asset_id TEXT`, `lease_key_version TEXT`, `lease_token_hash TEXT`, `occurred_at TEXT`, `expires_at TEXT?`, `event_digest TEXT` | PK=`reservation_event_id`、`(reservation_id,sequence)`/`command_id` UNIQUE、asset FK、`event_kind=reserved|released|expired` CHECK。key versionは`.`を含まない非空値、token生値保存禁止 | reservation+sequence / namespace+ordinal index |
| `plan_id_reservations` | `reservation_id TEXT`, `namespace TEXT`, `ordinal INTEGER`, `asset_id TEXT`, `lease_key_version TEXT`, `lease_token_hash TEXT`, `status TEXT`, `reserved_at TEXT`, `expires_at TEXT`, `closed_at TEXT?`, `last_event_digest TEXT` | reservation event reduction current projection。PK=`reservation_id`、asset FK、status=`active|released|expired`、event stream全件でkey version/hash同一、activeのみclosed NULL、terminalのみclosed必須、`status='active'`の`(namespace,ordinal)`だけpartial UNIQUE | namespace+ordinal partial / status+expiry index |
| `legacy_plan_migration_events` | `migration_event_id TEXT`, `legacy_plan_id TEXT`, `sequence INTEGER`, `command_id TEXT`, `command_payload_digest TEXT`, `event_kind TEXT`, `asset_id TEXT`, `target_asset_id TEXT?`, `target_revision INTEGER?`, `decision TEXT`, `resolved_alias TEXT?`, `collision_group TEXT?`, `loss_fields_json TEXT`, `reason TEXT`, `review_plan_id TEXT?`, `repository_identity TEXT`, `identity_algorithm TEXT`, `identity_input_json TEXT`, `identity_digest TEXT`, `identity_config_path TEXT`, `identity_config_blob_oid TEXT`, `identity_config_content_digest TEXT`, `identity_config_receipt_digest TEXT`, `source_digest TEXT`, `occurred_at TEXT`, `event_digest TEXT` | PK=`migration_event_id`、`(legacy_plan_id,sequence)`/`command_id` UNIQUE。`asset_id`はderived identityでFKにしない。pending/rejectedはtarget両列NULL、migrated/rekeyedは`(target_asset_id,target_revision)`で実在revisionへcomposite FK。`event_kind=observed|decided|revised`。identity configのHEAD receiptをtyped列で保持 | legacy/decision/collision index |
| `legacy_plan_migrations` | `migration_id TEXT`, `legacy_plan_id TEXT`, `asset_id TEXT`, `target_asset_id TEXT?`, `target_revision INTEGER?`, `decision TEXT`, `resolved_alias TEXT?`, `collision_group TEXT?`, `loss_fields_json TEXT`, `reason TEXT`, `review_plan_id TEXT?`, `identity_digest TEXT`, `source_digest TEXT`, `last_event_digest TEXT` | migration event reduction projection。PK=`migration_id`、legacy ID UNIQUE。derived identityとadopted revision targetを分離し、eventと同じdecision-target CHECK/composite FKを持つ | decision/collision index |
| `workflow_transition_events` | `event_id TEXT`, `subject_id TEXT`, `subject_revision INTEGER`, `sequence INTEGER`, `command_id TEXT`, `command_payload_digest TEXT`, `from_state TEXT`, `to_state TEXT`, `resume_state TEXT?`, `actor TEXT`, `reason TEXT`, `source_commit TEXT`, `occurred_at TEXT`, `event_digest TEXT` | PK=`event_id`、UNIQUE=`(event_id,subject_id,subject_revision)`/`(subject_id,sequence)`/`command_id`、`(subject_id,subject_revision)`→plan revision composite FK、例外時reason必須 | subject+sequence昇順 / command index |
| `evidence_records` | `evidence_id TEXT`, `subject_id TEXT`, `subject_revision INTEGER`, `evidence_kind TEXT`, `source_commit TEXT`, `command_json TEXT`, `claims_json TEXT`, `output_digest TEXT`, `exit_code INTEGER`, `producer TEXT`, `produced_at TEXT`, `expires_at TEXT?`, `supersedes_id TEXT?`, `record_digest TEXT`, `attestation_schema TEXT?`, `attestation_algorithm TEXT?`, `authority_id TEXT?`, `attestation_key_version TEXT?`, `attestation_signature TEXT?` | PK=`evidence_id`、UNIQUE=`(evidence_id,subject_id,subject_revision)`、`(subject_id,subject_revision)`→plan revision composite FK、producer/kind CHECK、`claims_json`はkind別schemaをcanonical encode。attestation 5列は全nullまたは全non-null、identifier非空かつdot禁止。未認証recordも監査保存するがpolicy eligibleにはしない。supersedesは同subject/revision/kindの既存recordだけを指し、cycle/fork禁止。非0 exitも保存。commandはredacted argv | subject+revision+kind / supersedes index |
| `workflow_event_evidence` | `event_id TEXT`, `evidence_id TEXT`, `subject_id TEXT`, `subject_revision INTEGER`, `requirement_id TEXT` | PK=`(event_id,evidence_id,subject_id,subject_revision,requirement_id)`、event/evidence subject-revision composite FK | event / evidence索引 |
| `workflow_subject_states` | `subject_id TEXT`, `subject_revision INTEGER`, `current_state TEXT`, `resume_state TEXT?`, `last_sequence INTEGER`, `last_event_id TEXT?`, `state_digest TEXT` | workflow event reduction current projection。PK=`(subject_id,subject_revision)`、plan revision composite FK、`(last_event_id,subject_id,subject_revision)` composite FK（empty時だけNULL） | state / last event index |
| `append_command_receipts` | `command_id TEXT`, `command_type TEXT`, `subject_kind TEXT`, `subject_key TEXT`, `plan_asset_id TEXT?`, `plan_revision INTEGER?`, `command_payload_digest TEXT`, `result_kind TEXT`, `result_ref TEXT`, `recorded_at TEXT`, `receipt_digest TEXT` | PK=`command_id`、全append context横断正本。subject kind=`plan_revision|reservation|legacy_migration`。plan_revision kindだけasset/revision必須+composite FK、他kindは両方NULL | subject/type/time index |
| `document_snapshots` | `snapshot_id TEXT`, `commit_oid TEXT`, `repository_tree_oid TEXT`, `selection_revision TEXT`, `selection_digest TEXT`, `tracked_count INTEGER`, `path_stream_hash TEXT`, `zone_set_digest TEXT`, `member_set_digest TEXT`, `algorithm TEXT`, `snapshot_digest TEXT`, `captured_at TEXT` | PK=`snapshot_id`、`(commit_oid,repository_tree_oid,selection_digest,path_stream_hash)` UNIQUE、identity列NOT NULL。`captured_at`は非identity | commit/tree/selection index |
| `document_snapshot_zones` | `snapshot_id TEXT`, `zone TEXT`, `selector_digest TEXT`, `zone_tree_oid TEXT?`, `member_count INTEGER`, `member_set_digest TEXT` | PK=`(snapshot_id,zone)`、snapshot FK。`docs_tree`だけsubtree OID必須、他zoneはroot treeに束縛 | zone/tree index |
| `document_snapshot_members` | `snapshot_id TEXT`, `path TEXT`, `casefold_path TEXT`, `blob_oid TEXT`, `content_digest TEXT`, `file_mode TEXT`, `member_digest TEXT` | PK=`(snapshot_id,path)`、snapshot FK、`(snapshot_id,casefold_path)` UNIQUE、全列NOT NULL | snapshot/path/blob index |
| `document_dispositions` | `ledger_id TEXT`, `baseline_snapshot_id TEXT`, `baseline_path TEXT`, `blob_oid TEXT`, `content_digest TEXT`, `zone TEXT`, `disposition TEXT`, `reason TEXT`, `application_status TEXT`, `applicability_kind TEXT`, `applicability_reason TEXT?`, `observed_condition TEXT?`, `reevaluation_trigger TEXT?`, `applicability_plan_id TEXT?`, `applicability_decider TEXT?`, `provenance_digest TEXT`, `row_digest TEXT` | PK=`(ledger_id,baseline_path)`、`(baseline_snapshot_id,baseline_path)`→member複合FK。status=`pending|applied|verified`、applicability=`applicable|conditional|deferred|not_applicable`。kind別必須field以外はNULL、baseline docs_tree 921 path exactly once | zone/disposition/applicability/status index |
| `document_disposition_targets` | `ledger_id TEXT`, `baseline_path TEXT`, `target_ordinal INTEGER`, `target_kind TEXT`, `target_ref TEXT`, `target_digest TEXT` | PK=`(ledger_id,baseline_path,target_ordinal)`、disposition複合FK。kind=`artifact|family|plan|slot|archive`、typed target実在CHECK | kind/ref index |
| `document_disposition_plan_edges` | `ledger_id TEXT`, `baseline_path TEXT`, `plan_id TEXT`, `edge_kind TEXT`, `edge_digest TEXT` | PK=`(ledger_id,baseline_path,plan_id,edge_kind)`、disposition/PLAN複合FK | plan/path index |
| `document_disposition_tags` | `ledger_id TEXT`, `baseline_path TEXT`, `impact_tag TEXT`, `tag_digest TEXT` | PK=`(ledger_id,baseline_path,impact_tag)`、disposition複合FK | tag/path index |
| `document_delta_events` | `delta_id TEXT`, `ledger_id TEXT`, `sequence INTEGER`, `kind TEXT`, `from_snapshot_id TEXT`, `from_path TEXT?`, `to_snapshot_id TEXT`, `to_path TEXT?`, `before_blob_oid TEXT?`, `before_content_digest TEXT?`, `after_blob_oid TEXT?`, `after_content_digest TEXT?`, `decision_digest TEXT`, `previous_event_digest TEXT?`, `event_digest TEXT` | PK=`delta_id`、`(ledger_id,sequence)` UNIQUE。event digestはdelta IDと両snapshot IDを含む。kind=`add|modify|delete|rename`別nullability/CHECK、before/after member複合FK、sequenceは1始まりgapなし、先頭previous=NULL・以後は直前event digest必須。L6 delta遷移表をreducerとrebuildで再検証 | ledger/sequence/kind/path index |
| `document_delta_decisions` | `delta_id TEXT`, `ledger_id TEXT`, `from_snapshot_id TEXT`, `to_snapshot_id TEXT`, `operation_kind TEXT`, `before_path TEXT?`, `before_blob_oid TEXT?`, `before_content_digest TEXT?`, `after_path TEXT?`, `after_blob_oid TEXT?`, `after_content_digest TEXT?`, `affected_path TEXT`, `disposition TEXT`, `reason TEXT`, `application_status TEXT`, `applicability_kind TEXT`, `applicability_reason TEXT?`, `observed_condition TEXT?`, `reevaluation_trigger TEXT?`, `applicability_plan_id TEXT?`, `applicability_decider TEXT?`, `decision_digest TEXT` | PK=`(ledger_id,delta_id)`、delta eventへexactly-one FK。ledger/snapshot/operation/member payloadとdecision digest一致。addを含む全deltaでdisposition/applicability後条件をbaseline recordと同じ規則で検証 | ledger/delta/path/disposition index |
| `document_effective_paths` | `ledger_id TEXT`, `final_snapshot_id TEXT`, `path TEXT`, `origin_kind TEXT`, `origin_baseline_path TEXT?`, `origin_delta_id TEXT?`, `last_delta_id TEXT?`, `disposition TEXT`, `decision_digest TEXT`, `reduction_digest TEXT` | PK=`(ledger_id,final_snapshot_id,path)`、final member複合FK。origin=`baseline|add`で参照先を排他的に必須化し、modify/rename後もoriginを保持、`last_delta_id`で最新遷移へ辿る | ledger/final/path/disposition index |
| `document_reference_parse_receipts` | `receipt_id TEXT`, `final_snapshot_id TEXT`, `source_path TEXT`, `source_blob_oid TEXT`, `source_content_digest TEXT`, `reader_id TEXT`, `reader_revision TEXT`, `reader_registry_digest TEXT`, `parser_revision TEXT`, `syntax_revision TEXT`, `anchor_revision TEXT`, `uri_scheme_registry_revision TEXT`, `frontmatter_schema_revision TEXT`, `frontmatter_schema_digest TEXT`, `input_digest TEXT`, `edge_set_digest TEXT`, `error_set_digest TEXT`, `receipt_digest TEXT` | PK=`receipt_id`、`(final_snapshot_id,source_path)`→member複合FKかつblob/content一致。`(final_snapshot_id,source_path,reader_id)` UNIQUE、required reader exactly once。時刻/messageはidentity外 | snapshot/source/reader index |
| `document_reference_edges` | `reference_id TEXT`, `receipt_id TEXT`, `final_snapshot_id TEXT`, `from_path TEXT`, `source_blob_oid TEXT`, `source_content_digest TEXT`, `syntax_kind TEXT`, `source_start_byte INTEGER`, `source_end_byte INTEGER`, `to_kind TEXT`, `raw_target_digest TEXT`, `to_ref TEXT`, `anchor TEXT?`, `semantic_responsibility TEXT?`, `applicability_condition TEXT?`, `parser_revision TEXT`, `syntax_revision TEXT`, `anchor_revision TEXT`, `uri_scheme_registry_revision TEXT`, `frontmatter_schema_revision TEXT`, `frontmatter_schema_digest TEXT`, `reader_registry_digest TEXT`, `reader_id TEXT`, `reader_revision TEXT`, `edge_digest TEXT` | PK=`reference_id`、receipt FK、`(final_snapshot_id,from_path)`→member複合FKかつsource blob/content一致。byte spanは半開区間で非負。kind=`document|anchor|plan|spec|test|adr|external`、repo内target/anchor/typed ID実在CHECK。同一行同targetもspan別edgeとして保持 | snapshot/from/to/receipt index |
| `document_closure_runs` | `run_id TEXT`, `ledger_id TEXT`, `baseline_snapshot_id TEXT`, `final_snapshot_id TEXT`, `ledger_digest TEXT`, `delta_chain_digest TEXT`, `reference_digest TEXT`, `parser_revision TEXT`, `policy_revision TEXT`, `verdict TEXT`, `executed_at TEXT`, `run_digest TEXT` | PK=`run_id`、baseline/final snapshot FK、identity列NOT NULL。`executed_at`は非identity | ledger/snapshot/verdict index |
| `document_closure_findings` | `finding_id TEXT`, `run_id TEXT`, `finding_kind TEXT`, `severity TEXT`, `subject_path TEXT`, `target_ref TEXT?`, `policy_revision TEXT`, `evidence_digest TEXT`, `message TEXT` | PK=`finding_id`、run FK。finding identityはkind/subject/target/policy/evidenceから導出しmessage/timeを除外 | run/kind/path index |
| `semantic_assessments` | `item_id TEXT`, `assessment_revision INTEGER`, `verdict TEXT`, `applicability TEXT`, `profile_id TEXT?`, `applicability_reason TEXT`, `approval_ref TEXT?`, `source_digest TEXT`, `severity TEXT`, `owner TEXT`, `next_transition TEXT`, `created_at TEXT` | PK=`(item_id,assessment_revision)`、item/profile FK、conditional/NA時reason+profile+approval CHECK | verdict/applicability/owner index |
| `semantic_assessment_evidence` | `item_id TEXT`, `assessment_revision INTEGER`, `evidence_plane TEXT`, `evidence_ref TEXT`, `evidence_digest TEXT` | PK=`(item_id,assessment_revision,evidence_plane,evidence_ref)`、assessment FK、plane=`design|runtime|test` | plane/ref索引 |
| `semantic_assessment_reviews` | `review_event_id TEXT`, `item_id TEXT`, `assessment_revision INTEGER`, `decision TEXT`, `reviewer TEXT`, `reason TEXT`, `occurred_at TEXT`, `supersedes_event_id TEXT?` | PK=`review_event_id`、assessment FK、append-only | item/revision/time索引 |
| `semantic_assessment_debt_routes` | `route_id TEXT`, `item_id TEXT`, `assessment_revision INTEGER`, `plan_id TEXT`, `finding_id TEXT`, `status TEXT`, `owner TEXT`, `next_action TEXT` | PK=`route_id`、assessment/PLAN FK、partial/gap時1件以上必須 | plan/status/owner index |
| `self_proof_receipts` | `receipt_id TEXT`, `rule_id TEXT`, `detector_id TEXT`, `contract_revision TEXT`, `verifier_version TEXT`, `source_commit TEXT`, `source_hash TEXT`, `generated_hash TEXT`, `expected_exit INTEGER`, `actual_exit INTEGER`, `expected_finding_digest TEXT`, `actual_finding_digest TEXT`, `test_run_id TEXT`, `verified_at TEXT` | PK=`receipt_id`、rule+detector+revision+verifier UNIQUE、全列NOT NULL | rule/detector/revision index |
| `self_proof_fixture_executions` | `execution_id TEXT`, `receipt_id TEXT`, `fixture_id TEXT`, `fixture_kind TEXT`, `input_digest TEXT`, `expected_finding_id TEXT?`, `actual_finding_id TEXT?`, `expected_exit INTEGER`, `actual_exit INTEGER`, `duration_ms INTEGER`, `output_digest TEXT` | PK=`execution_id`、receipt FK、fixture identity UNIQUE | receipt/kind/fixture索引 |
| `self_proof_surface_observations` | `observation_id TEXT`, `receipt_id TEXT`, `surface TEXT`, `rule_identity TEXT`, `verdict TEXT`, `exit_code INTEGER`, `evidence_digest TEXT` | PK=`observation_id`、receipt FK、surface=`cli|hook|doctor|ci` CHECK | receipt/surface索引 |
| `self_proof_mutation_results` | `mutation_result_id TEXT`, `receipt_id TEXT`, `mutation_id TEXT`, `mutation_kind TEXT`, `target_digest TEXT`, `survived INTEGER`, `finding_id TEXT?`, `test_run_id TEXT` | PK=`mutation_result_id`、receipt FK、mutation identity UNIQUE、survived=0をclose条件 | receipt/survived/kind index |

`vmodel_item_target_edges` はitem→HARNESS target判断のauthoring projectionであり、`semantic_assessments`はそのtargetが
設計・runtime・testの三面で意味適合するかを判定するreview projectionである。後者からtarget判断を生成・補完せず、前者の
`edge_id` / `source_digest`をassessment evidenceから参照する。rebuild時はledger→target edge→assessmentの一方向で投影し、
同一itemのdigest不一致を`semantic-target-source-drift`としてfail-closeする。

`document_scale_profiles` / `document_scale_profile_entries` / `document_scale_profile_reviews`は同じ`doc_type_id`
bounded contextのmaster / authored decision / derived reviewである。semantic `item_id`へ置換・暗黙mapせず、別名の第二projectionも
作らない。authoring sourceは`vmodel-document-scale-profiles.md`だけとし、master/entry全fieldのround-trip digestと
entry→master/doc catalog FKを検証する。
source dispositionの値域は`adopt|merge|reference|defer|not_applicable|reject`、reasonは全状態必須とする。
item targetは`pending_review|adopt|merge|reference|defer|not_applicable|reject`、target kindは
`artifact_path|artifact_family|target_slot`とする (`plan_alias` は退役: 退役契約 §5.2。入力に現れたら未知のkindとして拒否し、他のkindへ黙って変換しない)。`pending_review`は判断target禁止、
`adopt|merge|reference|defer`はtyped target必須とし、この判断規則は変更しない。別途、任意の
`issue`を Issue 参照として持てる。省略・NULL・authoringの空欄/`—`は未設定として扱い、`defer`では未設定を拒否する。
入力DTOに明示された空文字は有効な Issue URL ではない。値がある場合は `https://github.com/<owner>/<repo>/issues/<n>` の
形式 (`parseIssueUrl` が解析できるもの。前後の空白、末尾の `/`・`#...`・`?...`、`/pull/`、`PLAN-*` の文字列は拒否) とする。
Issue の実在は確かめない (offline の gate を外部 API に依存させない)。issue番号だけの値やPLAN IDを `issue` として受理しない。

`typed target` が `artifact_path` のとき、`target_ref` は従来どおりrepo-relativeの完全path (`/`区切り、Unicode NFC) で、
trackedかつ作業tree上で実在する通常ファイルを指すこと。空値、absolute path、`.` / `..` segment、
path escape、tracked pathへの正規化後の不一致、欠落または読み取り不能はfail-closeする。basename aliasや
部分pathから補完しない。既存のtracked-target registry / artifact-path resolverを使ってtracked実体を照合する。
Git modeは通常ファイルの`100644`または`100755`に限り、symlink (`120000`)を受理しない。親directoryのjunction/reparse pointを含めた
実体pathもcanonical repo root内に収まることを確認し、repo外の実体を読まない。この検証は PLAN と独立で、退役後も維持する
(テスト設計の DISPPTR-003)。

本項の未実装目標契約は#959 T1の入力であり、実装済みを意味しない。現在のactive item-target authoringに`defer`の行は無く、
`pending_review`の item は `issue` を持たない (NULL)。台帳の `plan_id` 列は `issue` 列に置き換える (退役契約 §5.2。現在の値は
すべて未設定 (`—`) なので、既存行の書き換えは要らない)。この変換ではitem identity、status、target_kind/ref、reason、source_digestの値と
集合を変えず、判断statusを推論・昇格しない。`defer`は根拠として `issue` を必須とし、DB CHECKとdomain validationの
両方で`defer => issue IS NOT NULL`を強制する。`plan_id` 列と `plan_registry` への外部キーは持たず、PLAN IDの存在を要求する経路も
作らない。実際の Issue 番号は本書では固定しない (対応先が決まった時点で台帳に書く)。

表の定義の変更は、`addMissingColumns` では旧 CHECK (`defer` 時に `plan_id` 必須) と `plan_registry` への外部キーを置換できないため、
`SCHEMA_VERSION`をbumpし、対象表だけを版つきで再作成する (`migration.ts` の既存の版つき再作成と同じ型。DB 全体の作り直しは採らず、
新しい migration 層も作らない)。新DDLはitem FK、`issue` 列、item UNIQUE、status enum CHECK、pending/typed-target CHECK、
`defer => issue IS NOT NULL` CHECKを持ち、`plan_id` 列と `plan_registry` への外部キーを持たない。行は旧表からコピーせず、
canonical rebuild (台帳からの再投影) で入れ直す。

対象表の schema・`user_version` の変更と再投影は同じ transaction で行い、失敗したときは旧 schema・旧 version・旧行へ rollback し、
旧Green projectionを保持する (`rebuildHarnessDb` が投影 transaction より前に `migrate()` を呼ぶ現行の順序は、この契約に合わせて
退役契約 §3 の「再作成の transaction 境界」のとおり改める)。旧defer行は`plan_id`等からIssueを推測・生成せず、`defer`で`issue`が無い
authoring 行は migration/rebuild を不完備としてfail-closeする。変換対象のstatus/target/reason/source_digestとitem identity集合が
authoring sourceと一致しない場合、またはFK・CHECK・digest検証が1件でも失敗する場合も同じtransactionをrollbackする。
DBへの手作業backfill、部分projectionのcommit、架空PLANの作成をしない。

##### T1 の観測境界と検証責務 (Issue #959)

以下は上記の未実装目標契約を検証可能にする追補である。候補は既存の
`L7-unit-test-design.md` の `CANDIDATE-U-DISPPTR-002/003/007/008` を使い、正式 oracle の追加や
Green 済みの主張はしない。L5 の正規の対である L8 と、既存 L7 候補の宣言・責務は維持する。

**設計参照の観測。** catalog の bytes と authoring receipt だけでは、Git mode、実在性、読取可否、
実体 path の境界を証明できない。repository adapter は、対象 repo root と、その repo の tracked 完全 path / Git mode、
作業 tree の通常ファイル判定・読取可否・realpath を観測し、既存の tracked-target registry / artifact-path resolver に
接続してから domain validation と projection へ渡す。別の repo、basename alias、caller の成功 boolean を根拠にしない。
bytes を解析する既存 `loadTrackedCatalogInput` の成功だけでこの観測を完了扱いにしてはならない。
観測に必要な情報が欠けた場合も fail-close し、行を無言で除外しない。finding は対象の item / edge identity と
違反した path 軸を識別できるものとする。検査を通った行は、既存の全 authoring 値と identity 集合を保持する。

候補 002 は、他の制約を満たす同一 defer 行で、有効な Issue URL の `issue` の受理と、`issue` 未設定・PLAN ID・Issue 番号だけの値の拒否を比較する。
候補 003 は path の各違反軸を一つずつ変異させ、header 不一致や provenance 不備で先に落ちる fixture を使わない。
Git mode と親 junction / reparse point を含む実体境界は実際の repository / filesystem 観測を通して検証する。
純粋な path 文字列検査の成功を、物理境界まで検証した証拠にしない。

**投影の観測。** 候補 007 は実 `rebuildHarnessDb` から既存の V-model authoring projector と spec-IR projector を通し、
DOC-L0-CHARTER、ZIP-DOC-001/071、EDGE001/071 の設計実体への束縛を、生成された DB 行で照合する。
正常な入力が実投影まで到達する正例を先に成立させ、ID / slot だけ、別 path、実体欠落の負例はそれぞれ独立させる。
loader や fixture 準備の失敗を projection の拒否証拠に数えない。テスト専用の第二 projector や、全 PLAN のコピーで
観測条件を満たさず、必要な authoring 入力と既存 projector で再現する。

**原子的な DB 更新の観測。** 候補 008 の保証範囲は schema table 再構築、`user_version`、canonical DB projection の
更新である。`materializeSkillAssets` など SQLite transaction より前に行うファイル生成は、この DB rollback 保証に含めない。
現行の v29 から同じ v29 への no-op migration は正例として保持するが、schema rollback の証拠には使わない。
実 migration を伴う検査では、固定した旧 v29 schema と正常な adopt 行、NULL の legacy `plan_id` を用意し、
外側の test transaction を作らずに実 rebuild を呼ぶ。旧行は新しい表へコピーせず再投影で入れ直し (退役契約 §3)、`migrate()` 単独でも旧版の DB から再作成は成功する。
候補 008 は実 item-target insert 到達後の最後の COMMIT だけを故障させ、旧 schema / 制約 / version と全既存 projection の
行・digest が保持されることを確認する。migration の先行 COMMIT と後続 projection の別 transaction が残る場合、
この検査は schema / version の残存で Red となる。同一 transaction へまとめる実装は後続 Green の責務である。

現行schema registryがFK、NOT NULL、UNIQUE、CHECK、複合PKを表現できない場合、PLAN-L7-417はregistry modelを先に拡張する。
application validationだけでL5制約を代替してはならず、DDL制約とdomain validationの両面をRed/Greenにする。
PLAN-L7-417のDB waveでtyped `ColumnDef/TableDef`へNOT NULL、inline/composite FK、UNIQUE、閉じたCHECK AST、
composite PKを追加し、raw SQLを受け取らないDDL生成とSQLite実強制testを実装する。

projection上の導出は次に限定する。source-item `edge_id`はlength-prefixed frame
`[source_ref,item_id]`のSHA-256、各`row_digest`はauthoring rowの全column名+値、`manifest_digest`はprovenance表全体から作る。
source-targetのreasonやcategory ordinalのようにauthoringにない意味fieldは生成しない。source disposition rowとsource-target rowは
`source_id/disposition`をexact比較し、targetはtyped resolver後のcanonical identityで比較する。
`artifact_path`はrepo-relative normalized path、`artifact_family`はtracked member集合、`target_slot`はdocument catalog IDへ解決する。
`artifact_path`のdisposition表示だけはbasenameを許し、git tracked path集合で一意に解決できる場合だけcanonical pathへ写す。
同basename複数は多義として拒否する。display aliasとcanonical refの文字列不一致だけで拒否せず、未解決/多義だけを
`catalog-target-unresolved`で拒否する。source target typeは
`artifact_family|artifact_path|target_slot`であり、item target kind enumとは別型にする。`plan_alias` は source target からも退役し (退役契約 §5.2)、入力に現れたら未知の type として拒否して、他の type へ黙って変換しない。

event/revision/receiptはappend-onlyとし、UPDATE/DELETEで履歴を上書きしない。schema追加は`SCHEMA_VERSION`をbumpし、
旧DBをin-place真実化せず、authoring sourceからtransactional rebuildする。migration前後でPK集合、FK orphan、
UNIQUE違反、reduction digestを比較し、差があればcommitせずrollbackする。

docs ledgerの旧projectionやrelation graphにしか存在しない判断を新schemaへ推測backfillしない。現行authoring
manifest/shard/deltaへ結び付かない旧行は`legacy_unbound` findingとして隔離し、Green countへ含めない。
`docs/archive/**`、history、否定文、引用、negative fixtureもsnapshot/member/dispositionから除外せず、
authored zoneとして保持する。ただし旧語の単純存在をcanonical violationにせず、canonical→archive/historyの
規範参照、archive→canonicalのauthority主張、legacy commandの現行実行例をtyped reference policyで判定する。

PLAN Asset waveでは`IndexDef`へ任意SQL文字列でなくtyped predicate（`isNull(column)` / `equals(column,value)`のみ）を追加し、
active aliasとactive ordinal leaseのpartial UNIQUEをDDL生成する。`plan_id_reservations`はauthoring/event正本ではなく
`plan_id_reservation_events`のreduction projectionであり、truncate/rebuild可能とする。履歴表
`plan_assets|plan_alias_events|plan_revisions|plan_id_reservation_events|legacy_plan_migration_events|workflow_transition_events|evidence_records|workflow_event_evidence`
は通常commandからUPDATE/DELETEせず、migration/rebuild adapterだけがtransaction内で再materializeする。
`plan_aliases|plan_id_reservations|legacy_plan_migrations`はevent reduction projectionであり、履歴正本ではない。
`workflow_subject_states`もevent reduction projectionである。event append、current projection更新、global command receipt追加は
同一`BEGIN IMMEDIATE` transactionで行う。同一command ID+同一payloadは
`command_payload_digest`（command type+subject+入力DTOのcanonical frameだけから生成）を比較して既存結果を返し、異payloadはconflict。
event ID、時刻、結果をこのdigestへ含めない。`expired` reservation eventは`now >= expires_at`かつ未releaseのactive leaseだけに許可し、
wall clock値をevent digestへ暗黙注入せずcommand inputとして記録する。

append-only history tableと`append_command_receipts`には`BEFORE UPDATE` / `BEFORE DELETE` triggerを生成して通常connectionをfail-closeする。
PLAN Asset/FSMの上表はcanonical `.ut-tdd/ledger/harness-ledger.db`に所有し、検索用`harness.db`へ同identityでprojectionする。
ledger DBのevent/receipt/current reductionは1 transactionで確定し、filesystemとの二相commit/outboxを作らない。
`harness.db` rebuildはauthoring PLAN revisionとledger DBのconsistent read transactionから新temporary tableへmaterializeし、
PK/digest/reduction照合後にtransactional swapする。projection削除はledger DBを削除せず、triggerを無効化してhistoryをtruncateしない。
ledger DB不在・schema不一致・digest破損は空ledgerとして補完せず`plan-ledger-unavailable`でfail-closeする。

`workflow_event_evidence`は`event_id,evidence_id,subject_id,subject_revision,requirement_id`を持つ複合PKとし、
`(event_id,subject_id,subject_revision)`→workflow event、`(evidence_id,subject_id,subject_revision)`→evidenceのcomposite FKで
cross-subject/revision linkをSQLite実制約として拒否する。

### 9.10 GitHub Forward基盤テーブル（PLAN-L7-471）

この節の3表はPLAN・依存グラフ・GitHub Project/Issue/branch/PR/check/review/mergeを結ぶ現行の
Forward read-model / delivery intentである。Execution Episode完成後の配送表とは名前と責務を
分離し、episode IDを捏造しない。`github_projection_outbox.payload_json`は
`project-item-upsert`の閉じた5項目だけをcanonical順で保持し、同時に`payload_digest`を保存する。
未知field、空値、不正Project番号はINSERT前に拒否し、secret・credential・provider transcriptを
payloadへ入れない。
同一digestの再送だけは既存status / attemptを保持する。dispatch前に対象全件を`applying`へatomic claimし、
同一logical keyが`applying`中のenqueueを拒否する。digestが変わる場合は新しい`outbox_id`へ原子的に
置換する。remote成功後はcurrent outbox identityと`applying`を再照合し、Project projection/binding保存と
`applied`化を同一transactionでcommitするため、stale workerは新payloadを完了・rollbackできない。
同期失敗はproviderのraw errorを保存せず、閉じた`project-sync-failed`を`last_error`へ記録して
attemptを加算し、retry可能な`pending`を維持する。

| table | 主キー | 必須 columns | 入力 | 目的 |
|---|---|---|---|---|
| `github_project_item_projection` | `projection_id` | `repository_id`, `project_id`, `project_item_id`, `plan_id`, `plan_revision`, `content_node_id`, `head_sha`, `sync_status`, `last_reconciled_at` | Project V2 observation | `(repository_id,plan_id,plan_revision)` UNIQUE |
| `github_object_bindings` | `binding_id` | `repository_id`, `plan_id`, `plan_revision`, `project_item_id`, `object_kind`, `object_id`, `object_url`, `head_sha`, `state`, `observed_at` | GitHub repository facts | `(repository_id,object_kind,object_id)` UNIQUE。stale時刻・異PLAN再割当を拒否 |
| `github_projection_outbox` | `outbox_id` | `repository_id`, `plan_id`, `plan_revision`, `operation`, `payload_json`, `payload_digest`, `status`, `attempt_count`, `last_error`, `created_at`, `updated_at` | Project同期intent | `(repository_id,plan_id,plan_revision,operation)` UNIQUE。status=`pending|applying|applied`。payloadは閉じたsecret-safe schema + SHA-256 digest。claimとProject永続化のCAS境界でstale workerを隔離 |

#### AC-012 における rebuild 境界 (draft)

AC-012 の「rebuild 前後で index contents が一致し、未分類の DB-only state が 0」を、同一 authoring snapshot から作る
local deterministic projection の契約とする。以下の扱いは data loss を伴う truncate 対象への暗黙追加を許可しない。

| table | authoritative input / AC-012 disposition |
|---|---|
| `refactor_candidates` | 候補検出 fields は source scan から再計算し、triage state は上の tracked decision receipt から再投影する。Receipt が無い legacy decision は migration validation を通るまで保全し、rebuild を fail-close する。 |
| `github_object_bindings` / `github_project_item_projection` | GitHub の remote observation を外部 binding / observation facts に限る authoritative reconciliation input とする (semantic PLAN / design source ではない)。Repository-only rebuild は remote authority を模擬せず、現行観測 projection を保持する。明示 remote reconcile は取得 snapshot で投影を置換する。AC-012 比較は固定 remote fixture または同一 remote snapshot を入力とし、API 不在時は「reconciled」と報告しない。 |
| `github_projection_outbox` | Dispatch intent / retry state は durable operational state とする。rebuild clear 対象外で維持し、AC-012 の index comparison に混ぜず独立 conservation check で完全な行内容を照合する。DB の外に再生成 source があるとは主張しない。 |
| `review_evidence_registry` | Retirement candidate。AC-012 では現状の行を削除しない。別 disposition PR が canonical review-evidence source と retention/count evidence を確定し、表の writer / reader / schema の退役を行うまでは rebuild clear 対象に加えない。 |

`review_evidence_registry` writer audit (source search, base `7206d0d455cd3e0d51fb9646343c6ba2d803baec`):
`rg -n "review_evidence_registry" src --glob '*.ts'` は `src/schema/harness-db-tables-evaluation.ts:52`,
`src/schema/harness-db-indexes.ts:169`, `src/state-db/sqlite-projection-rebuild.ts:9` のみを返し、runtime INSERT / UPDATE /
DELETE writer または projector を返さない。`tests/guardrail-invariant-advisory.test.ts:98-106` は test 内の DB fixture に
table と row を作る oracle であり production writer ではない。L6 の旧 advisory-reader 記述も source 実測と一致しないため、
この draft は active behavior として扱わず、retirement candidate の別 disposition で更新する。検索証跡は既存 DB の行数や
別 worktree の runtime activity を証明しないため、この PR で既存行を削除してはならない。

#### S7 で registry から外した表

L6「PLAN 機構退役」§3 の9表と対応する索引を、S7 で harness.db の schema registry から外す。対象は `plan_registry`、`schedule_entries`、`activation_entries`、`activation_schedule_reviews`、`execution_readiness_projection`、`roadmap_rollups`、`roadmap_band_coverage`、`roadmap_gate_progress`、`github_review_lane_receipts`。既存 DB の物理表・索引・行は保持し、新規投影からの読み書きは退役する。

### Execution Episode / GitHub配送の目標テーブル（後続降下）

| テーブル | 主な列 | 制約 / 索引 |
|---|---|---|
| `execution_episodes` | `episode_id`, origin asset/revision/L/state, `escape_type`, `drive_model`, `reentry_target`, `last_sequence`, `last_event_digest`, `status` | PK episode。origin revision FK。drive/escape閉値域。current reductionのみ |
| `execution_episode_events` | `event_id`, `episode_id`, `sequence`, `event_kind(E0..E15)`, `payload_json`, `payload_digest`, `previous_event_digest`, `occurred_at`, `actor` | `(episode_id,sequence)` UNIQUE、digest連鎖、追記専用trigger |
| `execution_github_projection_outbox` | `projection_id`, `episode_id`, `operation`, `idempotency_key`, `payload_digest`, `attempt_count`, `next_attempt_at`, `status`, `remote_ref` | idempotency UNIQUE。secret-safe payload。retry可能。現行`github_projection_outbox`からepisode確定後に明示変換する |
| `github_inbound_events` | `delivery_id`, `repository`, `event_type`, `signature_verdict`, `remote_version`, `payload_digest`, `received_at`, `episode_id?`, `status` | delivery UNIQUE。未照合/署名不正を隔離 |
| `execution_github_object_bindings` | `episode_id`, `object_kind`, `repository`, `external_id`, `number`, `url`, `remote_version`, `last_reconciled_head`, `projection_revision` | `(episode_id,object_kind)` UNIQUE。付替えはevent必須。現行PLAN bindingと別表で、episode未確定値を補完しない |
| `reentry_certificates` | `certificate_id`, `episode_id`, origin/target binding, drive/intermediate evidence digest, `policy_revision`, `issued_at`, `expires_at?`, `supersedes_id?`, `certificate_digest` | episode+origin revision FK、supersession cycle/fork禁止 |
| `escape_learning_facts` | `episode_id`, origin L, escape type/cause, drive model, recurrence identity, outcome, upstream action, closed_at | E15から再構築可能、手入力status禁止 |
| `drive_model_selections` | `episode_id`, selection revision, model, 適合結果, 根拠digest, override有無・actor・reason・evidence | episodeごとのactive revisionは一意。overrideは元選択を更新せず新revisionをappend |
| `execution_evidence_refs` | `episode_id`, `event_id`, evidence種別 (test run / CI run / review / artifact), 参照, digest | evidence種別間の代用を禁止。別episode・別revision・別headのevidenceをFKとpolicyで拒否 |

上表の追加契約 (未実装、移行元: plans-archive-20261102:docs/plans/PLAN-L5-23-execution-ledger-github-physical-data.md (issue #648)):

- Issue / branch / PR の create operation の冪等keyは`(repository, episode_id, object_kind, intent_revision)`とし、HTTP timeout後も
  同一keyで外部照会(reconcile)してから再送する。webhook delivery IDだけに依存せず、provider event identityとobject/head identityで重複を吸収する。
- transaction境界: domain event appendとoutbox enqueueは同一transaction。inbox insert・normalization・処理結果記録はcrash-safeに分け、
  lease timeout後に再開できる。E9 certificate consume・E10 event append・projection更新意図は同一transaction。同一command IDから
  生成できるauthoritative eventは最大1件。merge ready判定はprojection cacheでなくcertificate・CI・review・head SHAのauthoritative refsを
  同一snapshotで再評価する。external bindingの付替えは履歴eventを要し、URL/numberを直接上書きしない。
- schema registryがFK・複合UNIQUE・CHECK・partial index・append-only triggerを表現できない場合は、registry/migration機構を先に拡張し、
  application validationだけで代替しない。
- retryは指数backoffと上限を持つが、上限到達でepisodeを消さず、新しいblocked eventと運用actionを生成する。worker crash後は
  leaseを回収し、送信済み未ackは外部照会を先に行う。
- event・drive selection・certificate・evidence refs・outbox/inbox raw digestは監査期間中append-onlyで保持する。projectionはeventとinboxから
  再構築でき、rebuildは外部副作用 (GitHub write) を一度も発生させない。payloadへsecret/PIIを保存せずredacted canonical formとdigestを持つ。
  schema migrationは旧eventを意味変換せず、upcaster versionと変換digestを記録する。

現行`github_object_bindings.object_kind`の実装値は`project_item | issue | branch | pull_request | check_run | review | merge`である。
`merge`はrepository同期 (merge closure receipt) の経路だけが書き、手動観測の記録経路 (`recordGithubBinding`) は`merge`を拒否する。
`project`というkindは実装に無い。

PLAN-L7-452の先行sliceでは、全episode schemaの完成を待たずE2 custodyとE3/E4 outbox境界を
`harness.db` schema version 27へ次の2表で実装する。これは検出器都合の簡略化ではなく、
上表の`execution_episode_events` / `execution_github_projection_outbox`へ後続合流するまでのdurable契約である。

| テーブル | 主な列 | 制約 / 不変条件 |
|---|---|---|
| `forward_escape_validation_certificates` | `certificate_id`, `command_id`, `payload_digest`, `event_digest` | certificate PK、command/event digest UNIQUE。E2 commandとpayloadをopaque certificateへ固定し、改変時はcustody照合false |
| `forward_escape_projection_events` | `command_id`, `sequence`, `event_json`, `previous_event_digest`, `event_digest` | `(command_id,sequence)` PK、certificate command FK、event digest UNIQUE。先頭はQueued、Deferred反復後にProjectedを最大1件、Projected後のeventは禁止 |

`event_json`は種類ごとのexact key集合と閉じたfailure reasonを持つcanonical JSONだけを許可する。
読取時はsequence、previous digest、row digest、event schema、command/payload一貫性、repository/body bindingの
FSMを全て再検証する。GitHubの生error、header、transcriptは永続化せず、閉じたsecret-safe reasonへ正規化する。
version 26以前からの`migrate(db)`は既存rowを削除せずregistry DDLで2表を追加し、`PRAGMA user_version=27`へ進める。
同じversionへの再適用はno-opであり、close/reopen後もcertificateとdigest chainを再検証できなければfail-closeする。

`issue_queue`は互換read modelに降格し、新規episodeの正本にしない。移行時は既存dry-run rowをorigin不明の
episodeへ自動昇格せず、明示manifestがあるものだけimportし、残りは`legacy_unbound` findingとして保持する。

## §12 Resource Kernel companion bundle永続境界（Issue #152）

D0-Rはbundle activation DBを新設せず、Node generation/activationの物理正本をD0-Nから奪わない。
永続化する論理factは次の一件だけである。

```text
AcceptedCompanionBundleFact {
  bundle_sequence,
  manifest_digest,
  trust_decision_digest,
  d0n_generation_receipt_digest
}
```

adapterは直前accepted factとのcompare-and-advanceをdurableに行い、sequence減少、同sequence別payload、
partial/corrupt factをfail-closeする。rollbackでも旧factへ戻さず、review・再署名済みの新sequence factをdurable化する。
D0はtable名、SQLite利用、registry schema、clock anchor、rotation/revocation storeを固定しない。
具体PKI/time/storageとcrash recovery方式はinstaller/release後続PLANで選定し、その実装が上記単調性を満たすことを検証する。

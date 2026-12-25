---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_plan_mechanism_retirement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-plan-mechanism-retirement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1364
---

> **L6 contract marker**: 本書は `docs/plans` の物理削除 (#1365) の後に残る PLAN 機構の縮退契約である (未実装の目標契約。実装は本書の凍結後に §8 の sub-issue で行う)。新しく足す関数は Issue 参照の解析 `parseIssueUrl(text: string) => IssueRef | null` だけで、DbC pre/post/invariant は §9 にまとめる。oracle (CANDIDATE-U-PLANRET-001〜) は `dev/docs/test-design/harness/L7-unit/L7-plan-mechanism-retirement-test-design.md` が固定する。行番号は 2026-10-26 の `origin/main` (`a838dae93`) で測った。

# PLAN 機構の縮退 — 関数設計 (issue #1364)

## 1. 目的

PLAN 機構は撤去の方針である (#1078、凍結は #1166)。`docs/plans` の物理削除 (#1365) の後に残るコード・データ・外部の入口を、何を残し、何を退役させ、何を Issue / PR へ付け替えるかを、実装の前に凍結する。PO 判断 (2026-10-26、#1170 の control 記録 issuecomment-6410250433) を契約にする。

- 方針は「縮退であって作り直しではない」。PLAN の代わりになる新しい台帳・検査は作らない (最小実装原則)。
- PLAN の代わりの参照先は、GitHub Issue (番号か URL) と PR に限る。

## 2. 前提 (実測)

| 前提 | 根拠 |
| --- | --- |
| `db rebuild` は同じ DB を in-place で作り直し、registry に登録された表を、永続扱いの 4 表を除いてすべて `DELETE` してから投影し直す | `src/state-db/sqlite-projection-rebuild.ts:4-17`、`src/state-db/projection-writer.ts:2624-2650` |
| `migrate` が触るのは registry に登録された表だけである。`CREATE TABLE IF NOT EXISTS` (`schemaDdl()`)、列の追加 (`addMissingColumns`)、主キー互換 index の追加は、どれも `HARNESS_DB_TABLES` を回す。登録の無い表は作らず、変えず、消さない | `src/state-db/migration.ts:69-86`、`:88-103`、`:128-150` |
| `migrate` の中で `DROP TABLE` を出すのは、版つきの再作成 1 か所だけで、対象は名前を書いた 3 表に限られる。registry から外したことで暗黙に `DROP` が起きる経路は無い | `src/state-db/migration.ts:104-120` |
| 状態表示の `missingTables` と `rowCounts` も registry の表だけを見る | `src/state-db/migration.ts:153-168` |
| PLAN の台帳 DB は harness.db とは別のファイル (`.ut-tdd/ledger/harness-ledger.db`) で、開くコードは `src/plan-asset/ledger/` にしか無い。台帳の migration には旧表の `DROP` がある | `src/plan-asset/ledger/schema.ts:1605`、`:966-967` |
| `docs/plans` が無いとき、DB 鮮度の期待値は空の fingerprint と 0 件になる。削除後の rebuild で DB 側も 0 件になれば、`db-currency` は両辺が一致して通る | `src/state-db/drive-registration.ts:34-36`、`:172-175`、`src/lint/db-currency.ts:29-40` |
| PLAN の原本は tag `plans-archive-20261102` (`eac0a945`) に残る | `git ls-remote --tags origin plans-archive-20261102` |
| `src/plan-asset/` の一部は PLAN 以外から使われている (Forward FSM の evidence 型、project identity の読み込み) | `src/forward/application/forward-evidence-policy.ts:1-3`、`src/forward/domain/reducer.ts:2`、`src/forward/domain/transition-policy.ts:6`、`src/forward/domain/types.ts:1`、`src/setup/project-identity-bootstrap.ts:8` |
| PLAN を除いた隔離計測 (#1167) で非 OK になった check は 15 個で、§4 の fail-open の check と §5 の right-arm static は含まれない | #1170 issuecomment-6409156615 (計測は #1167 issuecomment-6408738672) |

## 3. データの扱い (凍結点 1)

**PO判断の出典**: 2026-12-16 に 2026-10-26 の「コードだけを退役させ、データは残す」を S7 の旧表unionについて改訂した (#1128 [c7760664205](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1128#issuecomment-7760664205)、#1078 [c7763579241](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7763579241))。手作業、通常の rebuild、台帳その他の表には従来の保全原則を維持し、名前付きv33 migrationだけを明示的な例外とする。S7の旧表unionは、既知shapeごとのDDL/index/dependencyを照合し、旧行を含む場合は復元用 snapshot を検証した後、同じtransaction内で退役する。確認不足・未知形状・未知依存は `user_version` を進めずrollbackする。

| 対象 | 扱い |
| --- | --- |
| 台帳 DB `.ut-tdd/ledger/harness-ledger.db` | ファイルは残す。`src/plan-asset/ledger/**` の退役 (§8 の S7) で、開くコードが無くなる。台帳 migration の `DROP` (`schema.ts:966-967`) もコードとともに消え、二度と走らない |
| harness.db の PLAN 用旧表 union: `plan_registry`、`schedule_entries`、`activation_entries`、`activation_schedule_reviews`、`execution_readiness_projection`、`roadmap_rollups`、`roadmap_band_coverage`、`roadmap_gate_progress`、`github_review_lane_receipts`。旧索引 union: `idx_plan_layer_drive_status`、`idx_schedule_plan_status`、`idx_schedule_layer_subdoc_status`、`idx_activation_profile_status`、`idx_activation_version_status`、`idx_activation_schedule_plan_profile`、`idx_activation_schedule_scope_rag`、`idx_execution_readiness_state_order`、`idx_roadmap_band_status`、`idx_roadmap_gate_plan`、`idx_github_review_lane_subject` | 削除 (#1365) から S7 までは registry に登録したままにする。この間の `db rebuild` は既存の動きどおり行を消して 0 件を投影する (下の「行の扱い」)。S7 で registry / writer / reader / ingestion を除き、v33 の版付き migration で退役する。既知 shape の正確な集合は `0321f31c`=表9/索引11 (union全件)、`d77dad26f`=表7/索引9 (表なし: `execution_readiness_projection`,`github_review_lane_receipts`; 索引なし: `idx_execution_readiness_state_order`,`idx_github_review_lane_subject`)、`4cc1f8577`=表4/索引3 (表あり: `plan_registry`,`roadmap_rollups`,`roadmap_band_coverage`,`roadmap_gate_progress`; 索引あり: `idx_plan_layer_drive_status`,`idx_roadmap_band_status`,`idx_roadmap_gate_plan`)、`07aafdf90`=表0/索引0 (既知の正例)。各shapeで記載された集合だけを期待し、集合からの追加欠落は不一致とする。旧8表と `github_review_lane_receipts` の各行は、後述の検証済みローカル全DB snapshot の対応表と全列・型・重複を含むmultisetで照合する。PLAN archiveやGit履歴、既存review evidenceを別の照合正本として要求しない。保全できない行、既知集合外の部分欠落、旧表 union に付く未知 DDL / index、または退役対象表への未知依存があれば migration は失敗し、schema と `user_version` を進めない。migration対象外の未登録 object は、旧表 union に FK / trigger / view で依存しない限り保持対象とし、旧表側への依存があれば拒否する。receipt 表は PLAN `review_evidence` の投影で custody receipt とは別だが、履歴としてsnapshot照合対象から外さない |
| v30 由来の CHECK drift: `vmodel_source_target_edges.target_type` と `vmodel_item_target_edges.target_kind` | v30 の旧形状で残った小文字 enum 値 `plan_alias` 許容だけを、版付き migration で現行 enum CHECK へ揃える。成功後の両 CHECK は fresh schema と完全一致し、他の CHECK 差分や未知形状を許容しない |
| Project V2 用の永続表: `github_object_bindings`、`github_project_item_projection`、`github_projection_outbox` | 行も表も残す (rebuild の対象外、`sqlite-projection-rebuild.ts:4-9`)。S5 で書き手 8 export を削除し (§7)、S7 で registry から外す。`rebuildExecutionReadiness` とその推移依存は S7 まで残す |
| 残る表の `plan_id` 系の列 (`drive_runs`、`model_runs`、`feedback_events` など) | 列は残し、新しい行には値を書かない (NULL)。列の削除 (`ALTER TABLE ... DROP COLUMN`) はしない |
| skill / model evaluation の PLAN 由来値 | S7 で `skill_evaluations` の `adoption_count`・`success_count`・`skill_rating` と `model_evaluations` の `success_count`・`success_rate`・`tokens_per_success`・`cost_per_success` を NULL にする。表・列、`evaluated_at`、`unused_flag`、model `run_count` と token / cost 総量の非 PLAN 投影は維持する。評価値の保存時に 0 で代用せず、新しい fallback や session adoption は導入しない。text skill recommendation の既存 null-rating fallback は維持する |
| `poc_evaluations` | 表・列は残す。唯一の入力である PLAN registry と pure projector を退役し、新しい入力 source や Issue 集計へ読み替えない |
| `workflow_runs` の automation readiness | 表・列と generic workflow row 更新は維持し、新規行の `plan_id` は NULL にする。routine-gate は workflow run ID と phase/gate、対応する passed gate の実行単位で照合し、欠損・failed は blocked を維持する。S7 で plan ごとの finding / gate-run / guardrail-decision 集計を除く。non-routine row は対応する実行証拠が無ければ blocked とし、新しい関連付け source を作らない |

**旧表の行と移行前確認**: `ut-tdd db status --json --table-counts` (#2714) は旧表のrow countを記録するscreeningに限り、行同一性の証明には使わない。file-backed harness.db の旧表unionに1行以上ある場合だけ、破壊的DDLより前に専用読取接続から SQLite online backup API で整合したDB全体を `.ut-tdd/archive/plan-retirement-v33/<UTC時刻>-<試行ID>.db` へ一度退避する。排他的な新規作成とし既存pathは上書きせず、衝突時や再試行時は新しい試行IDを使う。このローカル snapshot は file-backed harness.db 専用の保全証跡で、Git追跡もPack配布もしない。Git tag / repository archive / Pack 内ファイルは照合先にしない。snapshotをread-onlyで開き、integrity、旧表ごとの列名・順序・宣言型、全行の値とSQLite storage classのmultiset (重複数を含む) を移行元と照合する。receipt表も同じ全列比較の対象とし、既存review evidenceの所在には依存しない。snapshot作成・再open・照合が失敗した場合 (空き容量不足による作成失敗を含む) は有効なsnapshot無しとしてDROP前に拒否し、再試行は新しいpathを使う。migrationが書込排他を取った直後、最初のDROP前にも同じ照合を行い、snapshot作成後の書込みによる差分を拒否する。旧表が空との事前確認後に非空へ変わっていた場合も、snapshot無しでDROPせず停止し、次の試行でsnapshotを取る。差分時はsnapshotを復元用に残し、main DBを変えない。migration中のDDL / row / `user_version` は一つのtransactionで処理し、途中またはcommit失敗時はすべて開始時のままとし、正常に作成したsnapshotは保持する。成功後もsnapshotは手動復元用に保持し、アプリ読取・rebuild対象・継続書込先にはせず二重管理しない。memory DBまたは旧表が全て空ならfile snapshotを作らない。この例外はfile snapshot作成だけに限り、shape・transaction・rollback等の検証を免除しない。手作業のDB編集・保存台帳・推測による補完は行わない。

**registry から外したときの既存 DB の表** (S7): 次の 4 点を不変条件とする。
- 読まない: registry から外した表を参照する SQL を src に残さない (§9 の不変条件、静的に検査する)。読む側は SELECT 自体と、それだけに存在する PLAN 専用の機能を除去する。「表が無ければ空として扱う」「例外を catch して続ける」形で読む経路を残さない。既存の DB に残る古い行を読む経路も消す。対象は SessionStart の PLAN schedule の表示、PLAN 起点の skill 推薦、review 由来の invocation 推定、scope-preview の PLAN 枝である。text 推薦、PLAN に依らない digest、設計投影は維持する。`src/elicitation/context.ts` の現行の PLAN 起点 context surface (無条件の schedule 読み取りと、解決した PLAN に依る推薦・設計カバレッジ) も退役対象とし、空の packet を成功として残さない。独立した elicitation の記録機能は巻き込まない。新規の DB と旧表入りの DB の両方で、同じ非 PLAN の動作になることを検証する (テスト設計 §3 の `CANDIDATE-U-PLANRET-018`)。
- 書かない: 投影の書き手 (`projectPlans` ほか) を同じ PR で消す。
- migration は旧表 union だけを対象にする: 名前付き v33 manifest のshape別 DDL・索引・依存と `user_version` 30/31/32 の移行経路を照合し、各行の保全確認を終えた後、同じtransaction内で存在する旧表をdropする。他の表・台帳・未知objectをdropしない。未登録表は旧表 union と独立していれば独自DDLと全行を保持する。FK / trigger / view が旧表 union を参照する場合は依存として拒否する。どの前提が欠けてもDDLと `user_version` をrollbackする。
- 数えない: `missingTables` / `rowCounts` に出なくなるのは仕様である (`:153-168`)。
- 成功した migration の後は、旧9表と11索引が 0 件で、registry 管理下の table / index / constraint 集合だけが fresh schema と完全一致する。migration対象外の独立した未登録表は比較対象に含めず、DDLと全行が開始前から不変であることを確認する。保全確認が未完了の DB は `user_version` を進めず、fresh と一致した状態として扱わない。

**PLAN を参照する残りの表の定義**: S3 前の `vmodel_item_target_edges` は `plan_registry` への外部キー (`src/schema/harness-db-tables-vmodel.ts:115`) と「defer なら `plan_id` 必須」の CHECK (`:129`) を持つ。PLAN 用の表ではなく、rebuild で作り直せる投影である。既存の DB では `CREATE TABLE IF NOT EXISTS` が古い定義を変えないので、registry 側の定義を変えるだけでは CHECK が残る。そこで、この表は `migration.ts:104-120` と同じ版つきの再作成 (`SCHEMA_VERSION` を上げ、旧版の DB でだけ作り直す) で、`plan_id` を持たない定義へ移す。行は同じ rebuild で投影し直す。この再作成は S3 の対象であり、PLAN 用の表には使わない。S3 の移行後は旧 FK / CHECK を持たないため、S7 で重ねて移行しない。同様に、`document_scale_profile_entries.required_plan_id` の「defer なら非 NULL」の CHECK (`harness-db-tables-spec-ir.ts:154`) は S7 で退役する。列は残し、新規行は NULL とする。この登録継続の投影表にも版付き再作成を適用し、NULL 行を書き始める同じ PR で旧 CHECK を外して、source から再投影する。保存対象は Project V2 の3表だけとする。

`github_review_lane_receipts` (`plan_id` を必須にする、`src/schema/harness-db-tables-github.ts:9`、`:22`) は**custody v2 receipt ではない**。PLAN `review_evidence` の投影であり、S7 で writer / reader / registry から外す。ただし既存行は過去の review 履歴として保持確認の対象とする。各receiptの全列・型・重複数を含む全行を、前述のローカル全DB snapshotと照合する。archive上の既存evidenceまたは別backupを照合正本として別途要求しない。snapshot作成または照合ができなければmigration前に拒否し、表・行・schema versionをそのままにする。S4はcustody v2のschemaだけを変え、この表を再作成しない。

再作成は、その表へ PLAN の無い行を書き始める段と**同じ PR** で行う。分けると、間の段の rebuild が旧い制約で落ちる。

| 表 | 段 | 新しい定義 | 理由 |
| --- | --- | --- | --- |
| `vmodel_item_target_edges` | S3 | `plan_id` 列と `plan_registry` への外部キーを外し、`issue` 列 (Issue URL) を足す。CHECK は「defer なら `issue` が NULL でない」にする | S3 で catalog の defer を Issue 化すると、投影 (`src/state-db/vmodel-projections.ts:86-87` が catalog の行をそのまま upsert する) が旧い CHECK (`harness-db-tables-vmodel.ts:129`) に当たる。足した列も旧い表には無い |

再作成は S3 の 1 回だけで、`SCHEMA_VERSION` を 1 つ上げる。S4 は schema の版を上げないので、S3 → S4 の直列条件は schema の版には無い。現在の item target 台帳 (`dev/docs/governance/vmodel-item-target-ledger.md`) に defer の行は無く、`plan_id` はすべて未設定 (`—`) なので、既存の catalog の書き換えは要らない。

**再作成の transaction 境界** (S3 の `vmodel_item_target_edges` の再作成。advisor `gpt-6.1-sol` の反証を実測で確かめて採った): `rebuildHarnessDb` は `migrate()` を投影の transaction **より前**に呼び (`src/state-db/projection-writer.ts:2436` の `rebuildHarnessDb` 内、`time("migrate", () => migrate(db))` の後で `runSqliteTransaction` を開く)、`migrate()` は自前の transaction で commit する (`src/state-db/migration.ts:128-150`)。この順序のまま版つきの `DROP` + `CREATE` を足すと、後続の投影が失敗したときに旧表も旧行も戻らない。そこで次を契約にする。

- 対象表 (`vmodel_item_target_edges`) の schema 変更と `user_version` の更新、およびその表の再投影は**同じ transaction** で行う。失敗したときは旧 schema・旧 version・旧行へ rollback する。`rebuildHarnessDb` は、版つきの再作成を投影と同じ外側の transaction の中で実行する形に改める。入れ子は `runSqliteTransaction` の既存の savepoint 規律で扱い、新しい transaction 機構は作らない。
- `migrate()` を単独で呼ぶ場合 (rebuild を伴わない)、旧版の DB では対象表を新しい定義で再作成し、`user_version` を上げる。これも `migrate()` の transaction の中で行い、途中で失敗したら旧表・旧 version のまま戻る。旧行は新表へコピーせず空になり、行は次の rebuild が台帳から投影し直す (この表は rebuild で再生成できる投影である)。旧行の `plan_id` から `issue` を推測して詰めることはしない。
- 対象表以外 (PLAN 用の表を含む) は触れない。DB ファイル全体の作り直し (削除して作る、`VACUUM INTO` で差し替える) は、永続表と PLAN 用の表の保全 (本節の冒頭) と両立しないので採らない。
- 新しい migration 層・runner は作らない。既存の `migrate()` の版つきの再作成の型 (`rebuildVersion26ProjectionTables` の `DROP TABLE` と同じ位置) と `runSqliteTransaction` を使う。
- oracle は `CANDIDATE-U-PLANRET-019` に、旧版 → 新版、再実行 (`applied=false`)、最終 commit の失敗、item FK の維持、`plan_id` 列と PLAN への FK の消滅、無関係な表の保全を要求する (テスト設計 §3)。

**既存の DISPPTR 契約との関係** (S3): `dev/docs/design/harness/L5-detailed-design/physical-data.md` の `vmodel_item_target_edges` は、これまで「`design_path` 列を足し、`plan_id` を legacy として `plan_registry` への外部キーごと保持する」としていた。本書の Issue URL 方式を採択し、この記述は撤回した (physical-data.md の同表の行と `vmodel_item_target_edges` の節を同じ PR で改訂済み)。両方とも confirmed の文書なので、どちらかを黙って優先することはしない。`U-DISPPTR-001`/`002` と旧 `CANDIDATE-U-DISPPTR-002`〜`008` (`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md`) の処分は次のとおり。実際の L7 の行の削除・改訂と対応するテスト (`it.fails`、凍結 v29 fixture) の扱いは、S3 の前段 PR (`src` を含まない) で行う。

| 行 | 処分 |
| --- | --- |
| `DISPPTR-002`〜`006` | 期待値 (`design_path` の必須、旧 `plan_id` FK の保持、旧投影行の保存) を撤回し、`issue` 列と本書の再作成 (019) の期待値に置き換える |
| `DISPPTR-001` | item identity・status・target・reason・source_digest の値と集合を変えない、という性質を残す (`design_path` に関する部分だけ `issue` に読み替える) |
| `DISPPTR-003` | `artifact_path` の target に対する既存の tracked 実体の検証を残す |
| `DISPPTR-007` | charter の実体への束縛を残す |
| `DISPPTR-008` | migration と投影の原子性を残す (上の transaction 境界がこの性質を契約にしたもの) |

**既存の自動 VACUUM**: `src/state-db/db-maintenance.ts:83` は rebuild の後に空きページの割合で DB 全体へ `VACUUM` を掛ける既存の保守であり、PLAN 用の表を狙う操作ではない。本書はこれを足しも外しもしない。

## 4. fail-open で残る check の扱い (凍結点 2)

`docs/plans` が無いと空の入力で OK になる check を、退役か PLAN 非依存化かに分ける。基準は「PLAN を外した後に検査する対象が残るか」である。

| check | 現状 (PLAN を読む箇所) | 決定 | 理由 |
| --- | --- | --- | --- |
| `merged-plan-status` | `src/lint/merged-plan-status.ts:149-157` | 退役 | PLAN の `generates` と status の不整合だけを見る。対象が PLAN そのもの |
| `plan-body-substance` | `src/lint/plan-body-substance.ts:68-70` | 退役 | PLAN 本文の有無だけを見る |
| `plan-completion-drift` | `src/lint/plan-completion-drift.ts:96-98` | 退役 | PLAN の完了条件と status だけを見る |
| `review-evidence` (PLAN の `review_evidence` を読む検査) | `src/lint/review-evidence.ts:345` (`loadReviewPlans`) | 退役 | review の証跡は PR ごとの custody receipt と merge gate (`src/feedback/review-merge-gate.ts`) が持つ。`loadReviewPlans` の利用者 (`graph/loader`、`state-db/drive-registration`、`state-db/projection-writer`、`doctor/plan-governance`、`cli.ts`、`lint/bun-final-retirement`) を外した S7 で関数ごと消す |
| `guardrail-invariants` (doctor の wrapper と登録) | `src/doctor/plan-governance.ts:158-220`、`src/doctor/check-definition-groups.ts:265`、`src/doctor/profiles.ts:121` | この check だけ退役 | 入力は PLAN の `review_evidence` の cross entry だけである。同じ族分離は canonical merge dispatch の `same_family_reviewer` が持つ。S7 で `review_evidence_registry` 由来の advisory 読み手を退役する。S7 後の rebuild 時の guardrail advisory は入力 0 件、出力 0 件となる。これは既知の縮退である。`review_evidence_registry` の既存表と行を保持し、rebuild の消去対象から外す。既存の forced-stop と承認は `guardrail_decisions` に直接投影する。両投影から `inspectGuardrailInvariants` への配線は無い。共有の `inspectGuardrailInvariants` は単体 oracle で検証する。#1799 で、投影した決定を検査する入力の契約を扱う。 |
| `green-command-digest` と CI の `--strict-green-command-digest` | `src/lint/green-command-digest.ts:20`、`:421`、`.github/workflows/harness-check.yml:218` | 退役 (flag ごと) | PLAN の `review_evidence[].green_command` だけを照合する。flag の参照先 `src/cli.ts:762`、`:781`、`:843`、`:867`、`src/doctor/check-definition-groups.ts:304`、`src/doctor/runner.ts:15`、`src/doctor/result-file.ts:14`、`src/lint/advisory-strict-gate-aging.ts:74`、`src/lint/github-ci-policy.ts:515` を同じ PR で外す。doctor の結果 envelope の option に flag が入る (`cli.ts:867`) ので、workflow と vitest fence の照合を同じ PR で揃える |
| `outstanding` | `src/lint/outstanding.ts:83-86` (軸 a: 非終端 PLAN の件数) | PLAN 非依存化 | 軸 b (開いている placeholder defer、`:108-113`) は PLAN と無関係に残る。軸 a と `versionUpParked` を外す。`status --json` から PLAN の件数の field が消えるのは互換の変更として PR 本文に書く |
| `sub-doc-section-structure` | `src/lint/sub-doc-section-structure.ts:106-130` (PLAN の `sub_doc` を見る) | PLAN 非依存化 | 標準成果物の必須節 (要件 §1.10.G.6.1) は製品の設計文書に要る。走査対象を設計文書の root (`resolveVModelRoots` の design root) の frontmatter `sub_doc` に替える。harness 自身の対象は 0 件のまま |
| `ddd-tdd-rules` の `red-first-evidence` | `src/lint/ddd-tdd-rules.ts:146-156`、`:325-350` | この規則だけ退役 | PLAN frontmatter の `red_at` / `green_at` を見る規則。Red → Green → Refactor の順は PR の commit の順 (`dev/docs/design/harness/L6-function-design/merge-gate-refactor-stage.md`) が持つ。他の規則は残す。退役の範囲は検査本体 (`:146-156`、`:325-350`、`DddTddInputs.plans`) に加えて、規則の名簿 `REQUIRED_RULE_IDS` (`:64-71`、policy との過不足を見る `ddd-tdd-policy-missing-rule` / `-unknown-rule` の入力)、方針文書 `dev/docs/governance/ddd-tdd-rules.md` の rule id (`:23-26`) と `DDD-INV-003` (`:55`)、`invariant-test-trace` が要求する L7 の `U-DDDTDD-003` の行 (`:300-309`)、`dev/tests/ddd-tdd-rules.test.ts` の該当 `it` を含む。名簿・方針文書・L7 の行・テストは同時に直す (どれかが残ると policy 過不足か未宣言 citation で fail-close する) |
| `descent-obligation` の defer 台帳 | `src/lint/descent-obligation.ts:270-276` | PLAN 非依存化 | 走査 root から `docs/plans` だけを外す。`docs/design` と `docs/test-design` の defer は残る |
| `l6-completion` の PLAN の腕 | `src/lint/l6-completion.ts:92-95` (`plan:`)、`:205-214` (PLAN の draft / review)、`:276`、`:291-296` | PLAN 非依存化 | 所有者は frontmatter の `issue:` (正の整数、`:97-103`) だけにする。L6 文書の `plan:` は 0 件 (#1360 で移行済み)。`hasReviewEvidence` の import を外す |
| `drive-db-registration` | `src/lint/drive-db-registration.ts:73-77`、`:80-95`、`:119-121`、`src/state-db/drive-registration.ts:61-215` | 退役 | 検査の中身が PLAN の登録の完全性であり、PLAN を外すと残る対象が無い。orphan 系 (`workflow_orphans`、`model_orphans`、`skill_*_orphans`) も `plan_registry` / `drive_runs` への JOIN で定義されている (`drive-registration.ts:110-146`) ので、「PLAN と無関係に常に検査する」とは言えない。PLAN を外した後に 0 件になることは、書き手・rebuild・保存済みデータの前提に依存し、構造的な保証ではない (`hookOrphans` も収集されるだけで違反にならない)。0 件を前提にした文面だけの検査は残さず、**新しい orphan 検査は作らない**。`expectedModes` 未提供時の `LEGACY_REQUIRED_MODES` のフォールバック (5 件の `missing_required_mode`) も同時に消える。`mode_catalog_unmapped` (`dev/docs/process/modes/` と `MODE_CATALOG_DOC_FILES` の差分) を維持するなら、既存の mode catalog の検査 (`src/schema/mode-catalog.ts` の `unmappedModeCatalogDocs` を使う側) に所有させ、`drive-db-registration` の名では残さない。維持するかどうかは S2 の実装 PR が mode catalog 側の既存テスト (`dev/tests/mode-catalog.test.ts`) を根拠に決めて PR 本文に書く |
| `db-currency` | `src/lint/db-currency.ts:29-40` | PLAN 非依存化 | PLAN の件数と fingerprint の比較を外し、`missing_db` だけを残す。PLAN を使わない鮮度の指標は本書では定めない (§10)。`drive-db-registration` の stats 型への依存 (`db-currency.ts:1`) は、stats の PLAN 由来の field を外して `missing_db` に要る最小の形にする。永続 DB を使うかの判定 (`isPersistedPlanRegistryCurrent`) と PLAN の fingerprint 収集 (`collectCurrentPlanRegistryFingerprint`) は、`db-currency` の残存利用を外した時点で削除し、常時 memory rebuild への置換はしない |

## 5. PLAN を要求する契約の付け替え (凍結点 3)

### 5.1 参照の書き方

- **機械が読む manifest の参照** (defer、`routed_to`、文書処分の defer、V-model 契約の検証先) は、Issue の URL `https://github.com/<owner>/<repo>/issues/<n>` に統一する。既存の `routed_to` が受けている形 (`src/gate/right-arm-static.ts:1230`) と同じである。consumer の repo から harness の repo へ回す参照もあるので、番号だけの形は使わない。
- **文書の frontmatter** は `issue: <n>` (正の整数、同じ repo の Issue) とする。L6 文書の現行の形 (`src/lint/l6-completion.ts:97-103`) と同じである。
- **CLI の引数**は `--issue <n>` (正の整数) とする。
- 存在の確認はしない (形式だけを見る)。今の `docs/plans/<id>.md` の存在検査を GitHub API の照会に置き換えると、offline の gate が外部 API に依存するためである。

```ts
interface IssueRef {
  readonly owner: string;
  readonly repo: string;
  readonly number: number; // 1 以上
}
// 置き場所: src/shared/issue-ref.ts
parseIssueUrl(text: string) => IssueRef | null
```

受理は `^https://github\.com/([A-Za-z0-9-]+)/([A-Za-z0-9._-]+)/issues/([1-9][0-9]*)$` に一致するときだけ。前後の空白、末尾の `/`・`#...`・`?...`、`/pull/`、`PLAN-*` の文字列は `null` を返す。

### 5.2 付け替えの一覧

| 契約 | 現状 | 付け替え後 |
| --- | --- | --- |
| right-arm static の defer | `defer.plan_id` が `PLAN-*` で `docs/plans/<id>.md` が実在すること (`right-arm-static.ts:1297-1308`) | `defer.issue` が `parseIssueUrl` で解析できること。`plan_id` だけの defer は `stale defer` |
| right-arm static の `routed_to` | PLAN ID か Issue URL。PLAN ID は実在を確かめる (`:1230-1241`) | Issue URL だけ。PLAN ID は「Issue URL でない」違反 |
| right-arm static の L0 charter の引用 (G14 の VALUE case) | `docs/plans/PLAN-L0-*.md` の `plan_id` を引用すること (`:689-700`、`:702-729`、`:1447-1450`) | design root の `L0-planning/*.md` のうち frontmatter `layer: L0` を持つ文書の `doc_type_id` (harness では `DOC-L0-CHARTER`、Pack の雛形 `product/parts/templates/design/L0-charter.md` も同じ値) を引用すること。違反の文言は「L0 charter の `doc_type_id` を引用する」に替える。`PLAN-L0-*` を引用している既存の test design の行 (`L7-release-consumer-dev-start-test-design.md` の `U-RCDEV-035` など) は、実装 PR では `docs/test-design/` を変更できない (`protected-modified`) ので、S3 の前段 PR (`src` を含まない) で書き換える |
| 文書処分の defer | `applicability.plan_id` 必須 (`src/document-disposition/domain/document-disposition.ts:91`)、`targets` か `plan_ids` のどちらか必須 (`:122-127`)、catalog の defer は `planId` 必須 (`src/disposition/domain/document-disposition-catalog.ts:483`)、PLAN の別名表 (`src/disposition/adapters/tracked-target-registry.ts:14-20`) | defer は `applicability.issue` (Issue URL) 必須、`targets_or_issues` とする。別名表は退役。既に記録した処分は書き換えない。その digest の再計算 (`src/document-disposition/domain/replay-document-deltas.ts:75`) は、保存されている `plan_ids` をそのまま入力にして同じ値を再現する (読むだけで、新しい記録には書かせない)。item target 台帳 (`dev/docs/governance/vmodel-item-target-ledger.md`) の `plan_id` 列は `issue` 列に置き換え、loader の必須 header (`src/disposition/adapters/tracked-vmodel-loader.ts:92-103`) と domain・projection を同期する (現在の値はすべて未設定 `—`)。target kind `plan_alias` は型 (`targetKinds`、`src/schema/harness-db-tables-vmodel.ts`)・入力検証・resolver (`src/disposition/domain/target-resolver.ts`)・別名表を撤去し、入力に現れたら**未知の kind として拒否**する (他の kind へ黙って変換しない。Issue の別名という代替層は作らない)。`U-DISP-004` の本文 (「disposition理由/target/PLAN欠落」) も S3 の前段 PR で改訂する |
| V-model 契約の検証先 | `verification_plan_id` が `PLAN-<layer>-` で始まること (`src/vmodel-contract/application/contract-compiler.ts:110-112`、`dev/docs/process/vmodel-contract.yaml`) | `verification_plan_id` を `verification_issue` (Issue URL、`parseIssueUrl` で検証) に替え、compiled の `planId` も対応する Issue の field に替える。`dev/docs/process/vmodel-contract.yaml` の `source_plan` は削除する (生成元は既存の manifest の path / hash で表せる)。`required_backlinks` の PLAN 固定リスト (`contract-compiler.ts:17-24` の `PAIR_EXCEPTION_BACKLINKS`、drift 検査 `:199-216`、`vmodel-contract.yaml:31,35`) と照合を撤去する。例外の layer・allowed pairs・reason は維持する。現行の backlink は固定値の照合と出力であり、実在する文書の backlink を検証していない。実際の Issue 番号は本書では決めず、S3 の実装 PR が対応先を確かめて書く |
| CLI の `--plan` 必須 | `github binding observe` (`src/cli.ts:3899`)、`github pr render` (`:4067`、`--plan-revision` は `:4071`)、`elicit record` (`:4580`)、`workflow status|transition|explain` (`src/forward/adapters/cli-registrar.ts:25`、`:33`、`:48`) | `github binding` は §7 で退役。`github pr render` は `--plan` と `--plan-revision` を外す。`elicit record` と `workflow *` は `--issue <n>` に替える (Forward FSM の subject は Issue 番号になる。FSM の state は PLAN の status と元から独立している)。任意の `--plan` (`src/cli.ts:1638`、`:1690`、`:2044`、`:2826`、`:2981`、`:3106`、`:3196`、`:3340`、`:4563`、`src/cli/delegation.ts:313`、`src/cli/feedback.ts:70`) は外す。S4 で外す暗黙呼出しは通常 CLI / hook 経路からの `resolveActivePlan` に限る。個別には次のとおり。`task classify` / `task route` は `--plan` を削除し、既存の `--text` / `--text-file` を残す。`skill suggest` は `--plan` と `--record` を削除し、text 推薦を残す。advisor は PLAN の metadata と、それを注入する経路を外す。session lifecycle・handover・forced-stop は S4 後も PLAN を解決せずに動く。`src/runtime/session-log.ts` の PLAN 専用 helper API と commit 文面から推定設定する writer は S7 で退役する (詳細は §8 の S7 cutset)。doctor は `src/doctor/runtime-surface.ts` のテスト名だけでなく、その直前の `plan_id: intent.planId` を必須とする検査も撤去する (stdin と wrapper lifecycle の検査は維持する) |
| handover の PLAN 情報 | session handover は current-plan を解決し PLAN digest を読む (`src/handover/index.ts:158-196`)、provider handover v1 は `active_plan: string` を持ち、ID に PLAN 由来の末尾を付ける (`src/runtime/provider-handover.ts:15-20,70-81`) | 新規 pointer と provider package は current-plan / branch から PLAN を解決せず `active_plan:null` とする。`provider-handover.v1` の `active_plan` は `string \| null` とし field は残す。provider ID は時刻14桁と `from`・`to` を保つ `${timeToken}-${from}-to-${to}` とし、PLAN 由来の末尾を付けない。過去 package は読み取るが、保存済み `active_plan` の値を読み飛ばし、status text / `--json` に表示せず、判定にも使わない。他の field は維持する。旧 PLAN digest の生成 (`compressPlanDigest` / `onStop`)・読取り・family 判定 / dedup・session scope と digest 活動起点の警告は S7 で退役し、新しい pointer の `digest_summary` は `null` とする。新しい集計源は作らない。`src/runtime/session-log.ts` の PLAN 解決・marker 管理 helper API (`resolveActivePlan` / `setActivePlan` / `inferPlanFromCommit` 等) と `src/handover/index.ts` からの PLAN helper 再 export、`onPostToolUse` の commit 文面から PLAN を推定設定する commit 書込 branch、およびこれらを直接呼ぶ unit oracle は S7 で退役する。generic event 記録と `onPostToolUse` の generic git HEAD capture は維持する。S4 までの直接 API oracle は S7 前の現行保証として扱う。U-HOVER-001/002/008/009/010/012、U-SLOG-003/004/008、U-PLANRET-026 の旧 digest assertion を S7 の時点に同期する。U-HOVER-007 の completed status と新規 pointer の null、generic CURRENT.json 読取り / stale 判定、dry-run、session JSONL の `latestSessionId`、provider package の PLAN に依らない field は維持する。digest 活動起点の missing / stale warning は #1650 に切り出し、S7 の完了条件に含めない。 |
| PR の typed trace | `plan_id` 必須、`plan_revision` 任意 (`src/github/pr-trace.ts:10-35`、`:73-78`)、PR template (`.github/PULL_REQUEST_TEMPLATE.md:2`) | marker を `ut-tdd:trace/v2` に上げ、`plan_id` と `plan_revision` を外す。必須は `route_mode`、`subject_head`、`base_sha`、`issue_number`。v2 の検証は `plan_id` を未知の key として扱う。v1 の過去の PR 本文は検証し直さない |
| review custody | receipt の `planId` / `planRevision` (`src/feedback/review-custody.ts:60-61`、`:115-116`、`:283-284`、`:378-379`、`:589-590`、`:642-643`)、runner の env (`src/feedback/review-custody-runner.ts:145-146`、`:264-265`)、workflow の入力 (`.github/workflows/review-attestation.yml:22-29`、`:99-100`、`:118-119`) | schema を `review-custody/v2` に上げ、`planId` / `planRevision` を外す。receipt の対象は既存の `repository`・`prNumber`・`headSha` (PR を指す形) で足りる。workflow の入力 `plan_id` / `plan_revision` と env を外す。v1 の receipt は merge 済みの過去の PR のもので、新しい merge の判定には使わない。custody v2 の receipt は `github_review_lane_receipts` へ投影されない (§3)。S4 が変えるのは custody の schema・runner・workflow だけで、harness.db の表は変えない |

## 6. Pack (凍結点 4)

Pack の PLAN 運用は Issue 参照に置き換える (PO 判断)。**互換性が変わる版**として出し、release note に移行手順 (下の 1 行目) を書く。#961 (自己導入) の前に終える。

| 対象 | 変更 |
| --- | --- |
| 雛形の `plan:` frontmatter (#2427 の実装 PR が着地した後は 49 本: `docs/templates/design/` 0、`docs/templates/vmodel/` 22、`product/parts/templates/optional/` 27) | `plan: docs/plans/PLAN-<id>.md` を `issue: <Issue 番号>` に替える。consumer の既存文書の `plan:` は §4 の `l6-completion` の変更後に所有者として数えられなくなるので、release note に「`plan:` を `issue:` に替える」と書く |
| PLAN の雛形 `docs/templates/plan/design/template.md`、`docs/templates/plan/impl/template.md` | 退役。`src/setup/authoring-template-inventory.ts:13-17` の登録を外す |
| `product/parts/templates/state/vmodel.json` の `plan_id` | 外す |
| canary の PLAN 起票 (`dev/scripts/pack-canary-acceptance.mjs:803-811`、`:972-976`、`:1108-1144`) | `plan draft` / `plan lint` と PLAN の雛形・受付記録の生成を外す。代わりに、`issue:` を持つ設計文書の雛形を consumer へ置き、その frontmatter を確かめる手順にする |
| consumer gate の defer | §5.2 の right-arm static の defer (`defer.issue`) と同じ。consumer 用の別仕様は作らない |

## 7. 外部 API (凍結点 5)

| 対象 | 決定 |
| --- | --- |
| `github project sync` (`src/cli.ts:3588-3695`、`src/github/project-v2.ts`) | コマンドごと退役。GitHub の Project 側の item・field は消さない (削除の API を呼ぶコードを書かない)。手元の永続表は §3 のとおり残す。S5 は書き込み側 8 export (outbox・binding の書き手) と、呼び手が無くなって一緒に消える export、その対応テストを削除する。名前と path は下の「S5 の削除集合」が固定する。`rebuildExecutionReadiness` とその推移依存は S7 まで残す (S5 の後、`src` の呼び手は `src/state-db/projection-writer.ts:2520` だけになる)。`dev/tests/github-forward-store.test.ts` はファイルごと消さず、残るテスト (下の削除集合) を維持する。provider の起動点は 14 から 12 になり、S7 で 11 になる見込みだが、数の引き算では完了としない。S5 の受入証拠は、残った起動点の再列挙 (一つずつの path と呼び手) とする。起点を数える provider の設計文書は、§8.1 の表と本文の件数、post 条件、Refactor の文 (`NodeGhCommandPort` の置き換え) を S5 の前段 PR で更新する。provider のテスト設計 (`L7-provider-invocation-input-validation-test-design.md`) も同じ PR で更新する。provider の実装 (`CANDIDATE-U-CMDINPUT-017`〜`028`) は、同じ `project-v2.ts` を触るので S5 の後に行う |
| `github binding sync` / `observe` (`src/cli.ts:3700-3725`、`:3731-3790`、`src/github/repository-bindings.ts`) | 退役。PLAN を GitHub の object に結び付けて Project へ投影するための入口で、利用者は CLI だけである。`project-v2.ts` の `GhCommandPort` を使うのもこのファイルだけなので、同じ PR で外せる |
| `review-attestation.yml` の入力 | §5.2 の review custody のとおり、PR (`pr` 入力、既存) を指す形にする |

**S5 の削除集合** (2026-11-04 に `src` の呼び手を実読して固定):

| 区分 | export (path) | 備考 |
| --- | --- | --- |
| 書き手 8 export | `recordGithubBinding`、`queueGithubProjection`、`claimGithubProjection`、`markGithubProjectionApplied`、`markGithubProjectionFailed` (いずれも `src/state-db/github-forward-projection.ts`) | `markGithubProjectionApplied` は `src` の呼び手が 0 で、`persistProjectSync` が outbox を直接 UPDATE する。書き手なので 8 に入れる |
| 同上 | `syncForwardProject`、`persistProjectSync` (`src/github/project-v2.ts`)、`syncRepositoryBindings` (`src/github/repository-bindings.ts`) | 呼び手は `github project sync` と `github binding sync` だけ |
| 呼び手が無くなって一緒に消す | `selectActiveProjectRows`、`selectExistingProjectPlans`、`isManualGithubObservationKind` (`src/state-db/github-forward-projection.ts`) | 呼び手は `github project sync` と `github binding observe` だけ |
| ファイルごと消す | `src/github/project-v2.ts` (`NodeGhCommandPort`、`GhProjectV2Adapter`、`GhCommandPort` ほか)、`src/github/repository-bindings.ts` (`resolveCurrentPlanRevision` ほか) | 二つとも、他に `src` の importer が無い (`src/cli.ts` を除く) |

テストは、`dev/tests/github-project-v2.test.ts` と `dev/tests/github-repository-bindings.test.ts` をファイルごと消す。`dev/tests/github-forward-store.test.ts` (23 件) は、書き手そのものの検証 12 件 (`U-GHPROJ-011`・`013`・`014`・`015`・`033`・`038`・`039`・`040`・`041`・`044`・`045`・`052`) を消し、11 件 (`010`・`012`・`030`・`031`・`032`・`034`・`035`・`036`・`037`・`046`・`047`) を残す。残す 10 件のうち `034` を除く 9 件は fixture に `recordGithubBinding` を使うので、書き手の代わりに表 (`github_object_bindings` ほか) へ直接 INSERT する test helper に置き換える (置き換えは S5 の実装 PR が行う)。`012` は stale HEAD の拒否 (書き手の性質で、読み手側は `032`・`037` が持つ) を外し、outbox の pending 行が `clearRebuildableProjectionTables` の後も残ることを、直接 INSERT した行で確かめる形に書き直して残す (§3 の「行も表も残す」を outbox についても守る検証は `012` だけが持つため)。

## 8. 縮退の順序と sub-issue (凍結点 6)

**S7 の test / declaration 同期**: 残る mixed test 5 本 (`dev/tests/handover.test.ts`、`dev/tests/session-log.test.ts`、`dev/tests/session-start-digest.test.ts`、`dev/tests/setup-project-identity-bootstrap.test.ts`、`dev/tests/design-root.test.ts`) はファイルごと消さず、PLAN 専用 case / assertion だけを処分し、共有機能の assertion は維持する。A (docs-only freeze) はこの5本、L7 の宣言、baseline、`src/` を変更しない。A の merge 後の B で、次の宣言を、それぞれの PLAN 専用 case の退役と同じ差分で同期して処分する: `U-HOVER-006`、`U-HOVER-008`、`U-HOVER-009`、`U-HOVER-015`、`U-RCDEV-013`、`U-SCHEDULE-LIVE-001`、`U-SCHEDULE-LIVE-003`、`U-SLOG-001`、`U-SLOG-003`、`U-SLOG-004`、`U-SLOG-008`。`U-SCHEDULE-LIVE-002` は後続 source step まで `dev/tests/projection-writer.test.ts` の既存 case とともに維持し、専用工程表・最新 test/gate・review snapshot の判定契約を保つ。`U-SLOG-009` も維持し、120文字を超える file-path target を入力前提に含め、長い path の truncate 防止と secret mask の両方を確かめる。件数は実測として PR に記録し、本文に固定カウンタを設けない。

**削除 (#1365) の前**: #1365 の前提 (#1354〜#1359、PLAN 台帳専用の check の退役 2/2、#1363) に、PLAN を前提にした実 repo テストの付け替え (#1430、2026-10-28 に追加) を加える。これ以上は増やさない。§3 で行を凍結しない案を採ったので、データのための前段は要らない。

#1430 の扱いは次の規則で決める。テストが守る性質の入力が PLAN の台帳そのもの (§3 の PLAN 用の表、PLAN の `review_evidence`・`generates`・`derives-from`、PLAN を対象にする spec / activation / schedule の行) なら、その assertion かテストを退役させる。それ以外の性質 (rebuild の原子性、再 rebuild の決定性、設計品質の投影、通過証明書の読み取り、relation graph の端点の実在) は、PLAN 以外の実 repo データか fixture に入力を替えて残す。どちらの場合も、`docs/plans` の有無を見て黙って return する分岐を置かない。代わりに、入力が 0 件で空振りしないこと (対象の行や edge が 1 件以上あること) を同じテストで確かめる。oracle は `dev/docs/test-design/harness/L7-unit/L7-plan-mechanism-retirement-test-design.md` §6 が固定する。

**削除の後**: 次の 8 本に分ける。`src/cli.ts` を変える段 (S1、S5、S4、S7) は、この順に直列にする。S5 → S4 は、`repository-bindings.ts` が現在の trace の `plan_id` を使うので、binding を先に消して S4 の trace v2 で不要な作り直しをしないため。S4 → S7 は、PLAN 入力と暗黙の PLAN 解決を先に消してから、S7 で PLAN のコードと表の読み手を消すため。意味上の必須依存ではなく、作り直しを避ける順序である。S6 → S7 も維持する。他の段は、変えるファイルが重ならないので並列でよい。

| 段 | 内容 | 主なファイル | 順序 |
| --- | --- | --- | --- |
| S1 | PLAN 専用 lint の退役 3/3 (§4 の「退役」の行の doctor check、`--strict-green-command-digest`) | `src/lint/{merged-plan-status,plan-body-substance,plan-completion-drift,green-command-digest}.ts`、`src/lint/merged-plan-target-evidence.ts` (`merged-plan-status` だけが使う内部補助。退役する module と一緒に消す)、`plan digest-migrate` (`src/cli.ts:1518`、`green-command-digest` の digest を移行するコマンド。退役する module と一緒に消す)、`src/doctor/plan-governance.ts` (`guardrail-invariants` の wrapper)、doctor の登録、`harness-check.yml`、`src/cli.ts` (doctor の option) (`merged-plan-target-evidence` と `plan digest-migrate` は #1373 のコメント 6573617832 と 6574044618 の回答で範囲に加えた) | 直列 1 |
| S2 | fail-open の check の PLAN 非依存化 (§4 の「PLAN 非依存化」)、`red-first-evidence` の退役、`drive-db-registration` の退役 | `src/lint/{outstanding,sub-doc-section-structure,ddd-tdd-rules,descent-obligation,l6-completion,db-currency}.ts`、`src/lint/drive-db-registration.ts` と `src/state-db/drive-registration.ts` (退役: PLAN の fingerprint 収集 `collectCurrentPlanRegistryFingerprint`・`isPersistedPlanRegistryCurrent` を含む)、`drive-db-registration` の登録 (`src/doctor/check-definition-groups.ts:198`、`src/doctor/profiles.ts:96`)、呼出元 (`src/doctor/process-quality.ts`)、テスト (`dev/tests/drive-db-registration.test.ts`、`dev/tests/db-currency.test.ts` の stats fixture、`dev/tests/mode-catalog.test.ts`)、`package.json` の `test:db` が `dev/tests/drive-db-registration.test.ts` を指す箇所と `src/lint/runtime-portability.ts:269` の同じ照合、`src/doctor/test-repository-isolation.ts` の `CONTRACT_ROWS` (実 repo を読む回数を増減したテストの行)、`ddd-tdd-rules` の `REQUIRED_RULE_IDS` と `dev/docs/governance/ddd-tdd-rules.md` | 並列。`src/cli.ts` の変更が要るなら S1 の後に直列へ入れる。`oracle-test-trace-baseline.json` (2 行だけ) と code-size / doc-split の baseline を変える PR は、S1・S2・S3 のあいだで直列にする |
| S3 | manifest の参照の付け替え (§5.1、§5.2 の right-arm static・文書処分・V-model 契約) と `parseIssueUrl` | `src/shared/issue-ref.ts`、`src/gate/right-arm-static.ts`、`src/document-disposition/**`、`src/disposition/**`、`src/vmodel-contract/**`、`dev/docs/process/vmodel-contract.yaml`、`PLAN-L0-*` を引用する test design、`vmodel_item_target_edges` の再作成 (§3、`src/schema/harness-db*.ts`、`src/state-db/{migration,vmodel-projections,projection-writer}.ts`。§3 の transaction 境界のために `rebuildHarnessDb` の `migrate()` の呼び方を変える)、`dev/docs/governance/vmodel-item-target-ledger.md` と `src/disposition/adapters/tracked-vmodel-loader.ts` の `plan_id` 列、`PAIR_EXCEPTION_BACKLINKS` (`src/vmodel-contract/application/contract-compiler.ts`) | 他の段とは並列 (S4 は schema の版を上げないので、S3 → S4 の直列条件は無い。S3 → S7 は維持する)。`oracle-test-trace-baseline.json` などの baseline を変える PR は S1・S2 と直列にする |
| S4 | CLI の `--plan` の解除 (`task classify` / `task route` / `skill suggest` の `--plan` と `--record`、advisor の PLAN metadata、current-plan・branch 解決の撤去。§5.2)、PR の typed trace v2、review custody v2 と `review-attestation.yml`。Recovery / Reverse / Redesign の Issue form の必須 origin を Issue へ付け替える (下記)。`github_review_lane_receipts` は再作成しない (§3) | `src/cli.ts`、`src/forward/adapters/cli-registrar.ts`、`src/cli/{delegation,feedback}.ts`、`src/github/pr-trace.ts`、`src/feedback/review-custody*.ts`、`.github/workflows/review-attestation.yml`、`.github/PULL_REQUEST_TEMPLATE.md`、`.github/ISSUE_TEMPLATE/{recovery,reverse,redesign,incident,nfr-failure}.yml`、`dev/tests/github-repository-policy.test.ts` | 直列 3 |
| S5 | Project V2 同期と binding の退役、書き手 8 export と呼び手が無くなる export の削除 (§7 の「S5 の削除集合」) | `src/github/{project-v2,repository-bindings}.ts`、`src/state-db/github-forward-projection.ts`、`src/cli.ts`、テスト (`dev/tests/github-project-v2.test.ts`、`dev/tests/github-repository-bindings.test.ts`、`dev/tests/github-forward-store.test.ts`) | 直列 2。provider の実装 (`CANDIDATE-U-CMDINPUT-017`〜`028`) より先 |
| S6 | Pack の雛形と canary (§6) | `docs/templates/**` (`vmodel/`・`design/`・`state/vmodel.json`・`adapter/**`・`github/common/**`)、`src/setup/authoring-template-inventory.ts`、`src/setup/templates.ts` (`docs/templates/adapter` の生成側のミラー)、`dev/scripts/pack-canary-acceptance.mjs`、テスト (`dev/tests/setup.test.ts`、`dev/tests/pack-canary-acceptance.test.ts`、`dev/tests/pack-internal-canary-boundary.test.ts`、`dev/tests/pack-authoring-template-scope.test.ts`) | S2 の `l6-completion` の PLAN の腕の除去と、S3 の right-arm static の `defer.issue` (consumer gate の defer、§6) の後。#961 の前。S7 と S8 の前提 (S7 が `plan` CLI を消す前に canary から `plan draft` / `plan lint` を外す)。#1002 とは直列にし、S6 の `src/setup/templates.ts` と `docs/templates/adapter/**` の変更を先に通して、#1002 は後からその上に重ねる (S6 の前に #1002 を置かない) |
| S7 | PLAN の CLI・台帳・投影コードの退役と registry からの除外 (§3)。`src/plan/`、`src/plan-admission/`、`src/plan-asset/` を消す。PLAN 以外が使う部分 (§2 の 8 行目) は消さずに `src/forward/` と `src/setup/` の側へ移す (共用機能の移し先は下の「S4・S5・S7 の補足」)。PLAN 起点の SQL 読み手 (SessionStart の PLAN schedule、PLAN 推薦、review 由来 invocation 推定、scope-preview の PLAN 枝、`src/elicitation/context.ts` の PLAN 起点 context) と、`github_review_lane_receipts` の書き手・読者 `verifiedReviewLaneDigests`・registry・index・ingestion 登録、`rebuildExecutionReadiness` とその推移依存を退役する (§3)。`src/runtime/session-log.ts` の PLAN 解決・marker 管理 helper API (`resolveActivePlan` / `setActivePlan` / `inferPlanFromCommit` 等)、`src/handover/index.ts` からの PLAN helper 再 export、`onPostToolUse` の commit 文面から PLAN を推定設定する commit 書込 branch、およびこれらを直接呼ぶ unit oracle (U-SLOG-001 等) も退役する。generic event 記録と `onPostToolUse` の generic git HEAD capture (`U-SLOG-006b`) は維持する。S7 前の U-SLOG-001 等の現行保証と `U-HOVER-006` の S7 前 round-trip / 両 clear 経路は S7 着手まで維持する。`src/workflow/readiness.ts` は generic row 更新と routine-gate 実行単位照合を維持し、plan 起点 finding / gate / guardrail 集計を除く。`src/lint/plan-supersession.ts` は PLAN 専用として退役する。`model_evaluations` の成功判定 (`plan_registry.status` との結合、`src/schema/harness-db-tables-evaluation.ts:31`) の退役 (列は残して NULL)、`src/doctor/test-repository-isolation.ts:45` の登録行の削除 | 上記 3 dir、`src/state-db/**`、`src/schema/harness-db*.ts`、`src/cli.ts` | 直列 4 (S1〜S6 の後 (S3 → S7、S4 → S7、S5 → S4、S6 → S7)。S6 が canary から `plan draft` / `plan lint` を外す前に `plan` CLI を消さない) skill の PLAN 由来の ID・layer・drive 推定と review evidence 経由の再構築を退役する。text 推薦と、`Bash (skill)` 1イベントを `plan_id=NULL`、`skill_id=NULL` の観測行1件として記録する経路を維持する。有効な skill ID が無い行は個別評価から除外する。S7 後は firing / acceptance 比率を 0 として出力せず、率の集計・quality signal 生成は #1796 / #2040 で退役する。現存する旧 rate 行は存在している間だけ telemetry として分類する。rebuild は `quality_signals` 全行を消去し、旧 rate 行を保持・再生成しない。 |
| S8 | 規範文書と rule-drift の marker の掃除 (`CLAUDE.md`、`AGENTS.md`、`.claude/CLAUDE.md`、`product/parts/skills/`、`docs/governance/`) | 規範文書 (`CLAUDE.md`、`AGENTS.md`、`.claude/CLAUDE.md`、`product/parts/skills/`、`.claude/commands/`、`docs/governance/` の現行の運用を規定する文書)、`src/lint/rule-drift.ts` と `dev/tests/rule-drift.test.ts` (marker の整理)。対象と対象外の線引きは下の「S6・S8 の補足」のとおり | S7 と S6 の後 |

### S7 の旧工程表に関する監査証跡

#1379 の control 判断で、A-136 と A-143 の旧 PLAN 工程表の証跡を、S7 の実装2本目で切り替える。前段ではこの契約を先行させ、現行の監査表と判定コードは切替まで維持する。

- A-136 の `Source isolation current vocabulary` は、現行ロードマップに加え、`src/doctor/roadmap-verification.ts` と `dev/tests/cycle-p4-verification.test.ts` を現在の証跡とする。旧 `src/lint/roadmap-registry.ts` の記録は `plans-archive-20261102:src/lint/roadmap-registry.ts` とする。用語検査の実装対象を旧 module から現役の roadmap doctor に替え、現行ロードマップと A-136 本文の用語検査、現在の証跡の実在検査を維持する。
- A-143 の `workflow-definition` は、既存の Forward 手順文書2件に加え、右腕のロールバック証跡を検証する `src/gate/right-arm-static.ts` と `dev/tests/release-consumer-gates.test.ts` を現物必須の証跡とする。旧実装と旧テストの記録には `plans-archive-20261102:` を付け、現物必須パスから外す。監査表、`REQUIRED_EVIDENCE_BY_ITEM`、テスト fixture を同じ実装差分で同期する。項目の `closed` と、人・外部環境による承認境界を維持する。
- 同じ実装差分で、PLAN 工程表専用の `src/lint/roadmap-registry.ts`、`src/schema/roadmap.ts`、`dev/tests/roadmap.test.ts` を退役する。

### Registered4 の別slice処分契約

本項はS7-36 freezeの36 file scopeを変更せず、登録済み4 test fileを別sliceとして処分する契約である。A merge後はB1 (src-free同期) を先にmergeし、その直後にB2 (sourceを含む退役) を行う。B1でG1/G3のrequired-document欠落fail-close保証をpublic gate / doctorの既存入口で保全する。B2はB1 merge後に行い、保護文書には触れない。

| 対象 | B1で維持する状態 | B2で退役する範囲と境界 |
| --- | --- | --- |
| `dev/tests/node-plan-revision-runner.test.ts` | test本体を実行可能なまま保持。旧static oracle ID引用を含むtest名文字列以外は変更しない。 | PLAN revision runnerのrehydration、admission、replay、publish、receiptを含むcaller保証全体。PLAN内部実装に閉じ、generic runner/APIへ持ち出さない。 |
| `dev/tests/plan-asset/ledger-schema.test.ts` | test本体を実行可能なまま保持。旧static oracle ID引用を含むtest名文字列以外は変更しない。 | PLAN ledgerのversions、migrations、schema/constraintとPLAN path保証全体。generic state-dbのpath containmentとschema constraintは既存testで維持する。 |
| `dev/tests/plan-lint.test.ts` | test本体を実行可能なまま保持。旧static oracle ID引用を含むtest名文字列以外は変更しない。 | PLAN schema、route、policyとwrapperのPLAN固有gate全体。dependency statusとunsupported wrapper gateも退役し、G1/G3欠落fail-closeはpublic gateとdoctorのtestに保持する。 |
| `dev/tests/plan-revision-digest-query.test.ts` | test本体を実行可能なまま保持。旧static oracle ID引用を含むtest名文字列以外は変更しない。 | PLAN canonical digestとread-only queryの成功・失敗・scale保証全体。WAL/SHM/hot-journalはこのPLAN query固有の検査として同testと退役し、generic DB opener契約へ広げない。 |

B1の許容pathは次に限る: 上表の4 test fileは各test登録のtitle文字列にある旧static ID引用だけ、`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md`、`docs/test-design/harness/L7-plan-revision-digest-query-test-design.md`、本L7 test-designの宣言・本節、`dev/docs/governance/oracle-test-trace-baseline.json` の対応する縮小、`dev/docs/governance/doc-split-baseline.json` の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` 行の実測縮小、`dev/tests/gate-static.test.ts`、`dev/tests/doctor-process-quality.test.ts`、およびそのnegative fixtureに必要なtest support file。旧4 test fileではtitle引用を戻す正規化後の全bytesがA時点のblobと一致することを確認する。callback body、imports、fixture、assertions、実行条件、test登録は維持し、skip / `it.fails` / 空testにしない。registry、`src/`、`dev/scripts/`、production sourceはB1で変更しない。今回のA docs-only契約改訂では新formal UIDを発行しない。B1では保持negativeの実case追加と宣言・引用の同期に必要なformal UIDを導入できる。

B1の保持negativeはG1/G3ごとに、必要文書を揃えた非空fixtureの正controlがpassし、required document 1件だけを欠落させた負fixtureが正確なmissing-path診断とfailed結果を返すことをpublic `gate G1` / `gate G3` とdoctorの既存入口で検証する。fixtureはinline controlled dataとし、実repo読取callsiteやrepository-read registry追加を作らない。空repoの別理由による失敗や単一CLI複合scenarioで代用しない。

B1では旧4 testの退役宣言・static title引用・citation baselineを同じ差分で同期し、oracle citation baselineと `doc-split-baseline.json` の上記1行は実測に基づく対応する縮小だけを行う。新規entry追加やbaseline拡大、他のdoc-split行の変更はしない。旧4対象の宣言/citation退役量と保持negativeの宣言・citation量は実patchで別々に計測し、oracle checkerによる実測結果をPR evidenceに記録する。

B2はB1 merge後に直ちに実施する。許容pathは旧4 test fileの削除、`src/doctor/test-repository-isolation.ts` の旧4 testに対応する `CONTRACT_ROWS` 3 token (`dev/tests/plan-lint.test.ts`、`dev/tests/node-plan-revision-runner.test.ts`、`dev/tests/plan-asset/ledger-schema.test.ts`) と `dev/tests/plan-revision-digest-query.test.ts` の明示登録だけの削除、`dev/tests/windows-hide-default.test.ts` のU-WHIDE-014 nested regression rosterから `dev/tests/node-plan-revision-runner.test.ts` を除く同期、および `dev/docs/governance/code-size-baseline.json` の同期に限る。`CONTRACT_ROWS` の他登録は変更しない。code-size baselineでは旧4 test fileの対応rowを除き、上記4登録とnested rosterの削減に対してcheckerが要求する実測縮小だけを反映する。他rowの変更、追加、拡大はしない。oracle citation baselineは変更しない。B1のtitle文字列変更は行数を変えないものとし、code-size baseline全体の免除とはしない。B2で `docs/design/` / `docs/test-design/`、他baseline、他source/testを変更しない。既存G1/G3 negativeはB2後も有効なままとする。

4 testの退役とproduction wrapperの退役は別工程である。B2完了後、後続source工程でwrapperを退役するときにpublic callerを直接再接続し、必要なhelperを移す。その後に共有evidence 9 moduleをForward側へ移す。project identity loader、custody、evidence 9 moduleの存続範囲は4 test処分から独立している。

**S4 の Issue form (#1376)**: Recovery・Reverse・Redesign の各 form で、必須 `origin_plan` を必須 `origin_issue` に置き換える。起点の既存 GitHub Issue を §5.1 の canonical Issue URL で案内し、3 form の label を `Origin Issue URL`、placeholder を `https://github.com/<owner>/<repo>/issues/<number>` とし、description も揃える。起点は由来の参照であり、既存の Parent Issue 欄や GitHub の正式な親子関係とは別である。他の必須項目と blank issue 禁止は維持する。GitHub Issue Forms の `required` は空欄を防ぐだけで、URL の形式や Issue の実在を機械的に保証するとは扱わない。5 form 共通の必須 `reentry_target` は id / required を維持し、label を `Reentry target (Forward 再合流先 Issue / layer)` として Forward 再合流先の Issue URL または layer を案内する。各 form の description も Issue URL または layer を案内し、PLAN への入力案内を含めない。`origin_plan` と `origin_revision` の旧入力欄は、Incident / Recovery の任意欄も含めて5 form から削除する。既存 `U-L7-451-W5-001` の3 form の期待を新しい ID に同期し、他の form と階層規則は維持する。5 form 先頭の旧 PLAN-L7 / PLAN-L6 案内コメントも撤去する。新しい挙動の oracle は L7 の `U-PLANRET-025` とする。

**S1 の前段と同期 (#1373)**: S1 の退役は、次の 2 系統が既存の gate に触れるので、範囲をここで固定する。

- **S1-0 (`src` を含まない前段の PR)**: `dev/tests/merged-plan-status.test.ts` の `U-MPSTATUS-506-001`〜`004` の 4 件の `it`、それらだけを含む `describe`、`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` の「PLAN-L7-506 merged-plan-status landing guidance oracle」の節を、同じ PR で消す。実装 PR は `docs/test-design/` を変更できず (`src/github/design-protection.ts` の `protected-modified`)、宣言だけを先に消すと未宣言の citation になり (`undeclaredCitations`)、テストだけを消すと未 citation の宣言になる。`it` だけを消して `describe` を残すと、空の suite を Vitest が失敗にする。`src` を含まない 1 本の PR なら、どの gate にも触れない。baseline は増やさない。この PR が merge されてから S1 に着手する。
- **S1 本体のテスト**: `dev/tests/{merged-plan-target-evidence,merged-plan-status,green-command-digest,plan-body-substance,plan-completion-drift}.test.ts` をファイルごと退役させる。5 本とも退役する module を import している。`U-TESTHYGIENE-053` は他のテストと baseline にも残るので変えない。
- **S1 本体の L14 close audit**: `src/lint/l14-close-audit.ts` の `REQUIRED_EVIDENCE_BY_ITEM["green-evidence-integrity"]` から `src/lint/green-command-digest.ts` と `dev/tests/green-command-digest.test.ts` を外す。`.ut-tdd/audit/A-143-l14-close-system-foundation-audit.md` の同じ行の 2 path は `plans-archive-20261102:<path>` の表記に替える (`evidencePaths` の対象外になり、実在検査を受けない。#1356 と同じ表記である)。next action は、`green-command-digest` と strict flag が S1 で退役し、review の green 証跡を custody receipt と merge gate が持つことを書く。項目と `closed` の状態は残し、A-155 / A-156 の参照も残す。`dev/tests/l14-close-audit.test.ts` の fixture は同じ PR で合わせる。

**S2・S3 の前段と同期 (#1374・#1375)**: S2 と S3 も、宣言済みの oracle を引用する `it` と宣言を、S1-0 と同じ型で「同じ PR で」直す必要がある。実装 PR は `src` を含むので `docs/design/`・`docs/test-design/` を変更できず (`protected-modified`)、宣言だけ・テストだけを片側で消すと未宣言 citation か未 citation の宣言になる。`it` だけを消して `describe` を残すと空の suite を Vitest が失敗にする。S2・S3 の宣言整理は、**`src` を含まない昇格 PR に同居させてよい** (独立した前段 PR を増やさない)。同居する整理は次のとおり。

- **S2**: `U-DDBREG-*` (`drive-db-registration` の宣言群)、`U-DOCTOR-GATE-04`、`U-L6COMP-007` (`plan:` が実在しない path を指す規則。`U-L6COMP-001`・`002`・`004`・`005` の本文も PLAN を述べるので合わせる)、`dev/docs/design/harness/L6-function-design/function-spec.md` の D.4 (`drive-db-registration` の違反表)、`U-DDDTDD-003` とその `it`、`dev/docs/governance/ddd-tdd-rules.md` の `DDD-INV-003` (§4 の `red-first-evidence` の行)。方針文書の rule id `red-first-evidence` はこの昇格 PR では消さず、S2 の実装 PR が `REQUIRED_RULE_IDS` と同じ PR で消す (`ddd-tdd-policy-missing-rule` / `-unknown-rule` は名簿と方針文書の過不足を見るので、片方だけ消すと doctor が落ちる。`docs/governance/` は設計書保護の対象外なので、実装 PR で変更できる)。`invariant-test-trace` は方針文書の不変条件から L7 の oracle への向きだけを見るので、`DDD-INV-003` と L7 の行は昇格 PR で一緒に消せる。テスト設計の `CANDIDATE-U-PLANRET-009` は、orphan の ok を確かめる行から、`drive-db-registration` が退役して check と登録が無いことの確認へ変える。空になる `describe` (`dev/tests/outstanding.test.ts`、`dev/tests/sub-doc-section-structure.test.ts`) は `it` と一緒に消す。
- **S3 disposition 昇格 PR**: `U-DISPPTR-001` と新しい `U-DISPPTR-002` を L7 に宣言し、対応する Red oracle を同じ PR に置く。`CANDIDATE-U-DISPPTR-002`〜`006` と `008` の旧 `design_path` / 旧 `plan_id` FK / 旧行保持 / 旧 no-op oracle は、§3 の処分表に従って対応する宣言・test を撤回する。DISPPTR-003 の artifact target 実体確認は `U-DISPPTR-001` の tracked source-target precondition と `U-TARGET-*` の tracked path oracleで維持し、007 の charter 束縛は維持、008 の再作成・投影原子性は `CANDIDATE-U-PLANRET-019` に集約する。`U-DISP-004` の本文を Issue 欠落に改め、台帳列の設計・oracleは `plan_id` から `issue` に、`plan_alias` は未知kindとして拒否する設計・oracleへ改める。実台帳の値は書き換えず、pending rowの`issue`は未設定を保つ。
- **S3 contract / right-arm 昇格 PR**: `U-RCDEV-035`、`PLAN-L0-*` を引用する test-design の行、`dev/docs/process/vmodel-contract.yaml` の `VMC-004` (pair exception) の設計・oracleを `issue` に合わせる。
- **baseline**: 整理で消した citation は `dev/docs/governance/oracle-test-trace-baseline.json` から同じ PR で外す。縮んだ行は `code-size-baseline.json` を、`dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` が縮めば `doc-split-baseline.json` の同文書の行を、同じ PR で下げる (増やす改訂は `doc-split-baseline-grown` になるので、行数を増やさずに書き換える)。**`oracle-test-trace-baseline.json` は 2 行しかなく、S1・S2・S3 のどれかの PR が変えるたびに衝突するので、baseline を変える PR は直列にする。**

**S6・S8 の補足 (#1378・#1380)**: S6 と S8 の前に、それぞれ `src` を含まない前段の PR を置く。

- **S6 の前段** (3 本、いずれも `src`・`scripts` を含まない): (1) 契約改訂の docs のみの PR。設計 `pack-delivery-inventory-diff.md` (`authoring:docs/templates/plan/design/template.md` を expected に持つ行)、テスト設計 `L7-pack-authoring-template-scope-test-design.md` の必須 artifact 一覧 (PLAN の行)、`L7-pack-delivery-inventory-diff-test-design.md` の `PACKINV-014` を PLAN の雛形の退役に合わせる。(2) 登録 + Red の PR (`CANDIDATE-U-PLANRET-017` を `it.fails` で引用)。(3) `src` を含まない昇格 PR。`docs/templates/**` は設計書保護の対象外なので実装 PR に入れてよい。
- **S6 の範囲** (`docs/templates/**` の `plan:` 以外の PLAN 言及): `docs/templates/vmodel/*.md` の `disposition_target`・本文の PLAN 参照、`product/parts/templates/github/common/` の PR 雛形の「関連 PLAN」とコメント、`docs/templates/adapter/**` の PLAN の言及 (`argument-hint`、hooks の `statusMessage` と `description`)、`product/parts/templates/state/vmodel.json` は、Issue か設計文書への参照に書き換えるか削除する。`src/setup/templates.ts` のミラーも同じ内容に揃える (片方だけ直すと乖離する)。検証は `CANDIDATE-U-PLANRET-017` の「`plan:` を持つ雛形が 0 本」に、「`docs/templates/**` と `src/setup/templates.ts` に、`docs/plans` と `ut-tdd plan` の指示と、`PLAN-` で始まる必須値が無い」を足す (§9 の参照不変条件)。`src/setup/distribution.ts` の配布除外 prefix `"docs/plans/"` は除外の一覧で、存在検査ではないので範囲外とする。
- **S6 と #1002 の順序**: #1002 (agent 定義の撤廃) も `src/setup/templates.ts` と `docs/templates/adapter/**` を触る。同じファイルを並行する PR に分けない (CLAUDE.md の PR スコープ規律 6) ので直列にする。S6 の `templates.ts` の変更を先に通し、#1002 は後からその上に重ねる。
- **S8 の marker**: `src/lint/rule-drift.ts` の `SHARED_MARKERS` から PLAN 由来の 2 語 (`route_signal`、`generates`) を外し、`dev/tests/rule-drift.test.ts` の固定 (`:24`、`:57-65`) を更新し、**同じ PR で** 3 adapter の本文からそれらを消す (本文だけ消すと `missingMarkers` で fail-close、marker だけ外すのは安全なので、同一 PR にして順序の事故を避ける)。他の marker (adapter 間の相互参照、禁止 marker、hook parity) は PLAN と無関係なので変えない。
- **S8 の前段** (docs のみの 1 本): `agent-guard-delegation-boundary.md` が「PLAN Filing Rules の `route_signal` / `generates` の記述は書き換えの対象外」と書く節 (`:217`) と、それを実 repo の rule-drift 通過で検証する `U-AGBOUND-033` の記述を、2 語の撤去に合わせて改訂する。S8 の実装 PR は `src` を含むので、この設計文書を同じ PR では変更できない。この PR が S8 の対象ファイルの一覧も表で固定する。
- **S8 の対象の線引き**: 直す範囲は、現行の運用を規定する規範文書 (`CLAUDE.md`、`AGENTS.md`、`.claude/CLAUDE.md`、`product/parts/skills/`、`.claude/commands/`、`docs/governance/` のうち運用規則・gate 設計・文書体系・リポジトリ構成を述べるもの) とする。§10 のとおり、履歴的な記録 (`docs/governance/candidates/**`、移行・監査の記録 `*-audit-*.md`、`plan-admission-receipts.json`、機械生成の JSON と MJS) と、要件・概念の版つき文書 (`ut-tdd-agent-harness-requirements_v1.2.md`、`ut-tdd-agent-harness-concept_v3.1.md`) の履歴的な PLAN の言及は書き換えない。ファイル単位の一覧は上の S8 の前段 PR が固定する。

**S8 の対象ファイルの一覧** (S8 の前段 PR が固定した。2026-11-04 の `origin/main` で、`git grep -l -i -E 'PLAN-L[0-9]|docs/plans|ut-tdd plan|plan lint|plan draft|plan_id|route_signal|PLAN 凍結|PLAN Filing|PLAN-|generates'` を上の線引きの範囲に当て、除外 (`docs/governance/candidates/**`、`*-audit-*.md`、`plan-admission-receipts.json`、機械生成の JSON と MJS、要件 v1.2 と概念 v3.1) を引いた結果を、各ファイルを開いて PLAN の言及を 1 件ずつ読み、分類を確かめたもの)。S8 の実装 PR は、「直す」の行をすべて書き換え、「一部を直す」の行は運用規則の行だけを書き換えて由来の注記は残し、「履歴として残す」の行は書き換えない。「履歴として残す」の行は、運用規則の記述が無いことを確認済みである。件数は、その行に当たる語 (`PLAN-`、`docs/plans`、`ut-tdd plan`、`plan lint`、`plan_id`、`route_signal`、`generates` など) を含む行の数である。ただし `vmodel-source-target-edges.md` は `plan_alias` と `PLAN registry`、`threat-model.md` と `design-family-security-privacy.md` は `<plan-id>` を含む行の数とした。

精査の結果は 95 ファイルで、内訳は「直す」52、「一部を直す」21、「履歴として残す」22 である。「履歴として残す」の行は、単独の語 `PLAN` でも本文を洗い直し、運用規則を持つ 6 本を「一部を直す」へ改めた。種類の判定は、現行の運用を規定する文 (手順・規則・gate の説明・コマンドの案内・記録の形式) があれば運用規則、過去の判断の由来・過去の記録・移植元の来歴だけなら履歴とし、両方があれば「一部を直す」とした。`generates` が一般語 (「生成する」の意味) のファイル (`product/parts/skills/design-family-cli-api-platform.md`、`product/parts/skills/design-principles-pillars.md`) は PLAN の `generates` field を指さないので対象外として外し、`plan-tier limits` だけが当たる `product/parts/skills/vmodel-stage-integration-acceptance-ops.md` も入れていない。範囲の漏れとして `.claude/CLAUDE.md`、`dev/docs/governance/vmodel-source-target-edges.md`、`product/parts/skills/design-family-security-privacy.md`、`product/parts/skills/threat-model.md` を足した。

| path | PLAN の言及の種類 | S8 での扱い | 件数 |
|---|---|---|---|
| `.claude/CLAUDE.md` | 運用規則 (PLAN 凍結・PLAN 起票規律・PLAN Rules・委譲の記述) と由来の注記 (見出しと節の PLAN ID) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 16 |
| `.claude/commands/build.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 2 |
| `.claude/commands/sdd-plan.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 2 |
| `.claude/commands/spec.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `AGENTS.md` | 運用規則 (PLAN 凍結・PLAN 起票規律・PLAN Rules・委譲の記述) と由来の注記 (見出しと節の PLAN ID) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 19 |
| `CLAUDE.md` | 運用規則 (PLAN 凍結・PLAN 起票規律・PLAN Rules・委譲の記述) と由来の注記 (見出しと節の PLAN ID) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 22 |
| `dev/docs/governance/README.md` | 来歴の注記 (PLAN ID のみ。運用規則の記述が無いことを確認済み) | 履歴として残す | 2 |
| `dev/docs/governance/audit-framework.md` | 来歴の注記 (PLAN ID のみ。運用規則の記述が無いことを確認済み) | 履歴として残す | 1 |
| `dev/docs/governance/audit-lens-catalog.md` | 運用規則 (監査 prompt の `docs/plans` 検索の手順) と履歴 (PLAN-L7-310 などの由来) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 10 |
| `dev/docs/governance/bun-migration-debt.yaml` | 履歴的な記録 (負債の台帳) | #3088 C-27 で削除した | 1 |
| `dev/docs/governance/coding-rules.md` | 運用規則 (PLAN 凍結の言及) と履歴 (PLAN-L4-21 の見出し、計測 script の `docs/plans` の分類) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 4 |
| `dev/docs/governance/design-doc-implementation-readiness.md` | 運用規則 (設計 doc から実装 PLAN を起こす読み時と、実装 PLAN の書き方・粒度の要求) と来歴の注記の混在 | 一部を直す (運用規則の行だけ。来歴は残す) | 6 |
| `dev/docs/governance/document-system-map.md` | 運用規則 (`ut-tdd plan lint` の言及) と履歴注記 (PLAN ID) の混在 | 一部を直す (運用規則の行だけ。履歴注記は残す) | 15 |
| `dev/docs/governance/forward-convergence-legacy-debt-audit.md` | 履歴的な記録 (監査の台帳) | 履歴として残す | 7 |
| `dev/docs/governance/gate-design.md` | 運用規則 (gate の表) と履歴注記 (A-100〜A-105 の PLAN ID) の混在 | 一部を直す (運用規則の行だけ。履歴注記は残す) | 14 |
| `dev/docs/governance/github-repository-policy.yaml` | 来歴の注記 (コメントの PLAN ID のみ。運用規則の記述が無いことを確認済み) | 履歴として残す | 3 |
| `dev/docs/governance/harness-v2-quality-uplift-strategy.md` | 履歴的な記録 (起票済み PLAN-L7-328〜342 の対応表) | 履歴として残す | 3 |
| `dev/docs/governance/memory-curation-ledger-2026-09.md` | 履歴的な記録 (棚卸しの台帳) | 履歴として残す | 10 |
| `dev/docs/governance/recovery-workflow.md` | 運用規則 (`ut-tdd plan lint` の機械検証) と履歴 (PLAN-RECOVERY-01 の記録) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 3 |
| `dev/docs/governance/repository-structure.md` | 運用規則 (ツリーと配置表の `docs/plans`・`plan/`) と由来の注記・撤去の記録 (§11、PLAN ID) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 13 |
| `dev/docs/governance/scope-integrity-and-evasion-taxonomy.md` | 現行の gate 体系の分類 (PLAN の起票・完了宣言を工程に持つ回避の台帳) と来歴の注記の混在 | 一部を直す (PLAN の工程を前提にする分類の行だけ。来歴は残す) | 9 |
| `dev/docs/governance/ut-tdd-agent-harness-extraction-plan_v0.1.md` | 版つき文書の履歴的な言及 (抽出計画 v0.1、`ut-tdd plan` 1 件) | 履歴として残す | 2 |
| `dev/docs/governance/version-up-route-debt-2026-07-10.md` | 履歴的な記録 (負債の台帳) | 履歴として残す | 3 |
| `dev/docs/governance/vmodel-activation-profiles.md` | 履歴注記 (PLAN ID 28 語) と `plan_id` の言及の混在 | 一部を直す (運用規則の行だけ。履歴注記は残す) | 16 |
| `dev/docs/governance/vmodel-agent-contracts.md` | 運用規則 (VAGENT-001 の `done_when` にあった `doctor:plan-schedule`) と来歴の注記 (PLAN ID) | S7 の前段で PLAN 専用 gate 参照を外す。`doctor:db-currency` と来歴の注記は維持する | 1 |
| `dev/docs/governance/vmodel-document-disposition-catalog.md` | 来歴の注記 (PLAN ID のみ。運用規則の記述が無いことを確認済み) | 履歴として残す | 7 |
| `dev/docs/governance/vmodel-document-scale-profiles.md` | 運用規則 (`plan_id`/`generates`/`route_signal` の言及) | 直す | 7 |
| `dev/docs/governance/vmodel-item-target-ledger.md` | 運用規則 (`plan_id`/`generates`/`route_signal` の言及) | 直す | 2 |
| `dev/docs/governance/vmodel-semantic-item-self-assessment.md` | 運用規則 (`plan_id`/`generates`/`route_signal` の言及) | 直す | 4 |
| `dev/docs/governance/vmodel-source-target-edges.md` | 運用規則 (`plan_alias` の解決先が PLAN registry であるという規則) | 直す | 2 |
| `dev/docs/governance/vmodel-typed-spec-definitions.md` | 運用規則 (`docs/plans` の参照) | 直す | 4 |
| `dev/docs/governance/vmodel-upgrade-schedule.md` | 文書体系・運用規則 (PLAN を authoring source とする定義、PLAN の frontmatter から `schedule_entries` を作る規則と暗黙更新しない規則) と、過去の schedule の表の混在 | 一部を直す (定義と規則の行だけ。過去の表の行は残す) | 123 |
| `product/parts/skills/SKILL_MAP.md` | 運用規則 (active PLAN の確認、PLAN authoring の trigger、PLAN の scope に留まる指示) と来歴の注記の混在 | 一部を直す (運用規則の行だけ。来歴は残す) | 9 |
| `product/parts/skills/adversarial-review.md` | 運用規則 (`ut-tdd plan lint`、PLAN-linked の根拠) と来歴注記 (PLAN-L7-676) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 5 |
| `product/parts/skills/agent-cost-design.md` | 運用規則 (記録する metadata の `plan_id`) | 直す | 1 |
| `product/parts/skills/api-and-interface-design.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 3 |
| `product/parts/skills/api-contract.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 3 |
| `product/parts/skills/api.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 1 |
| `product/parts/skills/browser-testing-and-screen-verification.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `product/parts/skills/ci-deploy-and-rollback.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 3 |
| `product/parts/skills/ci-gate-design.md` | 運用規則 (抑制には PLAN-linked の根拠を要するという規則) | 直す | 2 |
| `product/parts/skills/code-minimalism.md` | 運用規則 (「PLAN-scoping」の言い回し) と来歴注記 (PLAN-L7-676) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 3 |
| `product/parts/skills/code-review.md` | 運用規則 (PLAN-linked の根拠・TODO の規則と委譲の例) | 直す | 3 |
| `product/parts/skills/context-engineering.md` | 運用規則 (`docs/plans` の参照) | 直す | 1 |
| `product/parts/skills/context-memory.md` | 運用規則 (`docs/plans` の参照) | 直す | 1 |
| `product/parts/skills/db.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `product/parts/skills/debt-register.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 5 |
| `product/parts/skills/debugging-and-error-recovery.md` | 運用規則 (`ut-tdd plan lint`) と来歴注記 (PLAN-RECOVERY-05、PLAN-L7-110) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 3 |
| `product/parts/skills/dependency-map.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 4 |
| `product/parts/skills/deprecation-cutover.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `product/parts/skills/design-doc.md` | 運用規則 (harness.db の ER 例の `PLAN_REGISTRY` と `plan_id`) | 直す | 2 |
| `product/parts/skills/design-family-security-privacy.md` | 運用規則 (threat model の出力 path が `<plan-id>` を含む) | 直す | 1 |
| `product/parts/skills/design-tailoring-and-granularity.md` | 運用規則 (`docs/plans/PLAN-*` の debt 項目、PLAN-linked の TTL) と来歴注記 (PLAN-L7-676) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 4 |
| `product/parts/skills/documentation-and-adrs.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 2 |
| `product/parts/skills/documentation.md` | 運用規則 (`docs/plans` の参照) | 直す | 1 |
| `product/parts/skills/estimation.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 2 |
| `product/parts/skills/gate-planning.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 9 |
| `product/parts/skills/git.md` | 運用規則 (commit scope を PLAN ID とする規則と例) | 直す | 3 |
| `product/parts/skills/harness-observability.md` | 運用規則 (`docs/plans` の参照、`plan_id`/`generates`/`route_signal` の言及) | 直す | 3 |
| `product/parts/skills/incident-runbook.md` | 運用規則 (`generates` list の言及) | 直す | 1 |
| `product/parts/skills/incremental-implementation.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 5 |
| `product/parts/skills/planning-and-task-breakdown.md` | 運用規則 (`ut-tdd plan` の手順、`docs/plans` の参照、`plan_id`/`generates`/`route_signal` の言及) | 直す | 16 |
| `product/parts/skills/poc.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 5 |
| `product/parts/skills/project-management.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 11 |
| `product/parts/skills/requirements-handover.md` | 運用規則 (`ut-tdd plan` の手順、`docs/plans` の参照) | 直す | 6 |
| `product/parts/skills/research.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `product/parts/skills/reverse-analysis.md` | 運用規則 (`ut-tdd plan` の手順、`docs/plans` の参照) | 直す | 3 |
| `product/parts/skills/reverse-r0.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 6 |
| `product/parts/skills/reverse-r1.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 3 |
| `product/parts/skills/reverse-r2.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 2 |
| `product/parts/skills/reverse-r3.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 6 |
| `product/parts/skills/reverse-r4.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 4 |
| `product/parts/skills/reverse-rgc.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `product/parts/skills/security-and-hardening.md` | 運用規則 (`plan_id`/`generates`/`route_signal` の言及) | 直す | 4 |
| `product/parts/skills/spec-driven-development.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 3 |
| `product/parts/skills/system-design-sizing.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 2 |
| `product/parts/skills/tech-selection.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 5 |
| `product/parts/skills/test-breakage-thinking.md` | 運用規則 (残余リスクを PLAN の `review_evidence` に記録する指示) と移植元の来歴注記の混在 | 一部を直す (記録先の指示だけ。来歴は残す) | 6 |
| `product/parts/skills/test-driven-development.md` | 運用規則 (抑制には PLAN-linked の根拠を要するという規則) | 直す | 1 |
| `product/parts/skills/threat-model.md` | 運用規則 (threat model の出力 path が `<plan-id>` を含む) | 直す | 2 |
| `product/parts/skills/verification.md` | 運用規則 (`ut-tdd plan` の手順、`plan_id`/`generates`/`route_signal` の言及) | 直す | 5 |
| `product/parts/skills/visual-state-verification.md` | 運用規則 (発火条件の「screen-facing PLAN」) と移植元の来歴注記の混在 | 一部を直す (発火条件だけ。来歴は残す) | 3 |
| `product/parts/skills/vmodel-authoring.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 3 |
| `product/parts/skills/vmodel-code-minimalism.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-design-judgement.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-role-architecture.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-role-coding.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-role-design.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-role-marketing.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-role-test.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-stage-detailed-design.md` | 運用規則 (`ut-tdd plan` の手順) | 直す | 1 |
| `product/parts/skills/vmodel-substance-review.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-test-thinking.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-visual-review.md` | 移植元の来歴注記 (PLAN-L7-676 と `docs/plans` の参照) | 履歴として残す | 2 |
| `product/parts/skills/vmodel-workflow.md` | 運用規則 (`docs/plans`・`ut-tdd plan lint` を置き換えないという言及) と来歴注記 (PLAN-L7-676) | 一部を直す (運用規則の行だけ。由来の注記は残す) | 4 |

- **PLAN 凍結の節の置き換え** (`CLAUDE.md` の §PLAN Filing Rules): S8 で PLAN 凍結の節と PLAN 起票規律・設計系 PLAN の 4 項目の節は、最小の形に置き換える。置き換え後の文言は「新しい作業の正本は設計文書 (`docs/design/` / `docs/test-design/`) と GitHub Issue」とし、PLAN の起票・改訂・参照追加の規則は書かない (PLAN 機構が無いため)。工程 (pair-freeze、改訂の cross-review) の規律はそのまま守る。

**S4・S5・S7 の補足**: S4・S5 は `src` を含まない前段の PR を置く。実装 PR は `src` を含むので `docs/design/`・`docs/test-design/` を変更できず (`protected-modified`)、宣言だけ・テストだけを片側で消すと未宣言 citation か未 citation の宣言になる。S7 の `github-forward-store` / 登録同期は、まず契約と根拠だけの docs-only PR-A を merge し、その後の PR-B で対象 test と `CONTRACT_ROWS` を同期する (対象範囲は下記)。

- **S5 の前段**: 機械強制ではなく契約整合のためである。実際の oracle 関数で測ると、S5 のテスト削除による orphan は 0 件で (範囲表記の行は宣言として収集されない)、stale citation の baseline の 39 件 (project-v2 のテスト 10、repository-bindings のテスト 17、`dev/tests/github-forward-store.test.ts` の 12) は baseline から除くと通る。件数は `loadOracleTestTraceInput` と `analyzeOracleTestTrace` で測った値である。したがって S5 の前段が無くても gate は落ちないが、書き手 8 export と呼び手が無くなる export の削除、provider の起動点の数と post 条件、`dev/tests/github-forward-store.test.ts` の扱い、L7 の宣言行 (`L7-unit-test-design.md` の範囲表記の行) を実装前に契約へ揃える。
- **S7 の前段**: 固定 HEAD に対する削除集合 (消す module・test・宣言) を §3 と `L7-plan-mechanism-retirement-test-design.md` §3、`L7-unit-test-design.md` の S7 処分注記で先に確定する。共有機能と mixed test は実 caller と assertion を照合し、処分単位を明らかにする。実際の oracle 関数 (`loadOracleTestTraceInput`・`analyzeOracleTestTrace`) で、現況、test だけを除いた状態、test と宣言を同期した将来状態を区別して orphan と stale citation を測る。実測の基準 HEAD・再現経路・結果は前段 PR の根拠に記録し、数値は本書に固定しない。

  PR-A は本書 §8 と L7 §3.1 の契約文言だけを整え、現行 test・citation・宣言・baseline・source は変更しない。PR-A merge 後の PR-B では `dev/tests/github-forward-store.test.ts` の readiness 専用 10 case / helper を退役させ、`U-GHPROJ-012` の旧 DDL fixture と assertion を維持しつつ、`src/doctor/test-repository-isolation.ts` の `CONTRACT_ROWS` を同じ PR で同期する。`U-PLANRET-014` の S5 残存 ID list / readiness / 旧 binding helper の残存 assertion の整理も PR-B で行う。readiness 専用10 case の ID は現行 canonical declaration に無い citation baseline の債務なので、PR-B では実測に基づく baseline の縮小を許容し、protected docs の宣言行は変更しない。その他の PLAN 専用 test / 宣言の同期は従来どおり src-free で行い、別の mixed test や S7 source へ PR-B の範囲を広げない。

**S4・S7 の共用機能と SQL 読み手の補足** (advisor `gpt-6.1-sol` の回答を実物で確かめて採った):

- G1 / G3 trace は維持する。実行部分を既存の `src/lint/g1-trace.ts` / `src/lint/g3-trace.ts` に収め、`gate G1` / `gate G3` と doctor (`src/gate/static.ts`、`src/doctor/process-quality.ts`) が直接使う。入口は既存の `gate G1/G3` を案内し、`plan lint` の互換入口は残さない。G1 / G3 の対象文書が欠けたときの fail-close は維持する。
- git の補助は、必要な部分だけを `src/github/git-diff.ts` へ移す。`PlanChange` は同所の `GitChange` に改名する。admission 用の diff、PLAN の blob 読み込み、schedule / governance lint は削除する。 `readAdmissionGitDiff` のPLAN blob読取りと対応assertionは、generic helper抽出中はPLAN private adapter/testに残し、後続のPLAN caller/source退役時に一緒に退役する。generic GitChangeへblob読取りを移さない。
- `LintResult` は `src/lint/lint-result.ts` に分ける。project identity は既存の `src/kernel/project-identity.ts` を直接参照する。`U-PA-008` の exact HEAD blob / receipt 性質は共有 project identity test へ移して維持し、PLAN asset loader test file / wrapper は退役する。evidence の共有9 module は `src/plan-asset/` の `domain/{evidence-canonical,evidence-claims,evidence-policy,evidence-record,evidence-types,redacted-command-args}.ts`、`kernel/hmac-evidence-attestation-verifier.ts`、`ports/evidence-attestation.ts`、`adapters/hmac-evidence-attestation-authority.ts` とし、`src/forward/` の対応する domain / kernel / ports / adapters へ移す。関連テストの署名入力は既存 `HmacEvidenceAttestationIssuer` を使い、鍵・producer 権限・署名規則と検証側への capability 分離を変えない。新しい caller や信頼源を作らず、PlanAsset / revision / legacy alias だけの helper は持ち込まない。
- SQL 読み手は「表が無ければ空」「例外を catch」の形で残さない (§3)。
- `src/state-db/gate-run-evidence-projection.ts` は通過証明書の読取り (`gate_id` / status / checked time / evidence path) と gate / workflow row の投影を維持し、PLAN source / legacy alias 由来の `plan_id` を埋める分岐を退役する。新規行の `plan_id` は NULL とする。同ファイルの `drive_run_id` は alias 解決済み PLAN `planId` からだけ `stableId` を生成するため、その PLAN 専用 link も退役し、この投影の新規 `drive_run_id` は NULL とする。他の `drive_runs` 投影や非 PLAN link にはこの規則を拡張しない。
- `src/state-db/github-review-lane-provenance.ts` の `verifiedReviewLaneDigests` と、schedule projection だけから到達する Plan revision helper は S7 で退役する。`src/kernel/github-closure-receipt.ts` の `reviewReceiptDigest` は `setup/release-promotion-rollback-gate` が使うため維持する。
- `src/kernel/plan-draft-command-digest.ts` は production caller が退役対象の `src/plan-admission/` / `src/plan-asset/` に限られるので、Plan module とともに退役する。汎用 command digest API として残さない。`src/schema/plan-id.ts` は専用 parser caller に加えて `src/schema/frontmatter.ts` と `src/kernel/github-closure-receipt.ts` の旧 PLAN receipt 判定が `PLAN_ID_PATTERN` を使う。これらの PLAN 専用枝を除いた後に ID parser / taxonomy とともに退役し、共有 `reviewReceiptDigest` は残す。

各段は設計書保護 gate の三段階 (契約 → 登録 + Red → src を含まない昇格 → 実装) に従う。本書が (0) の契約にあたる。退役だけで新しい振る舞いを持たない段 (S1、S5、S8) は Red を持たず、削除と、消えたことを確かめるテストの差分だけにする。

## 9. 不変条件 (DbC)

| 種類 | 内容 |
| --- | --- |
| Pre | `parseIssueUrl` の入力は任意の文字列。他の段は `docs/plans` が無い repo で動く |
| Post | `parseIssueUrl` は §5.1 の正規表現に一致するときだけ `IssueRef` を返し、`number` は 1 以上。同じ入力に同じ出力を返す (純粋)。ネットワークに触れない |
| Invariant (データ) | §3の明示承認に従うv33 S7 migrationだけは旧表unionの名前付きshape manifest・ローカルsnapshot照合・dropを行ってよい。その他のPLAN用表・台帳ファイルには `DROP`・`VACUUM`・`DELETE` を書かない。S7の後、srcに旧表union名が現れるのはこのmanifest/preflightに限り、アプリケーションの読書きSQLには現れない。`user_version`はsnapshot照合・shape確認に成功したtransaction内でだけ進む。snapshotは `.ut-tdd/archive/plan-retirement-v33/` に上書きせず保持し、復元専用とする |
| Invariant (参照) | S7 の後、src・dev/scripts・`.github`・`docs/templates` に、`docs/plans` の実在を確かめるコードと、`PLAN-` で始まる値を必須にする検証が無い。新しい参照は Issue か PR だけを指す。S3〜S6 の中間段では、この条件は各段が退役させた入口の範囲に限る (PLAN admission などは S7 まで残る) |
| Invariant (外部) | GitHub の Project の item・field を消す API を呼ぶコードを書かない |

## 10. 範囲外

- `docs/plans` の物理削除そのもの (#1365)。
- PLAN を使わない DB 鮮度の指標 (`db-currency` の代わり)、モデルの成功率の新しい定義。必要になったら別の Issue で契約する。
- 過去の記録 (PR 本文の trace v1、custody v1 の receipt、`docs/governance/` の履歴的な PLAN の言及、`plan-admission-receipts.json`) の書き換え。
- GitHub の Project 側のデータの整理。

## 11. 根拠

- issue #1364 (親 #1170、方針 #1078、凍結 #1166)。PO 判断と棚卸しは #1170 issuecomment-6410250433、sub-issue の切り方は issuecomment-6409156615。
- 設計判断の相談: `ut-tdd advisor --decision design` (claude-fable-5-1、2026-10-26)。§3 の「行を凍結しない」案は、この相談の推奨を実測で確かめて採った。advisor は「`plan_registry` への外部キーは src に 0 件」と答えたが、実際は `src/schema/harness-db-tables-vmodel.ts:115` に 1 件ある。rebuild は外部キーの逆順で消す (`sqlite-projection-rebuild.ts:13`) ので結論は変わらないが、§3 で `vmodel_item_target_edges` の再作成を定めた。
- 型の手本: `dev/docs/design/harness/L6-function-design/oracle-test-citation-trace.md` §6 (退役契約)、`dev/docs/design/harness/L6-function-design/code-size-gate.md` (pair の構成)。

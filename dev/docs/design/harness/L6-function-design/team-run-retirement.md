---
title: "team run と team definition の退役契約"
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_team_run_retirement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-team-run-retirement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1119
---

> **L6 contract marker**: `ut-tdd team run` と team definition (`.ut-tdd/teams/*.yaml`) の退役で、何を消し、何を残し、どの順で外すかを凍結する。上位は #762 (PO 判断 2026-09-29) と #1084 群4 (#1119)。oracle は `dev/docs/test-design/harness/L7-unit/L7-team-run-retirement-test-design.md` (`CANDIDATE-U-TEAMRET-001`〜`006`)。

# team run と team definition の退役契約 (#762、#1119 群4)

#762 は `ut-tdd team run` と team definition を廃止してよいと PO が判断した (2026-09-29)。実際の委譲は `ut-tdd codex|claude --role <role>`、control lane の review dispatch、Codex root lane への依頼で回っており、`team run` は運用で使われていない。#762 の AC は「削除 PLAN の起票」を先頭に置くが、PLAN は #1170 で物理削除する対象なので、本書が同じ役割 (消える面の inventory と、片側だけ外すと fail-close する箇所の同時除去) を果たす。群4 の残りの重複 (`cli/delegation`、`agent-slots`、roster) は本書の範囲外で、§6 に残件として記す。

## 1. 実測 (origin/main `c7056db8b`、読み取りのみ)

#1084 の着手前確認 (動的 import、bin、スクリプト経由、CI 必須 gate) を次のとおり確かめた。

| 確認 | 結果 |
| --- | --- |
| 動的 import | `src/team/run.ts`、`src/team/run-policy.ts` の importer は `src/cli.ts` (静的 import) と tests のみ。動的 import、bin、`package.json` scripts、`.github/` からの参照は無い |
| 実行経路 | `src/cli.ts` の `team run` サブコマンドだけ。hook (`.claude/settings.json`) からは呼ばれない |
| CI 必須 gate | `team run` を直接実行する gate は無い。ただし `rule-drift` が 3 アダプタに marker 行 `Team run: ...` を必須化している (§3 D5) |
| 配布面 | `.ut-tdd/teams/example-review-team.yaml` が Pack の artifact として配布され、`docs/templates/team/` に要求がある。`docs/templates/team/` に tracked file は 0 件 (#753 D-13) |

## 2. 消すものと残すもの

| 面 | 実体 | 処置 | 理由 |
| --- | --- | --- | --- |
| CLI | `src/cli.ts` の `team run` (`--definition` / `--execute` / `--route` / `--primary` / `--allow-frontier`) | 削除 | #762 |
| 実装 | `src/team/run.ts` (500 行)、`src/team/run-policy.ts` (46 行) | 削除 | 唯一の importer が `team run` |
| routing | `src/task/tier-router.ts` の `routeTeamMembers` | 削除 | `team run --route` が唯一の呼び出し元。`routeTask` 側の tier 決定は残す |
| schema | `src/schema/team.ts` の `teamMemberSchema` / `teamDefinitionSchema` / `VALID_TEAM_STRATEGIES` / `MAX_TEAM_PARALLEL` / `serializationReasonSchema` / `mustSerialize` | 削除 (D2 の型移動後) | YAML 入力の parser は `team run` と Pack smoke だけが使う |
| schema | 同ファイルの `modelOverrideSchema` / `reasoningEffortSchema` / `taskDifficultySchema` / `taskIntentSchema` | **残す** | `src/runtime/adapter.ts` と `src/team/delegation-routing.ts` が使う正規委譲経路の入力検証 |
| 配布・setup | `authoring-template-inventory.ts` の team projection family、`pack-authoring-smoke.ts` の team 検証、`release-materializer.ts`、`distribution-pack-sync.ts`、`distribution-privacy.ts` の team blob 読み、`templates.ts` の marker 行 | 削除 | 配布する team 定義が無くなる |
| state | `.ut-tdd/teams/example-review-team.yaml`、`.ut-tdd/teams/.gitkeep` | 削除 | 同上。`docs/templates/team/` の inventory 欠落は要求ごと消えて解消する |
| 規則 | `src/lint/rule-drift.ts` の marker、`CLAUDE.md` / `.claude/CLAUDE.md` (2 箇所) / `AGENTS.md` / `docs/templates/adapter/AGENTS.md` の `Team run:` 行 | 同時に削除 | 片側だけ外すと `rule-drift` が fail-close する (`U-RDRIFT-007`) |
| skills | `product/parts/skills/agent-teams.md` | 削除 | `team run` の使い方だけを述べる |
| skills | `product/parts/skills/agent-cost-design.md`、`harness-observability.md`、`llm-agent-routing.md` | `team run` への言及だけ削除 | 正規委譲経路 (`ut-tdd claude|codex --role`) の記述は残す |
| テスト | `dev/tests/team-run.test.ts`、`dev/tests/team-schema.test.ts` の team 定義部、`dev/tests/team-launch-policy.test.ts` の `buildTeamRunPlan` 部、`dev/tests/cli-surface.test.ts` と `dev/tests/runtime-hook-entrypoints.test.ts` の `team run` ケース、`dev/tests/tier-router.test.ts` の `U-TIER-014`/`015`、`dev/tests/runtime-portability.test.ts` の `src/team/run.ts` fixture 行 | 削除または fixture の差し替え | 対象の消滅 |
| 残す | `src/team/delegation-routing.ts`、`model-policy.ts`、`advisor-policy.ts`、`launch-policy.ts`、`team suggest` | **残す** | #762 が正規委譲経路の中核と明記した。`team suggest` は決定論の助言で `team run` を前提にしない |

## 3. 契約

- **D1 退役の単位。** 実装は 1 つの PR で行う。rule-drift marker と 3 アダプタの記述は同じ PR で外す (§2 の規則行)。削除したコマンドを `deprecated` の別名で残さない。`ut-tdd team run` は「未知のサブコマンド」として失敗する (後方互換の wrapper を作らない)。
- **D2 型の置き場。** `src/team/launch-policy.ts` は出力型に `TeamDefinition` / `TeamMember` を使う。`team suggest` の出力は変えないので、この 2 つの型は `launch-policy.ts` へ移し、zod の parser と YAML 入力の経路は持たない。`src/team/model-policy.ts` が `run.ts` から取る `TeamProvider` (`AdapterProvider | "local"`) は `model-policy.ts` へ移す。移動後に `src/` から `src/team/run.ts` と `schema/team.ts` の削除対象 export への参照が 0 件であることを退役の完了条件にする。
- **D3 配布面の整合。** Pack の authoring inventory、smoke、materializer、sync、privacy scan から team projection を同時に外す。どれか 1 つが旧 path を要求したまま残る状態 (inventory 欠落の再発) を許さない。Pack consumer への影響は `CHANGELOG.md` に廃止として明記する。
- **D4 oracle の扱い。** 退役対象の正式 ID (`U-TEAM-001`〜`003` の team 定義部、`U-TEAMRUN-001`〜`003` の `team run` 部、`U-TIER-014`/`015`) は [oracle 退役手順 §6.5](oracle-test-citation-trace.md#65-工程-2-pr) に従い、宣言とテストの引用を同じ非実装 PR で先に外す。`launch-policy` の検証 (`U-TEAMRUN-003` の `recommendTeamLaunch` 部) は意味が残るので、引用を維持し行き先を明記する。
- **D5 規則の同時性。** `rule-drift` の marker 一覧 (`src/lint/rule-drift.ts`)、`dev/tests/rule-drift.test.ts` の期待値、`src/setup/templates.ts` の生成行、`CLAUDE.md` / `.claude/CLAUDE.md` / `AGENTS.md` / `docs/templates/adapter/AGENTS.md` の `Team run:` 行は同じ commit で外す。部分適用の状態を main に置かない。
- **D6 設計文書の追随。** 次の記述は実装 PR より前の docs PR で `team run` を削る: `L6 agent-slots.md` (`teamDefinitionSchema` の節と配線)、`L6 function-spec.md` (`routeTeamMembers`、`team run --route/--plan`)、`L4 function.md`、`L4 architecture.md` の team 行、`L6 provider-invocation-input-validation.md` の `ut-tdd team run` の行、`L7` の `agent-slots` / `unit` / `pack-authoring-template-scope` の該当行。

## 4. 退役の順序

1. 本書と L7 を非著者レビューで照合する (本 PR)。
2. docs PR: D6 の設計文書と D4 の oracle 宣言を外す。`U-RDRIFT-007` が参照する marker の記述は、この時点では変えない。
3. 実装 PR: D1・D2・D3・D5 を 1 PR で実施し、`CANDIDATE-U-TEAMRET-001`〜`006` を引用するテストを足す。
4. 昇格 PR: 引用するテストが main に入った後、`CANDIDATE-` を外す。

どの段階にも人の確認を置かない。判定はすべて機械検査 (L7 の oracle、`rule-drift`、`doctor` の対象 gate、CI) で行う。

## 5. 検証契約

契約シグネチャ (oracle が呼ぶ判定の形):

- `assertTeamRunRetired(repoRoot) => { unknownSubcommand: boolean; danglingRefs: number; leftoverExports: string[] }`
- `scanRetiredUsage(repoRoot, allowedPaths) => { violations: string[] }`

`leftoverExports` は `src/schema/team.ts` に残る削除対象 export で、空であることを要求する (参照数だけでなく宣言の不在を直接検査する)。

| 機能 | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- |
| `team run` の除去 | 退役前の CLI | `ut-tdd team run` が未知のサブコマンドで失敗し、`team suggest` は従来どおり動く | 助言の出力は変わらない | `CANDIDATE-U-TEAMRET-001`、`002` |
| 型の移動と残存参照 | `src/` の import 解決 | 削除対象 export への参照が 0 件。`adapter` / `delegation-routing` の検証が従来どおり通る | 正規委譲経路の入力検証を弱めない | `CANDIDATE-U-TEAMRET-003` |
| 規則の同時除去 | 3 アダプタと marker 一覧 | `rule-drift` が合格し、どの面にも `Team run:` 行が無い | 片側だけの除去を許さない | `CANDIDATE-U-TEAMRET-004` |
| 配布面の整合 | Pack の inventory・smoke・materializer・sync | team projection への参照が全面で 0 件で、inventory 欠落が出ない | 配布面の部分適用を許さない | `CANDIDATE-U-TEAMRET-005` |
| 文書と skill の残存 | `docs/`、`product/parts/skills/`、template | `ut-tdd team run` の使用方法の記述が 0 件 (退役記録 = 本書と L7 の path、`CHANGELOG.md` の廃止記載だけを除く。節単位の除外はしない) | 退役後に現行の手順として残さない | `CANDIDATE-U-TEAMRET-006` |

## 6. 範囲外と残件 (#1119)

- `src/cli/delegation.ts` (570 行)、`src/runtime/agent-slots.ts` と `agent-slots-roster.ts` の統合は本書の対象外。roster は agent-guard の capability 判定が使うため、「誰に任せるか」の表現の統合は、#1002 の方針 (定義撤廃後の guard) と合わせて別の契約で扱う。本書は #1119 の群4 のうち #762 の部分だけを閉じる。
- 削減見込みは `src/team/run.ts` 500 + `run-policy.ts` 46 + `schema/team.ts` の約 70 + CLI と配布面の約 150 + テスト約 1,000 行で、見込みの 1.8k〜2.5k のうち約 1.7k 行 (テスト込み) である。

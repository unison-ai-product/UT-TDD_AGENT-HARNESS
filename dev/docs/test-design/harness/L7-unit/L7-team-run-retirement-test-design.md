---
title: "L7 team run 退役 テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/team-run-retirement.md
status: confirmed
owner: PM
updated: 2026-12-11
issue: 1119
---

# team run 退役のテスト設計 (#762、#1119 群4)

対になる設計文書は `dev/docs/design/harness/L6-function-design/team-run-retirement.md`。先行 Red を持たない新規 oracle なので `CANDIDATE-` のまま宣言する。対の実装 PR が同じ ID を引用し、昇格は引用するテストが main に入った後の別の docs PR で行う。fixture は一時 git repo と `runCli` (既存の `dev/tests/cli-surface.test.ts` と同じ)、および `src/` の静的な import 走査。判定はすべて機械で行う。

## 1. 候補 oracle

| 候補 ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-TEAMRET-001` | `ut-tdd team run --definition <有効な yaml>` と `ut-tdd team run --execute` | どちらも exit 非 0 で「未知のサブコマンド」相当のエラー。provider の spawn を 1 回も行わない | `deprecated` の別名として残す / 黙って dry-run を返す / 旧入力を受けて実行する |
| `CANDIDATE-U-TEAMRET-002` | `ut-tdd team suggest --task <text> --json` と `--design-docs` 付きを、退役前の出力 (保存した期待 JSON) と比較 | `should_launch`、`difficulty`、`definition` の構造、`document_coverage` が一致する | 型の移動で出力の形が変わる / `team suggest` まで消える |
| `CANDIDATE-U-TEAMRET-003` | `src/` の import グラフを走査し、`src/team/run.ts`、`src/team/run-policy.ts`、`src/schema/team.ts` の削除対象 export への参照を数える。あわせて `buildAdapterPlan` と `delegation-routing` に不正な `model` / `reasoning_effort` を渡す | 参照は 0 件。`src/team/run.ts` と `src/team/run-policy.ts` のファイルが存在せず、`src/schema/team.ts` に `teamDefinitionSchema` / `teamMemberSchema` / `mustSerialize` / `VALID_TEAM_STRATEGIES` / `MAX_TEAM_PARALLEL` / `serializationReasonSchema` の宣言と export が無いことを直接 assert する (参照数だけで合格させない)。不正値は従来どおり拒否される | 参照が残る (ビルドだけ通る再 export を含む) / CLI・importer・旧テストを撤去しても未参照の削除対象 export を `schema/team.ts` に残す / 型の移動のついでに `modelOverrideSchema` / `reasoningEffortSchema` を弱める |
| `CANDIDATE-U-TEAMRET-004` | `analyzeRuleDrift` に、(a) 3 アダプタとも `Team run:` 行が無い状態、(b) 1 面だけ行が残る状態、(c) marker 一覧にだけ行が残る状態を与える | (a) は合格、(b)(c) は fail-close で不一致の面を名指しする | 片側だけの除去で合格する / marker 一覧の更新漏れを見逃す |
| `CANDIDATE-U-TEAMRET-005` | Pack の authoring inventory、smoke、release materializer、pack sync、privacy scan を、team projection の無い tree で実行。さらに旧 path `.ut-tdd/teams/example-review-team.yaml` を 1 面だけ要求する変異を与える | 無い tree で全面が合格し、inventory 欠落が出ない。変異は要求した面が失敗する | 配布面の 1 つが旧 path を要求したまま通る / 無い tree で `team projection unavailable` を投げる |
| `CANDIDATE-U-TEAMRET-006` | `docs/`、`product/parts/skills/`、`docs/templates/` を走査し、`ut-tdd team run` の使用方法の記述を数える。除外は 2 つだけ: (1) 退役記録そのものである `dev/docs/design/harness/L6-function-design/team-run-retirement.md` と本 L7 (path 一致で除外し、節では除外しない)、(2) `CHANGELOG.md` の廃止記載。fixture は 2 つ: 退役記録の path に旧コマンドを含む文書を置くと 0 件、`product/parts/skills/` か `docs/templates/` か別の設計文書に同じ旧コマンドの手順を置くと 1 件以上で失敗 | 現行文書の使用記述は 0 件。除外は上記 2 つに限り、他の path は節の見出しに関わらず違反として数える | skill や template に旧手順が残る / 除外を節単位や path 前方一致へ広げて素通りさせる / 退役記録の path でも除外されず誤検出する |

## 2. 既存テストの処置

| 既存テスト | 処置 |
| --- | --- |
| `dev/tests/team-run.test.ts` (572 行) | 削除。`launch-policy` に関する検証は `dev/tests/team-launch-policy.test.ts` が持つ |
| `dev/tests/team-schema.test.ts` の `teamDefinitionSchema` / `mustSerialize` | 削除 (`U-TEAM-001`〜`003` の team 定義部は L6 §3 D4 の手順で宣言と引用を先に外す)。`modelOverrideSchema` / `reasoningEffortSchema` の検証は維持 |
| `dev/tests/team-launch-policy.test.ts` の `buildTeamRunPlan` 部 | 削除。`recommendTeamLaunch` 部 (`U-TEAMRUN-003`) は維持 |
| `dev/tests/cli-surface.test.ts` の `team run` 2 ケース | 削除し、`CANDIDATE-U-TEAMRET-001` に置き換える。`team suggest` の 2 ケースは維持 |
| `dev/tests/runtime-hook-entrypoints.test.ts` の `team run --execute` | 削除 |
| `dev/tests/tier-router.test.ts` の `U-TIER-014` / `015` | 削除 (`routeTeamMembers` の退役)。`routeTask` 側の検証は維持 |
| `dev/tests/runtime-portability.test.ts` の `src/team/run.ts` fixture | 実在する別の `src/` path へ差し替える (検査の意味は変えない) |
| `dev/tests/rule-drift.test.ts` の marker 期待値 | `Team run:` 行を外した期待値へ更新し、`CANDIDATE-U-TEAMRET-004` の (b)(c) を加える |

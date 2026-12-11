---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_ci_aggregate_attempt_resolution
pair_artifact: docs/test-design/harness/L7-windows-ci-single-snapshot-test-design.md
parent_doc: docs/design/harness/L6-function-design/function-spec.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2531
created: 2026-12-11
updated: 2026-12-11
owner: PM
---

# Node generation と Windows CI aggregate の attempt 解決 (Issue #2531)

## 1. 位置付け

本書は、失敗した job だけを再実行した同じ GitHub Actions run で、Node generation aggregate と Windows CI shard aggregate が再実行されなかった slot の成功証跡を受け入れる契約を定める。上位規則は [L6 ci-unit-selection §13](ci-unit-selection.md#13-単位の結果の受け入れ-admitunitrun) の `resolveUnitAttempts` (#2529) とし、本書はその slot 集合と evidence 型への適用を定める。pair oracle は [L7 Windows CI single snapshot test design](../../../test-design/harness/L7-windows-ci-single-snapshot-test-design.md) の `CANDIDATE-U-CISHARD-015` である。

本書は attempt を跨いだ evidence の合成、run / HEAD の変更、required check の緩和を許可しない。既存の aggregate admission と job `needs` の成功条件を維持する。

## 2. 固定 slot と identity

slot の集合は入力 artifact から推測せず、次の固定集合を使う。

| aggregate | slot | lane 条件 |
|---|---|---|
| Node generation | `linux`, `windows` | 常に両 slot を要求 |
| Windows lane evidence | `linux`, `windows-1`, `windows-2`, `windows-3` | `full` / `doc` とも全 slot を要求 |
| Windows shard evidence | `1/3`, `2/3`, `3/3` | `full` のみ要求。`doc` は空集合 |

各 marker と evidence artifact は slot ごと、attempt ごとに一意な名前を持つ。name の run / attempt / slot と payload が一致し、`run_id`、`run_attempt`、`head_sha` が現在の run binding に属することを要求する。`head_sha` は checkout / workflow の `GITHUB_SHA` である。Node completion marker の `head_sha` も `GITHUB_SHA` と一致させ、Node evidence の既存 `workflow_revision` / `subject_revision` はそれぞれ同じ期待 SHA と照合する。

Windows lane / shard evidence は引き続き `src/lint/windows-ci-shard-admission.ts` の input mapping と reason mapping を使う。Node evidence は引き続き `src/lint/node-generation-ci-policy.ts` の `admitNodeGenerationAggregate` を通し、slot 内の既存 identity 検査を維持する。

## 3. 成功完了印と選択規則

各 slot の成功完了印は job の最後に置き、条件式を持たせない。前 step が成功したときだけ発行される。印は run / attempt / HEAD / slot identity と evidence payload の raw bytes の SHA-256 digest を束縛する。Node marker は slot の `workflow_revision`、`subject_revision` も束縛する。Windows lane marker は lane、shard marker は shard index を束縛する。

`resolveAggregateSlots(artifacts, current)` は、各固定 slot を独立に解決する。`current` は `run_id`、`run_attempt`、`head_sha` と Windows aggregate の再計算 lane を持つ。候補名の attempt は正の整数の十進表記で、1 から `current.run_attempt` までとする。artifact 順序や辞書順で選ばず、slot ごとに数値で最も新しい成功完了印を選び、その印が指す evidence だけを検証する。

次のいずれかは deny し、slot の過去成功へ戻らない。

- 成功完了印または evidence が欠ける、重複する、不正名・不正 JSON である、slot / run / attempt / HEAD が不一致である。
- 成功完了印が指す evidence が無い、または byte digest が一致しない。
- 選択済みの成功完了印より新しい attempt の evidence / report があるが、その attempt の成功完了印が無い。
- 現 attempt の downstream `needs` が failure、cancelled、skipped、または missing である。新 artifact が無い場合も同じである。

同じ run / HEAD の過去 attempt の成功は、その slot が再実行されず、現 run の `needs` が成功し、より新しい evidence が無い場合に限って採用できる。再実行された slot は現 attempt の成功完了印と evidence を要する。slot 間で evidence を合成しない。

## 4. Node generation aggregate

`node-generation-linux` と `node-generation-windows` を別 slot として解決し、選んだ 2 件を `admitNodeGenerationAggregate` に渡す。各 evidence は選択後も既存の `schema_version`、lane、run、attempt、workflow / subject revision、成功 conclusion の検査を受ける。2 slot 間で `generation_id` と `artifact_digest` が一致することも維持する。`CAND-NODEBOOT-105` の既存 within-slot identity / mismatch oracle を変更しない。

Node evidence の artifact 名には lane と attempt を含める。completion marker の digest は evidence file の byte 列そのものに対して計算する。Artifact 名・marker payload の identity が食い違う場合、既存 admission へ曖昧な組を渡さず deny する。

## 5. Windows lane / shard aggregate

4 lane slot を解決し、full lane では 3 shard slot も解決してから、既存 `admitWindowsShardAggregate` の `laneEvidence` / `shardEvidence` に渡す。doc lane は lane slot 4 件を検証し、shard slot は要求しない。lane は `changedPaths` から再計算し、selected lane evidence と一致させる。

L6 `function-spec.md` §「2026-10-15 Windows leg の vitest 3 shard 契約」の既存判定を維持する: malformed evidence は `malformed_evidence`、run / attempt / HEAD 不一致は `attempt_binding_mismatch` (007)、lane 不一致は `lane_evidence_mismatch` (014)、shard 集合の欠落・重複・余剰は `windows_shard_set_mismatch` (006)、shard の失敗 / cancel / skip または不正 file count は `invalid_windows_shard_outcome` (008)。

## 6. Required gate と運用

`harness-check` aggregate は既存 `needs` と job result guard を維持し、全 required job の success を要する。Node generation または Windows shard aggregate の attempt 解決 / admission が deny したときも aggregate は非 0 で終わり、required `harness-check` を失敗させる。merge gate に新しい例外を追加しない。

Issue #2524 の unit admission と本 issue の Node / Windows aggregate の両方が merge されるまでは、`--failed` を使わない運用を継続する。

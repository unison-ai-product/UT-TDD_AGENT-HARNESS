---
layer: L6
artifact_type: design_doc
status: confirmed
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

> **L6 contract marker**: `resolveAggregateSlots(artifacts: readonly AggregateArtifact[], current: AggregateAttemptContext) => AggregateSlotResolution` は unit-test-granularity contract である (未実装の目標契約)。pre / post / invariant は §7 に定める。oracle `CANDIDATE-U-CISHARD-015` は対になる `docs/test-design/harness/L7-windows-ci-single-snapshot-test-design.md` が固定する。

## 1. 位置付け

本書は、失敗した job だけを再実行した同じ GitHub Actions run で、Node generation aggregate と Windows CI shard aggregate が再実行されなかった slot の成功証跡を受け入れる契約を定める。上位規則は [L6 ci-unit-selection §13](ci-unit-selection.md#13-単位の結果の受け入れ-admitunitrun) の `resolveUnitAttempts` (#2529) とし、本書はその slot 集合と evidence 型への適用を定める。pair oracle は [L7 Windows CI single snapshot test design](../../../test-design/harness/L7-windows-ci-single-snapshot-test-design.md) の `CANDIDATE-U-CISHARD-015` である。

本書は attempt を跨いだ evidence の合成、run / HEAD の変更、required check の緩和を許可しない。既存の aggregate admission と job `needs` の成功条件を維持する。

## 2. 固定 slot と照合する識別情報

slot の集合は入力 artifact から推測せず、次の固定集合を使う。

| aggregate | slot | lane 条件 |
|---|---|---|
| Node generation | `linux`, `windows` | 常に両 slot を要求 |
| Windows lane evidence | `linux`, `windows-1`, `windows-2`, `windows-3` | `full` / `doc` とも全 slot を要求 |
| Windows shard evidence | `1/3`, `2/3`, `3/3` | `full` は全 slot を要求。`doc` の必須選択集合は空で、current attempt の余剰 evidence は 014 判定のため保持 |

各 marker と evidence artifact は slot ごと、attempt ごとに一意な名前を持つ。name の run / attempt / slot と payload が一致し、`run_id`、`run_attempt`、`head_sha` が現在の run binding に属することを要求する。`head_sha` は checkout / workflow の `GITHUB_SHA` である。Node completion marker の `head_sha` も `GITHUB_SHA` と一致させ、Node evidence の既存 `workflow_revision` / `subject_revision` はそれぞれ同じ期待 SHA と照合する。

Windows lane / shard evidence は引き続き `src/lint/windows-ci-shard-admission.ts` の input mapping と reason mapping を使う。Node evidence は引き続き `src/lint/node-generation-ci-policy.ts` の `admitNodeGenerationAggregate` を通し、slot 内の既存 identity 検査を維持する。

## 3. 成功完了印と選択規則

各 slot の成功完了印は証跡を生成した job の末尾に置く。通常は条件式を持たせず、前 step が成功したときだけ発行する。doc lane では shard 回帰自体を実行しないため、Windows shard の成功印だけは `lane == full` 条件を持たせる。暗黙の `success()` も適用され、full lane 以外で shard 成功を主張しない。この例外は shard marker に限り、Node と lane の marker は条件式を持たない。印は run / attempt / HEAD / slot identity と evidence payload の raw bytes の SHA-256 digest を束縛する。Node marker は slot の `workflow_revision`、`subject_revision` も束縛する。Windows lane marker は lane、shard marker は shard index を束縛する。

`resolveAggregateSlots(artifacts, current)` は、各固定 slot を独立に解決する。`current` は current `run_id`、`run_attempt`、`head_sha`、必須 job の `needs` 結果、Windows aggregate の再計算 lane を持つ。候補名の attempt は正の整数の十進表記で、1 から `current.run_attempt` までとする。artifact 順序や辞書順で選ばず、slot ごとに数値で最も新しい成功完了印を選び、その印が指す evidence だけを検証する。返す `selected` entry の `{aggregate, slot, attempt}` は下流 admission の `selectedAttempts` に 1:1 で渡す。`expected.run_attempt` は current run attempt のままであり、selected slot attempt で上書きしない。

次のいずれかは deny し、slot の過去成功へ戻らない。

- 成功完了印または evidence が欠ける、重複する、不正名・不正 JSON である、slot / run / attempt / HEAD が不一致である。
- 成功完了印が指す evidence が無い、または byte digest が一致しない。
- 選択済みの成功完了印より新しい attempt の evidence / report があるが、その attempt の成功完了印が無い。
- 現 attempt の downstream `needs` が failure、cancelled、skipped、または missing である。新 artifact が無い場合も同じである。

同じ run / HEAD の過去 attempt の成功は、その slot が再実行されず、現 run の `needs` が成功し、より新しい evidence が無い場合に限って採用できる。再実行された slot は現 attempt の成功完了印と evidence を要する。slot 間で evidence を合成しない。Windows doc lane では過去 attempt の shard evidence を無視するが、current attempt に shard evidence があれば捨てずに `shardEvidence` へ渡す。既存 admission が `lane_evidence_mismatch` (014) で deny する。

実 workflow の `harness-check.needs` は `classify`、`harness-check-pr-discipline`、`harness-check-static`、`harness-check-linux`、`harness-check-windows`、`node-generation-linux`、`node-generation-windows` である。resolver は各 job 名の結果が一意に `success` であることを要求し、存在しない `windows-lane-*` / `windows-shard-*` job 名を needs として仮定しない。Linux lane evidence は `harness-check-linux` が現 attempt で生成し、同じ job 内で成功印へ束縛する。

## 4. Node generation の集約

`node-generation-linux` と `node-generation-windows` を別 slot として解決し、選んだ 2 件を `admitNodeGenerationAggregate` に渡す。admission input は `expected` に current run binding を、`selectedAttempts` に `{ linux, windows }` 各 slot が marker で証明した attempt を持つ。各 evidence の `run_attempt` は対応 slot の `selectedAttempts` と一致させる。Node evidence 自体は従来どおり `workflow_revision`、`subject_revision`、`run_id` などの within-slot 検査を受け、`CAND-NODEBOOT-105` の既存 identity / mismatch oracle を変更しない。2 slot 間で `generation_id` と `artifact_digest` が一致することも維持する。

Node evidence の artifact 名には lane と attempt を含める。completion marker の digest は evidence file の byte 列そのものに対して計算する。Artifact 名・marker payload の identity が食い違う場合、既存 admission へ曖昧な組を渡さず deny する。

## 5. Windows lane / shard の集約

4 lane slot を解決し、full lane では 3 shard slot も解決してから、`admitWindowsShardAggregate` に渡す。input の `expected.run_attempt` は current attempt のままとし、`selectedAttempts.lane` は4 legごと、`selectedAttempts.shard` は3 shardごとに resolver が証明した attempt を持つ。admission は `run_id` / `head_sha` を current `expected` と照合し、各 evidence の `run_attempt` を対応 slot の `selectedAttempts` と照合する。lane は `changedPaths` から再計算し、selected lane evidence と一致させる。

doc lane は lane slot 4 件を検証する。過去 attempt の shard evidence は選択集合から除くが、current attempt の well-formed shard marker / evidence は `shardEvidence` とその slot の `selectedAttempts` に残すため、1件以上あれば `lane_evidence_mismatch` (014) で拒否する。

L6 `function-spec.md` §「2026-10-15 Windows leg の vitest 3 shard 契約」の既存判定を維持する: malformed evidence は `malformed_evidence`、run / attempt / HEAD 不一致は `attempt_binding_mismatch` (007)、lane 不一致は `lane_evidence_mismatch` (014)、shard 集合の欠落・重複・余剰は `windows_shard_set_mismatch` (006)、shard の失敗 / cancel / skip または不正 file count は `invalid_windows_shard_outcome` (008)。

Attempt source を既存 binding reason と区別する。

| 条件 | reason |
|---|---|
| marker / evidence 名の形式不正、JSON の型・必須項目不正、artifact 名と payload の leg / shard identity 不一致 | `malformed_evidence` |
| artifact 名の attempt と payload の `run_attempt` が違う、payload の `run_id` / `head_sha` が current binding と違う、payload の `run_attempt` がその slot の `selectedAttempts` と違う | `attempt_binding_mismatch` (007) |
| 必須 slot の成功完了印が無い、または成功完了印より新しい evidence / report があるのにその attempt の印が無く、selected attempt を証明できない。`selectedAttempts` の slot が欠ける・重複する・範囲外である | `attempt_source_unproven` |
| 成功完了印と evidence の byte digest が違う | `malformed_evidence` |
| run / attempt / HEAD binding 後の claimed lane と再計算 lane の不一致 | `lane_evidence_mismatch` (014) |

artifact 名の attempt と payload の attempt の食い違いは malformed JSON ではなく 007 の attempt binding mismatch とする。Windows lane / shard identity の食い違いは従来どおり `malformed_evidence` とする。

## 6. 必須 gate と運用

`harness-check` aggregate は既存 `needs` と job result guard を維持し、全 required job の success を要する。Node generation または Windows shard aggregate の attempt 解決 / admission が deny したときも aggregate は非 0 で終わり、required `harness-check` を失敗させる。merge gate に新しい例外を追加しない。

Issue #2524 の unit admission と本 issue の Node / Windows aggregate の両方が merge されるまでは、`--failed` を使わない運用を継続する。

## 7. 関数契約 (DbC)

| 関数 | シグネチャ | 事前条件 | 事後条件 | 不変条件 | oracle |
|---|---|---|---|---|---|
| `resolveAggregateSlots` | `resolveAggregateSlots(artifacts: readonly AggregateArtifact[], current: AggregateAttemptContext) => AggregateSlotResolution` | `artifacts` は同じ run から download した marker / evidence の name と byte 列。`current` は有効な `run_id`、正の整数 `run_attempt`、40 桁 SHA の `head_sha`、`workflow_revision` / `subject_revision` (ともに `GITHUB_SHA` と一致)、必須 job ごとの `needs` 結果、Windows の再計算済み `full` / `doc` lane を持つ。 | 全 `needs` が `success` のときだけ、Node 2 slot、Windows lane 4 slot、および full lane の shard 3 slot (doc lane では prior attempt shard を除外し、current attempt shard は保持) について、slot ごとに成功完了印から証明された evidence と attempt を返す。 | 固定 slot を使い、slot 間・attempt 間で evidence を混ぜない。新しい evidence に対応する成功完了印が無いとき、または `needs` が非 success のとき、過去の成功へ fallback しない。selected attempt は `expected.run_attempt` を上書きせず、下流 admission が per-slot に照合する。選択後は Node `CAND-NODEBOOT-105` の within-slot / cross-slot identity と Windows `U-CISHARD-006` / `007` / `014` の既存 admission を必ず通す。 | `CANDIDATE-U-CISHARD-015` |

型の最小形は次のとおり。`AggregateArtifact` は parse 前の非信頼入力であり、`AggregateSlotResolution` の selected evidence は成功完了印と digest を検証した後だけ返す。

```ts
type AggregateArtifact = { name: string; bytes: Uint8Array };
type AggregateAttemptContext = {
  run_id: string;
  run_attempt: number;
  head_sha: string;
  workflow_revision: string;
  subject_revision: string;
  needs: readonly { job: string; result: "success" | "failure" | "cancelled" | "skipped" | "missing" }[];
  windows_lane: "full" | "doc";
};
type AggregateSlotResolution =
  | { ok: true; selected: readonly { aggregate: string; slot: string; attempt: number; evidence: unknown }[] }
  | { ok: false; reason: "attempt_binding_mismatch" | "attempt_source_unproven" | "malformed_evidence"; affected: readonly string[] };
type NodeGenerationAggregateInput = {
  expected: { workflow_revision: string; subject_revision: string; run_id: string; run_attempt: number };
  selectedAttempts: { linux: number; windows: number };
  evidence: readonly unknown[];
};
type WindowsShardAggregateInput = {
  expected: { run_id: string; run_attempt: number; head_sha: string };
  selectedAttempts: {
    lane: Record<"linux" | "windows-1" | "windows-2" | "windows-3", number>;
    shard: Partial<Record<"1/3" | "2/3" | "3/3", number>>;
  };
  changedPaths: readonly string[] | null;
  laneEvidence: readonly unknown[];
  shardEvidence: readonly unknown[];
};
```

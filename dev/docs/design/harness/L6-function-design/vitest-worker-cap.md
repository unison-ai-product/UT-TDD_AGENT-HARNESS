---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_vitest_worker_cap
parent_doc: dev/docs/design/harness/L6-function-design/snapshot-runner-lock.md
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-snapshot-runner-lock-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-02
issue: 1665
---

> **L6 contract marker**: 本書は、ローカルで起動する Vitest の既定の worker 数の上限の契約である (未実装の目標契約)。snapshot runner の排他 (`snapshot-runner-lock.md`、以下「本体」) の §16 から分けた。判定は `src/runtime/vitest-worker-cap.ts` の純関数 `resolveLocalVitestMaxWorkers` が持ち、`vitest.config.ts` がその値を使う。oracle は本体と同じ `dev/docs/test-design/harness/L7-unit/L7-snapshot-runner-lock-test-design.md` の `U-SNAPLOCK-033` と `U-SNAPLOCK-034` (同書 §3.5) が固定する。

# ローカルの Vitest worker 数の上限 — 関数設計 (issue #1665)

## 1. 目的と実測

control の負荷対策の優先順位 (#98 のコメント 7334361351) で、ローカル PC の CPU とメモリの圧迫を目下の最大のボトルネックとし、#1665 に「ローカルの既定の並列数に上限を設ける」ことを足した。Vitest 4.1.12 の既定の worker 数は、`--maxWorkers` も config の `test.maxWorkers` も無いとき、論理 CPU 数から 1 を引いた数である。この PC (`os.availableParallelism()` が 12) では 11 になる。本体 §3 の lock で最上位の runner は 1 本になるが、その 1 本が 11 の worker を起こすと、他の lane の作業 (doctor、git、エディタ) と CPU とメモリを取り合う。

テストの件数・隔離・判定は変えない。worker 数を減らすと、待ち時間 (壁時計の時間) は延びうる。それは許容する。

## 2. 規則

- 純関数 `resolveLocalVitestMaxWorkers({ env, cpuCount }) => number | undefined` を新規 module `src/runtime/vitest-worker-cap.ts` に置く。
  - `env.CI === "true"` なら `undefined` (Vitest の既定のまま。CI は job ごとに別の機械で、従来の並列数を変えない)。値が `"true"` 以外なら CI として扱わない (本体 §8 の 1 と同じ判定)。
  - それ以外は `max(1, min(4, floor(cpuCount / 2)))`。`cpuCount` が有限の正の数でない (0、負、`NaN`) ときは 1。
  - 純粋である (環境変数・CPU 数を自分では読まず、引数で受ける。本体 I9 と同じ)。
- 置き場は `vitest.config.ts` の `test.maxWorkers` とし、`resolveLocalVitestMaxWorkers({ env: process.env, cpuCount: availableParallelism() })` の値を入れる。`undefined` のときは key を置かない (Vitest の既定に任せる)。
  - config に置く理由: snapshot runner (`dev/scripts/run-vitest-snapshot.ts`) が clone の中で起動する Vitest も、直接起動する Vitest も、同じ config を読む。runner の argv に `--maxWorkers` を足す方式は、明示の指定の検出・重複・順序を runner が独自に扱うことになる (2026-12-02 の advisor の相談、§4)。
  - 明示の `--maxWorkers` (runner の引数、npm script の引数、直接の CLI) は、Vitest の仕様で config より優先する。runner は `--maxWorkers` をそのまま Vitest に渡す (`snapshot-runner-argv.md` の受理集合は変えない)。
- runner の引数の契約、lock、終了コードは変えない。

## 3. oracle と受け入れ

- `U-SNAPLOCK-033` が純関数の値 (境界と CI の判定)、`U-SNAPLOCK-034` が `vitest.config.ts` の配線 (CI でない env と `CI=true` の env で config を読み直し、`test.maxWorkers` が純関数の値と一致すること) を固定する (テスト設計 §3.5)。
- 明示の `--maxWorkers` が config より優先することは Vitest の仕様であり、oracle にしない。PR-B で、固定した版 (4.1.12) で 1 回確かめ、結果を PR 本文に残す (本体 §13 の実測 8、テスト設計 §5)。

## 4. advisor の相談

相談: `ut-tdd advisor --decision implementation --current-model claude-opus-5-5 --execute` → `gpt-6.1-sol` (exit 0、2026-12-02)。置き場は config と純関数を推奨 (runner の argv に足す方式は、明示の指定の検出・重複・優先順位を独自に扱う負担が増える)。PR の畳み方 (本体 §14 の改訂) は、本体とテスト設計の順序を明示的に改訂し、非著者 family の review を通すことを条件に支持された。退役した 022 / 030 を昇格の対象から外すこと、対の通常 `it` と変異の確認を省かないことを求められ、採用した。

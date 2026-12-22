---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_db_rebuild_worktree_root
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-db-rebuild-worktree-root-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2483
owner: PM
---

> **L6 contract marker**: `ut-tdd db rebuild` を linked worktree の cwd から実行したとき、書き込む harness.db と projection の入力をどの root から取るかの契約である。`resolveDbRebuildRoots(resolved: ProjectMemoryRootResult) => DbRebuildRoots` (`{ repoRoot: string; memoryRepoRoot: string }`) は unit-test-granularity contract である。pre: resolver が ok。post: 表 (§3) の root の組を返す。invariant: linked worktree で `repoRoot` は canonical 配下を指さない。oracle は対の L7 の `CANDIDATE-U-DBROOT-001`〜`006` (昇格後は `U-DBROOT-001`〜`006`)。

# linked worktree からの `db rebuild` の書き込み先 — 関数設計 (Issue #2483)

## 1. 事象と前提

- AC-102 の受入 (Issue #2483) で、linked worktree から `ut-tdd db rebuild` を実行すると、worktree ではなく main checkout の `.ut-tdd/harness.db` (大きな中核 DB) へ projection が書かれた。実行を中断したが、main 側に journal が残った。
- 原因: `src/cli.ts` の `db rebuild` は、memory の入力を canonical root から取る契約 (P-MEMCUT-006、`CANDIDATE-U-PMEMROOT-009`) のために `resolveProjectMemoryRoot` の `canonicalProjectRoot` を求め、その 1 つの root を `rebuildHarnessDb({ repoRoot })` の `repoRoot` に渡す。`repoRoot` は DB の path (`defaultHarnessDbPath`)、docs・plans・evidence など全ての projection の入力、memory の入力を兼ねるので、memory のための root が DB の path と他の入力まで canonical に引きずった。
- `harness.db` は `.gitignore` 対象の worktree ごとの実行状態である (`worktree-lifecycle.md`: worktree の purge で失われてよい物)。`db status` と他の read 系 command は cwd の worktree の DB を読む。`db rebuild` だけが別の DB に書くのは矛盾である。

## 2. 判断

- 2026-12-18、`db rebuild` の書き込み先は **実行した worktree 自身の root** とする。既存の root 解決部品 (`resolveProjectMemoryRoot` の `currentWorktreeRoot` / `canonicalProjectRoot`) がすでに両方を返しており、新しい解決は足さない。拒否ではなく worktree 自身の DB を作る。理由: (1) AC-102 の受入が必要とするのは「worktree で新しい DB を作る手段」で、拒否だと手段が無いまま残る。(2) worktree の DB は未追跡で、purge されても失うものが無い。(3) main の DB へは一切書かないので、中核 DB の安全が保たれる。
- memory だけは P-MEMCUT-006 を保つ。memory の入力は canonical root の `.ut-tdd/memory` だけを読み、worktree 側の legacy corpus を読まない。

## 3. 契約

`db rebuild` は root を 2 つに分ける。

| 入力 | primary checkout (`currentWorktreeRoot === canonicalProjectRoot`) | linked worktree |
|---|---|---|
| harness.db の path | `<canonical>/.ut-tdd/harness.db` | `<currentWorktreeRoot>/.ut-tdd/harness.db` |
| docs・plans・evidence など memory 以外の projection の入力 | `canonicalProjectRoot` | `currentWorktreeRoot` |
| memory の入力 (`.ut-tdd/memory`) | `canonicalProjectRoot` | `canonicalProjectRoot` |

- primary checkout の挙動は変えない。
- linked worktree でも、resolver が ok を返さない (identity の欠落・drift、git topology 不明) ときは従来どおり拒否 (exit 1) し、`process.cwd()` に fallback しない。
- linked worktree の rebuild は、`canonicalProjectRoot` 配下の `.ut-tdd/harness.db` (journal を含む) を開かない、作らない、書かない。
- 実装は `rebuildHarnessDb` の入力に memory 用の root を 1 つ足す (省略時は `repoRoot`、既存の呼び出しは変えない)。`projectMemoryEntries` だけがそれを読む。

## 4. 範囲外

- main の harness.db に残った journal の扱い (PO 判断)。
- `change check` の `gh` 取得の timeout 値 (#2608 の条件 4)。

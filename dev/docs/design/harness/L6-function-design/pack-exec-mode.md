---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_pack_exec_mode
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-pack-exec-mode-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
issue: 821
---

> **L6 contract marker**: `packStageSteps(input) => { executablePaths, nextCommands }` (`src/cli/distribution-pack-sync.ts`) は unit-test-granularity contract である。pre: 実行 bit の期待値は source の `HEAD` の Git tree から読む (index と working tree の実行 bit は読まない)。post: `nextCommands` は、`git add` の後・`commit` の前に、source が `100755` の artifact の出荷先を `git update-index --chmod=+x -- <path>` で並べる。invariant: sync-pack は `git add` / `update-index` / `commit` / `push` を実行しない。

# Pack の実行可能ファイルの mode を保つ方式 (Issue #821)

source で `100755` のファイルは、Windows (`core.filemode=false`) で Pack に `git add` すると `100644` になる。
新しい file だけが落ちる (Pack の index に `100755` で在る file は、`git add` で mode が変わらない)。
実測: `v0.2.0-canary.16` と Pack `main` の `scripts/git-hooks/commit-msg` は `100644` (source は `100755`)、
`scripts/ut-tdd` と `scripts/git-hooks/pre-push` は `100755` (2026-12-25)。

## 4. 方式

### 4.1 期待 mode の正本

公開対象 source commit の Git tree (`git ls-tree -r HEAD`) とする。実行可能ファイルの宣言は別に持たない。

### 4.2 sync-pack の出力

`nextCommands` の `git add` の後・`commit` の前に `git update-index --chmod=+x -- <path>` を出し、
同じ一覧を出力と copy evidence の `pack.executablePaths` に記録する。index は変更しない。

### 4.3 C1 の照合

C1 を作った後、公開の前に、source の tree と C1 の tree の `100755` の集合が一致することを
`docs/reference/pack-release-runbook.md` §4.1 の command で確かめる (手順の抜けと、余分な `100755` を止める)。
bytes は比べない (`package.json` などは Pack への変換で正当に異なる)。

mode 以外の条件 (期待に無い entry、bytes の改変、symlink、照合した SHA の固定) は、
`pack-publication-audit-wiring.md` (#1894) と `pack-build-inputs.md` §5.1 が持つ。本書では重ねて持たない。

## 5. oracle

`U-PACKMODE-001`・`002` (`dev/docs/test-design/harness/L7-unit/L7-pack-exec-mode-test-design.md`)。

---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_setup_solo_team
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 1360
---

> **L6 contract marker**: `planSetup(input: SetupInput) => SetupPlan` と `runSetup(input: SetupInput) => SetupResult` は unit-test-granularity contracts である。DbC pre/post/invariant は solo/team detection と setup outputs を U-SETUP-001..007 に対応づける。

<!--
① 設計 (L6 機能設計) — ut-tdd setup solo/team GitHub 設定出し分け。
PLAN: PLAN-L6-05-setup-solo-team (add-design)。pair (③): dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md §1.7 U-SETUP を対応先とする。
実装 (②): src/setup/index.ts + src/cli (ut-tdd setup) (PLAN-L7-03-setup-solo-team, add-impl, 後続)。
土台思想: ut-tdd status の mode 検出 (src/runtime/detect.ts)「検出して提案する」を solo/team 軸へ拡張。
上位整合: 要件 §6.5 Phase 0-A/0-B / §9.1 A/B 種別 / L4 external-if GitHub 境界 (後段 Reverse で back-fill)。
-->

# UT-TDD Agent Harness — L6 機能設計: ut-tdd setup solo/team (参加規模検出 + 提案/確認/記録 + GitHub 設定出し分け)

## §1 概要

`ut-tdd setup` を、**利用者の参加規模に応じて GitHub 設定を solo (Phase 0-A) / team (Phase 0-B) で出し分ける** runtime 機能として設計する。(1) repo の owner 種別・collaborator 数・既存 CODEOWNERS/branch-protection を gh 経由で**検出**し、(2) solo/team を理由つきで**提案** → 人間確認 → 確定 phase を `.ut-tdd/state/setup.json` に**記録**し、(3) phase 別の GitHub 設定 (workflow / ISSUE・PR テンプレ / commitlint / CODEOWNERS / branch-protection) を生成する。`ut-tdd status` の mode 検出と同じ「**検出して提案する**」思想を solo/team 軸に拡張する。

> **PO 確定事項** (2026-06-02): ① solo/team は参加アカウント数等で自動「**提案**」するが、確定は**人間確認 + 状態記録** (数だけで自動確定しない) / ② branch protection / Required 化は GitHub 設定操作でファイルでは完結しないため**既定 emit-only** (スクリプト+手順生成、適用は人間)・`--apply-branch-protection` で**対話下のみ**ガード付き自動適用 / ③ **token は読まない・記録しない** (CLAUDE.md 禁止事項) / ④ solo→team の格上げは**ガバナンス変更**であり暴発させない (適用は人間サインオフ)。

> **なぜ「提案どまり」か**: 参加アカウント数は代理指標であり (bot / 単発 contributor / org-with-1 等の曖昧ケース)、かつ solo→team の格上げは branch protection / 必須レビューを ON にする**認可・本番影響**を持つ。要件 §6.5 でも Phase 0-A→0-B は「bootstrap-owner から各 team へレビュー責任を移管する**意図的マイルストーン**」であり、headcount で自動発火させない。検出は**既定値の提案まで**、確定は人間 + state 記録で**安定化** (毎回再推測しない)。

## §2 機能設計 (L6 粒度)

### §2.1 責務分離 (検出=提案どまり / 確定=人間+記録 / 適用=既定 emit-only)

| 層 | 責務 | 失敗 / 安全方針 |
|----|------|----------------|
| **検出** (`detectProjectScale`) | gh で owner 種別 / collaborator 数 / 既存 CODEOWNERS・protection を読む。**判定も適用もしない** | never throws。gh 不在/未認証/権限不足 → 不明信号 (`unknown`/`null`) |
| **推奨** (`recommendPhase`) | 信号 → solo/team の提案 + 理由 + confidence。**純関数** | 不明信号 → solo (安全側) low confidence |
| **確定** (`runSetup` orchestration) | フラグ > 対話確認 (推奨提示) > 安全フォールバック で phase 確定 → `.ut-tdd/state/setup.json` 記録 | 非対話 + フラグ無し → solo |
| **生成** (`planSetup` / `emitSetup`) | phase 別の生成物計画 → テンプレ render → ファイル書込 (dry-run は書かない) | **token を書かない**。既存ファイル上書きは confirm 経由 |
| **適用** (`applyBranchProtection`) | **既定: スクリプト生成のみ (skip)**。`--apply-branch-protection` かつ**対話下**でのみ gh 認証/admin 確認 → 変更内容提示 → 人間 confirm → `gh api` 実行 | **非対話 (CI) は precondition で封鎖**。admin/auth/confirm 欠落 → 実行せず emit-only |

「検出→提案」は hook でなく **CLI subcommand** (`ut-tdd setup`) の対話フローで実現する (hook は足さない)。

### §2.2 型 / schema (D-CONTRACT)

```ts
type SetupPhase = "0-A" | "0-B";                    // 0-A=solo / 0-B=team

interface ProjectScale {                            // 検出結果 (生信号、判定しない)
  ownerType: "User" | "Organization" | "unknown";
  collaborators: number | null;                     // 取得不可は null
  hasCodeowners: boolean;
  hasBranchProtection: boolean | null;              // 取得不可は null
}
interface PhaseRecommendation { phase: SetupPhase; reason: string; confidence: "high" | "low"; }

interface GeneratedFile { path: string; category: "A" | "B"; purpose: string; }   // category=§9.1 A/B
interface GithubAction  { kind: "branch-protection"; script_path: string; applied: boolean; }  // 既定 applied=false
interface SetupPlan { phase: SetupPhase; files: GeneratedFile[]; actions: GithubAction[]; dryRun: boolean; }

interface SetupState {                              // .ut-tdd/state/setup.json (確定値 SSoT)
  phase: SetupPhase;
  decidedAt: string;
  decidedBy: "flag" | "confirm" | "fallback";
  signals: ProjectScale;                            // 4 フィールドのみ。token を含めない (recordSetupState で strip)
}
interface SetupArgs { phase?: SetupPhase; dryRun: boolean; applyBranchProtection: boolean; teams?: { tl: string; qa: string; po: string }; }  // teams は CLI --tl-team/--qa-team/--po-team から
interface SetupResult { phase: SetupPhase; written: string[]; branchProtection: { applied: boolean; reason: string }; }
type TemplateSet = { [name: string]: string };     // テンプレ名 → 内容。emitSetup の render 入力 (内部 helper renderArtifacts が消費)
```

**秘匿原則 (CLAUDE.md 禁止事項)**: 認証 token を一切読まない (gh の認証状態に委ねる)。`SetupState.signals` は 4 フィールドへ strip して書き、gh 出力に万一含まれうる認証情報を state/docs/log に**残さない**。生成ファイルの内容に token を埋め込まない。

### §2.3 関数 signature + DbC (src/setup/index.ts + src/cli)

`runSetup` は `bootstrapProjectIdentity` と `recordSetupState` を呼ぶ前に `.claude/settings.json` と `.codex/hooks.json` の両方を事前検査する。存在しない file は新規生成対象として許容し、生成予定の file は親 directory の書込可否を検査する。存在する対象は通常 file でなければならず、directory / symlink / 読み取り不能、invalid UTF-8、NUL byte (`0x00`)、JSON 不正、root が object でない、`hooks` が object でない、event 値が配列でない場合は path と固定理由を返して非 0 とする。書込可否は今回内容が変わる設定 file にだけ要求し、有効で変更不要の read-only file は許容する。検査失敗時はどちらの設定も書かず、bootstrap と state 記録を開始しない。UTF-8 BOM は読み取り時に除去し、書き戻しは launcher の有無によらず BOM なし UTF-8 に統一する。`hooks` の無い正常な JSON object は許容する。診断へ JSON 本文や parse exception の message を含めない。event 名は template に依存せず、利用者設定の全 event 値が配列であることを確認する。dry-run は同じ検査だけを行い、設定 file や runtime を含む副作用を起こさない。

| 関数 | signature | pre | post |
|------|-----------|-----|------|
| `detectProjectScale` | `(deps: { gh: GhRunner; fs: FsReader }) => ProjectScale` | — | **never throws**。`gh api repos/{o}/{r}` の `owner.type` / `collaborators length` / CODEOWNERS・protection 有無を読む。gh 不在/未認証/権限不足 → `ownerType:"unknown", collaborators:null, hasBranchProtection:null`。**token は読まない** (gh 認証状態に委譲) |
| `recommendPhase` | `(scale: ProjectScale) => PhaseRecommendation` | — | **純関数**。`ownerType==="Organization"` OR `collaborators>1` OR `hasCodeowners` OR `hasBranchProtection===true` → `0-B` (high、既存 protection は team 既存運用の強信号) / `ownerType==="User"` かつ `collaborators<=1` → `0-A` (high) / それ以外 (unknown 信号) → `0-A` (low、安全フォールバック)。**`hasBranchProtection===null` (取得不可) / `collaborators===null` は unknown 扱いで単独では 0-B トリガーにしない** |
| `planSetup` | `(phase: SetupPhase, opts: { teams?; dryRun: boolean }) => SetupPlan` | — | **純関数 (I/O なし)**。`0-A` = 共通 (A 種別: adapter docs (`AGENTS.md` / `CLAUDE.md` / `.claude/CLAUDE.md` / `.claude/settings.json`) + harness-check.yml / ISSUE・PR テンプレ / commitlint / escalation-stale)。`0-B` = 共通 (A) + `CODEOWNERS` (B、teams 名を反映) + `setup-branch-protection.sh` + `GithubAction{applied:false}`。`actions.applied` は常に false (適用は別関数) |
| `emitSetup` | `(plan: SetupPlan, templates: TemplateSet, deps: { fs: FsWriter; confirm }) => string[]` | — | テンプレを render して書込 (内部 helper `renderArtifacts` が純 render を担う)。**`plan.dryRun` は書かず一覧 (path) を返すのみ**。既存ファイル上書きは `confirm` 経由。`AGENTS.md` / `CLAUDE.md` / `.claude/CLAUDE.md` は consumer 既存行を保持し、`<!-- UT-TDD:managed:start -->`〜`<!-- UT-TDD:managed:end -->` の managed block だけを挿入/更新する。`.claude/settings.json` など構造ファイルは既存なら confirm なしに上書きしない。**生成内容に token を含めない**。書いた path 配列を返す |
| `recordSetupState` | `(state: SetupState, deps: { fs: FsWriter }) => void` | — | `.ut-tdd/state/setup.json` を**上書き** (単一ファイル = 確定値 SSoT。再実行・phase 変更時は最新 state で上書きし append しない)。**`signals` は 4 フィールド (ownerType/collaborators/hasCodeowners/hasBranchProtection) のみへ strip** (それ以外を破棄 = 認証情報混入経路を遮断) |
| `applyBranchProtection` | `(plan: SetupPlan, deps: { gh; confirm; isInteractive }, opts: { apply: boolean }) => { applied: boolean; reason: string }` | — | `opts.apply!==true` → `{applied:false, reason:"emit-only"}` (既定)。**`deps.isInteractive!==true` → `opts.apply=true` でも `{applied:false, reason:"non-interactive"}`** (非対話の無人適用を precondition で封鎖)。対話下でのみ gh 認証 + admin 確認 + 変更内容提示 + 人間 confirm が**全て揃って初めて** `gh api ... branches/main/protection` 実行。いずれか欠落 → 実行せず emit-only に戻す |
| `runSetup` | `(args: SetupArgs, deps) => SetupResult` | — | orchestration。phase = `args.phase` (フラグ) > `confirm(recommendPhase(detectProjectScale()))` (対話) > `0-A` (fallback)。確定 → `recordSetupState` → `planSetup` → `emitSetup` → (`applyBranchProtection` は opt-in)。**非対話 + フラグ無し → 0-A**。**invariant: `--apply-branch-protection` は対話セッションのみ有効** (非対話は emit-only 固定) |

`GhRunner` = `(args: string[]) => { ok: boolean; stdout: string }` の注入インターフェース (test=mock、**raw token 非依存** = gh の認証状態に委ねる seam)。`FsReader`/`FsWriter` は session-log の `nodeDeps` パターン (I/O 注入で純粋化)。`confirm` = 対話確認の注入 (非対話時は安全既定)。`isInteractive` = TTY/CI 判定の注入。

### §2.4 file vs GitHub-API 境界 (本機能の核心判断)

| GitHub 生成物 | solo (0-A) | team (0-B) | harness が書くファイル? | GitHub 設定/API 操作? |
|---|---|---|---|---|
| harness-check.yml / ISSUE・PR テンプレ / commitlint / escalation-stale.yml (workflow) | ✅ | ✅ | YES (`GeneratedFile`) | NO |
| CODEOWNERS (team 名注入) | ✕ | ✅ | YES (`GeneratedFile`) | NO (gh で `codeowners/errors` 検証は可) |
| Required Status Checks 登録 / 必須レビュー数=1 / branch protection | ✕ | ✅ | **NO** | **YES (`GithubAction`、gh api / rulesets)** → 既定は `setup-branch-protection.sh` 生成のみ |

「ファイルで完結する」ものを `GeneratedFile`、「GitHub 設定操作」を `GithubAction` として**型で分離**し、実装時の境界混同を構造的に防ぐ。後者は既定 emit-only、`--apply-branch-protection` + 対話下でのみ `applyBranchProtection` が実行。**commitlint の配置 (root `commitlint.config.js` vs `package.json` キー) は §9.1 A 種別と repository-structure §8 config 最小化方針が衝突しうる** → L7 impl で突合 (本書では「commitlint 設定」を A 種別 GeneratedFile として抽象保持)。

### §2.5 fail-safe + 安全フォールバック

- **検出不能 → solo (0-A)** を 3 層で一貫: `detectProjectScale` (never throws + unknown 信号) → `recommendPhase` (unknown → 0-A low) → `runSetup` (非対話+フラグ無し → 0-A)。緩い側 (solo = 強制なし) に倒すことで、検出失敗時に誤って team 設定 (branch protection) を発火させない。
- **dry-run**: `--dry-run` は生成物一覧を表示し**何も書かない** (破壊的変更ゼロ)。
- **既存ファイル保護**: 上書きは `confirm` 経由 (無断上書きしない)。
- **ガバナンス暴発防止**: branch protection 適用は `--apply-branch-protection` + 対話 + admin/auth/confirm の全充足が precondition。非対話・フラグ無しでは GitHub 設定を一切変更しない。

### §2.6 ストレージ / 配置 / hook

- 確定 phase: `.ut-tdd/state/setup.json` (gitignored runtime state、確定値の SSoT。毎回再推測しない安定化)。
- 生成物の配置 (対象 repo): `.github/` (workflow / CODEOWNERS / ISSUE_TEMPLATE / PR template) / repo root or package.json (commitlint、L7 で config 最小化方針と突合) / `scripts/setup-branch-protection.sh`。
- 本 repo のテンプレ置き場: `product/parts/templates/github/` と `docs/templates/adapter/`。テンプレ実ファイル群は `PLAN-L7-03-setup-solo-team` / `PLAN-L7-157-distribution-clean-pull` (add-impl) が `artifact_type=template` として generates・tracking する。既存プロジェクトへ harness binary だけを持ち込む場合は対象 repo にこの docs tree が存在しないため、`loadTemplates` は `BUILTIN_GITHUB_TEMPLATES` を fallback として持つ (PLAN-L7-66)。対象 repo 側の `docs/templates/github/` / `docs/templates/adapter/` が存在する場合はそれで built-in を上書きできる。adapter template には `AGENTS.md` / `CLAUDE.md` / `.claude/CLAUDE.md` / `.claude/settings.json` に加え、`.codex/config.toml` / `.codex/hooks.json` / `.claude/agents/ut-tdd-tl.md` / `.claude/commands/ut-tdd-status.md` / `.claude/commands/ut-tdd-test.md` を含める。root の開発用 `.claude` / `.codex` 状態は clean distribution から除外し、導入先には template 経由で投影する。
- hook: **無し** (setup は CLI subcommand。hook は足さない)。

## §3 ③ 単体テスト設計 (pair) — L7-unit-test-design.md §1.7

U-SETUP-001 (`detectProjectScale` never-throws / gh 失敗→unknown) / U-SETUP-002 (`recommendPhase` 純粋・team/solo/fallback 信号) / U-SETUP-003 (`planSetup` 0-A=A のみ / 0-B=A+CODEOWNERS+bp script / team 名注入) / U-SETUP-004 (`emitSetup` dry-run 非書込 / 期待ファイル書込 / token 非含。**内部 helper `renderArtifacts` の render 内容もここで被覆**) / U-SETUP-005 (`recordSetupState` signals 4 フィールド strip / token 非含 / 再読込同一) / U-SETUP-006 (`applyBranchProtection` apply≠true→emit-only / 非対話→non-interactive で gh 非実行 / 欠落→非実行) / U-SETUP-007 (`runSetup` フラグ>確認>fallback 優先順 + 非対話 apply 封鎖) / U-SETUP-009 (`planSetup` が adapter テンプレを含める) / U-SETUP-010 (`emitSetup` が brownfield 既存 adapter doc を非破壊 merge し、構造ファイルは confirm なしに上書きしない)。

**PLAN-L7-157 distribution addendum**: `buildCleanDistributionPlan(paths, tag, cleanRepo)` は R1/R2/R12/R13 の clean export contract である。既定の clean distribution repo は `unison-ai-product/UT-TDD_AGENT-HARNESS-Pack` であり、source development repo へ逆流させない。clean-repo + signed-tarball channel を emit し、Claude/Codex hook、subagent、command templates を含む LICENSE/package/src/adapter templates を含め、dogfood (`docs/plans`, `docs/design/harness`, `docs/test-design`, `.ut-tdd`) と UI (`src/web`) を除外し、required-file または denylist drift で fail-close する (U-SETUP-011)。`buildConsumerReadinessPlan(host/runtime/workspace/tag signals)` は R3/R5/R6/R8/R9/R10/R16/R17 の onboarding/readiness contract である。host を mutate せず、consumer `package.json` の `engines.node` (npm semver) と Git を正本に Node/npm + git/project-local `ut-tdd`/runtime preflight、CI self-sufficiency、rollback managed paths、tag-pin/public contracts、monorepo package-root placement、portability smoke scenarios を報告する (U-SETUP-012)。Node が missing、`engines.node` が missing/invalid、または Node version が range 外なら blocking とする。gh は GitHub setup 用 warning に留め、Claude/Codex runtime CLI が未ログインまたは未導入でも setup/readiness 自体は standalone mode の advisory として継続できる (judgment gate は人間レビュー必須として表示)。generated Claude/Codex adapter hooks は project-local `.ut-tdd/bin/ut-tdd.mjs` を invoke するため、project-local `ut-tdd` が解決できない場合 readiness は fail-close する。`checks`、`ci.requires`、`rollback.commands` は Node/npm 経路だけを提示し、Bun の check・導入案内・実行コマンドを含めない。install flow は `ut-tdd setup` 前に linked/package binary を確立しなければならない。local distribution acceptance smoke (U-SETUP-013 / AT-DIST-001) は planned clean artifact set を temporary repo に materialize するが、移行中の fixture では install/status/setup/typecheck に Bun を使う。distribution plan の実行側は `process.execPath` で Node を直接起動する。clean artifact は dogfood PLAN/design/test-design/runtime state を意図的に除外するため、source-repo full `doctor` は consumer-safe doctor profile でのみ扱う。

> **孤児 0**: §2.3 契約関数 7 本 ↔ U-SETUP-001〜007 を 1:1 被覆。`renderArtifacts` は `emitSetup` 内部 helper のため U-SETUP-004 に内包 (独立契約でない)。
> **freeze**: **G6 (機能設計凍結)** で ①(本書) ⇔ ③(L7-unit-test-design.md §1.7 U-SETUP) の pair を確定。**G7** で ①⇔②⇔③⇔④ の 4-artifact 双方向 trace を凍結。`next_pair_freeze: L7`。

## §4 既存機構との関係 (mode 検出 / session-log / agent-guard)

| | mode 検出 (detect.ts) | setup solo/team (本機能) |
|--|----------------------|--------------------------|
| 軸 | どの AI runtime が居るか (standalone/claude-only/codex-only/hybrid) | 参加規模 = solo/team (Phase 0-A/0-B) |
| 思想 | 検出して提案 (config を mode の主信号にしない) | **検出して提案 → 人間確認 → state 記録** (数で自動確定しない) |
| 確定の所在 | 実行時に毎回検出 | `.ut-tdd/state/setup.json` に**記録**して安定化 |
| 安全側 | — | 検出不能 → solo (緩い側) フォールバック |

deps 注入 (`GhRunner`/`FsReader`/`FsWriter`/`confirm`) は session-log の `nodeDeps` パターン、`gh` の有無は事前判定しない（`onPath` は撤去済み）。検出・推奨・確定は分かれている。検出の `detectProjectScale` (`src/setup/index.ts`) はローカルの CODEOWNERS を先に読み、そのあと `deps.gh(...)` を直接呼ぶ。repo の取得 (`gh api repos/{owner}/{repo}`) が失敗 (`ok:false`) したときは、`ownerType` は `unknown`、`collaborators` と `hasBranchProtection` は `null` (不明) のまま返す。repo を取得できたときは、collaborators の取得失敗は `null` のまま、branch protection の取得結果は `ok` をそのまま `hasBranchProtection` にする (取得失敗は `false` = 保護なし)。どの場合も CODEOWNERS の検出結果は保持する (never throws)。推奨の `recommendPhase` は、org 所有・collaborator 2 名以上・CODEOWNERS あり・branch protection ありのどれかで team (0-B) を返し、個人 owner かつ collaborator 1 名以下で solo (0-A) を返す。どれにも当たらない信号不足のときだけ、安全側の solo (0-A、confidence low) に倒す。確定は人間の確認を経て `.ut-tdd/state/setup.json` に記録する。

## §5 上位整合 (後段 Reverse で back-fill)

本機能の要件・境界契約は **bottom-up build → 後段 Reverse で back-fill** ([[feedback_addfeature_bottomup_reverse_backfill]]):

- **L4 external-if (PLAN-L4-04)**: GitHub 境界の DbC 契約 (file vs gh-api 境界 / emit-only 既定 / 適用の人間サインオフ前提) を external-if.md へ back-fill。
- **§6.5 Phase 0-A/0-B**: `ut-tdd setup` の solo/team 出し分けが §6.5 の 2-stage と整合することを正本側に明記 (§10.1 受入条件 `setup --dry-run` と接続)。
- **L3 要件 (FR/AC)**: 参加規模検出 + 提案/確認/記録 + GitHub 設定出し分けの振る舞いを既存 FR 拡張で吸収 (新 FR は Reverse で要否判断、fr-registry-audit を壊さない)。
- **§6 用語 (Phase 0-A/0-B / 参加規模検出 / emit-only)**: L0 §10 用語集へ back-merge (§G.9、導入層 L6)。
- **認可・本番影響の境界**: branch protection 適用は人間サインオフ前提 (CLAUDE.md エスカレーション境界)。仕組み化 (precondition で非対話封鎖) を §8.6 失敗→仕組みループの一部として確定。

**Pack sync addendum**: `buildPackSyncPlan(exportPlan, sourcePaths, stagingDir, branch)` は clean export の artifact set だけを Pack repo staging clone へ反映するための非破壊計画である。`distribution sync-plan --json` は `sourcePath -> artifactPath` のコピー計画、Pack repo/branch、`git status`/commit/tag/push の human-approved command list、denylist/required-file check を emit するが、clone/copy/commit/push/release は実行しない。`distribution sync-stage --json` は同じ artifact set をローカル staging directory に materialize し、`unmanagedExistingPaths` を検出するが、既存余剰ファイルの prune や remote mutation はしない。`docs/skills/*` は Pack artifact では root `skills/*` に写像し、dogfood PLAN/design/test-design/runtime DB/UI は copyPlan/stage へ入れない。Pack repo への remote mutation、署名 tarball、GitHub release は PO 承認後の外部操作として `release-plan` と分離する。

## §6 project-local wrapper 契約

1台のPCに複数の consumer project が同居する前提では、global `bun link` / global `ut-tdd` を hook の正本にしない。`ut-tdd setup` は各 project に project-local の `.ut-tdd/bin/ut-tdd.mjs` だけを投影する（旧 `.ut-tdd/bin/run-bun.ts` は撤去済み）。Claude hook は Node.js 22.18 以上の無フラグ TypeScript execution を使う `node` exec-form で、`.ut-tdd/bin/ut-tdd.mjs` と hook 固有 subcommand を argv として直接渡す。Codex hook は文字列 serializer の能力境界により従来形式を維持する。wrapper は `process.execPath` で project root の `node_modules/ut-tdd/src/cli.ts`、次に setup を実行した harness checkout の `src/cli.ts` を直接起動し、shell や別ランタイムを経由しない。`.cmd`・shell・bare global fallback は使用せず、entrypoint が無ければ exit 127 で fail-close する。

不変条件:

- project ごとの tag pin / devDependency を優先し、同一PC上の他 project の harness version と衝突しない。
- hook command は repo-local `.ut-tdd/bin/ut-tdd.mjs` を経由し、consumer の PATH に bare `ut-tdd` が無くても project-local binary または setup 元 harness checkout で動く。
- Node.js >=22.18 は Claude/Codex adapter と project-local wrapper の無フラグ TypeScript execution に必要である。生成 consumer の hook 実行に Bun は要求せず、UT-TDD harness binary は project dependency として解決する。
- rollback 対象には `.ut-tdd/bin/ut-tdd.mjs` を含め、managed adapter と同じく再 setup で復元できる。

## §7 fresh-consumer setup-smoke 契約

L6 contract marker: `runDoctor(input: DoctorOptions) => LintResult` は consumer setup smoke の unit-test-granularity contract である。DbC pre は `setupSmoke === true` のとき dogfood PLAN/design/test-design を要求しないこと、post は project-local wrapper と Claude/Codex adapter hook の存在・JSON parse・portable command を検査すること、oracle は U-SETUP-014 とする。

`--setup-smoke` は `.ut-tdd/bin/ut-tdd.mjs`、adapter docs/config、Claude/Codex hook JSON、Claude/Codex の `agent-guard` / `work-guard` / session lifecycle、Claude `subagent-stop`、および `$CLAUDE_PROJECT_DIR` / global `.codex` 非依存を fail-close で確認する。`emitSetup` の template 解決は `COMMON_FILES.file.path` から `COMMON_FILES.template` を正本として引き、未登録 adapter file が `common/<basename>` に落ちて空ファイルになることを禁止する。
consumer に投影する adapter docs/commands は `ut-tdd doctor --profile consumer-setup-smoke` を既定の health check として案内し、full `ut-tdd doctor` は PLAN/design/test-design を持つ source/governance repository 用として明示する。

## §8 update-check advisory 契約 (PLAN-L7-362 back-fill)

L6 contract marker: `checkForUpdate(deps: UpdateCheckDeps) => UpdateCheckResult` (`src/setup/update-check.ts`) は導入済み consumer への新 release 通知の unit-test-granularity contract である。DbC pre は無し (**never throws**、全経路 fail-open)、post は `checked=false` のとき `updateAvailable=false` かつ `detail` に fail-open 理由が入ること、oracle は U-UPDCHK-001〜020 とする。

不変条件:

- **advisory であって gate ではない**: remote 不達 / release tag 無し / package.json 欠落のいずれでも throw せず、status / doctor の exit code に影響しない。`UT_TDD_SKIP_UPDATE_CHECK=1` または `CI=true` は remote 問い合わせ自体を止める opt-out (CI / テスト決定論用) で、表示は fail-open と同じ沈黙形。
- **基準は harness checkout であって consumer cwd ではない**: 投影導入では cwd の package.json / origin が利用者自身のプロジェクトを指すため、local version はモジュール位置から解決した harness root の package.json から読む。CLI `--version` の表示元は source checkout ではこれと同一だが、sealed consumer では `dev/docs/design/harness/L6-function-design/cli-version-identity.md` (Issue #867) が置き換える。
- **remote の正は明示 override または harness root package.json の `repository.url`** (TL review 所見1): `UT_TDD_UPDATE_CHECK_REMOTE` は fork / mirror / private Pack channel 用の明示 override で、未設定時は `repository.url` を使う。node_modules 配下へベンダリング導入された harness root は自身の `.git` を持たず、remote 名 `origin` は上位 (consumer 自身) の `.git` から誤って解決される。remote 名 `origin` への fallback は harness root 自身が `.git` を持つ場合に限り、どちらも無ければ advisory 沈黙 (consumer の origin を読まない)。`git ls-remote --tags <remote>` は認証不要・timeout 付き。
- **TTL 24h キャッシュ**: 結果を harness root 側 `.ut-tdd/state/update-check.json` に remote キー付きで保存し、TTL 内かつ remote 一致のときだけ remote へ問い合わせない。壊れた cache は missing 扱い。remote 失敗時はキャッシュを書かず次回再試行する。
- **表示面は `ut-tdd status` の additive 行**: text は `update:` の 1 行、`--json` は `update` フィールドを additive 付加する (既存フィールド不変、A-138 ITEM-1 / IMP-139 の前例)。CLI 配線は U-UPDCHK-015/016 が固定する。
- 人間向けの push 通知経路 (GitHub Watch → Custom → Releases) は doc 契約 (setup-guide §4 / README) とし、機構側はこれを代替しない。

## 2026-07-22 consumer hook の shell-free executable+argv 契約 (Issue #123)

setup が生成する Claude hook は、意味論正本 `HookInvocation { executable, args }` (`args` は argv) から
`{ type: "command", command: executable, args: argv }` へ serialize する。project-local wrapper を
Claudeで使う hook の意味論は `executable="node"`、`argv[0]=".ut-tdd/bin/ut-tdd.mjs"`、残りを hook 固有
subcommand とする。`.ut-tdd/bin/run-bun.ts` は存在せず、`command` に argv、quote、redirect、pipe、`&&` 等を埋め込んではならない。
Windows では wrapper の子プロセス起動に `windowsHide: true` を指定する。
consumer template と built-in template は同じ materializer を使う。

Codex hook は同じ `HookInvocation` を入力にするが、Codex の構造化 `args` capability が実証されるまで
Claude serializer を流用しない。Codex 固有 serializer と doctor policy を独立させ、Claude の
shell-free 化を理由に Codex config schema を推測で変更しない。setup preview、実生成物、clean Pack
fixture のすべてで Claude 6 hook の exec form と argv 完全一致を `U-HOOKEXEC-003..006` が検証する。

## 2026-11-04 consumer CI workflow の fail-close 化と guard 範囲導出 (Issue #1522 / #1523)

setup が `.github/workflows/harness-check.yml` として生成する consumer CI には欠陥が 2 つあった (consumer の実運用で観測)。
(#1522) consumer は runtime を commit しないため CI の checkout に `.ut-tdd/runtime/activation/active.json` が無く、
workflow は notice を出して全 harness step を `hashFiles(...)` で飛ばし、検査 0 件で green になる。
(#1523) `actions/checkout` の既定が shallow で、guard へ渡す `git log -n 20` は pull_request イベントでは
GitHub の合成 merge commit 1 件だけになり、guard が `Merge` で始まる subject を飛ばすため PR の実 commit が検査されない。

契約 (control 決定済み)。

1. **activation 不在は fail-close**。生成 workflow は activation が無いとき `::error::` を出して非 0 で終了する。
   notice して成功する経路を持たない。harness step を `hashFiles(...)` で条件付けしない。
2. **runtime は CI で Pack release から導入する**。標準 step として、pin した version の release asset を取得し、
   `setup --consumer-runtime-release <dir> --expected-consumer-digest <digest>` を実行する。
   version と digest は workflow 先頭の **単一の `env:` block だけ**に置く (他の step へ値を複製しない)。
   setup 後に `git status --porcelain` が空でなければ job を fail させる。
3. **再実行時の再生成規則**。setup はこのファイルを丸ごと書き直すが、既存ファイルの `env:` block の version / digest が
   あればその値を保持して書き戻す。consumer が pin を上げても setup の再実行で巻き戻らない。block が無い初回だけ
   既定値を書く。env block 以外の consumer 編集は保持しない。
   `--consumer-runtime-release` で導入・版上げしたときは、導入した Release の version / digest を env block に書く
   (値だけを替える)。既存の CI がより新しい version を指していれば残す。
   **利用者が消した任意の生成物は作り直さない**。`ut-tdd.project.json` が HEAD に commit 済みで、生成 workflow が既にある
   (= 導入結果を commit 済みの) repo では、setup は無い生成物を作らず、notice に一覧を出す。最初の commit に含めなかった
   場合も同じ扱いにする。作り直すのは、`doctor --setup-smoke` が必須とする file、生成 workflow、team 用 (category B) だけで、
   必須の file が消えていれば 2 の差分検査が fail する (検査は緩めない)。版上げと同版再実行は
   `consumer-runtime-update.md` §3.3 に従う。
   **`.gitignore` の管理範囲** (`# UT-TDD:skill-assets:start` から `end` まで) は `.ut-tdd/*`、`!.ut-tdd/overrides/`、
   `!.ut-tdd/memory/` の 3 行とする。runtime と状態は差分に出さず、導入先が書いて共有する 2 つは除外しない。差し替えは
   `.ut-tdd/overrides/` の file で行う (`consumer-overrides.md` §2)。共有 memory は「共有済み」が origin への到達で
   (`memory.md` §3)、ignore した file は `memory-sync` の母集団に入らない (`workspace-visibility.md`)。`.ut-tdd/` と
   親ごと除外すると否定の行で戻せないので `.ut-tdd/*` で書く。canary.14〜16 が書いた管理範囲 (`.ut-tdd/assets/`) は、
   範囲の中身を置き換える。範囲の外の利用者の行は変えない。
4. **checkout は `fetch-depth: 0`**。生成 workflow の `actions/checkout` に指定する。
5. **branch-type guard の範囲導出** (guard 仕様の正本は本節。L4 `architecture.md` の github 行は責務の要約のみ)。
   `github guard` は `--base-ref` から自分で `git log --format=%s <base>..HEAD` を実行して commit subject を得る。
   caller が渡すファイルを範囲の根拠にしない。`<base>` は `origin/<base-ref>` を優先し、無ければ `<base-ref>` を使う。
   範囲が解決できない (ref 不在) 場合は fail-close とする。
   `Merge` で始まる subject の skip は commit subject にだけ適用し、PR title には適用しない。
   生成 workflow は `--commit-file` を渡さず、`git log` の事前ファイル化もしない。`--commit-file` option は
   後方互換のため残し、指定された場合に限りその内容を commit subject として使う (範囲導出より優先)。
   本体の `.github/workflows/harness-check.yml` も同じ guard を `git log --format=%s -n 20` と `--commit-file` で呼び、その形を
   `src/lint/github-ci-policy.ts` が固定している。本体の checkout は `fetch-depth: 0` だが、`-n 20` は PR の範囲ではなく直近 20 件を見るので、
   PR の commit が 20 件を超えると漏れ、main 側の commit を混ぜる。実装 PR は本体の workflow と CI policy も同じ呼び方 (`--base-ref` から範囲を導出し、`--commit-file` を渡さない) に揃える。

L7 test oracle (正式な `U-CICONS-001..018` と、昇格前の `CANDIDATE-U-CICONS-019`・`020`) は `dev/docs/test-design/harness/L7-unit/L7-consumer-ci-workflow-test-design.md` に定義する。

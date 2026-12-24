---
layer: L4
owner: PM
sub_doc: external-if
status: confirmed
pair_artifact: dev/docs/test-design/harness/L10-system/L10-system-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
related_br: dev/docs/design/harness/L1-requirements/business-requirements.md
next_pair_freeze: L9
plan: docs/plans/PLAN-L4-04-external-if.md
v2_import: docs/migration/v2-import-ledger.md
---

> **SSoT 参照**: 方式 (adapter 隔離) = [architecture.md](architecture.md) §6 / 構造 = [data.md](data.md) / 様式 = DbC (Meyer、境界 invariant) + 外部設計 (IPA 共通フレーム) ([document-system-map](../../../governance/document-system-map.md) §3)。本 doc は外部境界の **what/形状** を担い、how/詳細契約は L5 D-API に委ねる (IMP-018)。
>
> **用語更新 (G.9) / 機能要求更新 (G.10) の所在**: per-工程 delta は生成元 [PLAN-L4-04](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/blob/2126ce73acad9a3a1ad7501d762578979cecd91b/docs/plans/PLAN-L4-04-external-if.md) の §6/§7 に記録。
> **V-pair**: `pair_artifact = L10-system-test-design.md` は L4 sub-doc 群の集合 pair (PLAN-L4-00-master 経由)。
> **⚠ 人間確認事項**: 認証・認可・本番影響・秘密情報の扱いは本 doc で**確定しない** (禁止事項)。設計方針の記述に留め、確定は PO 承認を要する (§5)。

# UT-TDD Agent Harness — L4 基本設計: 外部インターフェース設計 (External-IF)

harness が依存する外部 service との**境界契約**を Design by Contract で定義する (PLAN-L4-04-external-if)。外部 service 起動は architecture.md §6 の通り runtime adapter に隔離し、core は正規化 intent のみ発行する。

## §1 外部 service 棚卸し

| service | 関係 | 用途 | 実現 FR |
|---|---|---|---|
| **Claude (Code)** | harness ⇄ (相互) | AI 実装エージェント runtime。**harness は Claude Code 内に hook として常駐** (host runtime)。**契約プラン (月額) 認証は Claude Code 自身が管理、harness は API key を持たない** | FR-09 / FR-L1-42 |
| **Codex** | harness → 呼ぶ | AI 実装エージェント runtime (委譲先 SE/PE)。**`codex exec` CLI を subprocess 起動** (`ut-tdd codex` 導線)。**契約プラン認証は `codex login` が自己管理、harness は API key を渡さない** | FR-L1-42 |
| **GitHub** | harness → 呼ぶ | VCS (PR / branch protection) | FR-17 |
| **GitHub Actions** | harness → 呼ぶ | CI で gate 再実行 | FR-17 |
| **Sentry** | harness ← 観測される | 本番エラー観測 (Incident trigger) | FR-16 (経由で FR-L1-20 観測記録、間接) |
| **Uptime Robot** | harness ← 観測される | 可用性監視 (SLO trigger) | FR-16 (Incident trigger、観測は FR-L1-20 経路) |
| **Dependabot** | harness ← 通知される | 依存脆弱性通知 | (NFR security 経路) |

> **⚠ 前提 (CLAUDE.md)**: Claude Code / Codex は **API 直叩きではなく契約プラン (月額) + CLI / hook** で利用する。harness が管理するのは **CLI 起動 + hook** であって AI provider の API/SDK/key ではない。本 doc の AI runtime 境界はこの前提に立つ (§3/§5/§6)。
> **内部資産 fs は外部 service でない (A-90)**: `.claude/agents/*.md` (roster 正本) / `docs/skills/**/*.md` (skill 正本) は **external-if の対象外 (internal resource)**。外部 service ではなくローカル fs 読取であり、§2 (f) で境界扱いを明示する。

## §2 境界カテゴリ定義

| カテゴリ | 含む service | adapter 隔離 (architecture §6) |
|---|---|---|
| **(a) AI runtime 境界** | Claude / Codex | **runtime adapter** (core は intent のみ、provider 固有を吸収) |
| **(b) VCS・CI 境界** | GitHub / Actions | CI 配線 (`.github/workflows/`)、gate 再実行 |
| **(c) 観測・監視境界** | Sentry / Uptime Robot | inbound trigger (harness が webhook/alert を受ける) |
| **(d) 依存管理境界** | Dependabot | inbound 通知 (PR / alert) |
| **(e) local↔Web 境界 (将来、IMP-031)** | 画面 (14 screen) + DB を載せる Web サーバ | **現状なし** (file-based local、ネットワーク非依存)。画面+DB をサーバ側に配置する Phase B / multi-team 時に **local harness ↔ Web サーバ間のネットワーク通信境界**が新設される。[ADR-003](../../../../../docs/adr/ADR-003-runtime-adapter-boundary-subscription-cli.md) adapter 方針の延長で設計 |
| **(f) 内部資産 fs 境界 (A-90、内部資産増分の整合宣言)** | `.claude/agents/*.md` (roster 正本) / `docs/skills/**/*.md` (skill 正本) | **external-if 対象外 (internal resource)**。外部 service ではなくローカル fs 読取で、**adapter 隔離なし** — roster/skills module の `loadX()` 端点に隔離 (architecture §6、fs は副作用端点)。state は持たず scan-on-demand で in-memory 構築 (data.md §1/§8、ADR-004)。本行は「内部資産が外部境界でない」ことの**明示宣言** (cross-sub-doc 沈黙 gap を解消) |
| **(g) CLI user boundary (PLAN-REVERSE-395)** | `ut-tdd` top-level / subcommand surface | 外部 service ではなく人間・hook・CI から呼ばれる product boundary。`src/cli.ts` の commander surface を as-is 復元し、公開コマンド体系、`--json` 出力、終了コード規約、help/completion 入力を L4 境界として固定する。CLI コマンド一覧は L6 `buildCommandCatalog` / L7 CLI surface tests へ降下し、検出系が存在しない command path を創作してはいけない。 |

## §3 各境界の DbC 契約 (precondition / postcondition / invariant)

| 境界 | Precondition (前提) | Postcondition (保証) | Invariant (不変) |
|---|---|---|---|
| **(a) AI runtime** | agent-guard 通過 (model 明示必須、#1002) + 契約プラン CLI が認証済 (Claude Code 常駐 / `codex login` 済) | 呼び出し記録が `.ut-tdd/audit/` に append (invocation_log) | **API 直叩きでなく契約プラン CLI/hook 経由のみ** (CLAUDE.md)。core は provider SDK/API/key に依存しない (adapter = CLI subprocess + hook、ADR-001) |
| **(b) VCS・CI** | ローカル gate 証跡が存在 | CI 側 gate 再実行結果がローカルと一致 (NFR-13 dev-local+CI 整合) | branch protection は gate pass を必須化、bypass は Incident のみ (FR-17) |
| **(c) 観測・監視** | (inbound) alert payload が schema 準拠 | Incident mode 自動 routing trigger (FR-08/16) | 観測は記録のみ、harness の判定ロジックに副作用を直接与えない (mode routing 経由) |
| **(d) 依存管理** | (inbound) Dependabot PR/alert | security NFR 経路で triage (人間トリアージ) | 自動マージしない (人間確認、禁止事項) |
| **(g) CLI user boundary** | `ut-tdd` は repository root で実行され、`src/cli.ts` の commander catalog に存在する command path のみを受け付ける。機械利用は原則 `--json` を持つ command を選ぶ。 | 成功時は exit 0、hard gate / validation failure は exit 1、明示 block 系 guard は exit 2 を返す。text 出力は人間向け、JSON 出力は automation 向けに分離する。 | CLI surface の正本は実装先行の `src/cli.ts` を Reverse で L4/L6 へ back-fill したもの。AGENTS/CLAUDE の Canonical Commands は代表導線であり、全 command catalog の代替正本ではない。 |

> Precondition/Postcondition の**詳細**(引数型・エラー型・リトライ・タイムアウト) は L5 D-API で確定 (§7 粒度境界)。

> **`ut-tdd setup` の GitHub 設定境界 (PLAN-L6-05/L7-03、REVERSE-04 back-fill)**: solo/team で出し分ける GitHub 設定のうち **ファイル** (CODEOWNERS / `.github/workflows/` / ISSUE・PR テンプレ / commitlint) は harness が emit する (`GeneratedFile`)。**GitHub 設定操作** (branch protection / Required Status Checks / 必須レビュー数) はファイルで完結せず gh-api 操作 (`GithubAction`) であり、**既定は emit-only** (`dev/scripts/setup-branch-protection.sh` 生成のみ、適用は admin 人間サインオフ = 認可・本番影響境界、CLAUDE.md エスカレーション境界)。`--apply-branch-protection` + 対話セッション下でのみ gh 経由適用 (非対話は precondition で封鎖)。**harness core は token を保持しない** (§5 GitHub 認証 = gh CLI 委譲)。参加規模検出も gh の認証状態に委ね token を読まない。

## §4 失敗時の振る舞い (fail-close / degradation)

| 境界 | 外部 service 不在・エラー時 |
|---|---|
| **AI runtime** | Codex 不在・Claude 存在 → `claude-only` / **Claude 不在・Codex 存在 → `codex-only`** / Claude・Codex 双方不在 → `standalone` (検証のみ、AI 委譲なし)。架空 fallback を通常導線にしない (禁止事項)。4 execution mode の review tier 縮退は function §3.6 と整合 (silent fallback 禁止、不在を明示記録) |
| **VCS・CI** | GitHub 不在 → ローカル gate のみで継続 (CI は branch protection でのみ必須)。CI fail → PR block (fail-close) |
| **観測・監視** | Sentry/Uptime Robot 不在 → Incident 自動 trigger が無効化されるのみ、手動 `ut-tdd incident open` は機能継続 |
| **依存管理** | Dependabot 不在 → security 通知が手動 (`ut-tdd doctor` の依存検出で代替) |
| **CLI user boundary** | 未定義 command / 必須 option 欠落 / gate failure は非 0 exit で停止する。`--json` を持つ command は automation が parse 可能な JSON を返し、text 出力を機械正本にしない。shell completion はこの command catalog を利用し、存在しない subcommand を補完候補に出さない。 |

> **原則** (architecture.md fail-close + 禁止事項): 外部 provider SDK / 認証情報を前提にした fallback を**通常導線として追加しない**。外部不在でも core 機能 (検証・gate・trace) は file-based state で動作する。

## §5 秘密情報・認証境界 (⚠ 人間確認事項、確定しない)

> **大原則 (CLAUDE.md)**: AI runtime (Claude/Codex) は **契約プラン (月額) + CLI/hook** で利用し、**API 直叩きをしない**。したがって harness は **AI provider の API key を一切保持・授受しない**。AI runtime の「認証」は各 CLI の契約ログインが自己管理する harness 外の関心事である。

| 項目 | 設計方針 |
|---|---|
| **Claude Code 認証** | Claude **契約プラン (月額)** のログインを **Claude Code 自身が管理**。harness は Claude Code 内に hook 常駐するだけで認証情報を持たない。**API key なし** |
| **Codex 認証** | Codex **契約プラン**のログイン (`codex login`) を **Codex CLI 自身が管理**。harness は `codex exec` を subprocess 起動するだけ。**API key を渡さない** |
| GitHub 認証 | `gh` CLI のログイン (契約/PAT は gh が管理) / CI は Actions secrets。harness core は token を保持しない |
| 観測・依存 (Sentry/Uptime/Dependabot) | inbound (向こうから webhook/通知)。読取 token が要る場合のみ env 経由 (`.env` gitignore)、**doc/example に具体値を書かない** (禁止事項) |
| 認証・認可・本番影響 | **人間確認なしに仕様確定しない** (禁止事項) |

> 本 §5 は方針記述。**AI runtime は API key 管理が不要 (契約プラン CLI 自己認証) なので harness の認証関心はほぼ消える**。残るのは GitHub (gh 自己ログイン) と観測系 inbound token のみで、確定は L5 + PO レビュー。

## §6 runtime adapter 境界 (architecture §6 連動)

```
core (正規化 intent: "reviewer を呼べ" / "worker に委譲")
  │  (provider 非依存、API/SDK 直依存禁止)
  ▼
runtime adapter  ← provider 固有の起動方式を吸収:
  │                ・Claude = Claude Code の Agent tool / hook (host 常駐、契約プラン自己認証)
  │                ・Codex  = `codex exec` CLI subprocess (`codex login` 自己認証)
  │                ・GitHub = `gh` CLI
  ▼
AI runtime / 外部ツール (Claude Code / Codex CLI / gh ...)  ← いずれも契約プラン or CLI 自己認証、harness は API key を持たない
```

| 層 | 責務 | 依存 |
|---|---|---|
| **core** | 正規化 intent 発行 + agent-guard 判定 | schema のみ (architecture §3 一方向) |
| **adapter** | provider 固有の**起動方式** (CLI subprocess / Claude Code Agent・hook) + エラー変換。**API key は扱わない** (契約プラン CLI が自己認証) | CLI / hook (隔離、SDK/API 非依存) |
| **AI runtime / 外部ツール** | 実行 (契約プラン or CLI 自己認証) | — |

> adapter 層は architecture.md §6「依存隔離」の具体化。adapter を差し替えれば provider 切替可 (Claude↔Codex、FR-L1-42 provider 引継ぎの基盤)。

## §7 what/形状 ↔ L5 D-API 粒度境界 (IMP-018)

二重定義回避のための責務分界。

| 観点 | 本 doc (external-if、L4) | L5 D-API (詳細契約) |
|---|---|---|
| 粒度 | **what / 形状** (どの service の何の操作、方向、pre/post の概要) | **how** (引数型・戻り値型・エラー型・リトライ/タイムアウト・冪等性) |
| 例 (AI runtime) | 「agent-guard 通過後に worker intent を adapter 経由で発行」 | `invokeWorker(intent: WorkerIntent): Promise<Result>` の zod schema + エラー分類 |
| 例 (CI) | 「ローカル gate 証跡を CI が再検証」 | `.github/workflows/ut-tdd-gate.yml` の job 定義 + 終了コード契約 |
| DbC 記述 | invariant 中心 (境界で常に真) | precondition/postcondition の docstring (edge 5-8、IMP-014) |

## §8 carry → L5 詳細設計 / L7 単体テスト

- 各境界の**詳細契約** (引数/戻り値/エラー型) = L5 D-API (IMP-018 の how 側)
- adapter 層の**実装** (Claude subagent 起動 / Codex CLI / gh wrapper) = L7 runtime adapter 実装
- **認証・秘密管理方式の確定** = L5 + security 監査 + PO 承認 (§5、人間確認必須)
- 観測境界 (Sentry/Uptime → Incident trigger) の payload schema = L5 D-CONTRACT
- provider 引継ぎ (FR-L1-42) の context+budget 連携 = `provider-handover.v1` package (`ut-tdd handover provider export/status`, `.ut-tdd/handover/provider/`)
- **function.md §8 も参照** (mode-routing.yaml / gate-checks.yaml の DSL schema = L5 D-CONTRACT carry を含む。本 doc §8 と function.md §8 で carry 先が相補的)
- **CLI user boundary (PLAN-REVERSE-395)**: top-level command catalog、subcommand path、`--json` 有無、終了コード分類は L6 `buildCommandCatalog` / L7 CLI surface tests へ降下する。`PLAN-L6-64` の shell completion はこの as-is catalog を入力とし、completion 側で command path を再発明しない。

## §9 CLI shell completion 契約 (CLI user boundary の詳細、未実装)

> 移行元: `plans-archive-20261102:docs/plans/PLAN-L6-64-cli-shell-completion.md` (issue #648)。実装の所有は `plans-archive-20261102:docs/plans/PLAN-L7-449-cli-shell-completion-impl.md` (draft)。2026-10-13 時点で `src/cli.ts` に `completion` command は存在しない。本節は **未実装の計画契約** である。

§2 (g) / §4 の不変条件 (completion は command catalog を入力とし、存在しない subcommand を候補に出さない) を前提に、次を固定する。

### §9.1 対象シェル (PO 採択 2026-07-13)

- 採択: **PowerShell のみ・動的方式**。`Register-ArgumentCompleter -CommandName ut-tdd` で登録し、候補は実行時に CLI へ問い合わせる。
- bash (P1) / zsh (P2、bashcompinit 経由) は対象外。需要が観測された時点で別 PLAN で扱う。
- 却下案と理由: PS+bash+zsh 一括 = 需要の裏付けが薄い段階で約 3 倍の先行投資。静的生成 = build 時に焼き込んだ候補と `src/cli.ts` が乖離する二重管理 (PLAN-REVERSE-395 が警告する SSoT drift)。機能見送り = CLI の利用体験価値を認め最小投資で提供する。

### §9.2 コマンド契約 (未実装)

- `ut-tdd completion powershell`: PowerShell 用ローダースクリプトを stdout へ出す。スクリプトは候補列挙ロジックを持たず、`ut-tdd completion --list` を呼び返すだけのブリッジとする。
- `ut-tdd completion --list [--cursor <n>] -- <token...>`:
  - 入力はシェル側で tokenize 済みの argv (`--` 以降の token 列)。単一文字列は受けない (引用符・空白の解釈はシェル側 completer の責務)。PowerShell 側は `$commandAst` から token 列を作る。
  - 補完対象は `--cursor` (0-based token index) の token、省略時は最終 token。
  - cursor token を prefix として commander tree 上の当該階層の子コマンド名 / フラグ名を prefix filtering し、行区切りで返す。空文字列なら当該階層の全子要素を返す。
  - 候補は登録済み command path / フラグの部分集合に限る。
- 終了コード: 未対応シェル指定は exit 1 (§3 (g) の validation failure)。**`--list` は不正・欠落した文脈でも exit 0 + 空候補** とし、これは §3 (g) の「必須入力欠落は exit 1」への明示的な例外である (呼び出し元は補完スクリプトであり、非 0 終了はシェルの補完体験を壊すため)。
- 候補源: commander `program.commands` を再帰 walk する extractor を新設し、completion と `buildCommandCatalog` が同じ commander tree を共有する。catalog entry の必須 metadata は command path、flags (名前と引数有無)、description、`--json` 対応有無、exit profile、registrar family。path だけの縮退出力は不可。
- 非機能: `--list` は `.ut-tdd/` state 読み込みや DB open をしない軽量な早期分岐を持つ (レイテンシは Node 起動 + tree walk に限る)。
- 単体 oracle (L7 降下時): extractor 出力と commander 登録の一致 + 必須 metadata 全件存在 / 候補の部分集合性 / 正例 3 件 (空文脈 → `status`・`doctor`・`plan` を含む非空集合、`plan` 階層 → `lint` を含む、prefix `doc` → `doctor` を含み不一致候補を含まない) / 上記終了コード (例外を含む負系)。常に空集合を返す実装は正例 oracle で落ちる。

## §10 GitHub 運用 policy (VCS・CI 境界の詳細、PO 採択 2026-07-17)

> 移行元: `plans-archive-20261102:docs/plans/PLAN-L7-451-github-ops-phase1-visibility-and-policy.md` (issue #648)。実装: `src/github/{job-summary,pr-trace,repository-policy}.ts`、`src/cli.ts` の `github summary|pr|policy`、`dev/docs/governance/github-repository-policy.yaml`、`.github/ISSUE_TEMPLATE/`。

§2 (b) / §3 (b) の VCS・CI 境界について、採択済みの運用 policy と CLI 面を固定する。

### §10.1 repository policy (Rulesets 段階適用)

- authoring source は `dev/docs/governance/github-repository-policy.yaml`。GitHub 側の Rulesets / branch protection は適用先であり正本ではない。
- 採択内容: required status check は集約 `harness-check` 1 本、`main` の force push 禁止、branch 削除禁止、bypass actor は repository admin (PO) のみ。approval 系 (required approvals / stale approval dismissal / conversation resolution) は solo 運用で自己ブロックになるため適用しない。provider 独立性の証明は GitHub approval ではなく UT-TDD review receipt が担う。
- 適用操作は PO の gh 認証で行う別手順。harness の CLI は read-only に留める。
- `ut-tdd github policy inspect`: 現物の Rulesets を取得して表示する。gh / 外部障害は exit 3。
- `ut-tdd github policy diff`: authoring source と現物の乖離を finding (`github-required-check-missing` / `github-force-push-enabled` / `github-branch-deletion-enabled` / `github-approval-rule-unexpected` / `github-approval-rule-missing`) として列挙する。一致 exit 0、乖離 exit 1、authoring source の読込・parse 失敗 exit 1、gh / 外部障害 exit 3 (判定を偽装しない)。`--observed-file` で観測 JSON を与えられる。
- 現行実装の制約: `bypass_actors` は parse されるが diff の検査対象ではない (bypass actor の乖離は finding にならない)。

### §10.2 不採用の決定

- GitHub App、Check Run、PR 固定ステータスコメントは作らない (鍵管理コストに見合わない)。可視化は read-only の Job Summary で賄う。
- merge queue / `merge_group` と、Actions への write 権限拡大は採らない。
- CI 相当の検証はハーネス自前を正とし、GitHub Actions への依存は既存 `harness-check` の枠内に留める。

### §10.3 ジョブの要約出力

- `ut-tdd github summary` は harness.db の `gate_runs` から読んだ gate matrix (gate_id ごとの最新観測)・notes・失敗 gate の next action を markdown で stdout へ出し、workflow が `>> "$GITHUB_STEP_SUMMARY"` で追記する (`src/github/job-summary.ts:16-74`)。failed tests と doctor 所見は出力しない。
- 表示は projection であって判定正本ではない。生成失敗でも exit 0 で degrade し、CI を summary 失敗で red にしない。

### §10.4 PR 本文の型付き追跡ブロック (`ut-tdd:trace/v2`)

- PR body に hidden block `<!-- ut-tdd:trace/v2 ... -->` を置く。必須キー: `route_mode` / `subject_head` / `base_sha` / `issue_number`。任意キー: `episode_id` / `admission_receipt_digest` / `review_receipt_digest`。
- `ut-tdd github pr render` が block を生成する (手入力しない)。`ut-tdd github pr validate --body-file <path>` は block 欠落・重複・不正行・未知キー・キー重複・必須キー欠落・値不正を finding とし exit 1 で fail-close する。`plan_id` と `plan_revision` は v2 の語彙に含めず、`plan_id` は未知キーとして扱う。
- v1 の過去の PR 本文は検証し直さない。S4 の trace 語彙と `github pr render` の PLAN option 撤去は、`dev/docs/design/harness/L6-function-design/plan-mechanism-retirement.md` §5.2 と `dev/docs/test-design/harness/L7-unit/L7-plan-mechanism-retirement-test-design.md` `U-PLANRET-006` / `U-PLANRET-014` に従う。

### §10.5 Issue の入力フォーム

- `.github/ISSUE_TEMPLATE/` に recovery / reverse / redesign / incident / nfr-failure の 5 form を置き、`config.yml` で blank issue を禁止する。通常 Forward は Issue 化しない。
- 5 form 共通の必須項目は hierarchy role / parent issue / closure condition / observed state / observed HEAD / evidence / reason code / drive model / reentry target である。Recovery / Reverse / Redesign は必須 `origin_issue` に canonical GitHub Issue URL (`https://github.com/<owner>/<repo>/issues/<number>`) を入力する。これは由来の参照であり、必須 `parent_issue` と GitHub の親子関係とは別である。`origin_plan` と `origin_revision` の旧入力欄は、任意欄も含めて5 form から削除する。Incident と NFR failure に origin 欄はなく、NFR failure は NFR ID を必須とする。5 form すべてで `reentry_target` は必須とし、label は `Reentry target (Forward 再合流先 Issue / layer)` として Forward へ戻る Issue URL または layer を案内する。Recovery / Reverse / Redesign / Incident / NFR failure の各 form 先頭にある旧 PLAN-L7 / PLAN-L6 案内コメントを撤去する (`.github/ISSUE_TEMPLATE/*.yml`)。form の label / description / placeholder / 先頭コメントに PLAN ID や PLAN への入力案内を残さない。Issue form の `required` は空欄を防ぐが、origin URL の形式や参照先 Issue の実在を検証しない。

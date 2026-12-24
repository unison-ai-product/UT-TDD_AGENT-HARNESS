---
layer: L4
owner: PM (codex)
sub_doc: architecture
status: confirmed
pair_artifact: dev/docs/test-design/harness/L10-system/L10-repository-placement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L9
plan: pending (PLAN-L4-35 は issue 596 の ledger 取り込み後に plan draft で起票する)
---

# UT-TDD Agent Harness — L4 基本設計: リポジトリの置き場所 (Repository Placement)

本書は、リポジトリの**どこに何を置くか**と、それを**守らせる仕組み**の設計正本である。対象は次の 4 つ。

- 3 区分の分離 (システム / HARNESS 部品 / 自己開発)
- 置き場所の registry
- 書き込み時の guard
- 巡回 (patrol)

あわせて、この repo 自身を consumer として運用する「内部デプロイ」を定める。

現行のツリーの正本は `dev/docs/governance/repository-structure.md` である。本書は**目標の構造と移行の契約**を定める。§8 の切り替えが完了した時点で、`dev/docs/governance/repository-structure.md` を本書に従って書き換える。それまでは、2 つの文書は「現状 (`dev/docs/governance/repository-structure.md`)」と「目標 (本書)」として役割を分け、同じ事項を二重に定めない。

## §1 前提と判断の出所

- PO 指示 (2026-10-07、issue #648 / #822 / #759 の議論):
  - 記録だけで終わらせず、整理整頓まで実施する。
  - 指定が間違っていたら置けないようにする。作られたファイルは適切な場所に置かれるようにする。内部を巡回して、自動で見つける。
  - 開発部分、HARNESS 部品、システムを分離する。
  - この repo 自体を内部デプロイする。工程は「開発 HARNESS → 自身の設計 / 実装 → 自身の HARNESS への適用」とする。
  - ディレクトリ構成は、Pack の構造を見て矛盾をレビューし、source へ戻す。
- 方式の判断は advisor (`claude-fable-5`、design、2026-10-07) と相談し、repo の実測で前提を確かめた (§9)。

## §2 現状の矛盾 (Pack canary.4 と source main `a0fd215b` の実測)

| # | 矛盾 | 実測 |
|---|---|---|
| 1 | 配布する部品が `docs/` の中にある | Pack の `docs/templates/` に 101 本 (adapter 35、vmodel 49、github 11 ほか)。同じく配布する部品の skill は root の `product/parts/skills/` にあり、基準が割れている |
| 2 | リリース工場 (Pack を作って公開する側のコード) と consumer の実行コードが、import で絡み合ったまま配られている | `src/setup/` の 22 本のうち、名前が `pack-publication-*` / `release-*` の 9 本は Pack の生成・公開に使う。しかし、consumer 側の `consumer-local-runtime-admission.ts` と `consumer-runtime-release.ts` から import を辿ると、9 本のうち 6 本 (`pack-publication-assets` / `pack-publication-staging` / `release-aggregate-admission` / `release-artifact-resolver` / `release-channel-adapter` / `release-materializer`) に到達する (`setup/index.ts` を経由しない経路だけで数えた値)。名前では、工場と consumer を分けられない |
| 3 | 使われていないコードが出荷されている | `src/document-disposition/`、`src/execution/`。`src/` からの import は 0 件で、テストからしか参照されていない |
| 4 | 右腕の設計が工程文書ディレクトリ `dev/docs/process/` に紛れている | L11 / L13 の設計 (`dev/docs/process/evidence/g11-uat-review-design.md`、`g13-post-deploy-verification-design.md`) が、`docs/design/` ではなく工程文書ディレクトリの下にある。この 2 件は gate の証跡の設計であり、test-design ではない。`test-design-naming` の旧配置 (`docs/test-design/harness/*.md`) では従来の対象層を維持する。切り替え後の `dev/docs/test-design/harness/L11-ux/` では L11 UX のテスト設計だけを対象に加え、ファイル名の層と `executed_at_layer` の一致を検査する。G11 / G13 の証跡設計は証跡文書として扱い、他の工程文書と一緒に dev 配下の工程文書置き場へ移す (#2454、#2323) |
| 5 | source repo 自身の説明やルールが Pack に入っている | `dev/docs/governance/repository-structure.md` は source repo の構造を説明したもので、Pack の構造とは一致しない。`dev/docs/governance/coding-rules.md` などの、自分の開発ルールも同梱されている |
| 6 | 製品が何なのかが二重になっている | consumer が実際に使うのは release asset (`ut-tdd.mjs` と consumer runtime)。一方、Pack repo はテスト (`dev/tests/` 配下 348 ファイル、うち `.test.ts` は 330 本) と CI を含む完全な source になっている |
| 7 | 正本の記述が現実と食い違っている | `dev/docs/governance/repository-structure.md` と ADR-005 は「consumer がこの repo を git dependency (tag-pin) として pull する」と書いている。実際の配布は release asset (canary.2 以降) |
| 8 | 同じ種類のテンプレートの置き場が 2 か所ある | `docs/templates/design/L6-function-spec-template.md` (78 行) と `product/parts/templates/design/L6-function-spec.md` (56 行) |
| 9 | builtin と disk の二重管理 | `BUILTIN_GITHUB_TEMPLATES` と disk のテンプレートで、45 ペアのうち 7 ペアが不一致 (#872)。consumer には builtin 側が届く |
| 10 | root に役割不明の物が散らばっている | `.pytest_cache/`、`tmp/`、`memory/.update_check`、`tmp_status*.json`、`x.command_id`、ZIP 2 本など (2026-10-07 に、確認できたものから 1 件ずつ削除済み。§8 の 0) |

共通の原因は 2 つある。

- 「配る物」と「自分が開発に使う物」と「自分の開発記録」が、同じ階層に混ざっていること
- 置き場所を判定する正本と、それを守らせる gate が無いこと

## §3 目標の構造 (PO 確認済み、2026-10-07)

最上位は「配る物 (`product/`)」と「配らない物 (`dev/`)」の 2 つに分ける。root を開いた時点で、配布物かどうかが名前で判別できるようにするためである (PO 指示「目的がひと目でわかるように」)。

### §3.1 source repo (この repo)

```text
UT-TDD-agent-harness/
│
├── product/                         ■ 配る物 (Pack = この中身そのまま)
│   ├── README (製品説明)  LICENSE  NOTICE  CHANGELOG (変更履歴)
│   ├── package.json  package-lock.json  .node-version  tsconfig.json   製品の npm manifest・lock・Node の版 (Pack 単体で build を再現する入力。ADR-001)
│   ├── kernel/                      Assurance Kernel = 信頼の根 (TS)
│   │   ├── gate-verdict/            gate の判定
│   │   ├── review-custody/          request / verdict / receipt の検証
│   │   └── admission/               受け入れの判定 (チケット・成果物)
│   ├── engine/                      harness 本体 (TS)。R3 の 7 帯をディレクトリにする
│   │   ├── b0-foundation/           土台 (schema・shared)
│   │   ├── b1-lib/                  共通ライブラリ
│   │   ├── b2-domain/               ドメイン (vmodel・trace・ticket・skill)
│   │   ├── b3-state/                状態 (JSON 正本 + SQLite 索引)
│   │   ├── b4-services/             サービス (gate・feedback・memory・github・registry)
│   │   ├── b5-app/                  アプリ (workflow・team・consumer の setup)
│   │   └── b6-entry/                入口 (CLI・hook の起動口)
│   ├── contracts/                   境界の契約 (JSON schema)。言語と区分をまたぐ唯一の正本
│   │   ├── ticket/                  チケット (実行と検収のペア、種類)
│   │   ├── acceptance-catalog/      受入の宣言 (#589)
│   │   └── placement-registry/      置き場所のルール (§4)
│   └── parts/                       部品 (そのまま配る)
│       ├── product/parts/skills/
│       ├── templates/
│       │   ├── design/              L1〜L6 の設計テンプレート
│       │   ├── test-design/         L7〜L14 のテスト設計テンプレート
│       │   ├── github/              consumer 用の CI・issue・PR テンプレート
│       │   ├── prompts/
│       │   └── state/
│       └── adapters/
│           ├── claude/              settings.json・agents・commands・CLAUDE.md の雛形
│           └── codex/               config.toml・hooks.json・AGENTS.md の雛形
│
├── dev/                             ■ 自分の開発用 (配らない)
│   ├── README (source repo の開発入口)
│   ├── TypeScript / Vitest の source repo 専用設定
│   ├── docs/
│   │   ├── governance/              この repo の開発ルール・concept・requirements・ADR
│   │   ├── design/harness/          この repo 自身の設計 (L1 から L6 の設計)
│   │   ├── test-design/harness/     この repo 自身のテスト設計 (v4 の右腕: L7-unit/ L8-as-built/
│   │   │                            L9-integration/ L10-system/ L11-ux/ L12-acceptance/ L13-post-deploy/ L14-operational/)
│   │   └── archive/plans/           旧 PLAN 1,004 本 (凍結・読み取り専用、#533)
│   ├── dev/tests/                       product/ のテスト
│   ├── dev/scripts/                     開発用のスクリプト
│   ├── records/                     規律の証跡の正本 (JSON / JSONL: memory・決定の記録。review receipt を除く)。追跡する
│   └── release/                     リリース工場 (Pack の生成・公開のうち、consumer の入口から import で到達しないものだけ。§4)
│
├── .claude/  .codex/                ▲ 生成物: 内部デプロイが product/parts/adapters から作る。手で編集しない
├── CLAUDE.md  AGENTS.md             ▲ 生成物 + 入口: adapter 部分は生成し、この repo 固有のルールは dev/docs/governance を指すだけ
├── SECURITY.md                        この repo 固有の例外: 脆弱性報告方針を手で管理し、Pack には含めない
├── .github/                         ● ツールが root を強制する dev の物 (この repo の CI)
├── .ut-tdd/                         ● CLI が探す root の目印 + インストールした harness + 実行状態・索引 (追跡しない)
├── package.json  package-lock.json  ● npm が root を要求する。開発用の manifest で、npm workspaces で `product/` を参照する。製品の依存と Node の版の正本は `product/` 側に置き、root で同じ値を書き直さない
├── biome.json                       ● repo 全体の lint / format
└── .gitignore  .gitattributes  .editorconfig
```

root の規則:

1. ■ `product/` (配る) と `dev/` (配らない) の 2 つだけを、内容物の置き場とする。
2. ▲ 生成物は手で編集しない。内部デプロイ (§7) で作り直される。
3. ● ツールが root を強制する物は、最小限にする。
4. それ以外は root に置かせない (§5 の guard が止める)。ただし `SECURITY.md` は、この repo 固有の脆弱性報告方針として手で管理する明示的な例外である。GitHub は `.github/SECURITY.md` も受理するため、root 配置が GitHub に必須という意味ではない。この repo では `dev/docs/governance/repository-structure.md` に記録された root 配置を維持し、Pack には含めない。`.vscode/` は個人の設定なので追跡をやめ、ignore する。
5. review receipt の正本は origin の `refs/ut-tdd/receipts/` (commit 内の記録別 JSON、Issue #530・V4D-102) で、`dev/records/` には置かない。

### §3.2 規律を守らせる場所

規律を守らせるのは、**インストールしたリリース済みの harness** (`.ut-tdd/` の下) であり、開発中の `product/` ではない。判定する側と判定される側を物理的に分け、自分の採点基準をその場で書き換えられないようにする。新しい規律は、内部デプロイの後から効く (§7)。

| 守る場所 | 実体 | 置き場 |
|---|---|---|
| 書き込みの瞬間 | hook (置き場所の guard、foreign-edit、agent-guard) | `.claude/`・`.codex/` (生成物) → `.ut-tdd/` の launcher を起動 |
| commit の瞬間 | git hook (置き場所、commit の規律) | install 時に `.git/hooks/` へ入れる |
| PR / merge | gate の判定、review custody、merge wrapper | kernel (インストールした版の中) |
| CI | doctor、lint、gate | `.github/` (生成物、`product/parts/templates/github/` から) |
| 規律の中身 | 共通の規律 | `product/parts/adapters/` (CLAUDE.md / AGENTS.md の雛形) |
| | その project 固有のルール | `dev/docs/governance/` |

### §3.3 開発する物の置き場 (どの project でも同じ形)

置き場所の規則は、この repo と consumer で共通にする。この repo は「`product/` と `dev/` を持つ consumer 0 号」である。

```text
<project>/
├── product/            その project が作って届ける物 (この repo なら harness 本体、consumer ならその製品)
├── dev/
│   ├── docs/           その project の設計・テスト設計・governance (雛形は parts/templates から)
│   ├── dev/tests/
│   └── records/        規律の証跡の正本 (追跡する。review receipt は除く: 正本は origin の `refs/ut-tdd/receipts/`、V4D-102)
├── .ut-tdd/            インストールした harness と実行状態・索引 (追跡しない)
├── .claude/ .codex/ .github/ CLAUDE.md AGENTS.md    生成物
└── package.json など    ツール都合の root 必須物
```

consumer の都合 (フレームワークが `src/` を要求する場合など) は、置き場所の registry を project ごとに上書きして扱う。初期値は上の形とする。

### §3.4 Pack と配布の 3 段階

1. **Pack repo** = `product/` の中身を root に出したもの。そこに足してよいのは、次の 2 つだけである。足す path は registry (§4) に列挙し、それ以外は入れない。
   - `release/manifest.yaml` (その版の C2 の束縛)
   - 公開した asset を再現できるかを確かめる CI の workflow (`.github/workflows/` の下に置く、再現確認専用の 1 本)

   Pack 単体の checkout から build を再現できるように、製品の npm manifest・lock・Node の版 (`package.json` / `package-lock.json` / `.node-version`) は `product/` の中に置く (§3.1)。そのため追加 path に数えず、`product/` の中身として Pack に入る。再現確認の CI は、Pack 単体の checkout で固定した Node / npm と lock から compiled ESM を作り、公開した asset と digest を突き合わせる (ADR-001)。

   `dev/tests/`・`docs/governance`・工程文書ディレクトリ・`dev/scripts/`・source repo 専用の Vitest 設定 は入らない (dev 側)。3,178 本から 998 本を filter で選ぶ方式 (allowlist / denylist) をやめ、構造で決まるようにする。dev 専用 path の漏出検査は、「`dev/` が入っていないこと」の 1 行になる。テストと受入は、出荷前に source 側で済ませる。
2. **Release asset** = `product/` をビルドしたもの (現行の 5 本)。builtin のテンプレートは、`product/parts/templates/` から build 時に生成する (#872 のズレが構造的に起きなくなる)。管理知能 (Python) の配布物は、管理知能を作ると決めた時 (v4 の 1.0.0 では作らない。ADR-001 決定 4 の運用上の注記) に asset の一覧の契約へ追加する。
3. **consumer の project** = asset をインストールした結果 (§3.3 の形)。この repo の root の生成物 (▲) も、consumer と同じ手順で作られる。

source の `product/` → Pack repo → asset → consumer とこの repo の root、という 1 本の流れにし、配る物と配らない物が混ざる場所をなくす。

### §3.5 補足の規則

- 本体を `src/` ではなく `product/engine/` とし、信頼の根を `product/kernel/` に分ける。「source」という名前では、本体のコードか開発用のコードかを区別できず、信頼の根もディレクトリの段階で隔離されていないと守れないためである。kernel と engine が互いに知ってよいのは `contracts/` だけとし、これを path で lint する。管理知能 (`product/intelligence/`、Python) と、境界の契約のうち管理知能との契約 (`contracts/kernel-intelligence/`) は、管理知能を作らないので置かない (UTV4-FR-070、2026-11-16 の訂正。2026-11-18 に図と本文を要件へ同期した、#1791)。
- engine は「帯 = ディレクトリ」とし、依存の向きの lint を path だけで判定できるようにする (R3 の実測: 逆向きの依存 0)。
- 設計の文書は、層のディレクトリに置く。右腕の層名は、PO が採択した v4 の構成 (#822) に合わせる。`dev/docs/process/evidence/` にある gate の証跡設計 (g11・g13 の 2 件) は test-design ではないため、L11 UX / L13 のテスト設計とは扱わず、層のディレクトリへは移さない。他の工程文書と一緒に dev 配下の工程文書置き場へ移す (矛盾 4、O-09)。test-design-naming は §4.1 の配置段階に応じた対象を検査し、旧配置で従来の対象層を保ち、目標配置では `L11-ux/` の test-design のみ L11 対象へ加える (Issue #2323)。
- テンプレートは `product/parts/templates/` に一本化し、`docs/templates/vmodel/` は廃止する (矛盾 1 / 8)。
- 使われていないコードは消す (矛盾 3)。
- 製品は release asset と定める。Pack repo は、release asset を再現する source として位置付ける。ADR-005 と現行の repository structure 文書の「git dependency で pull する」は、§8 の切り替えで訂正する (矛盾 6 / 7)。

## §4 置き場所の registry (正本)

- 正本は `src/schema/file-placement.ts` とする。zod の schema と、ルールの表を持つ。repo の慣習に合わせて TypeScript で書き、生の JSON にはしない。
- **既存の catalog が置き場所をすでに定めている領域は、その catalog を import して参照する。** 例: `dev/docs/governance/vmodel-document-catalog.md` の v-model 文書種 catalog、`src/schema/route-filing.ts`。registry が自前で定義するのは、新しいルールだけにする。これは 4 つ目の正本を作って drift させないためである。
- ルールの種類は次の 3 つ。
  - **path ルール**: 区分 (system / parts / dev / tool-root) と、その中の置き場所
  - **文書ルール**: frontmatter の `layer` / `sub_doc` / `doc_type_id` から、置き場所の層を決める
  - **component ルール**: engine の帯と component (R3 で実測した dir。移行期間中は `src/`) ごとに、置き場所を決める。**配る物か配らない物かは、ファイル名ではなく、consumer の入口 (setup・consumer runtime・CLI の consumer 向け command) から import で到達するかで決める。** 到達するものは `product/engine/` に置く。到達しないものだけを `dev/release/` に置ける。到達性は import graph から機械で求める (§2 矛盾 2 の実測では、名前が `pack-publication-*` / `release-*` の 9 本のうち 6 本が到達する)
- **未知の種類**: governed root (`product/`、`dev/`、それと移行期間中の `src/`、`docs/`、`dev/tests/`、`dev/scripts/`) の中で、どのルールにも当たらない新しいファイルは置けない。先に registry へルールを足す。scratchpad、`.ut-tdd/`、ignore 対象は governed root に含めない。
- **例外**: 新しい機構は作らない。foreign-edit override と同じ、理由が必須の one-shot marker (`.ut-tdd/state/placement-override`) を再利用する。使うと消費され、監査ログ `.ut-tdd/logs/placement-overrides.jsonl` に残る。

### §4.1 移動表 (move table)

> **凍結 (2026-12-07、Issue #2234)。** 2026-12-04 の草案 (PR #2244) を、本改訂で凍結する (PO 決定 C'、Issue #2196)。凍結は、本改訂が非著者 family の review を通って `main` に merge された時点で成立する。凍結の対象は、形式 (`schema_version: 1`)、直列化、検証の規則 1〜7、表に書かないもの、層番号の扱い、切り替えの commit の列、表に無い path、凍結の規則、期待 tree とリハーサルの成功の定義である。本節を変えるときは、対のテスト設計と組で改訂し、非著者 family の review を通す (下の「形式の変更」)。④-1 で使う本番の表は、下の「凍結した表の一覧」の現行の行 (r5) とする。

移動表は、§8 段階 3 の構造の切り替えで「どの path をどこへ動かすか」を列挙した表である。codemod はこの表を読み、`git mv` と参照の書き換えを行う。本節は、v4 roadmap の工程 ④ の計画候補 (`dev/docs/governance/candidates/v4-roadmap/workstreams/06_RESTRUCTURE_AND_REVERSE_REFACTOR.md`、以下 06) の §7 の手順 1 (RP の改訂) のうち、移動表の部分を先に定める (Issue #2196、canary.15 の出口「再編のリハーサル」)。

層番号の対応表 (06 §7 の 10) は本節で定めない。対応表は Issue #1791 で前倒しして凍結済み (2026-11-27 close) であり、正本は v4 の要件候補 (`dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md`) にある。移動表は層ディレクトリの新しい名前をその対応表から写すだけで、対応を自前で定義しない。

**位置づけ (正本の向き)**

- 移動表の正本は、registry (§4、`src/schema/file-placement.ts`) が実装された後は registry である。JSON の表は registry から**生成する交換形式**であり、registry が JSON を読み込む向きにはしない (§4 の「生の JSON にはしない」と、§9 判断 3 の「4 つ目の正本を作らない」を保つ)。
- registry が実装されるまでの間は、JSON の表を手で書く。これは registry より前の暫定物であり、その表を使う 1 回の用途 (下の「置き場」で名前に含める) にだけ有効とする。

**形式** (#2196 で control が固定したインタフェース。本節で変えない)

```json
{
  "schema_version": 1,
  "base_commit": "<40 桁の小文字 16 進の commit SHA>",
  "moves": [
    { "from": "<repo 相対 path>", "to": "<repo 相対 path>", "kind": "file|dir" }
  ]
}
```

- 上の 3 つの key 以外を最上位に置かない。`moves` の各要素も `from` / `to` / `kind` の 3 つだけとする。書き換えの範囲 (どの file のどの参照を書き換えるか) は表に持たせず、codemod の設計文書が定める。
- `schema_version` は形式を変えたときだけ上げる。中身 (`moves` や `base_commit`) の変更では上げない。
- **直列化**: 表の file のバイト列は次の 1 通りに決める。registry から生成する表も、手で書く表も同じである。digest (下の「凍結の規則」) を再現できるようにするためである。
  - 文字コードは UTF-8 (BOM なし)、改行は LF、字下げは空白 2 つ、file の末尾は改行 1 つで終える。
  - 最上位の key は `schema_version`・`base_commit`・`moves` の順、move の key は `from`・`to`・`kind` の順に並べる。`moves` の並びは規則 6 の順とする。
  - 結果は `JSON.stringify(table, null, 2) + "\n"` (key を上の順で入れた object に対して) と同じバイト列になる。例示の表 (下の「置き場」) はこの形である。

**表に書かないもの** (Issue #2234 の受入条件 1 の「区分」「除外・削除の表し方」)

- **区分** (§4 の path ルールの system / parts / dev / tool-root) は列に持たない。区分は `to` から registry の path ルールで導く値であり、表に書くと registry と表の 2 か所に同じ事実ができて drift する。代わりに、すべての move の `to` が registry の path ルールにちょうど 1 つ当たることを検査する (L9 の CANDIDATE-PLACE-016)。registry が実装されるまでは、この検査を実行できない。
- **除外**: 表は許可の一覧 (allowlist) ではない。表に無い path は動かさず、その場に残る (下の「表に無い path」)。参照の書き換えから除く領域は表では表さず、codemod の設計文書 (`dev/docs/design/harness/L6-function-design/restructure-codemod.md` §4) が定める。
- **削除**: 表は削除を表さない。`kind` は `file` と `dir` だけで、`delete` などは規則違反として拒否する。移動だけの表なら、「file の内容の集合は、移動の前後で、書き換えた参照を除いて変わらない」と機械で確かめられる。削除を混ぜると、この性質が崩れる。削除は、`base_commit` より前に、振る舞いを変えない別の commit で行う (下の「切り替えの commit の列」)。`kind: dir` の move は、規則 3 によりその下で追跡されているすべての file を運ぶ。移動する dir の下にある削除予定の file を、表で除くことはできない。
- **統合** (N 個の file または dir を 1 つにまとめる変更) も表さない。統合は移動でも削除でもないので、削除と同じく `base_commit` より前に、別の commit で済ませる。
- **file の中身の変更** (frontmatter の `layer`・`executed_at_layer`、表示名の層番号など) も表さない。表が動かすのは path だけで、参照の書き換えの範囲は codemod の設計文書が定める (下の「層番号の扱い」)。

**層番号の扱い** (Issue #2234 の受入条件 1 の「L8 / L9 のような意味が入れ替わる層の個別定義」)

- 層番号の対応は、Issue #1791 で凍結した対応表 (`dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` の「層番号の旧→新対応表」) が正本である。表はその対応を写すだけで、自前で定義しない。
- 表は層番号の算術 (「L8 を一律に L9 へ」のような置換) を表さない。層番号が変わる file と dir は、1 件ずつ move の行に書く。`to` は対応表の行から写す。v3.1 の L8 (結合テスト) は v4 の L9 へ移り、v4 の L8 (as-built) は新設である。このように番号と意味が入れ替わる層があるので、算術にすると取り違える。
- oracle ID と test ID は、不透明な識別子として据え置く (#1791)。表は path だけを持ち、ID を持たない。
- **連鎖・入れ替え・合流は表せない**: ある move の `to` が別の move の `from` と同じ (連鎖・入れ替え)、または 2 つの move の `to` が同じ (合流。例: v3.1 の L11 と L12 の file が v4 の L12 の同じ名前へ移る) 表は、規則 4・5 で不合格になる。一時的な名前を経由する 2 段の move は、1 つの表の中では作らない。不合格になったときの出口は次の 2 つのどちらかである。
  1. `to` の名前を変えて衝突を避けた新しい表を作る。
  2. 表を 2 つに分け、1 つ目の表で作った exact head を merge した commit を、2 つ目の表の `base_commit` にする。2 つの表は、それぞれ凍結してから順に実行する。
- 連鎖・入れ替え・合流が無いことは、手で数えた件数ではなく、本番の `base_commit` で規則 1〜7 の検証が判定する。

**切り替えの commit の列**

§8 段階 3 と §9 判断 5 の「同じ切り替え」は、1 つの commit ではなく、次の commit の列を指す。

1. **前処理**: 削除、統合、区切りごとの文字列で組み立てた参照を 1 つの文字列にまとめる変更 (codemod の設計文書 §7) を、振る舞いを変えない commit で行い、通常の review を経て `main` に merge する。その merge commit 以降の commit を `base_commit` にする。
2. **移動**: codemod が、凍結した表から exact head を作る。期待 tree の一致を確かめるのは、この commit だけである。
3. **中身の振り直し**: 層番号が変わった file の中身 (frontmatter の `layer`・`executed_at_layer`、表示名) を、FR-069 に従って直す。codemod の出力ではないので、tree hash の照合の対象にはせず、通常の review を経る。

Green の要件は次のとおりとする。

- 2 の exact head は、下の「期待 tree とリハーサルの成功の定義」の 1〜4 を満たす。
- ただし、file 名の層番号と frontmatter の層を照合する検査 (`src/lint/test-design-naming.ts`、doctor の `test-design-naming`) は、2 では層番号が変わる move の `to` の file について新しい違反を出す。2 では、この検査に限り、新しい違反の対象が「層番号が変わる move の `to` (dir の move ならその下の file)」と一致することを確かめ、件数と一覧を実行の記録に残す。
- `test-design-naming` は配置を明示的に区別する。旧配置 `docs/test-design/harness/*.md` では現行の対象層・直下列挙・判定を保ち、L11 を一律に許可しない。目標配置の repo-root path は `dev/docs/test-design/harness/<layer-dir>/*.md` だが、この検査の `repoRoot` は `dev/` とし、内部 path は `docs/test-design/harness/<layer-dir>/*.md` とする (`dev/dev/` を作らない)。目標配置では既存の層別配置を読み、directory 層・filename 層・`executed_at_layer` を全対象層で照合し、`L11-ux/` の test-design に限って L11 を対象に加える。L11-ux 内の三者がすべて L11 で一致する必要があり、L10 filename と L10 metadata の file を L11-ux に置く場合や、L11 filename を別の layer dir に置く場合も拒否する。G11 / G13 の process evidence は test-design の対象外のままである。L13-post-deploy は本改訂の対象外で従来どおり扱う。対象 path が 0 件なら成功扱いにせず、誤 root による vacuous green を防ぐ。
- 対象 test-design の集合と期待違反 D は、切り替えに使う凍結 move table とその `base_commit` の blob から動的に導く。層番号が変わる test-design の file move ごとに、移動先 (`to`) と base blob の `executed_at_layer`・filename 層から期待される `test-design-naming` 違反を算出し、file/code/reason の集合を D とする。#2671 で確定した r2 表 (`base_commit=0329f8153bb06b2f3463038fb5bc7a695ed49fed`) では該当 move は 7 件 (L8→L9 が3件、L9→L10 が3件、L10→L11 UX が1件) であり、この表から導く D の件数は7件である。G11 / G13 の process evidence は引き続き D と検査対象から除外する。base は新規違反 0 件、機械移動直後は表と base blob から導出した D と file/code/reason まで完全一致し、frontmatter の振り直し後は新規違反 0 件で全 CI が Green であることを求める。件数だけの一致は認めない。旧表 (`base_commit=95e88314e9cb43cc5a4c6c8020008a455ac74439`) での5件の測定は当該版の参考値であり、現在の規範件数ではない。移動した test-design の `checked` 件数も base と目標配置で一致し、子 directory を読み落とす vacuous green を認めない。
- 3 の head では、この違反が 0 件で、harness-check の全体が Green である。
- codemod の設計文書 (`restructure-codemod.md`) §9 の独立した参照検査の 4 (doctor で `base_commit` に無かった error が出ない) は、この例外を含む (Issue #2323、2026-12-08・12-15)。2 の exact head では、`test-design-naming` の新しい違反が、移動表と `base_commit` の frontmatter から導いた集合 D (層番号が変わる test-design move の `to` で、`executed_at_layer` が file 名の層と食い違うもの) と完全一致するときだけ数えない。余分な違反も欠けた違反も失敗とし、file/code/reason の一致を比較する。#2671 の r2 表では D は7件 (L8→L9 が3件、L9→L10 が3件、L10→L11 UX が1件) だが、期待値は使用する凍結表と `base_commit` から都度導く。旧表 (`base_commit=95e88314e9cb43cc5a4c6c8020008a455ac74439`) の D は5件であり、当該版に対する記録としてのみ扱う。`test-design-naming` 以外の新しい error、特に `pair-freeze` の参照不実在は 0 件でなければならない (codemod が `pair_artifact` などの参照を書き換えれば出ない)。旧配置と目標配置の `checked` 件数、および `pair-freeze` の pair 数は一致する。3 の head には例外が無い。
- 層番号が変わる move を含まない表 (例示のリハーサルの表など) では、2 の時点で上の例外は生じない。

**表に無い path** (Issue #2234 の受入条件 4)

- 表に無い path は動かさない。切り替えの後に旧 governed root (`src/`・`docs/`・`dev/tests/`・`dev/scripts/`) に残った file は、新しく作られた file ではないので、§4 の「未知の種類」(新しい file の書き込みを止める規則) には当たらない。§6 の patrol が `misplaced` として報告する (報告だけ)。
- **例外 (hook の互換の入口、Issue #2868)**: `logical-path-roots.md` §4 が定める互換の入口の 2 path (旧 root に残す commit-msg と pre-push) だけは、切り替えの後の旧 root に残してよい。置き場の検査はこの 2 path の完全一致だけを許し、旧 root のほかの file は今までどおり扱う。目標の構造の行と移動表には足さない。撤去の条件は、使用中の checkout の `core.hooksPath` が移動先の hook の directory へ移り、移動前の配置の worktree が無くなった時点とする (所有は #2868)。撤去では 2 本と、この例外を同じ PR で消す。この文書は移動の記帳の path で、codemod の解決表では字面を固定できないので、2 path の字面はここに書かない。
- 切り替えと同じ commit の列で、registry の旧 governed root のルールを外す (§8 の「registry のルールは、段階 3 で目標の構造へ切り替える」)。外さないと、切り替えの前に作られた PR が旧 root へ新しい file を足しても、conflict なしで merge できてしまう。ルールを外せば、旧 root への新しい file は §4 の未知の種類として止まる。
- patrol が報告した `misplaced` は、④ の受入 (UTV4-AC-083 の「旧 path が残らない」) の前に、0 件にするか、残す理由と担当を書いた Issue にする。報告を放置すると恒久化するためである。

**検証の規則** (表が正しいと言える条件。codemod は実行の前にこれを確かめ、1 つでも外れたら何も動かさずに失敗する)

**正規形**: path の各要素を Unicode の単純な小文字化 (JavaScript の `toLowerCase()` 相当) で変換した形を、その path の正規形と呼ぶ。Windows と macOS の既定の checkout は大文字と小文字を区別しないので、正規形が同じ path は同じ場所とみなす。規則 4・5・7 の「同じ」「祖先」「子孫」「存在する」「下」は、**すべて正規形で比べる**。バイト列で比べるのは、規則 3 の `from` の存在の確認と規則 6 の並び順だけである。

1. `base_commit` は 40 桁の小文字 16 進で、origin の `main` の祖先である。
2. path は POSIX 区切りの repo 相対 path で、先頭の `/`、末尾の `/`、`.` と `..` の要素、空の要素を含まない。
3. `kind: file` の `from` は、`base_commit` で追跡されている通常の file (blob。symlink と gitlink を除く) である。`kind: dir` の `from` は `base_commit` の tree であり、移動の対象はその下で追跡されている file だけとする (追跡されない file と ignore 対象は動かさない)。
4. `to` を `base_commit` の tree と、また表の move 同士で正規形で比べ、次の 4 つを満たす。
   - `to` と正規形が同じ path (blob でも tree でも) が `base_commit` に無い。例: 既存の `Example.txt` があるとき、`to: EXAMPLE.TXT` は不可。
   - `to` の祖先のどれとも正規形が同じ blob が `base_commit` に無い。例: 既存の `Example.txt` があるとき、`to: EXAMPLE.TXT/child.json` は不可。
   - `to` の祖先と正規形が同じ tree が `base_commit` にあるなら、その祖先は既存の tree とバイト列でも一致する (大文字小文字だけ違う兄弟の dir を作らない)。例: 既存の `docs/` があるとき、`to: Docs/x.json` は不可。
   - 表の**すべての** move の `to` と、その祖先 (move が暗黙に新しく作る dir を含む) を 1 つの集合に集める。その集合の中で正規形が同じ 2 つの path は、バイト列でも一致する。上の 3 つは `base_commit` の既存 tree だけを見るので、新しく作る共有の祖先同士の衝突を排除できないためである。例: 1 件目の `to` が `product/Parts/templates/prompts`、2 件目の `to` が `product/parts/templates/state/vmodel.json` のとき、`product/Parts` と `product/parts` は正規形が同じでバイト列が違うので不可 (Linux では別の tree、Windows では同じ dir になり、期待 tree が OS で一致しない)。
5. 移動の間で path が重ならない。ある move の `from` または `to` が、別の move の `from` または `to` と、正規形で同じか、その祖先または子孫であってはならない。
6. `moves` は空ではなく、`from` のバイト列の昇順に並び、重複が無い。
7. `from` と `to` のどちらも、正規形で `.git`、`.ut-tdd`、`.claude`、`.codex`、`.github` のどれかと同じか、その下であってはならない (生成物と実行状態。§3.1 の ▲ と ●)。例: `to: .GITHUB/review.json` は不可。表の file 自身も、正規形で比べて移動の対象に含めない。

**置き場**

- 暫定の表は `docs/governance/candidates/v4-roadmap/migration/` に置く (v4 roadmap の移行の証跡 JSON の既存の置き場。新しいディレクトリは作らない)。
- file 名は `issue<番号>-move-table-<用途>.json` とし、用途を名前に必ず含める。canary.15 の再編のリハーサルの表は `issue2196-move-table-rehearsal-canary15.json` である。06 §3.3 の「B で凍結済みの移動表」(④-1 の切り替えで使う本番の表) と取り違えないため、`move-table.json` のような用途の無い名前にしない。
- 表の file は `base_commit` より後の commit に置いてよい。期待 tree (下の「期待 tree」) に表の file は含まれない。
- リハーサルの表は最小限 (2 件) とする。`kind: dir` の例として `product/parts/templates/prompts` → `product/parts/templates/prompts`、`kind: file` の例として `product/parts/templates/state/vmodel.json` → `product/parts/templates/state/vmodel.json` を置く。どちらも移動先が §3.1 の tree (`product/parts/templates/prompts/`・`state/`) から一意に決まり、層ディレクトリの名前と `docs/templates/vmodel/` (§3.5 で廃止) に触れない。参照は `src/`・`dev/tests/`・設計文書にあり、§4.1 末尾の 3 つの論点 (書き換えから除く領域、`artifactPrefix`、区切りごとの文字列) をすべて含む。

**凍結の規則**

- 表は、非著者 family の review を通って `main` に merge され、下の「凍結した表の一覧」に版と digest を載せた時点で凍結する。凍結した表は書き換えない。`moves` か `base_commit` を変えるときは、用途の名前を変えた新しい file を作り (例: `...-rehearsal-canary15-r2.json`)、一覧に行を足す。これが表の版上げである。古い file は削除せず、どの file を使ったかを実行の記録に残す。
- **digest** は、表の file の git blob のバイト列の sha256 (小文字 16 進 64 桁) とする。`git cat-file blob <commit>:<path> | sha256sum` で求める。working tree の file から求めない (Windows の checkout では改行が変わりうるため)。
- 実行の記録には、表の file の path と sha256、`base_commit`、codemod を実行した commit の SHA の 3 つを必ず残す。参照の書き換えの範囲は表に無いので、期待 tree は (`base_commit`、表の sha256、codemod の commit) の 3 つで決まる。どれか 1 つでも欠けると、期待 tree を再現できない。

**凍結した表の一覧**

| 版 (表の file) | digest (git blob の sha256) | `base_commit` | 用途 | 凍結 |
|---|---|---|---|---|
| `docs/governance/candidates/v4-roadmap/migration/issue2196-move-table-rehearsal-canary15.json` | `5326d96660f1bd51c36f330e5ea7e2d68ee38525c2932c4033fa17b6261be0ca` | `0394be4a254cbdc4ce10d9463a26455aac07b34a` | 工程 ④ の凍結の入口条件である再編のリハーサル (README の版2.14) の入力 | 2026-12-07 (merge は PR #2244、`5d0df3841a6163d904aa4b8af219dc6695d26264`。一覧への記載は Issue #2234) |
| `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production.json` | `44820481b00f2cc16aeb3ca978b1c2123e0deac03664a2584b7ceaa45af2fc74` | `95e88314e9cb43cc5a4c6c8020008a455ac74439` | ④-1 の切り替えで使う本番の移動表 (Issue #2234 の受入条件 3。生成は Issue #2412、L6 target-placement-registry §7 の凍結の順序 4〜5) | superseded (r3 に置き換えた。切り替えには使わない) |
| `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json` | `c7ff1d68e1ec3df7b22808b01cb31b9887dfbd47eeb427950c48e61be18f86af` | `0329f8153bb06b2f3463038fb5bc7a695ed49fed` | ④-1 の本番移動表候補。#2655 merge後の registry 59 production rows から生成 (323 moves: 302 files、21 dirs)。従来の282 movesの表は保持 | superseded (r3 に置き換えた。切り替えには使わない) |
| `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r3.json` | `023c681df926e51042b76ca1b43e750190d2dffbe4a66eb154c0e6aeede15344` | `d775f7daab76860c0397bfe12bc0cbd5a92a418a` | ④-1 の切り替えで使う本番の移動表 (Issue #2868、移動 PR #2975) | superseded (r4 に置き換えた。切り替えには使わない) |
| `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r4.json` | `854f77316ec1b3ba799c02f25bf2324feac1854189b5e964f6e64ddcd672b26c` | `dc5691c26d03dc080c5f2bdda033c38447e6fb6a` | ④-1 の切り替えで使う本番の移動表 (Issue #2868、r4、移動 PR #2975) | superseded (r5 に置き換えた。切り替えには使わない) |
| `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r5.json` | `d5f707a24c051d1db0f6a2b44e356a3612349ef5f35a3e0664a25e2763b3d203` | `010ad3239fa451613734fc919d2fb64e7ec0d897` | ④-1 の切り替えで使う本番の移動表 (Issue #2868、r4、移動 PR #2975) | 本PRが非著者 family の review を通って main に merge された時点で凍結が成立する |

- ④-1 の切り替えで使う本番の表は、上の一覧の現行の行 (r5) である。registry から生成し、この行を足す文書 PR の merge で凍結が成立する。

**形式の変更**

- 形式 (表の key、`kind` の値、直列化、検証の規則) を変えるときは、`schema_version` を上げる。本節と対のテスト設計 (L9 の CANDIDATE-PLACE-012〜017) を組で改訂し、非著者 family の review を通す。codemod の設計文書 (`restructure-codemod.md`) も同じ時期に改訂する。
- codemod と検証は、本節に定めた `schema_version` だけを受け付け、それ以外の値の表は何も動かさずに失敗する。凍結済みの表は、その表の `schema_version` のまま残す。

**期待 tree とリハーサルの成功の定義** (06 §3.3 の検証方式を、canary.15 のリハーサルに当てはめたもの)

1. 表が上の検証の規則に合格する。
2. codemod が、`base_commit` から作った使い捨ての branch で exit 0 で終わり、その branch の head (exact head) を作る。
3. exact head を作った実行とは**別の clean checkout** で、同じ 3 つの入力から期待 tree を作り直し、その tree の hash が exact head の tree の hash と一致する。同じ checkout で同じ codemod を再実行した一致は、自明に成り立つので証拠にしない。改行 (CRLF / LF) と列挙の順序の非決定性を見るため、2 つの実行は別の OS (Windows と Linux) で行うことを推奨する。
4. exact head で typecheck が通り、`base_commit` で移動元の path を参照していた `dev/tests/` の file の Vitest が通る。

1〜4 がすべて成り立ったときだけ「成功」と記録する。2 と 3 だけが成り立ったときは「部分成功」と記録し、「成功」と書かない。

**codemod の設計文書に委ねる事項** (表の形式では決めない。`dev/docs/design/harness/L6-function-design/restructure-codemod.md` が決める。PR #2254)

- 書き換えから除く領域。少なくとも `docs/archive/`、`.ut-tdd/audit/`、`docs/governance/candidates/v4-roadmap/migration/` の証跡 JSON (過去の時点の記録であり、書き換えると記録が変わる)。
- repo の中の置き場ではなく、consumer や Pack に届く path を表す文字列を書き換えない規則。例: `src/setup/authoring-template-inventory.ts` の `artifactPrefix` は、`sourcePrefix` と同じ `docs/templates/...` という値だが、consumer の導入先の path を表す。
- `join(repoRoot, "examples", "alpha", "beta")` のように、path を区切りごとの文字列に分けて組み立てる参照の扱い (`src/lint/asset-drift.ts` など)。

### §4.2 段階 1 の path ルール (現状の構造) — 草案

> **草案 (2026-12-07、Issue #2339)。凍結は 2026-12-08 の予定。** 本節は review の依頼のための草案であり、凍結までは変わりうる。凍結は、本節と対のテスト設計 (L9 の CANDIDATE-PLACE-001・002・004・006・007・016・018) が非著者 family の review を通って `main` に merge された時点で成立する。registry の実装 (ルールの表と、`resolvePlacementRegistry()` の差し替え) は、凍結の後の別の PR で行う (設計の PR と code の PR を分ける)。

本節は、§8 段階 1 の registry (「ルールは**現状の構造**で書く」) の中身のうち、**path ルールだけ**を定める。L6 `dev/docs/design/harness/L6-function-design/placement-guard.md` §1 は、registry の中身 (ルールの表) を定めず、port `PlacementRegistryPort.classify(path)` だけに依存する。その `classify` が返す値は、本節の governed root・表・照合の規則・`suggestedPaths` の規則だけで決まる。目的は、UTV4-AC-083 の (a)(b) (Issue #2339) を、fake ではなく実 registry で Green にすることである。

**範囲**

- 本節が定めるもの: 段階 1 の governed root、現状のディレクトリの prefix の表、`classify` の判定の順序、`suggestedPaths` の導き方、AC-083 (a)(b) の Green の基準。
- 本節が定めないもの:
  - **文書ルールと component ルール** (§4 の 3 種のうちの 2 つ): 未実装とする。該当する path は path ルールで判定する。0.3.0 の後に定める。
  - **区分** (system / parts / dev / tool-root): 段階 1 のルールには持たせない。現状の構造では、1 つのディレクトリの中に区分が混ざっている (§2 の矛盾 1・2。例: `docs/templates/` は配る部品で、`docs/governance/` は自己開発)。ディレクトリ単位で区分を付けると、誤った値を正本にすることになる。区分は、目標の構造の registry (段階 3) で付ける。
  - **既存 catalog の import** (§4 の 2 つ目の項目): `dev/docs/governance/vmodel-document-catalog.md` は文書種の置き場所 (path) の列を持たず、`src/schema/route-filing.ts` は path を持たない。import しても path ルールは得られないので、段階 1 では import しない。§4 のこの項目は、文書ルールを定めるときに適用する。

**governed root**

- 段階 1 の governed root は、§4 の「未知の種類」が列挙する `src/`・`docs/`・`dev/tests/`・`dev/scripts/`・`product/`・`dev/` の 6 つとする。新しい列挙を足さない。
- これ以外 (root 直下の file、`product/parts/skills/`、`.claude/`・`.codex/`・`.github/`・`.vscode/`・`.ut-tdd/`、scratchpad、repo の外) は `outside-governed` とする。`product/parts/skills/` は §4 の列挙に無いので含めない。含めるときは §4 を改訂する。
- **ignore 対象**: L6 §1 は ignore 対象を `outside-governed` とする。ignore の判定は path の表では決まらないので、registry の port を作る adapter が判定の述語 (`isIgnored(path)`、実体は `git check-ignore` 相当) を registry に渡し、registry は表を見る前にこれを評価する。述語が失敗したときは例外を投げる (guard は L6 §2 の規則 2 で通し、doctor は `registry-unavailable` を報告する)。doctor の巡回 (L6 §3) の入力は追跡された file だけなので、ignore 対象は入力に現れない。単体テストでは述語を fake で与える。

**照合の規則**

- 入力の path は repo 相対で、`/` 区切りに正規化済みである (L6 §8 の pre)。
- 照合は、§4.1 の正規形 (path の各要素を `toLowerCase()` 相当で小文字にした形) で行う。Windows と macOS の checkout では `Docs/x.md` と `docs/x.md` は同じ場所なので、大文字小文字の違いで governed root の外へ逃がさない。
- 表の行は次の 2 種類とする。
  - **subtree の行** (`P/`): `P/` で始まる path すべてに当たる。
  - **file の行** (`P`): その path にだけ当たる。
- **排他**: subtree の行の prefix 同士は、祖先と子孫の関係に無い。file の行は、どの subtree の行の下にも無い。したがって、どの path にも、当たる行は 0 個か 1 個である (CANDIDATE-PLACE-001)。
- 判定の順序 (上から評価し、最初に当たったものを返す):
  1. `isIgnored(path)` が真: `outside-governed`、`suggestedPaths = []`。
  2. 先頭の要素が governed root のどれでもない: `outside-governed`、`suggestedPaths = []`。
  3. 表の行のどれかに当たる: `placed`、`suggestedPaths = []`。
  4. それ以外: `unplaced`。`suggestedPaths` は下の規則で導く。

**表** (base: `origin/main` の `89adbb874`、`git ls-tree -d` の実測)

| governed root | subtree の行 | file の行 |
|---|---|---|
| `dev/tests/` | `dev/tests/` (全体の 1 行) | なし |
| `dev/scripts/` | `dev/scripts/` (全体の 1 行) | なし |
| `docs/` | 直下の dir の 12 行: `docs/adr/`、`docs/archive/`、`docs/design/`、`docs/governance/`、`docs/handover/`、`docs/memory/`、`docs/migration/`、`dev/docs/process/`、`docs/reference/`、`docs/research/`、`docs/templates/`、`docs/test-design/` | `docs/feedback-log.md`、`docs/improvement-backlog.md` |
| `src/` | 直下の dir の 44 行: `src/acceptance/`、`src/assets/`、`src/audit/`、`src/cli/`、`src/context/`、`src/derive/`、`src/disposition/`、`src/doctor/`、`src/document-disposition/`、`src/elicitation/`、`src/execution/`、`src/export/`、`src/feedback/`、`src/forward/`、`src/gate/`、`src/git/`、`src/github/`、`src/graph/`、`src/guardrail/`、`src/handover/`、`src/kernel/`、`src/lint/`、`src/memory/`、`src/ops-controls/`、`src/profile/`、`src/projection/`、`src/records/`、`src/restructure/`、`src/roadmap/`、`src/runtime/`、`src/schema/`、`src/search/`、`src/setup/`、`src/shared/`、`src/skill-engine/`、`src/skill-scoring/`、`src/state-db/`、`src/task/`、`src/team/`、`src/trace/`、`src/vmodel-contract/`、`src/vmodel/`、`src/web/`、`src/workflow/`。ほかに、実装の PR の系列が足す `src/placement/` (draft PR #2361) | `src/cli.ts`、`src/secret.ts`、`src/stable-id.ts` |
| `product/` | なし | なし |
| `dev/` | なし | なし |

- **粒度は粗くする** (誤った deny を 0 件に近づける)。既存のディレクトリの下は、深さにかかわらず `placed` とする。`unplaced` になるのは、`docs/` と `src/` の直下に新しいディレクトリや新しい file を作る書き込みと、`product/`・`dev/` の下への書き込みだけである。`dev/tests/` と `dev/scripts/` は、直下に file を並べる構成 (`dev/tests/*.test.ts`、`dev/scripts/*.mjs`) なので、全体を 1 行にする。分けても誤った deny が増えるだけである。
- `product/`・`dev/` は governed root だが、段階 1 では行を持たない。切り替え (段階 3) の前に目標の構造の path へ新しい file を書くと、`unplaced` として止まる。
- **表は TypeScript の定数として registry (`src/schema/file-placement.ts`) に持つ。** 実行時に `git ls-tree` から作らない。実行時に作ると、新しく作ったディレクトリが自動で `placed` になり、guard が働かない。
- **実装の PR は、表をその PR の head で作り直す。** 上の表 (base `89adbb874`) との差分 (増えた・消えたディレクトリ) を PR の本文に書く。実装が merge された後に `docs/`・`src/` の直下へディレクトリを足すときは、同じ PR で registry に行を足す (これが §4 の「先に registry へルールを足す」である)。
- **§2 の矛盾の扱い**: 段階 1 の表は既存のディレクトリをすべて `placed` にするので、§2 の矛盾 (例: 使われていない `src/document-disposition/`・`src/execution/`、重複したテンプレート) は `misplaced` には現れない。これらは `unreferenced`・`duplicate` (§6、L6 §3 の範囲外) と、段階 3 の切り替えで扱う。§8 段階 1 の「§2 の矛盾は既知の移行対象として報告する」は、段階 1 の `misplaced` では満たさない。

**`suggestedPaths` の導き方**

- `unplaced` のときだけ導く。`placed` と `outside-governed` では空である。
- governed root ごとに、候補の置き場 (表の subtree の行から選んだ dir) を固定で持つ。
  - `docs/`: `docs/reference/`、`docs/research/` (どちらも正本ではない資料の置き場。置き場の分からない文書を、正本の dir へ誘導しない)
  - `src/`・`product/`・`dev/`: なし
- `suggestedPaths` は、候補の置き場のそれぞれに、入力の path の最後の要素 (ファイル名) を連結したものである。重複を除き、バイト列の辞書順に並べる。入力の path と同じものは除く。
  - 例: `docs/scratch-notes/x.md` → `docs/reference/x.md`、`docs/research/x.md`。
- `src/`・`product/`・`dev/` で候補が 0 件のとき、deny の文面は「registry にルールを足してから書く」になる (L6 §2 の規則 7)。`src/` の新しい dir は新しい component であり、ファイル名から置き場を推測すると、事実上の component ルールを段階 1 に持ち込むことになるので、推測しない。
- **不変条件**: `suggestedPaths` のどの path も、同じ registry で `placed` に判定される (registry の単体テストで確かめる)。

**AC-083 (a)(b) の Green の基準**

1. **guard (a)**: 実 registry (`resolvePlacementRegistry()` が本節の registry を返す) で、`.claude/hooks/work-guard.ts` に governed root の中の未登録の新しい path (例: `docs/scratch-notes/x.md`) の Write を渡すと、exit 2 で deny し、deny の文面が `suggestedPaths` を 1 件以上含む (例では `docs/reference/x.md` と `docs/research/x.md`)。同じ実 registry で、既存のディレクトリの下の新しい file (例: `src/placement/new.ts`)、governed root の外の新しい file (例: `product/parts/skills/new.md`)、既存の file は通る。
2. **doctor (b)**: 実 repo の `file-placement` の check が、`misplaced=<N>` を出し (`registry-unavailable` を出さない)、`ok: true` のままである。表を実装の PR の head で作るので、その head では N = 0 を見込む。N が 1 以上でも失敗にはしない (報告だけ、L6 §3)。その場合は一覧を PR の本文に書く。
3. **registry の単体**: 排他 (どの path にも当たる行は 0 個か 1 個)、正規形での照合、`suggestedPaths` の不変条件、同じ入力から同じ結果。

**入口の範囲 (scope の判断)**

- **AC-083 (a) は、Claude の hook の入口 (`PreToolUse(Edit|Write|MultiEdit)`) だけで合格とする。** Codex の hook の入口 (§5。deny とメッセージを返せるかの実測が先、CANDIDATE-PLACE-006) と、人が置いた file の pre-commit (tracked な git hook の有効化、Issue #2327) は、(a) の合否の条件に含めず、後続とする。
- その間、Codex と人が置いた新しい file は guard を通らない。patrol (b) が、commit された後に `misplaced` として報告する。§5 の「暗黙の非対称は作らない」に従い、この非対称をここに明記する。

**後続 (本節の範囲外)**

- **目標の構造への差し替え**: registry を目標の構造 (§3) のルールへ切り替える。切り替えは、2026-12-10 の構造の切り替え (§8 段階 3) と同じ commit の列で行う。旧 governed root (`src/`・`docs/`・`dev/tests/`・`dev/scripts/`) のルールを外すこと (§4.1 の「表に無い path」の 2 つ目の項目)、区分を付けること、`product/`・`dev/` に行を持たせることを含む。L9 の CANDIDATE-PLACE-016 (すべての `to` がちょうど 1 つの行に当たる) は、段階 1 の registry では `to` (`product/`・`dev/` の下) がどの行にも当たらないので、この差し替えの後に実行する。
- **本番の移動表の生成**: ④-1 で使う本番の移動表は registry から生成する (§4.1 の「凍結した表の一覧」の後の項目)。段階 1 の registry は現状の構造だけを持つので、生成は差し替えの後である。
- **文書ルールと component ルール**: 0.3.0 の後。
- **実装の依存**: 移動表の zod schema は PR #2365 (`src/schema/file-placement.ts`、未 merge) が入れ、guard と doctor の配線は draft PR #2361 (`src/placement/placement-registry.ts` の `resolvePlacementRegistry()`、現在は `undefined` を返す) が入れる。本節の表は、registry を 1 つに保つため (§9 判断 3)、同じ `src/schema/file-placement.ts` に置き、`resolvePlacementRegistry()` の本体だけを本節の registry に差し替える。

## §5 書き込み時の guard

- `PreToolUse(Edit|Write|MultiEdit)` の既存 hook (`.claude/hooks/work-guard.ts`) を拡張する。
- **新しいファイル**の書き込みについて、registry で置き場所を判定する。違反していれば **deny** し、正しい path を理由として返す (deny-with-suggestion)。エージェントは、示された path で書き直す。結果として、ファイルは正しい場所に置かれる。
- **書き込み先を差し替える方式 (`updatedInput` での path の書き換え) は採らない** (§9 判断 1)。
- 既存ファイルの編集は、置き場所の判定の対象にしない。既存の誤配置は patrol が扱う。
- **Codex 側**: Codex の hook で、deny とメッセージの返却ができるかを先に実測する (`reference-codex-hook-schema-probe` の実測では、hooks.json に args / blockOnFailure が無い)。できる場合は Claude と対称にする。できない場合は「Codex は書き込み時の guard を持たず、pre-commit と patrol で担保する」という非対称を、本書に明記する。暗黙の非対称は作らない。
- 人が直接置いたファイルは、git の pre-commit (`dev/scripts/git-hooks/`) で同じ判定をする。

## §6 巡回 (patrol)

- doctor の check として `file-placement` scope を足す。`src/doctor/runtime-state-location.ts` (`.ut-tdd` の誤配置を `misplaced` として検出する既存の check) を一般化する。
- 検出するものは次のとおり。
  - `misplaced`: registry と置き場所が一致しない
  - `unreferenced`: 本体 (移行期間中は `src/`、切り替え後は `product/`) の中で、どこからも import されていない (テストからだけの参照も対象)
  - `duplicate`: 同じ種類の正本が 2 か所にある (テンプレート、builtin と disk など)
- 実行するのは、doctor、CI (`harness-check`)、SessionStart の digest (件数だけ) の 3 か所。
- **最初は報告だけにする。** 修正用の PR を自動で作ることはしない (§9 判断 2)。報告の件数が、そのまま誤配置の発生率の計測になる。
- **自動 PR を足す条件**: patrol の実測で、機械的に直せる誤配置 (移動と import の付け替えだけで済むもの) が継続して発生していることが分かった時点で、別の PLAN として起票する。その PLAN では、機械が作った PR の author family と review 経路を先に契約する。

## §7 内部デプロイ (自己ホスティング)

この repo の開発は、**リリース済みの harness** で行う。開発中の `product/` (移行期間中は `src/`) そのものは使わない。

```text
① 開発用 HARNESS = リリース済みの版 (Pack から内部にインストールしたもの)
     ↓ これで hook・gate・review を回す
② 自分自身の設計 / 実装 (product/ は製品。開発ツールとしては直接使わない)
     ↓ canary を作る
③ 内部デプロイ = 新しい版を、自分の開発用 HARNESS にアップグレードする (自分への受入)
     ↓ 問題なければ consumer に配る。問題があれば rollback する
```

- `.claude/settings.json` などの hook は、`node ${CLAUDE_PROJECT_DIR}/src/cli.ts` の直接起動から、インストールした `ut-tdd.mjs` (consumer launcher) 経由に切り替える。
- 新しい gate を足す PR は、その gate 自身では守られない。内部デプロイの後から効く (コンパイラの bootstrap と同じ扱い)。
- 内部デプロイは、consumer への公開より前の受入の工程として置く。v4 の右腕では L12 (受入) の前段にあたる。
- 前提: 安全なアップグレードと rollback (#814)。
- **最初の 1 歩**: canary.5 の公開後に、この repo の開発用 HARNESS を canary.5 にし、運用して詰まった箇所を洗い出す。

## §8 移行の順序

| 段階 | 内容 | 配布への影響 |
|---|---|---|
| 0 | root の役割不明の物を、確認できたものから 1 件ずつ削除 (2026-10-07 実施済み: `tmp_status*.json`、`x.command_id`、`tmp/`、`.pytest_cache/`)。残り (`memory/.update_check` の発生源、ZIP、`prt1-zip-templates.json`) は、既存の PO 条件を確認してから処理する | なし |
| 1 | registry (§4) と、報告だけの patrol (§6)。ルールは**現状の構造**で書き、§2 の矛盾は既知の移行対象として報告する | なし |
| 2 | 書き込み時の guard (§5) | なし |
| 3 | 構造の切り替え (§3): `product/` (core / parts) と `dev/` の新設、テンプレートの移動、`vmodel/` の廃止、リリース工場の `dev/release/` への移動 (先に consumer 側からの import を切り離し、到達しなくなったものだけを動かす)、右腕の設計の層ディレクトリへの移動 (gate の証跡の設計 2 件は対象外で、dev 配下の工程文書置き場へ移す)、使われていないコードの削除、Pack inventory の構造化。v4 の層の切り替え (#822) と**同じ切り替え**で行う (触るファイルがほぼ同じなので、2 回動かさない) | あり。canary で配布し、受入で「Pack = `product/` の中身 + registry が列挙した追加 path」と、consumer に届くテンプレートの一致を確認する |
| 4 | 内部デプロイ (§7) | なし (この repo の運用だけ) |

registry のルールは、段階 3 で目標の構造へ切り替える。段階 1〜2 の間は、現状の構造を正として、新しい散らかりだけを止める。

## §9 設計判断の記録

advisor: `claude-fable-5` (design、2026-10-07)。前提は repo で実測した。

1. **書き込み先の差し替え (`updatedInput`) は採らない。deny して正しい path を示す。**
   - 差し替えると、エージェントの transcript には旧 path へ書けたと残る。そのため、直後の Edit / Read や import の生成が旧 path を参照して壊れる。
   - Codex の hook は入力を書き換えられないので、Claude と Codex の挙動が非対称になり、それ自体が rule-drift の源になる。
   - deny-with-suggestion は決定的で、エージェントは示された path で書き直して自己修復する。
   - 実測: `work-guard.ts` での `updatedInput` の使用は 0 件。
2. **修正用の PR は、当面は自動で作らない。patrol は報告だけにする。**
   - 誤配置の発生率がまだ計測されていない。未計測のまま機構を作らないのは、既存の PO 原則である (advisor ゲート化を見送った 2026-07-28 の判断と同じ形)。
   - 機械が作った PR の author family と review の帰属が、契約されていない。
   - 「移動と import の書き換え」は機械的に見えても、re-export、動的 import、文書内の path 参照で挙動を変えうる。
3. **registry は単独の新しい JSON にしない。** 既存の catalog を参照し、新しいルールだけを自前で定義する。既存 catalog の合成だけにすると、どれか 1 つの変更で置き場所が黙って変わる。単独の JSON にすると、4 つ目の正本ができて既存の catalog と drift する。
4. **未知の種類を止めるのは governed root の中だけにする。** 全域で fail-close にすると、作業中の scratch や新しい文書種で初日から止まる。
5. **構造の切り替えは、v4 の層の切り替えと同時に行う。** テンプレートの移動、`vmodel/` の廃止、層の番号の付け替えは、触るファイル (`loadTemplates`、`build-node.mjs`、Pack inventory、テスト、catalog) がほぼ同じだからである。
6. **(2026-12-04 に草案、2026-12-07 に凍結、Issue #2234) 移動表 (§4.1) の正本は registry とし、JSON は registry から生成する交換形式にする。registry より前の表は、用途を名前に含めた暫定物とする。** (advisor: `claude-fable-5-2`、design、2026-12-04、Issue #2196。前提は HEAD `0394be4a2` で実測した)
   - 「registry ができるまで JSON を正本にし、後で registry が JSON を読み込む」案は採らない。§4 の「生の JSON にはしない」と、判断 3 の「4 つ目の正本を作らない」の両方に反する。
   - 表に書き換えの範囲を持たせない (#2196 で形式を固定済み)。そのため期待 tree は表だけでは決まらず、`base_commit`・表の sha256・codemod の commit の 3 つで決まる。3 つを実行の記録に残す。
   - 期待 tree の一致は、exact head を作った実行と別の clean checkout で確かめる。同じ実行の再実行で得た一致は自明であり、証拠にならない。
   - リハーサルの表は、`docs/templates` 全体を動かさない。§3.5 は `docs/templates/vmodel/` を「廃止」とするので、全体の dir move は vmodel を運んでしまい、目標の構造と食い違う。移動先が §3.1 の tree から一意に決まり、層ディレクトリの名前 (対応表は #1791 で凍結済み) に触れないものだけを選ぶ。
7. **移動表は移動だけを表し、`schema_version: 1` の形式のまま凍結する。削除・統合・区分・中身の振り直しは表に持たせない。** (advisor: `claude-fable-5-2`、design、2026-12-07、Issue #2234。前提は HEAD `6ea8a973c` で実測した。advisor の判定は「条件つきで採る」で、条件の 4 つを §4.1 に取り込んだ)
   - 削除 (`kind: delete`、`schema_version: 2`) は採らない。移動だけの表なら、内容の集合が移動の前後で変わらないことを機械で確かめられる。削除を足すとこの性質が崩れ、codemod の契約 (PR #2254) と実装中の #2235 / #2237 も改訂が要る。削除と統合は、`base_commit` より前の振る舞いを変えない commit で行う。`kind: dir` の move は配下を全部運ぶので、切り替えの後に回すと、消す物の参照まで codemod が書き換えることになる。
   - 区分は `to` から registry で導く値なので、列にしない (判断 3 と同じ理由)。代わりに、`to` が registry のルールにちょうど 1 つ当たることを検査する。
   - 層番号は行ごとに明示し、連鎖・入れ替え・合流は不合格で止める。出口は、`to` を変えた新しい表か、`base_commit` の違う 2 つの表を順に凍結することである。実測: `docs/test-design/harness` の右腕の file (L8 1 本、L9 3 本、L10 1 本、L12 3 本、L11 0 本) を対応表どおりに動かすと、連鎖も合流も 0 件である。ただし測ったのはこの範囲だけなので、根拠にはせず、本番の `base_commit` で検証の規則が判定する。
   - path だけを動かすと、`executed_at_layer` が file 名の層と食い違い、doctor の `test-design-naming` が新しい違反を出す (`src/lint/test-design-naming.ts:87` の照合。実行はしていない)。そのため、「同じ切り替え」を commit の列 (前処理 → 移動 → 中身の振り直し) と定め、移動の commit でだけ、この検査の新しい違反を表から導ける範囲に限って許す。
   - digest は git blob 基準とし、直列化を 1 通りに決める。registry から生成する表の digest を再現できるようにするためである。
   - Issue #2234 の「凍結は #2235 の後」は、④-1 の本番の表の凍結を指すと読む。形式とリハーサルの表は、#2235 を待たずに凍結する。
8. **(草案、2026-12-07、Issue #2339) 段階 1 の registry は path ルールだけを、現状のディレクトリの粗い prefix の表で持つ (§4.2)。** (advisor: `claude-fable-5-2`、design、2026-12-07。前提は `origin/main` の `89adbb874` で実測した)
   - 凍結済みの文書のどれも、`classify(path)` の中身を定めていない。L6 `placement-guard.md` §1 は registry の中身を定めないと明記している。§4 の「既存 catalog の import」は、v-model 文書種 catalog に置き場所の列が無く、`src/schema/route-filing.ts` に path が無いので、import しても path ルールは得られない。
   - 範囲は §8 段階 1 の「ルールは現状の構造で書く」に限る。文書ルールと component ルールは未実装とし、該当する path は path ルールで判定する。
   - 粒度を粗くするのは、段階 1 の目的が新しい散らかりを止めること (§8 末尾) であり、既存の誤配置は patrol と段階 3 の切り替えが扱うためである。誤った deny を 0 件に近づける。
   - AC-083 (a) の合否を Claude の hook の入口に限るのは、Codex の hook の能力の実測 (§5) と pre-commit の有効化 (#2327) が別の Issue で未完であり、それを待つと 2026-12-09 の tripwire (#2196) に間に合わないためである。非対称は §4.2 に明記した。
9. **(草案、2026-12-15、Issue #2323) test-design-naming は旧配置と目標配置を区別し、目標配置では全対象層の directory / filename / metadata を照合する。** 旧配置 `docs/test-design/harness/*.md` の列挙・対象層・判定は従来どおりとし、L11 を旧配置で許可しない。目標配置の repo-root path は `dev/docs/test-design/harness/<layer-dir>/` だが、`repoRoot=dev/` からは `docs/test-design/harness/<layer-dir>/` として解決する。目標配置では全対象 layer directory と filename と `executed_at_layer` の層を照合し、三者が一致しない file は拒否する。L11-ux のみ L11 を対象層に加え、L10 filename + L10 metadata を L11-ux に置く例、L11 filename を別 layer dir に置く例、欠落 metadata をそれぞれ拒否し、対象 0 件は成功にしない。G11 / G13 の process evidence は引き続き test-design ではない。L13-post-deploy は本改訂の範囲外である。期待違反 D は凍結 move table と `base_commit` の blob から動的に導出し、#2671 の r2 表 (`base_commit=0329f8153bb06b2f3463038fb5bc7a695ed49fed`) では層番号変更7件 (L8→L9 3件、L9→L10 3件、L10→L11 UX 1件) すべてが本改訂の対象で D は7件となる。旧表での5件はその版の参考測定に限る。同数でも file/code/reason が異なれば不合格とする。これは既存の移動表の行を追加・変更する判断ではない。

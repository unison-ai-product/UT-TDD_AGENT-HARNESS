---
layer: L4
sub_doc: architecture
status: confirmed
pair_artifact: docs/test-design/harness/L9-repository-placement-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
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

現行のツリーの正本は `docs/governance/repository-structure.md` である。本書は**目標の構造と移行の契約**を定める。§8 の切り替えが完了した時点で、`repository-structure.md` を本書に従って書き換える。それまでは、2 つの文書は「現状 (repository-structure)」と「目標 (本書)」として役割を分け、同じ事項を二重に定めない。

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
| 1 | 配布する部品が `docs/` の中にある | Pack の `docs/templates/` に 101 本 (adapter 35、vmodel 49、github 11 ほか)。同じく配布する部品の skill は root の `skills/` にあり、基準が割れている |
| 2 | リリース工場 (Pack を作って公開する側のコード) と consumer の実行コードが、import で絡み合ったまま配られている | `src/setup/` の 22 本のうち、名前が `pack-publication-*` / `release-*` の 9 本は Pack の生成・公開に使う。しかし、consumer 側の `consumer-local-runtime-admission.ts` と `consumer-runtime-release.ts` から import を辿ると、9 本のうち 6 本 (`pack-publication-assets` / `pack-publication-staging` / `release-aggregate-admission` / `release-artifact-resolver` / `release-channel-adapter` / `release-materializer`) に到達する (`setup/index.ts` を経由しない経路だけで数えた値)。名前では、工場と consumer を分けられない |
| 3 | 使われていないコードが出荷されている | `src/document-disposition/`、`src/execution/`。`src/` からの import は 0 件で、テストからしか参照されていない |
| 4 | 右腕の設計が `docs/process/` に紛れている | L11 / L13 の設計 (`docs/process/evidence/g11-uat-review-design.md`、`g13-post-deploy-verification-design.md`) が、`docs/design/` ではなく process の下にある |
| 5 | source repo 自身の説明やルールが Pack に入っている | `docs/governance/repository-structure.md` は source repo の構造を説明したもので、Pack の構造とは一致しない。`coding-rules.md` などの、自分の開発ルールも同梱されている |
| 6 | 製品が何なのかが二重になっている | consumer が実際に使うのは release asset (`ut-tdd.mjs` と consumer runtime)。一方、Pack repo はテスト (`tests/` 配下 348 ファイル、うち `.test.ts` は 330 本) と CI を含む完全な source になっている |
| 7 | 正本の記述が現実と食い違っている | `repository-structure.md` と ADR-005 は「consumer がこの repo を git dependency (tag-pin) として pull する」と書いている。実際の配布は release asset (canary.2 以降) |
| 8 | 同じ種類のテンプレートの置き場が 2 か所ある | `docs/templates/design/L6-function-spec-template.md` (78 行) と `docs/templates/vmodel/L6-function-spec.md` (56 行) |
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
│   ├── README.md  LICENSE  NOTICE  CHANGELOG.md     製品としての説明・ライセンス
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
│       ├── skills/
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
│   ├── README.md                    この repo の開発の入口
│   ├── tsconfig.json  vitest.config.ts
│   ├── docs/
│   │   ├── governance/              この repo の開発ルール・concept・requirements・ADR
│   │   ├── design/harness/          この repo 自身の設計 (L1-requirements/ … L6-function-design/)
│   │   ├── test-design/harness/     この repo 自身のテスト設計 (v4 の右腕: L7-unit/ L8-as-built/
│   │   │                            L9-integration/ L10-system/ L11-ux/ L12-acceptance/ L13-post-deploy/ L14-operational/)
│   │   └── archive/plans/           旧 PLAN 1,004 本 (凍結・読み取り専用、#533)
│   ├── tests/                       product/ のテスト
│   ├── scripts/                     開発用のスクリプト
│   ├── records/                     規律の証跡の正本 (JSON / JSONL: memory・決定の記録。review receipt を除く)。追跡する
│   └── release/                     リリース工場 (Pack の生成・公開のうち、consumer の入口から import で到達しないものだけ。§4)
│
├── .claude/  .codex/                ▲ 生成物: 内部デプロイが product/parts/adapters から作る。手で編集しない
├── CLAUDE.md  AGENTS.md             ▲ 生成物 + 入口: adapter 部分は生成し、この repo 固有のルールは dev/docs/governance を指すだけ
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
4. それ以外は root に置かせない (§5 の guard が止める)。`.vscode/` は個人の設定なので追跡をやめ、ignore する。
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
│   ├── tests/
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

   `tests/`・`docs/governance`・`docs/process`・`scripts/`・`vitest.config.ts` は入らない (dev 側)。3,178 本から 998 本を filter で選ぶ方式 (allowlist / denylist) をやめ、構造で決まるようにする。dev 専用 path の漏出検査は、「`dev/` が入っていないこと」の 1 行になる。テストと受入は、出荷前に source 側で済ませる。
2. **Release asset** = `product/` をビルドしたもの (現行の 5 本)。builtin のテンプレートは、`product/parts/templates/` から build 時に生成する (#872 のズレが構造的に起きなくなる)。管理知能 (Python) の配布物は、管理知能を作ると決めた時 (v4 の 1.0.0 では作らない。ADR-001 決定 4 の運用上の注記) に asset の一覧の契約へ追加する。
3. **consumer の project** = asset をインストールした結果 (§3.3 の形)。この repo の root の生成物 (▲) も、consumer と同じ手順で作られる。

source の `product/` → Pack repo → asset → consumer とこの repo の root、という 1 本の流れにし、配る物と配らない物が混ざる場所をなくす。

### §3.5 補足の規則

- 本体を `src/` ではなく `product/engine/` とし、信頼の根を `product/kernel/` に分ける。「source」という名前では、本体のコードか開発用のコードかを区別できず、信頼の根もディレクトリの段階で隔離されていないと守れないためである。kernel と engine が互いに知ってよいのは `contracts/` だけとし、これを path で lint する。管理知能 (`product/intelligence/`、Python) と、境界の契約のうち管理知能との契約 (`contracts/kernel-intelligence/`) は、管理知能を作らないので置かない (UTV4-FR-070、2026-11-16 の訂正。2026-11-18 に図と本文を要件へ同期した、#1791)。
- engine は「帯 = ディレクトリ」とし、依存の向きの lint を path だけで判定できるようにする (R3 の実測: 逆向きの依存 0)。
- 設計の文書は、層のディレクトリに置く。右腕の層名は、PO が採択した v4 の構成 (#822) に合わせる。`docs/process/evidence/` にある右腕の設計は、ここへ戻す (矛盾 4)。
- テンプレートは `product/parts/templates/` に一本化し、`docs/templates/vmodel/` は廃止する (矛盾 1 / 8)。
- 使われていないコードは消す (矛盾 3)。
- 製品は release asset と定める。Pack repo は、release asset を再現する source として位置付ける。ADR-005 と `repository-structure.md` の「git dependency で pull する」は、§8 の切り替えで訂正する (矛盾 6 / 7)。

## §4 置き場所の registry (正本)

- 正本は `src/schema/file-placement.ts` とする。zod の schema と、ルールの表を持つ。repo の慣習に合わせて TypeScript で書き、生の JSON にはしない。
- **既存の catalog が置き場所をすでに定めている領域は、その catalog を import して参照する。** 例: `docs/governance/vmodel-document-catalog.md` の文書種、`src/schema/route-filing.ts`。registry が自前で定義するのは、新しいルールだけにする。これは 4 つ目の正本を作って drift させないためである。
- ルールの種類は次の 3 つ。
  - **path ルール**: 区分 (system / parts / dev / tool-root) と、その中の置き場所
  - **文書ルール**: frontmatter の `layer` / `sub_doc` / `doc_type_id` から、置き場所の層を決める
  - **component ルール**: engine の帯と component (R3 で実測した dir。移行期間中は `src/`) ごとに、置き場所を決める。**配る物か配らない物かは、ファイル名ではなく、consumer の入口 (setup・consumer runtime・CLI の consumer 向け command) から import で到達するかで決める。** 到達するものは `product/engine/` に置く。到達しないものだけを `dev/release/` に置ける。到達性は import graph から機械で求める (§2 矛盾 2 の実測では、名前が `pack-publication-*` / `release-*` の 9 本のうち 6 本が到達する)
- **未知の種類**: governed root (`product/`、`dev/`、それと移行期間中の `src/`、`docs/`、`tests/`、`scripts/`) の中で、どのルールにも当たらない新しいファイルは置けない。先に registry へルールを足す。scratchpad、`.ut-tdd/`、ignore 対象は governed root に含めない。
- **例外**: 新しい機構は作らない。foreign-edit override と同じ、理由が必須の one-shot marker (`.ut-tdd/state/placement-override`) を再利用する。使うと消費され、監査ログ `.ut-tdd/logs/placement-overrides.jsonl` に残る。

### §4.1 移動表 (move table) — 草案

> **草案 (2026-12-04)。凍結は 2026-12-07 (月) の予定。** 本節は review の依頼のための草案であり、凍結までは変わりうる。凍結は本節の review の結果を受けて、別の改訂で行う (PO 決定 C'、Issue #2196)。

移動表は、§8 段階 3 の構造の切り替えで「どの path をどこへ動かすか」を列挙した表である。codemod はこの表を読み、`git mv` と参照の書き換えを行う。本節は、v4 roadmap の工程 ④ の計画候補 (`docs/governance/candidates/v4-roadmap/workstreams/06_RESTRUCTURE_AND_REVERSE_REFACTOR.md`、以下 06) の §7 の手順 1 (RP の改訂) のうち、移動表の部分を先に定める (Issue #2196、canary.15 の出口「再編のリハーサル」)。

層番号の対応表 (06 §7 の 10) は本節で定めない。対応表は Issue #1791 で前倒しして凍結済み (2026-11-27 close) であり、正本は v4 の要件候補 (`docs/governance/candidates/ut-tdd-concept-v4-requirements.md`) にある。移動表は層ディレクトリの新しい名前をその対応表から写すだけで、対応を自前で定義しない。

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

**検証の規則** (表が正しいと言える条件。codemod は実行の前にこれを確かめ、1 つでも外れたら何も動かさずに失敗する)

**正規形**: path の各要素を Unicode の単純な小文字化 (JavaScript の `toLowerCase()` 相当) で変換した形を、その path の正規形と呼ぶ。Windows と macOS の既定の checkout は大文字と小文字を区別しないので、正規形が同じ path は同じ場所とみなす。規則 4・5・7 の「同じ」「祖先」「子孫」「存在する」「下」は、**すべて正規形で比べる**。バイト列で比べるのは、規則 3 の `from` の存在の確認と規則 6 の並び順だけである。

1. `base_commit` は 40 桁の小文字 16 進で、origin の `main` の祖先である。
2. path は POSIX 区切りの repo 相対 path で、先頭の `/`、末尾の `/`、`.` と `..` の要素、空の要素を含まない。
3. `kind: file` の `from` は、`base_commit` で追跡されている通常の file (blob。symlink と gitlink を除く) である。`kind: dir` の `from` は `base_commit` の tree であり、移動の対象はその下で追跡されている file だけとする (追跡されない file と ignore 対象は動かさない)。
4. `to` を `base_commit` の tree と、また表の move 同士で正規形で比べ、次の 4 つを満たす。
   - `to` と正規形が同じ path (blob でも tree でも) が `base_commit` に無い。例: 既存の `README.md` があるとき、`to: README.MD` は不可。
   - `to` の祖先のどれとも正規形が同じ blob が `base_commit` に無い。例: 既存の `README.md` があるとき、`to: README.MD/child.json` は不可。
   - `to` の祖先と正規形が同じ tree が `base_commit` にあるなら、その祖先は既存の tree とバイト列でも一致する (大文字小文字だけ違う兄弟の dir を作らない)。例: 既存の `docs/` があるとき、`to: Docs/x.json` は不可。
   - 表の**すべての** move の `to` と、その祖先 (move が暗黙に新しく作る dir を含む) を 1 つの集合に集める。その集合の中で正規形が同じ 2 つの path は、バイト列でも一致する。上の 3 つは `base_commit` の既存 tree だけを見るので、新しく作る共有の祖先同士の衝突を排除できないためである。例: 1 件目の `to` が `product/Parts/templates/prompts`、2 件目の `to` が `product/parts/templates/state/vmodel.json` のとき、`product/Parts` と `product/parts` は正規形が同じでバイト列が違うので不可 (Linux では別の tree、Windows では同じ dir になり、期待 tree が OS で一致しない)。
5. 移動の間で path が重ならない。ある move の `from` または `to` が、別の move の `from` または `to` と、正規形で同じか、その祖先または子孫であってはならない。
6. `moves` は空ではなく、`from` のバイト列の昇順に並び、重複が無い。
7. `from` と `to` のどちらも、正規形で `.git`、`.ut-tdd`、`.claude`、`.codex`、`.github` のどれかと同じか、その下であってはならない (生成物と実行状態。§3.1 の ▲ と ●)。例: `to: .GITHUB/review.json` は不可。表の file 自身も、正規形で比べて移動の対象に含めない。

**置き場**

- 暫定の表は `docs/governance/candidates/v4-roadmap/migration/` に置く (v4 roadmap の移行の証跡 JSON の既存の置き場。新しいディレクトリは作らない)。
- file 名は `issue<番号>-move-table-<用途>.json` とし、用途を名前に必ず含める。canary.15 の再編のリハーサルの表は `issue2196-move-table-rehearsal-canary15.json` である。06 §3.3 の「B で凍結済みの移動表」(④-1 の切り替えで使う本番の表) と取り違えないため、`move-table.json` のような用途の無い名前にしない。
- 表の file は `base_commit` より後の commit に置いてよい。期待 tree (下の「期待 tree」) に表の file は含まれない。
- 草案の段階の表は例示用の最小限 (2 件) とする。`kind: dir` の例として `docs/templates/prompts` → `product/parts/templates/prompts`、`kind: file` の例として `docs/templates/state/vmodel.json` → `product/parts/templates/state/vmodel.json` を置く。どちらも移動先が §3.1 の tree (`product/parts/templates/prompts/`・`state/`) から一意に決まり、層ディレクトリの名前と `docs/templates/vmodel/` (§3.5 で廃止) に触れない。参照は `src/`・`tests/`・設計文書にあり、§4.1 末尾の 3 つの論点 (書き換えから除く領域、`artifactPrefix`、区切りごとの文字列) をすべて含む。

**凍結の規則**

- 表は、非著者 family の review を通って `main` に merge された時点で凍結する。凍結した表は書き換えない。`moves` か `base_commit` を変えるときは、用途の名前を変えた新しい file を作る (例: `...-rehearsal-canary15-r2.json`)。古い file は削除せず、どの file を使ったかを実行の記録に残す。
- 草案の段階 (本節が凍結されるまで) に merge された表は、例示であり凍結していない。凍結の前に中身を差し替えてよい。
- 実行の記録には、表の file の path と sha256、`base_commit`、codemod を実行した commit の SHA の 3 つを必ず残す。参照の書き換えの範囲は表に無いので、期待 tree は (`base_commit`、表の sha256、codemod の commit) の 3 つで決まる。どれか 1 つでも欠けると、期待 tree を再現できない。

**期待 tree とリハーサルの成功の定義** (06 §3.3 の検証方式を、canary.15 のリハーサルに当てはめたもの)

1. 表が上の検証の規則に合格する。
2. codemod が、`base_commit` から作った使い捨ての branch で exit 0 で終わり、その branch の head (exact head) を作る。
3. exact head を作った実行とは**別の clean checkout** で、同じ 3 つの入力から期待 tree を作り直し、その tree の hash が exact head の tree の hash と一致する。同じ checkout で同じ codemod を再実行した一致は、自明に成り立つので証拠にしない。改行 (CRLF / LF) と列挙の順序の非決定性を見るため、2 つの実行は別の OS (Windows と Linux) で行うことを推奨する。
4. exact head で typecheck が通り、`base_commit` で移動元の path を参照していた `tests/` の file の Vitest が通る。

1〜4 がすべて成り立ったときだけ「成功」と記録する。2 と 3 だけが成り立ったときは「部分成功」と記録し、「成功」と書かない。

**codemod の設計文書に委ねる事項** (表の形式では決めない。codemod の担当と合意してから実行する)

- 書き換えから除く領域。少なくとも `docs/archive/`、`.ut-tdd/audit/`、`docs/governance/candidates/v4-roadmap/migration/` の証跡 JSON (過去の時点の記録であり、書き換えると記録が変わる)。
- repo の中の置き場ではなく、consumer や Pack に届く path を表す文字列を書き換えない規則。例: `src/setup/authoring-template-inventory.ts` の `artifactPrefix` は、`sourcePrefix` と同じ `docs/templates/...` という値だが、consumer の導入先の path を表す。
- `join(repoRoot, "docs", "templates", "prompts")` のように、path を区切りごとの文字列に分けて組み立てる参照の扱い (`src/lint/asset-drift.ts` など)。

## §5 書き込み時の guard

- `PreToolUse(Edit|Write|MultiEdit)` の既存 hook (`.claude/hooks/work-guard.ts`) を拡張する。
- **新しいファイル**の書き込みについて、registry で置き場所を判定する。違反していれば **deny** し、正しい path を理由として返す (deny-with-suggestion)。エージェントは、示された path で書き直す。結果として、ファイルは正しい場所に置かれる。
- **書き込み先を差し替える方式 (`updatedInput` での path の書き換え) は採らない** (§9 判断 1)。
- 既存ファイルの編集は、置き場所の判定の対象にしない。既存の誤配置は patrol が扱う。
- **Codex 側**: Codex の hook で、deny とメッセージの返却ができるかを先に実測する (`reference-codex-hook-schema-probe` の実測では、hooks.json に args / blockOnFailure が無い)。できる場合は Claude と対称にする。できない場合は「Codex は書き込み時の guard を持たず、pre-commit と patrol で担保する」という非対称を、本書に明記する。暗黙の非対称は作らない。
- 人が直接置いたファイルは、git の pre-commit (`scripts/git-hooks/`) で同じ判定をする。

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
| 3 | 構造の切り替え (§3): `product/` (core / parts) と `dev/` の新設、テンプレートの移動、`vmodel/` の廃止、リリース工場の `dev/release/` への移動 (先に consumer 側からの import を切り離し、到達しなくなったものだけを動かす)、右腕の設計の層ディレクトリへの移動、使われていないコードの削除、Pack inventory の構造化。v4 の層の切り替え (#822) と**同じ切り替え**で行う (触るファイルがほぼ同じなので、2 回動かさない) | あり。canary で配布し、受入で「Pack = `product/` の中身 + registry が列挙した追加 path」と、consumer に届くテンプレートの一致を確認する |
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
6. **(草案、凍結は 2026-12-07 の予定) 移動表 (§4.1) の正本は registry とし、JSON は registry から生成する交換形式にする。registry より前の表は、用途を名前に含めた暫定物とする。** (advisor: `claude-fable-5-2`、design、2026-12-04、Issue #2196。前提は HEAD `0394be4a2` で実測した)
   - 「registry ができるまで JSON を正本にし、後で registry が JSON を読み込む」案は採らない。§4 の「生の JSON にはしない」と、判断 3 の「4 つ目の正本を作らない」の両方に反する。
   - 表に書き換えの範囲を持たせない (#2196 で形式を固定済み)。そのため期待 tree は表だけでは決まらず、`base_commit`・表の sha256・codemod の commit の 3 つで決まる。3 つを実行の記録に残す。
   - 期待 tree の一致は、exact head を作った実行と別の clean checkout で確かめる。同じ実行の再実行で得た一致は自明であり、証拠にならない。
   - リハーサルの表は、`docs/templates` 全体を動かさない。§3.5 は `docs/templates/vmodel/` を「廃止」とするので、全体の dir move は vmodel を運んでしまい、目標の構造と食い違う。移動先が §3.1 の tree から一意に決まり、層ディレクトリの名前 (対応表は #1791 で凍結済み) に触れないものだけを選ぶ。

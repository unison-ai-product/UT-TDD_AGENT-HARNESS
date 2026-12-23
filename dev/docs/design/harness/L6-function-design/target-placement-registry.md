---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_target_placement_registry
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-target-placement-registry-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2412
---

# 目標構造の registry (段階 3) の行と本番移動表の生成器 (Issue #2412)

改訂履歴: r3 は PR #2438 の review r2 PASS で pair-freeze した。r4 (2026-12-09、Issue #2412・#2419・#2196) は §7 AC-082 (a) の対象外に過去時点の記録 path を追加し、検査対象 tree を定めた。r5 (2026-12-18、Issue #2412 / #2844) は O-09 の決定を §3.4 の TPR-079 として追加し、§8 O-09 を解決済みにし、L7 §5 に実定数を縛る candidate oracle を追加した。r5 では既存行 ID と他節の契約を変えていない。現在の文書状態は frontmatter `status` が正本である。本書は実装済み API を記述するものではない。

`dev/docs/design/harness/L4-basic-design/repository-placement.md` (以下 RP) §4.1 は、④-1 の本番の移動表を「registry (段階 3 の目標構造のルール) から生成し、review を経て凍結する」と定める。RP §4.2 の「後続」は、段階 3 への差し替えに次の 3 つを含める。本書はこの 3 つの中身と、行から表を作る生成器を定める。

- 旧 governed root (`src/`・`docs/`・`dev/tests/`・`dev/scripts/`) のルールを外す
- 区分 (system / parts / dev / tool-root) を付ける
- `product/`・`dev/` に行を持たせる

**r2 の改訂 (2026-12-08)**: 切り替えは 1 回だけとし、表を A と B に分けない (control と advisor `claude-fable-5-2` の決定)。本番の表は、r1 の表 A の行、層番号の振り直し (TPR-030〜037)、vmodel の雛形の分け直し (TPR-060〜078)、L6 の雛形を 1 本にすること (前処理) を含む。これで UTV4-AC-082 (a)(b)(c) を同じ表で満たす。`src/` は経過措置の行で表から外す (§8 の O-01)。あわせて、review の指摘 (r1 の P1: 本番の表が自分自身を動かす) を直した (TPR-020 の `keep`、§5 の規則 3)。

## 1. 範囲と所有境界

| 事項 | 本書での扱い |
|---|---|
| 目標構造の行 (区分・目標の path・移動元) | §2・§3 で定める |
| 移動しない path の暫定の行 (経過措置) | §4 で定める |
| 生成器 (行と tree から表を作る規則、失敗の条件、報告) | §5 で定める |
| 段階 3 の `classify` (切り替え後の置き場の判定) | §6 で定める |
| 本番の表の凍結・digest の記録の順序、UTV4-AC-082 (a) と AC-083 (d) の対象の定義 | §7 で定める。凍結の規則そのものは RP §4.1 (凍結済み) のまま |
| RP §3 が一意に定めない置き場 | 行にせず、§8 に未決として列挙する |
| 移動表の形式・直列化・検証の規則 1〜7 | RP §4.1、`src/schema/file-placement.ts` (PR #2365)。変えない |
| codemod (参照の書き換え)、期待 tree の照合 | Issue #2237、#2238。触れない |
| AC-082 の検査器 | Issue #2419 (Codex lane)。本書は §7 で検査の対象の範囲を定め、旧語の語彙と一致の境界は OVB 書 (`old-vocabulary-boundary.md`) が定める。検査器の置き場と CLI は #2419 が決める |
| `src/` の帯への振り分け | Issue #2420。本書は経過措置の行の `ownerIssue` に使う |

- 生成器は、Codex lane が #2196 で一度担当を宣言したが、その後 control への返答で「段階 3 の registry と生成器は Codex lane で着手も計画化もしていない、Claude 側で進める」と取り下げた。本書が生成器まで定め、実装は Issue #2412 の code の PR で行う。
- **registry は 1 つである** (RP §9 判断 3)。行は `src/schema/file-placement.ts` に TypeScript の定数として置く。JSON の表は行から生成する交換形式であり、行が JSON を読む向きにはしない (RP §9 判断 6)。本書の §3・§4 の表は、定数の中身を review するための設計であり、実装の PR は定数と本書の表が一致することを本文で示す。
- 層番号の対応は #1791 の対応表 (`dev/docs/governance/candidates/ut-tdd-concept-v4-requirements.md` の「層番号の旧→新対応表」) から写す。本書は対応を自前で定義しない。

## 2. 行の形

```ts
type PlacementClass = "system" | "parts" | "dev" | "tool-root";

type TargetPlacementRow =
  | {
      id: string; // "TPR-001" の形。不透明な ID
      placementClass: PlacementClass;
      form: "path";
      target: string; // subtree なら "P/"、file なら "P"
      source: string | null; // 移動元。target と同じ形。null は移動元なし
      keep?: readonly string[]; // source が subtree のとき、動かさずに残す下の subtree ("K/")
    }
  | {
      id: string;
      placementClass: PlacementClass;
      form: "layer-files";
      target: string; // subtree "P/" だけ
      sourceDir: string; // subtree "S/" だけ
      fromLayer: number; // v3.1 の層番号
      toLayer: number; // v4 の層番号 (#1791 の表から写す)
    };

type TransitionalPlacementRow = {
  id: string; // "TRN-001" の形
  path: string; // 現行の path。subtree なら "P/"、file なら "P"
  ownerIssue: number; // 移す先を決める・移す担当の Issue
  reason: string; // 移さない理由
};
```

- **区分** (RP §4 の path ルールの区分) は、目標構造の行が持つ値である。移動表には列として持たない (RP §4.1 の「表に書かないもの」)。表の `to` の区分は、`to` に当たる行から導く。
  - `system`: `product/` の中で `parts/` を除くもの (kernel・engine・contracts、製品の説明と manifest)
  - `parts`: `product/parts/` の下 (そのまま配る部品)
  - `dev`: `dev/` の下 (配らない物)
  - `tool-root`: root に残す目標 path。通常はツールが root を要求する物 (RP §3.1 の ●) であり、L4 §3.1 が明示する repo 固有の例外も含む。生成物 (▲) は行にしない (RP §4.1 の規則 7 で移動の対象外であり、内部デプロイが作る)
- **path の形**: `target`・`source`・`sourceDir`・`keep`・`path` は、RP §4.1 の規則 2 を満たす repo 相対 path で、subtree は末尾に `/` を 1 つ付ける (RP §4.2 の subtree の行と同じ表し方)。
- **form `path`**: `source` の subtree (または file) をそのまま `target` へ動かす。`source` が `null` の行は、移動元を持たない置き場 (切り替えの後に新しい file を置く場所) である。`source` と `target` が同じ行は、その場に残る物である。
- **`keep`**: `source` の subtree の下で、動かさずにその場に残す subtree である。`keep` のある行は、dir の move を 1 件ではなく、`keep` を避ける最小の move の組に分けて作る (§5 の規則 3)。RP §4.1 の規則 5 (移動の間で path が重ならない) を保ったまま、移動表の置き場 (RP §4.1 の「置き場」) のような動かせない subtree を残すためである。`keep` の各 path は、経過措置の行の `path` と同じでなければならない (§5 の「行同士の整合」)。
- **form `layer-files`**: `sourceDir` の直下にあり、名前が `L<fromLayer>-` で始まる追跡 file を、1 件ずつ `target` の直下へ動かす。動かした先の名前は、先頭の `L<fromLayer>-` を `L<toLayer>-` に替え、残りを変えない。#1791 の表の 1 行を 1 つの行に写す (層番号の算術にしない、RP §4.1 の「層番号の扱い」)。
- **経過措置の行** (`TransitionalPlacementRow`) は区分を持たない。現行の構造の path を、移す先が決まるまでその場に置くための行である (§4)。

## 3. 目標構造の行

base: `origin/main` の `c3bcc82b9` (`git ls-tree` と `git ls-files` の実測)。「本番」の列が「入れる」の行が、本番の表の生成の対象である (§5 の入力 2)。「入れない」の行の移動元は、経過措置の行になる (§4)。

**3.1 parts**

| ID | form | target | 移動元 | 本番 | 根拠 |
|---|---|---|---|---|---|
| TPR-001 | path | `product/parts/skills/` | `product/parts/skills/` | 入れる | RP §3.1 の `parts/skills/`、§2 矛盾 1 |
| TPR-002 | layer-files | `product/parts/templates/design/` | `docs/templates/design/` の `L6-` (→ `L6-`) | 入れる | RP §3.1 の `templates/design/`。vmodel の行 (TPR-060〜066) と同じ dir に入るので `layer-files` にする |
| TPR-003 | path | `product/parts/templates/github/` | `product/parts/templates/github/` | 入れる | RP §3.1 の `templates/github/` |
| TPR-004 | path | `product/parts/templates/prompts/` | `product/parts/templates/prompts/` | 入れる | RP §3.1、§4.1 のリハーサルの表 |
| TPR-005 | path | `product/parts/templates/state/` | `product/parts/templates/state/` | 入れる | RP §3.1、§4.1 のリハーサルの表 |
| TPR-007 | path | `product/parts/adapters/claude/` | なし | 入れる | RP §3.1。中身は §8 の O-05 |
| TPR-008 | path | `product/parts/adapters/codex/` | なし | 入れる | RP §3.1。中身は §8 の O-05 |

**3.2 vmodel の雛形の分け直し** (RP §3.5 の `docs/templates/vmodel/` の廃止。UTV4-AC-082 (b))

`docs/templates/vmodel/` の直下の層の雛形を、層で `templates/design/` (L0〜L6) と `templates/test-design/` (L7〜L14) に分ける。test-design の側は #1791 の表で層番号を振り直す。どれも form `layer-files`、`sourceDir` は `docs/templates/vmodel/`、区分は `parts` である。

| ID | target | 層 (→ 新) | 当たる file (base `c3bcc82b9`) |
|---|---|---|---|
| TPR-060 | `product/parts/templates/design/` | `L0-` (→ `L0-`) | `L0-charter.md` |
| TPR-061 | 同上 | `L1-` (→ `L1-`) | `L1-requirements.md` |
| TPR-062 | 同上 | `L2-` (→ `L2-`) | `L2-screen-list.md` |
| TPR-063 | 同上 | `L3-` (→ `L3-`) | `L3-functional-requirements.md` |
| TPR-064 | 同上 | `L4-` (→ `L4-`) | `L4-architecture.md` ほか 6 本 |
| TPR-065 | 同上 | `L5-` (→ `L5-`) | `L5-module-decomposition.md`、`L5-physical-data.md` |
| TPR-066 | 同上 | `L6-` (→ `L6-`) | `L6-function-spec.md` (前処理で 1 本にした後は 0 件または 1 件、§7) |
| TPR-067 | `product/parts/templates/test-design/` | `L7-` (→ `L7-`) | `L7-unit-test-design.md` |
| TPR-068 | 同上 | `L8-` (→ `L9-`) | `L8-integration-test-design.md` |
| TPR-069 | 同上 | `L9-` (→ `L10-`) | `L9-system-test-design.md` |
| TPR-070 | 同上 | `L10-` (→ `L11-`) | `L10-ux-validation.md` |
| TPR-071 | 同上 | `L11-` (→ `L12-`) | `L11-trace-uat.md` |
| TPR-072 | 同上 | `L12-` (→ `L12-`) | `L12-acceptance-test-design.md` |
| TPR-073 | 同上 | `L13-` (→ `L13-`) | `L13-production-observation.md` |
| TPR-074 | 同上 | `L14-` (→ `L14-`) | `L14-operational-test-design.md` |

vmodel の層の雛形以外の 3 つは、RP §3.1 の図に置き場が無い。vmodel を廃止する (AC-082 (b)) には動かす先が要るので、`product/parts/templates/` の直下に置く行にする。RP §3.1 の図に行を足す改訂が要る (§8 の O-04、review で確かめる)。

| ID | form | target | 移動元 |
|---|---|---|---|
| TPR-076 | path | `product/parts/templates/optional/` | `product/parts/templates/optional/` |
| TPR-077 | path | `product/parts/templates/review-examples/` | `product/parts/templates/review-examples/` |
| TPR-078 | path | `product/parts/templates/README.md` | `product/parts/templates/README.md` |

- 雛形の名前の層番号を振り直すと、雛形を名前で読む code (例: `src/setup/vmodel-template-assets.ts` の `ut-tdd-vmodel-templates/L8-integration-test-design.md` のような alias つきの指定) の書き換えが要る。書き換えは codemod (#2237) の範囲であり、本書では定めない。

**3.3 system**

| ID | form | target | 移動元 | 本番 | 根拠 |
|---|---|---|---|---|---|
| TPR-010 | path | `product/README.md` | `README.md` | 入れない | RP §3.1 の product/ の説明 |
| TPR-011 | path | `product/LICENSE` | `LICENSE` | 入れない | 同上 |
| TPR-012 | path | `product/NOTICE` | `NOTICE` | 入れない | 同上 |
| TPR-013 | path | `product/CHANGELOG.md` | `CHANGELOG.md` | 入れない | 同上 |
| TPR-014 | path | `product/.node-version` | `.node-version` | 入れない | RP §3.1、§3.4。CI の参照は §8 の O-12 |
| TPR-015 | path | `product/kernel/` | なし | 入れる | RP §3.1、§3.5。中身は §8 の O-01 |
| TPR-016 | path | `product/engine/` | なし | 入れる | RP §3.1、§3.5。中身は §8 の O-01 |
| TPR-017 | path | `product/contracts/` | なし | 入れる | RP §3.1。移動元を持つ現行の path は無い |

**3.4 dev**

| ID | form | target | 移動元 | 本番 | 根拠 |
|---|---|---|---|---|---|
| TPR-020 | path | `dev/docs/governance/` | `docs/governance/`。`keep`: `docs/governance/candidates/v4-roadmap/migration/` | 入れる | RP §3.1。`keep` は本番の表の置き場 (RP §4.1 の「置き場」) を動かさないため (RP §4.1 の規則 7) |
| TPR-021 | path | `dev/docs/design/harness/L0-planning/` | `dev/docs/design/harness/L0-planning/` | 入れる | RP §3.1、#1791 (L0〜L6 は据え置き) |
| TPR-022 | path | `dev/docs/design/harness/L1-requirements/` | `dev/docs/design/harness/L1-requirements/` | 入れる | 同上 |
| TPR-023 | path | `dev/docs/design/harness/L2-screen/` | `dev/docs/design/harness/L2-screen/` | 入れる | 同上 |
| TPR-024 | path | `dev/docs/design/harness/L3-functional/` | `dev/docs/design/harness/L3-functional/` | 入れる | 同上 |
| TPR-025 | path | `dev/docs/design/harness/L4-basic-design/` | `dev/docs/design/harness/L4-basic-design/` | 入れる | 同上 |
| TPR-026 | path | `dev/docs/design/harness/L5-detailed-design/` | `dev/docs/design/harness/L5-detailed-design/` | 入れる | 同上 |
| TPR-027 | path | `dev/docs/design/harness/L6-function-design/` | `dev/docs/design/harness/L6-function-design/` | 入れる | 同上 |
| TPR-030 | layer-files | `dev/docs/test-design/harness/L7-unit/` | `docs/test-design/harness/` の `L7-` (→ `L7-`) | 入れる | RP §3.1 の右腕の dir 名、#1791 |
| TPR-031 | layer-files | `dev/docs/test-design/harness/L9-integration/` | 同 `L8-` (→ `L9-`) | 入れる | 同上 (v3.1 の L8 結合 → v4 の L9) |
| TPR-032 | layer-files | `dev/docs/test-design/harness/L10-system/` | 同 `L9-` (→ `L10-`) | 入れる | 同上 (v3.1 の L9 総合 → v4 の L10) |
| TPR-033 | layer-files | `dev/docs/test-design/harness/L11-ux/` | 同 `L10-` (→ `L11-`) | 入れる | 同上 (v3.1 の L10 UX → v4 の L11) |
| TPR-034 | layer-files | `dev/docs/test-design/harness/L12-acceptance/` | 同 `L11-` (→ `L12-`) | 入れる | 同上 (v3.1 の L11 の UAT → v4 の L12) |
| TPR-035 | layer-files | `dev/docs/test-design/harness/L12-acceptance/` | 同 `L12-` (→ `L12-`) | 入れる | 同上 (番号は同じ。意味は v4 の受入) |
| TPR-036 | layer-files | `dev/docs/test-design/harness/L13-post-deploy/` | 同 `L13-` (→ `L13-`) | 入れる | 同上 |
| TPR-037 | layer-files | `dev/docs/test-design/harness/L14-operational/` | 同 `L14-` (→ `L14-`) | 入れる | 同上 |
| TPR-038 | path | `dev/docs/test-design/harness/L8-as-built/` | なし | 入れる | RP §3.1、#1791 (v4 の L8 は新設) |
| TPR-039 | path | `dev/docs/archive/plans/` | `dev/docs/archive/plans/` | 入れる | RP §3.1 |
| TPR-040 | path | `dev/tests/` | `dev/tests/` | 入れる | RP §3.1。条件は §7 |
| TPR-041 | path | `dev/scripts/` | `dev/scripts/` | 入れる | RP §3.1。条件は §7 |
| TPR-042 | path | `dev/vitest.config.ts` | `vitest.config.ts` | 入れる | RP §3.1 の `dev/ … vitest.config.ts`。TPR-040 と組 |
| TPR-043 | path | `dev/records/` | なし | 入れる | RP §3.1 |
| TPR-044 | path | `dev/release/` | なし | 入れる | RP §3.1、§4 の component ルール。中身は §8 の O-01 |
| TPR-045 | path | `dev/README.md` | なし | 入れる | RP §3.1 |
| TPR-079 | path | `dev/docs/process/` | `dev/docs/process/` | 入れる | RP §3.5 の設計資料。`dev/docs/process/evidence/g11-uat-review-design.md` と `g13-post-deploy-verification-design.md` を含む。O-09 の決定を本番行へ昇格し、TRN-016 から除外する |

TPR-079 は仮計数でなく、`base_commit` の追跡 tree から通常の subtree 規則で対象 file を導出する。cf0fb9b78 の全追跡 tree を用いたメモリ試算では、実 `TARGET_PLACEMENT_ROWS` と `PRODUCTION_ROW_IDS` に TPR-079 を追加し、実 `TRANSITIONAL_PLACEMENT_ROWS` から TRN-016 を除いた上で `rowsToMoves` を実行・展開した結果、移動行は 336→337、対象 file は 1545→1573 (28 file 増)、移動先衝突は 0。これらは設計時の整合証跡であり、実装時の registry / file 件数を固定値にしない。

- 実測の件数 (base `c3bcc82b9`): `docs/test-design/harness/` の直下の file は、`L7-` 151、`L8-` 1、`L9-` 3、`L10-` 1、`L11-` 0、`L12-` 3、`L13-` 0、`L14-` 2、層番号で始まらないもの 2 (§8 の O-07)。`L11-` と `L13-` は 0 件なので、TPR-034・TPR-036 は表に行を出さない (§5 の規則 5)。
- TPR-034 と TPR-035、TPR-071 と TPR-072 は同じ dir に入る (v3.1 の L11 と L12 の合流)。名前が衝突すると RP §4.1 の規則 4・5 で表が不合格になる。base `c3bcc82b9` では衝突しない (`L12-trace-uat.md` と `L12-acceptance-test-design.md`) が、本番の `base_commit` の検証で判定する (RP §4.1 の「連鎖・入れ替え・合流」)。
- 層番号が変わる行の `to` の file は、移動の commit で `test-design-naming` の新しい違反になる。その扱いは RP §4.1 の「切り替えの commit の列」が定める (本書は変えない)。
- 移動元が `null` の行は move を作らない。「入れる」は「切り替えと同時に置き場として有効にする」の意味である。

**3.5 tool-root** (その場に残る。`source` は `target` と同じで、表に行を出さない)

| ID | target |
|---|---|
| TPR-050 | `package.json` |
| TPR-051 | `package-lock.json` |
| TPR-052 | `biome.json` |
| TPR-053 | `.gitignore` |
| TPR-054 | `.gitattributes` |
| TPR-055 | `.editorconfig` |
| TPR-056 | `SECURITY.md` |

- `.github/`・`.ut-tdd/`・`.claude/`・`.codex/`・`CLAUDE.md`・`AGENTS.md` は生成物または実行状態なので行にしない (RP §4.1 の規則 7、§3.1 の ▲)。`CLAUDE.md`・`AGENTS.md` は規則 7 の列挙に無いが、RP §3.1 が root の生成物と定めるので動かさない。
- TPR-056 は、この repo 固有の脆弱性報告方針である `SECURITY.md` を手で管理し、root に残す L4 §3.1 の明示的な例外である。GitHub は `.github/SECURITY.md` も受理するため、root が GitHub に必須とは説明しない。Pack には含めない。
- `.vscode/` は追跡をやめる (RP §3.1 の root の規則 4)。削除なので表では表さず、`base_commit` より前の前処理の commit で行う (RP §4.1 の「削除」)。前処理が済むまでは経過措置の行である。

## 4. 経過措置の行 (移動しない path)

RP §4.1 の「表に無い path」は、切り替えと同じ commit の列で旧 governed root のルールを外すと定める。本番の表は `src/` などを動かさないので、旧 governed root のルールをすべて外すと、まだ動かさない `src/` や `docs/handover/` への新しい file が §4 の「未知の種類」として止まり、開発が止まる。そこで、ルールを外すのは**動かした移動元だけ**とし、動かさない path は経過措置の行で置き場として残す。

- 経過措置の行は、`ownerIssue` (移す先を決める、または移す担当の Issue) と `reason` を必ず持つ。これは RP §4.1 の「表に無い path」の 3 つ目 (`misplaced` を 0 件にするか、残す理由と担当を書いた Issue にする) を、行の段階で満たす形である。
- 経過措置の行は区分を持たない (現行の構造では 1 つの dir に区分が混ざる、RP §4.2 の「区分」)。
- 経過措置の行の初期値は、§3 の「入れない」の行の移動元、§3 の行の `keep`、§8 の各未決の対象である。`src/` の `ownerIssue` は #2420、それ以外は #2412 とする。行の一覧は、実装の PR が `base_commit` で §5 の規則 7 を満たすように作り、PR の本文に一覧と各 `ownerIssue` を書く。
- `docs/governance/candidates/v4-roadmap/migration/` (TPR-020 の `keep`) は、移動表の置き場 (RP §4.1) であり、codemod の入力の読み込み (`src/restructure/move-table-input.ts` の `MOVE_TABLE_ROOT`) が参照する。本番の表を動かさないために残す。移す先は、表を使い終えた後に決める。

## 5. 生成器

**入力**

1. `base_commit` (RP §4.1 の規則 1)。
2. 生成の対象の行の ID の集合 (§3 の「本番」が「入れる」の行。実装は定数 `PRODUCTION_ROW_IDS` に持つ)。
3. 行の定数 `TARGET_PLACEMENT_ROWS` と `TRANSITIONAL_PLACEMENT_ROWS` (`src/schema/file-placement.ts`)。生成器は `base_commit` を checkout した tree の上で実行し、その tree の定数を使う。実行した tree の HEAD が `base_commit` でなければ失敗する (working tree の別の版の行で表を作らない)。
4. `base_commit` で追跡されている file と tree の一覧 (既存の `src/restructure/git-tree.ts` の `listTreeFiles` で読む)。
5. 表を書く path (RP §4.1 の置き場)。

**行から move を作る規則** (対象の行を `id` の順に評価し、結果を合わせて 1 つの表にする)

1. form `path` で `source` が `null`: move を作らない。
2. form `path` で `source` と `target` が同じ: move を作らない。
3. form `path` で `source` が subtree:
   - `keep` が無い: `{ from: source (末尾の / を除く), to: target (末尾の / を除く), kind: "dir" }` を 1 件作る。
   - `keep` がある: `source` から各 `keep` までの間の各 dir について、その直下の子 (追跡された file または tree) のうち、どの `keep` の祖先でも `keep` そのものでもないものを、1 件ずつ動かす (子が tree なら `kind: "dir"`、blob なら `kind: "file"`)。動かした先は、`target` に `source` からの相対 path を連結したものである。例: `source` `docs/governance/`、`keep` `docs/governance/candidates/v4-roadmap/migration/` では、`docs/governance/` の直下の子のうち `candidates` 以外、`docs/governance/candidates/` の直下の子のうち `v4-roadmap` 以外、`docs/governance/candidates/v4-roadmap/` の直下の子のうち `migration` 以外を動かす。
   - `source` が file: `{ from: source, to: target, kind: "file" }` を 1 件作る。
4. form `layer-files`: `sourceDir` の直下 (孫を含まない) にある追跡 file のうち、名前が `L<fromLayer>-` で始まるものごとに、`{ from: <その file>, to: target + "L<toLayer>-" + <名前の残り>, kind: "file" }` を作る。`L1-` は `L10-` に当たらない (区切りの `-` まで含めて比べる)。
5. form `layer-files` で当たる file が 0 件: move を作らず、失敗にしない。0 件だったことを報告に出す。
6. form `path` の `source` が `base_commit` に無い (subtree なら tree、file なら blob として無い): 何も出力せずに失敗する (`source_missing`)。行と tree の食い違いを黙って飛ばさない。
7. **網羅**: `base_commit` で追跡されているすべての file が、次のどれかにちょうど 1 つ当たる。当たらない file、2 つ以上に当たる file があれば、何も出力せずに失敗する (`coverage_gap`・`coverage_overlap`)。
   - 対象の行が作った move の `from` (dir の move ならその下)
   - 経過措置の行の `path`
   - `tool-root` の行の `target`
   - RP §4.1 の規則 7 の対象 (`.git`・`.ut-tdd`・`.claude`・`.codex`・`.github` の下) と、RP §3.1 の root の生成物 (`CLAUDE.md`・`AGENTS.md`)

**出力**

- 表は RP §4.1 の形式 (`schema_version: 1`) で、`moves` を `from` のバイト列の昇順に並べ、`serializeMoveTable` (`src/schema/file-placement.ts`) の直列化で書く。書く前に `MoveTableSchema` と RP §4.1 の検証の規則 2〜7 (既存の `src/restructure/move-table-validation.ts` の `validateMoveTable`。規則 7 の「表の file 自身」には入力 5 の path を渡す) を通し、1 つでも外れたら何も書かずに失敗する。表の置き場が move の `from` または `to` の下に入る行の組は、ここで規則 7 として止まる。
- 表と別に、報告を出す (表には入れない)。
  - 経過措置の行ごとの追跡 file の件数と `ownerIssue`。
  - 0 件の `layer-files` の行の `id`。
- 表の置き場と名前は RP §4.1 の「置き場」に従う: `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production.json`。TPR-020 の `keep` により、この置き場は動かない。
- 生成器は純関数 (§10 の `rowsToMoves`) と、git を読んで file を書く薄い入口に分ける。入口の置き場は実装の PR が決める (提案: `src/restructure/move-table-generation.ts`)。

**行同士の整合** (行の定数の単体テストで確かめる。生成の前提)

- 目標構造の行の `target` は、RP §4.2 の排他と同じ規則を満たす。subtree の `target` 同士は祖先と子孫の関係に無く、file の `target` はどの subtree の `target` の下にも無い。例外は form `layer-files` の行同士で、同じ `target` を共有してよい (TPR-002 と TPR-060〜066 など)。
- 移動元 (`source`・`sourceDir`) 同士は、RP §4.1 の正規形で同じでも祖先・子孫でもない。例外は 2 つある。form `layer-files` の行同士は同じ `sourceDir` を共有してよい (名前の先頭の `L<n>-` で分かれる)。form `layer-files` の `sourceDir` の下にある form `path` の `source` は、その `sourceDir` を持つどの `layer-files` の行の `L<fromLayer>-` にも当たらなければよい (TPR-076〜078 は `docs/templates/vmodel/` の下の subtree と `README.md` で、`L<n>-` で始まらない)。
- `keep` の各 path は、その行の `source` の真の子孫の subtree で、経過措置の行の `path` と同じである (`keep_uncovered`)。
- 経過措置の行の `path` 同士も同じ排他を満たす。生成の対象の行の移動元とは重ならない。例外は、その行の `keep` と同じ経過措置の行と、form `layer-files` の `sourceDir` の直下にあって `L<fromLayer>-` で始まらない file の経過措置の行 (O-07) である。
- `tool-root` の行の `target` は root 直下の file である。`product/`・`dev/` の下の `target` は `tool-root` でない。

## 6. 段階 3 の `classify`

段階 3 の registry は、本書の行から `classify` (RP §4.2 の port、`dev/docs/design/harness/L6-function-design/placement-guard.md` §1) を作る。

**governed root**

- 段階 3 の governed root は、`product/`・`dev/` と旧 governed root の `src/`・`docs/`・`dev/tests/`・`dev/scripts/` の 6 つのままとする (RP §4 の「未知の種類」の列挙と同じ)。旧 governed root から外すのは、動かした移動元のルールだけである (§4)。
- 旧 governed root を governed root から外さないのは、動かした移動元に残った file や、stale な PR が足した file を `unplaced` にして、patrol の `misplaced` と guard の拒否に乗せるためである (RP §4.1 の「表に無い path」の 1 つ目と 2 つ目)。外すと `outside-governed` になり、報告されない。

**判定の順序** (RP §4.2 と同じ形)

1. `isIgnored(path)` が真: `outside-governed`。
2. 先頭の要素が governed root のどれでもない: `outside-governed` (`tool-root` の行の file を含む)。
3. `placementClass` が `tool-root` でない目標構造の行の `target`、または経過措置の行の `path` のどれかに当たる: `placed`。
4. それ以外: `unplaced`。

**`suggestedPaths`** (`unplaced` のときだけ)

- path が、生成の対象の form `path` の行の `source` に当たり (subtree なら下、file なら同じ path)、どの `keep` の下にも無いとき、その行で動かした先の path を 1 件返す。例: `docs/governance/x.md` → `dev/docs/governance/x.md`。
- path が、生成の対象の form `layer-files` の行の `sourceDir` の直下で、名前が `L<fromLayer>-` で始まるとき、§5 の規則 4 で動かした先の path を 1 件返す。
- それ以外は 0 件 (deny の文面は「registry にルールを足してから書く」、placement-guard.md §2 の規則 7)。
- **不変条件**: `suggestedPaths` のどの path も、同じ registry で `placed` に判定される (RP §4.2 と同じ)。

**切り替えの時期**

- 行の定数は、`base_commit` より前に、段階 1 の registry と並べて置く。`resolvePlacementRegistry()` は段階 1 の registry を返したままにし、行は生成器の入力にだけ使う。
- `resolvePlacementRegistry()` を段階 3 の registry へ切り替えるのは、RP §4.1 の「切り替えの commit の列」の 3 (中身の振り直し) である。2 (移動) は codemod の出力だけにし、期待 tree の照合 (#2238) の対象を変えない。
- 段階 3 の registry では、RP §4.1 の CANDIDATE-PLACE-016 (すべての move の `to` が行にちょうど 1 つ当たる) を実行できる。§5 の規則で作った move の `to` は、作った行の `target` に当たる。

## 7. 本番の表と受入の対象の定義

**切り替えは 1 回だけである** (r2)。本番の表は、§3 の「入れる」の行から 1 つだけ作る。用意が 2026-12-09 に間に合わない場合、切り替えと 0.3.0 をともに 1 日遅らせ、範囲は縮めない (control の決定)。

**前処理** (`base_commit` より前に、振る舞いを変えない commit で `main` に入れる。RP §4.1 の「切り替えの commit の列」の 1)

1. **L6 の雛形を 1 本にする** (UTV4-AC-082 (c))。`docs/templates/design/L6-function-spec-template.md` と `product/parts/templates/design/L6-function-spec.md` を 1 本に統合し、もう一方を削除する。どちらを残すかと、中身の統合は前処理の PR が決める。どちらが残っても、TPR-002 か TPR-066 が `product/parts/templates/design/` へ動かし、もう一方の行は 0 件になる (§5 の規則 5)。
2. `.vscode/` の追跡の停止、O-14 の `.gitkeep` の削除。
3. 前処理の後の commit を `base_commit` に決める。

**`dev/tests/`・`dev/scripts/`・`vitest.config.ts` (TPR-040〜042) の条件**: 本番の exact head で、`package.json` の scripts、`vitest.config.ts`、CI の workflow の参照が codemod (#2237) の書き換えで通る (typecheck と Vitest、RP §4.1 の「期待 tree とリハーサルの成功の定義」の 4) ことを、使い捨ての branch のリハーサルで確かめる。確かめられなければ、範囲を縮めずに、切り替えを遅らせて直す。

**受入の対象の定義** (review で確かめる)

- **UTV4-AC-083 (d) の「旧 path」** は、凍結した本番の表の move の `from` (dir の move ならその下で `base_commit` に追跡されていた file) を指す。経過措置の行の `path` は「旧 path」に含めない。経過措置の行が残ることは (d) の不合格ではなく、`ownerIssue` を担当として受入の記録に書く (RP §4.1 の「表に無い path」の 3 つ目)。
- **UTV4-AC-082 (a) の検査の範囲** (検査器は #2419):
  - 対象は、切り替えの後の tree で追跡されている file のうち、`product/` と `dev/` の下にあるもの (本番の表で動かした file と、切り替えの後に新しく置いた file)。
  - 対象外は、経過措置の行の `path` の下 (`src/` を含む)、`dev/docs/archive/` の下、移動表の置き場 (`docs/governance/candidates/v4-roadmap/migration/`) の証跡、`.ut-tdd/audit/` と `.ut-tdd/evidence/` の下である。過去の時点の記録と、まだ動かしていない path は数えない。`.ut-tdd/audit/` と `.ut-tdd/evidence/` は、移動表の証跡と同じ理由 (過去の時点の記録) で対象外とする (control の決定、2026-12-09)。
  - **過去の時点の記録の場所** (r4、control の決定 2026-12-09、#2196 のコメント 7538476527): `docs/handover/`・`docs/migration/`・`docs/research/` の下、`docs/improvement-backlog.md`、`dev/docs/governance/candidates/v4-decision-ledger.json` と、その切り替えの後の path (`dev/docs/handover/`・`dev/docs/migration/`・`dev/docs/research/` の下、`dev/docs/improvement-backlog.md`、`dev/docs/governance/candidates/v4-decision-ledger.json`) も対象外とする。どれも日付のある記録で、その時点の v3.1 の名前を書いている。過去の記録は書き換えないので数えない。最初の 4 つは今は経過措置の行 O-10 の下にあり、ledger は TPR-020 で動く。動いた前後で扱いを変えない。件数は `.ut-tdd/audit/` と同じく別の行 (`recordCount`) で報告し、0 件の判定に入れない (OVB 書 §2.4)。
  - **測る tree**: (a) の判定は、凍結した本番の表と codemod (#2237) を通したリハーサルの exact head (切り替えの後の tree) で測る。切り替えの前の tree に仮の path の対応 (`docs` → `dev/docs` など) を当てた測定は、移動表の file 名の変更 (TPR-031〜034・068〜071 など) と許容 file の path が反映されないので、参考の値とし判定に使わない。
  - **`src/` の扱い**: `src/` は経過措置の行 (`ownerIssue` #2420) なので、(a) の 0 件の対象に入れない。ただし検査器は `src/` の中の残りの件数を別の行として報告し、#2420 の受入でその件数を 0 にする。層番号を値として持つ code (層の registry、#2338) は、grep ではなく層の registry の検査が受け持つ。`.ut-tdd/audit/` と `.ut-tdd/evidence/` の中の件数も同じく別の行で報告し、0 件の判定に入れない。
  - **重なり**: 許容 file が経過措置の行の `path` の下にもあるときは、その file を範囲の外とし (許容の件数に入れず)、重なりを 1 行だけ報告する (non-fatal)。
  - 何を旧語の残りと数えるか (語彙・一致の境界・許容) は、`dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md` (以下 OVB 書) で定める。
- **UTV4-AC-082 (b)**: 本番の表は TPR-060〜078 で `docs/templates/vmodel/` の追跡 file をすべて動かす。§5 の規則 7 の網羅で、`docs/templates/vmodel/` の下に動かない file が残れば生成が失敗する。検査器は追跡 tree から該当 path を漏れなく列挙し、該当 file が無いときは空集合を返す (`U-A082-001`, `U-A082-002`)。
- **UTV4-AC-082 (c)**: 前処理の 1 は、既知の L6 雛形候補 2 つを確認して単一の保持先を選ぶ。前処理前は両候補を列挙する。前処理後はどちらか一方だけを保持先として受け入れ、候補数の finding を出さない。既知候補が 0 件なら空集合と `ac082.l6_template_count` finding (`actual: 0`) を報告する (`U-A082-003`, `U-A082-004`)。

**凍結の順序** (RP §4.1 の「凍結の規則」を変えない)

1. 本書と対の L7 を pair-freeze する。
2. 行の定数・整合の検査・生成器を、code の PR で `main` に入れる (Red → Green)。
3. 前処理を `main` に入れ、`base_commit` を決める。
4. 生成器が `base_commit` から表を作る。別の clean checkout (推奨は別の OS) で作り直した表と、バイト列が一致することを確かめる。報告 (経過措置の行ごとの件数と `ownerIssue`) を、凍結の PR の本文に書く。
5. 表の file を RP §4.1 の置き場に置き、digest (git blob の sha256、`git cat-file blob <commit>:<path> | sha256sum`) を求め、RP §4.1 の「凍結した表の一覧」に行を足す PR を出す (Issue #2234 の受入条件 3)。非著者 family の review を通って `main` に merge された時点で凍結する。
6. 実行の記録には、RP §4.1 の 3 つ (表の path と sha256、`base_commit`、codemod の commit) に加えて、生成器の commit の SHA と対象の行の ID の集合を残す。行は `base_commit` に含まれるので、行の版は `base_commit` で決まる。

- 凍結の後に行を変えたときは、表の版上げ (RP §4.1 の「凍結の規則」) になる。用途の名前を変えた新しい file (例: `issue2234-move-table-production-r2.json`) を生成し、一覧に行を足す。

> 旧語の語彙・一致の境界・許容 (旧 §7.1) は OVB 書 `dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md` に移した。関数契約 `findOldLayerVocabulary` も同書 §4 にある。

## 8. 未決 (RP §3 が一意に定めない置き場)

次の置き場は、RP §3 が一意に定めないので目標構造の行にしない。決まるまでは経過措置の行 (§4) とする。決まったものは、本書を改訂して §3 に行を足してから生成の対象に入れる。

| ID | 対象 (現行) | 不明な点 | 推奨案・決定 |
|---|---|---|---|
| O-01 | `src/` (直下の dir 44、file 3) | RP §3.1 は engine の 7 帯と kernel を名前だけで定め、component から帯への対応は repo のどこにも無い | **決定 (control、2026-12-08)**: 本番の表に入れない。経過措置の行 (`ownerIssue` #2420)。帯の対応は #2420 で import graph から作り、1 回だけ動かす。`src/kernel/` を `product/kernel/` へ動かさない |
| O-02 | `docs/adr/` | RP §3.1 は ADR を `dev/docs/governance/` に含めるが、下の名前を定めない | `dev/docs/governance/adr/` |
| O-03 | `docs/archive/` の `plans/` 以外 | RP §3.1 は `archive/plans/` だけを定める | `dev/docs/archive/<同じ名前>` |
| O-04 | `docs/templates/vmodel/` の `optional/`・`review-examples/`・`README.md` | RP §3.1 の図に置き場が無い | **本書の案**: TPR-076〜078 (`product/parts/templates/` の直下)。RP §3.1 の図に行を足す改訂が要る。review で確かめる |
| O-05 | `docs/templates/adapter/` | RP §3.1 は `adapters/claude/`・`adapters/codex/` を定めるが、中の path を定めない | `.claude/` と `CLAUDE.md` を `adapters/claude/` の下へ、`.codex/` と `AGENTS.md` を `adapters/codex/` の下へ、中の名前を変えずに動かす |
| O-06 | `docs/templates/ops-controls/` | RP §3.1 に無い | `product/parts/templates/ops-controls/` (RP §3.1 の図の改訂が要る) |
| O-07 | `docs/test-design/harness/` の層番号で始まらない 2 件 | 層の dir が決まらない | 各 file の frontmatter の層を確かめ、層の dir へ 1 件ずつ行にする |
| O-08 | `docs/design/harness/L10-ux/` | RP §3.1 の design は L1〜L6 だけで、#1791 の表は左腕に L10 を持たない | #1791 の表を引いて決める。決まるまで動かさない。dir 名に旧番号が残るが、経過措置の行なので AC-082 (a) の対象外 (§7) |
| O-09 (resolved #2412, 2026-12-18) | `dev/docs/process/` | RP §3.5 は右腕の設計を層の dir へ戻すと定めるが、現行配置の `dev/docs/process/evidence/` にある g11・g13 の 2 件は gate の証跡の設計で、行き先が定まらない | TPR-079 として `dev/docs/process/` 全体を `dev/docs/process/` へ移す。`g11-uat-review-design.md` と `g13-post-deploy-verification-design.md` も同じ subtree move に含め、TRN-016 から除外する。根拠: gate の証跡の設計であり、現行配置では test-design-naming の規則上、右腕の L11 / L13 に相当する `docs/test-design/` 配下へ置けない。移動後は `dev/docs/process/` に置くため、右腕層の naming 規則を適用しない。層の dir へ移す案は #2454 の CI (doctor の test-design-naming と U-RCDEV-034 の G13 gate) で退けられた。RP §3.5 の記述も本書と矛盾しないよう同時に改訂済み (2026-12-09) |
| O-10 | `docs/memory/`、`docs/handover/`、`docs/migration/`、`docs/reference/`、`docs/research/`、`docs/feedback-log.md`、`docs/improvement-backlog.md` | RP §3.1 に無い。`docs/memory/` は `dev/records/` と役割が重なりうる | `docs/memory/` は中身を確かめて `dev/records/` との関係を決める。残りは `dev/docs/<同じ名前>` |
| O-11 | `tsconfig.json`、`tsconfig.node.json` | RP §3.1 は `product/` と `dev/` の 2 つを定め、分割は移動では表せない | 前処理で役割を分けてから行にする |
| O-12 | root の manifest・lock・`.node-version` と `product/` の manifest | RP §3.1 は root と `product/` の両方に置く。npm workspaces の lock は root に 1 つ。`.node-version` を動かすと CI の参照の書き換えが要る | root の 2 つは TPR-050・051 のまま残す。TPR-010〜014 は本番に入れない |
| O-13 | `.jscpd.json`、`ut-tdd.project.json` | RP §3.1 に無い | ツールが root を求めるかを確かめ、求めるなら tool-root の行にする |
| O-14 | `docs/design/.gitkeep`、`docs/test-design/.gitkeep` | 移動の後に空の dir を保つ意味が無い | 前処理の commit で削除する |

## 9. 設計判断の記録

advisor: `claude-fable-5-2` (design、2026-12-08、Issue #2412)。前提は `c3bcc82b9` で実測した。r1 の advisor の判定は「部分的に refuted」で、次の指摘を取り込んだ: `src/` を帯なしで一括して動かす案の不採用 (O-01)、`src/kernel/` を `product/kernel/` へ動かさない、vmodel を重複ではなく供給元とする、`docs/memory/` と `dev/records/`、未対応の path の網羅と fail-close。r2 は control と advisor の決定 (切り替えは 1 回、範囲は縮めない) と、review の指摘 (r1 の P1) を取り込んだ。

1. **区分は行に持たせ、表には持たせない。** RP §4.1 の「表に書かないもの」と §9 判断 7 に従う。
2. **移動元を行に持たせる。** RP §4 の path ルールは置き場所 (目標) を定めるだけで、現行の path との対応を持たない。対応を別の表にすると 2 か所が drift するので、1 つの行に目標と移動元を並べる。
3. **層番号の変わる file は `layer-files` の行で表す。** test-design の右腕の file と vmodel の雛形は層の dir を持たず、直下に平置きされている。名前の先頭の層番号で選ぶ行にし、層の対応は #1791 の表の 1 行を 1 つの行に写す。
4. **旧 governed root は governed root に残し、動かした移動元のルールだけを外す。動かさない path は経過措置の行にする。** RP §4.1 の「表に無い path」は旧 governed root のルールを外すと定めるが、それは表がすべての path を動かす前提で書かれている。この読み方は RP §4.1 の文面の拡張なので、review で確かめる。
5. **網羅を fail-close にする** (§5 の規則 7)。行の不足は生成の時点で止める。
6. **切り替えは 1 回にする** (r2、control と advisor の決定)。r1 の「表 A と表 B」は、切り替えの PR と受入を 2 回ずつ要し、AC-082 が 12/10 に満たせなかった。
7. **本番の表の置き場を動かさないために `keep` を足した** (r2、review の P1)。置き場は RP §4.1 (凍結済み) と codemod の入力の読み込み (`MOVE_TABLE_ROOT`) が固定しているので、置き場を変えずに TPR-020 から外す。`docs/governance/` を直下の子ごとの行に分けると行が 60 件を超え、`docs/governance/` に file が足されるたびに行が要るので、`keep` から move の組を機械で導く。
8. **段階 3 の registry への切り替えは commit の列の 3 で行う。** 2 は codemod の出力だけにし、期待 tree の照合 (#2238) の入力を増やさない。
9. **RP §3 が一意に定めない置き場は行にしない** (§8)。例外は vmodel の層以外の 3 つ (TPR-076〜078) で、AC-082 (b) を満たすには動かす先が要るので、本書の案として行にし、review で確かめる。
10. **文書の置き場を L6 にした。** advisor は RP §4.3 (L4) と L9 の CANDIDATE-PLACE の拡張を推奨した。本書は control の指示 (L6 と L7 の組) に従い、凍結済みの RP を改訂せずに済む L6 とした。文書の表は定数の review のための設計で、正本は定数である (§1)。

## 10. 関数契約 (DbC)

pre・post・invariant・oracle は凍結の対象である。関数名と型名は、実装の PR が変えてよい (変えたときは対応を PR の本文に書く)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `checkTargetPlacementRows(input: { rows: readonly TargetPlacementRow[]; transitional: readonly TransitionalPlacementRow[]; selectedIds: readonly string[] }) => RowsCheckResult` | なし | `ok` は §5 の「行同士の整合」をすべて満たすときだけ真。違反は `{ code, ids }` で、`code` は `target_overlap`・`source_overlap`・`transitional_overlap`・`keep_uncovered`・`tool_root_misplaced`・`path_form_invalid`・`owner_missing` のどれか。経過措置の行との重なりは、`selectedIds` の行の移動元とだけ比べる | 純関数。同じ入力から同じ結果 | CANDIDATE-U-TPREG-001〜003 |
| `rowsToMoves(input: { rows: readonly TargetPlacementRow[]; transitional: readonly TransitionalPlacementRow[]; selectedIds: readonly string[]; trackedFiles: readonly string[]; trackedTrees: readonly string[] }) => RowsToMovesResult` | 行は `checkTargetPlacementRows` に合格している。`trackedFiles`・`trackedTrees` は `base_commit` の追跡 file と tree | 成功なら、§5 の規則 1〜5 で作った move の列 (`from` のバイト列の昇順) と、報告 (経過措置の行ごとの件数、0 件の `layer-files` の行) を返す。規則 6・7 に当たれば `{ ok: false, code: "source_missing" \| "coverage_gap" \| "coverage_overlap", detail }` で、move を 1 件も返さない | 純関数。file system と git を読まない。入力の並びで結果が変わらない | CANDIDATE-U-TPREG-004〜009 |
| `classifyTargetPlacement(input: { rows: readonly TargetPlacementRow[]; transitional: readonly TransitionalPlacementRow[]; selectedIds: readonly string[]; isIgnored: (path: string) => boolean }) => PlacementRegistryPort` | 行は整合に合格している。path は repo 相対で `/` 区切り | §6 の判定の順序と `suggestedPaths` の規則に従う `classify` を返す | `suggestedPaths` のどの path も同じ registry で `placed`。同じ入力から同じ結果 | CANDIDATE-U-TPREG-010〜012 |
| 生成の入口 (`rowsToMoves`・`MoveTableSchema`・`validateMoveTable`・`serializeMoveTable` を組み合わせ、git を読んで file を書く) | 実行した tree の HEAD が `base_commit` で、`base_commit` が RP §4.1 の規則 1 を満たす | 表のバイト列が `MoveTableSchema` と RP §4.1 の規則 2〜7 (表の置き場を規則 7 に渡す) に合格する。同じ入力 (§5 の 1〜5) から同じバイト列。失敗のときは file を書かない | 報告は表に入らない | CANDIDATE-U-TPREG-013〜014 |

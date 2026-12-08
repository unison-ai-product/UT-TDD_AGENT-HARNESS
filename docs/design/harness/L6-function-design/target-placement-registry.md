---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_target_placement_registry
pair_artifact: docs/test-design/harness/L7-target-placement-registry-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2412
---

# 目標構造の registry (段階 3) の行と本番移動表の生成器 (Issue #2412)

状態: 草案 (2026-12-08、Issue #2412)。対の L7 (`docs/test-design/harness/L7-target-placement-registry-test-design.md`) と組で、非著者 family の review を通って `main` に merge された時点で凍結する。本書は実装済みの API を記述するものではない。

`docs/design/harness/L4-basic-design/repository-placement.md` (以下 RP) §4.1 は、④-1 の本番の移動表を「registry (段階 3 の目標構造のルール) から生成し、review を経て凍結する」と定める。RP §4.2 の「後続」は、段階 3 への差し替えに次の 3 つを含める。本書はこの 3 つの中身と、行から表を作る生成器を定める。

- 旧 governed root (`src/`・`docs/`・`tests/`・`scripts/`) のルールを外す
- 区分 (system / parts / dev / tool-root) を付ける
- `product/`・`dev/` に行を持たせる

## 1. 範囲と所有境界

| 事項 | 本書での扱い |
|---|---|
| 目標構造の行 (区分・目標の path・移動元) | §2・§3 で定める |
| 移動しない path の暫定の行 (経過措置) | §4 で定める |
| 生成器 (行と tree から表を作る規則、失敗の条件、報告) | §5 で定める |
| 段階 3 の `classify` (切り替え後の置き場の判定) | §6 で定める |
| 本番の表の分け方・凍結・digest の記録の順序 | §7 で定める。凍結の規則そのものは RP §4.1 (凍結済み) のまま |
| RP §3 が一意に定めない置き場 | 行にせず、§8 に未決として列挙する |
| 移動表の形式・直列化・検証の規則 1〜7 | RP §4.1、`src/schema/file-placement.ts` (PR #2365)。変えない |
| codemod (参照の書き換え)、期待 tree の照合 | Issue #2237、#2238。触れない |

- 生成器は、Codex lane が #2196 で一度担当を宣言したが、その後 control への返答で「段階 3 の registry と生成器は Codex lane で着手も計画化もしていない、Claude 側で進める」と取り下げた。本書が生成器まで定め、実装は Issue #2412 の code の PR で行う。
- **registry は 1 つである** (RP §9 判断 3)。行は `src/schema/file-placement.ts` に TypeScript の定数として置く。JSON の表は行から生成する交換形式であり、行が JSON を読む向きにはしない (RP §9 判断 6)。本書の §3・§4 の表は、定数の中身を review するための設計であり、実装の PR は定数と本書の表が一致することを本文で示す。
- 層番号の対応は #1791 の対応表 (`docs/governance/candidates/ut-tdd-concept-v4-requirements.md` の「層番号の旧→新対応表」) から写す。本書は対応を自前で定義しない。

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
  - `tool-root`: root に置くことをツールが強制する物 (RP §3.1 の ●)。生成物 (▲) は行にしない (RP §4.1 の規則 7 で移動の対象外であり、内部デプロイが作る)
- **path の形**: `target`・`source`・`sourceDir`・`path` は、RP §4.1 の規則 2 を満たす repo 相対 path で、subtree は末尾に `/` を 1 つ付ける (RP §4.2 の subtree の行と同じ表し方)。
- **form `path`**: `source` の subtree (または file) をそのまま `target` へ動かす。`source` が `null` の行は、移動元を持たない置き場 (切り替えの後に新しい file を置く場所) である。`source` と `target` が同じ行は、その場に残る物である。
- **form `layer-files`**: `sourceDir` の直下にあり、名前が `L<fromLayer>-` で始まる追跡 file を、1 件ずつ `target` の直下へ動かす。動かした先の名前は、先頭の `L<fromLayer>-` を `L<toLayer>-` に替え、残りを変えない。#1791 の表の 1 行を 1 つの行に写す (層番号の算術にしない、RP §4.1 の「層番号の扱い」)。
- **経過措置の行** (`TransitionalPlacementRow`) は区分を持たない。現行の構造の path を、移す先が決まるまでその場に置くための行である (§4)。

## 3. 目標構造の行 (RP §3 から一意に決まるもの)

base: `origin/main` の `c3bcc82b9` (`git ls-tree` と `git ls-files` の実測)。「表」の列は §7 の表 A (2026-12-10 の切り替え) と表 B (後続) のどちらで動かすかの推奨である。

**3.1 parts**

| ID | form | target | 移動元 | 表 | 根拠 |
|---|---|---|---|---|---|
| TPR-001 | path | `product/parts/skills/` | `skills/` | A | RP §3.1 の `parts/skills/`、§2 矛盾 1 |
| TPR-002 | path | `product/parts/templates/design/` | `docs/templates/design/` | A | RP §3.1 の `templates/design/` |
| TPR-003 | path | `product/parts/templates/github/` | `docs/templates/github/` | A | RP §3.1 の `templates/github/` |
| TPR-004 | path | `product/parts/templates/prompts/` | `docs/templates/prompts/` | A | RP §3.1、§4.1 のリハーサルの表 |
| TPR-005 | path | `product/parts/templates/state/` | `docs/templates/state/` | A | RP §3.1、§4.1 のリハーサルの表 |
| TPR-006 | path | `product/parts/templates/test-design/` | なし | A | RP §3.1。中身は §8 の O-04 |
| TPR-007 | path | `product/parts/adapters/claude/` | なし | A | RP §3.1。中身は §8 の O-05 |
| TPR-008 | path | `product/parts/adapters/codex/` | なし | A | RP §3.1。中身は §8 の O-05 |

**3.2 system**

| ID | form | target | 移動元 | 表 | 根拠 |
|---|---|---|---|---|---|
| TPR-010 | path | `product/README.md` | `README.md` | B | RP §3.1 の product/ の説明 |
| TPR-011 | path | `product/LICENSE` | `LICENSE` | B | 同上 |
| TPR-012 | path | `product/NOTICE` | `NOTICE` | B | 同上 |
| TPR-013 | path | `product/CHANGELOG.md` | `CHANGELOG.md` | B | 同上 |
| TPR-014 | path | `product/.node-version` | `.node-version` | B | RP §3.1、§3.4。CI の参照は §8 の O-12 |
| TPR-015 | path | `product/kernel/` | なし | A | RP §3.1、§3.5。中身は §8 の O-01 |
| TPR-016 | path | `product/engine/` | なし | A | RP §3.1、§3.5。中身は §8 の O-01 |
| TPR-017 | path | `product/contracts/` | なし | A | RP §3.1。移動元を持つ現行の path は無い |

**3.3 dev**

| ID | form | target | 移動元 | 表 | 根拠 |
|---|---|---|---|---|---|
| TPR-020 | path | `dev/docs/governance/` | `docs/governance/` | A | RP §3.1 |
| TPR-021 | path | `dev/docs/design/harness/L0-planning/` | `docs/design/harness/L0-planning/` | A | RP §3.1、#1791 (L0〜L6 は据え置き) |
| TPR-022 | path | `dev/docs/design/harness/L1-requirements/` | `docs/design/harness/L1-requirements/` | A | 同上 |
| TPR-023 | path | `dev/docs/design/harness/L2-screen/` | `docs/design/harness/L2-screen/` | A | 同上 |
| TPR-024 | path | `dev/docs/design/harness/L3-functional/` | `docs/design/harness/L3-functional/` | A | 同上 |
| TPR-025 | path | `dev/docs/design/harness/L4-basic-design/` | `docs/design/harness/L4-basic-design/` | A | 同上 |
| TPR-026 | path | `dev/docs/design/harness/L5-detailed-design/` | `docs/design/harness/L5-detailed-design/` | A | 同上 |
| TPR-027 | path | `dev/docs/design/harness/L6-function-design/` | `docs/design/harness/L6-function-design/` | A | 同上 |
| TPR-030 | layer-files | `dev/docs/test-design/harness/L7-unit/` | `docs/test-design/harness/` の `L7-` (→ `L7-`) | B | RP §3.1 の右腕の dir 名、#1791 |
| TPR-031 | layer-files | `dev/docs/test-design/harness/L9-integration/` | 同 `L8-` (→ `L9-`) | B | 同上 (v3.1 の L8 結合 → v4 の L9) |
| TPR-032 | layer-files | `dev/docs/test-design/harness/L10-system/` | 同 `L9-` (→ `L10-`) | B | 同上 (v3.1 の L9 総合 → v4 の L10) |
| TPR-033 | layer-files | `dev/docs/test-design/harness/L11-ux/` | 同 `L10-` (→ `L11-`) | B | 同上 (v3.1 の L10 UX → v4 の L11) |
| TPR-034 | layer-files | `dev/docs/test-design/harness/L12-acceptance/` | 同 `L11-` (→ `L12-`) | B | 同上 (v3.1 の L11 の UAT → v4 の L12) |
| TPR-035 | layer-files | `dev/docs/test-design/harness/L12-acceptance/` | 同 `L12-` (→ `L12-`) | B | 同上 (番号は同じ。意味は v4 の受入) |
| TPR-036 | layer-files | `dev/docs/test-design/harness/L13-post-deploy/` | 同 `L13-` (→ `L13-`) | B | 同上 |
| TPR-037 | layer-files | `dev/docs/test-design/harness/L14-operational/` | 同 `L14-` (→ `L14-`) | B | 同上 |
| TPR-038 | path | `dev/docs/test-design/harness/L8-as-built/` | なし | A | RP §3.1、#1791 (v4 の L8 は新設) |
| TPR-039 | path | `dev/docs/archive/plans/` | `docs/archive/plans/` | A | RP §3.1 |
| TPR-040 | path | `dev/tests/` | `tests/` | A (条件つき) | RP §3.1。条件は §7 |
| TPR-041 | path | `dev/scripts/` | `scripts/` | A (条件つき) | RP §3.1。条件は §7 |
| TPR-042 | path | `dev/vitest.config.ts` | `vitest.config.ts` | A (条件つき) | RP §3.1 の `dev/ … vitest.config.ts`。TPR-040 と組 |
| TPR-043 | path | `dev/records/` | なし | A | RP §3.1 |
| TPR-044 | path | `dev/release/` | なし | A | RP §3.1、§4 の component ルール。中身は §8 の O-01 |
| TPR-045 | path | `dev/README.md` | なし | A | RP §3.1 |

- 実測の件数 (base `c3bcc82b9`): `docs/test-design/harness/` の直下の file は、`L7-` 151、`L8-` 1、`L9-` 3、`L10-` 1、`L11-` 0、`L12-` 3、`L13-` 0、`L14-` 2、層番号で始まらないもの 2 (§8 の O-07)。`L11-` と `L13-` は 0 件なので、TPR-034・TPR-036 は表に行を出さない (§5 の規則 5)。
- TPR-034 と TPR-035 は同じ dir に入る (v3.1 の L11 と L12 の合流)。名前が衝突すると RP §4.1 の規則 4・5 で表が不合格になる。base `c3bcc82b9` では `L11-` が 0 件なので衝突は起きないが、本番の `base_commit` の検証で判定する (RP §4.1 の「連鎖・入れ替え・合流」)。
- 層番号が変わる行 (TPR-031〜034) の `to` の file は、移動の commit で `test-design-naming` の新しい違反になる。その扱いは RP §4.1 の「切り替えの commit の列」が定める (本書は変えない)。
- 移動元が `null` の行は、「表」が A でも move を作らない。A は「表 A の切り替えと同時に置き場として有効にする」の意味である。

**3.4 tool-root** (その場に残る。`source` は `target` と同じで、表に行を出さない)

| ID | target |
|---|---|
| TPR-050 | `package.json` |
| TPR-051 | `package-lock.json` |
| TPR-052 | `biome.json` |
| TPR-053 | `.gitignore` |
| TPR-054 | `.gitattributes` |
| TPR-055 | `.editorconfig` |

- `.github/`・`.ut-tdd/`・`.claude/`・`.codex/`・`CLAUDE.md`・`AGENTS.md` は生成物または実行状態なので行にしない (RP §4.1 の規則 7、§3.1 の ▲)。`CLAUDE.md`・`AGENTS.md` は規則 7 の列挙に無いが、RP §3.1 が root の生成物と定めるので動かさない。
- `.vscode/` は追跡をやめる (RP §3.1 の root の規則 4)。削除なので表では表さず、`base_commit` より前の前処理の commit で行う (RP §4.1 の「削除」)。

## 4. 経過措置の行 (移動しない path)

RP §4.1 の「表に無い path」は、切り替えと同じ commit の列で旧 governed root のルールを外すと定める。表 A だけを動かす切り替えで旧 governed root のルールをすべて外すと、まだ動かさない `src/` や `docs/handover/` への新しい file が §4 の「未知の種類」として止まり、開発が止まる。そこで、ルールを外すのは**動かした移動元だけ**とし、動かさない path は経過措置の行で置き場として残す。

- 経過措置の行は、`ownerIssue` (移す先を決める、または移す担当の Issue) と `reason` を必ず持つ。これは RP §4.1 の「表に無い path」の 3 つ目 (`misplaced` を 0 件にするか、残す理由と担当を書いた Issue にする) を、行の段階で満たす形である。
- 経過措置の行は、生成の対象の行 (§5) と同じ表に含めない。表 A の生成では、§8 の未決と表 B の行の移動元が、経過措置の行になる。
- 経過措置の行は、区分を持たない (現行の構造では 1 つの dir に区分が混ざる、RP §4.2 の「区分」)。
- 経過措置の行の初期値 (表 A の時点) は、§3 の行のうち表 B の行の移動元 (`src/` を除く。`src/` は O-01) と、§8 の各未決の対象である。行の一覧は、実装の PR が `base_commit` で §5 の規則 7 を満たすように作り、PR の本文に一覧と各 `ownerIssue` を書く。

## 5. 生成器

**入力**

1. `base_commit` (RP §4.1 の規則 1)。
2. 生成の対象の行の ID の集合 (表 A なら §3 の「表」が A の行)。
3. `base_commit` の `src/schema/file-placement.ts` が持つ行の定数 `TARGET_PLACEMENT_ROWS` と `TRANSITIONAL_PLACEMENT_ROWS`。生成器は working tree の行を読まない。
4. `base_commit` で追跡されている file と tree の一覧 (既存の `src/restructure/git-tree.ts` の `listTreeFiles` で読む)。

**行から move を作る規則** (対象の行を `id` の順に評価し、結果を合わせて 1 つの表にする)

1. form `path` で `source` が `null`: move を作らない。
2. form `path` で `source` と `target` が同じ: move を作らない。
3. form `path` で `source` が subtree: `{ from: source (末尾の / を除く), to: target (末尾の / を除く), kind: "dir" }` を 1 件作る。`source` が file: `{ from: source, to: target, kind: "file" }` を 1 件作る。
4. form `layer-files`: `sourceDir` の直下 (孫を含まない) にある追跡 file のうち、名前が `L<fromLayer>-` で始まるものごとに、`{ from: <その file>, to: target + "L<toLayer>-" + <名前の残り>, kind: "file" }` を作る。`L1-` は `L10-` に当たらない (区切りの `-` まで含めて比べる)。
5. form `layer-files` で当たる file が 0 件: move を作らず、失敗にしない。0 件だったことを報告に出す。
6. form `path` の `source` が `base_commit` に無い (subtree なら tree、file なら blob として無い): 何も出力せずに失敗する (`source_missing`)。行と tree の食い違いを黙って飛ばさない。
7. **網羅**: `base_commit` で追跡されているすべての file が、次のどれかにちょうど 1 つ当たる。当たらない file、2 つ以上に当たる file があれば、何も出力せずに失敗する (`coverage_gap`・`coverage_overlap`)。
   - 対象の行が作った move の `from` (dir の move ならその下)
   - 経過措置の行の `path`
   - `tool-root` の行の `target`
   - RP §4.1 の規則 7 の対象 (`.git`・`.ut-tdd`・`.claude`・`.codex`・`.github` の下) と、RP §3.1 の root の生成物 (`CLAUDE.md`・`AGENTS.md`)
   - 対象でない (表 B などの) 行のうち、`source` と `target` が同じ行の `target`

**出力**

- 表は RP §4.1 の形式 (`schema_version: 1`) で、`moves` を `from` のバイト列の昇順に並べ、`serializeMoveTable` (`src/schema/file-placement.ts`) の直列化で書く。書く前に `MoveTableSchema` と RP §4.1 の検証の規則 1〜7 (既存の `src/restructure/move-table-validation.ts`) を通し、1 つでも外れたら何も書かずに失敗する。
- 表と別に、報告を出す (表には入れない)。
  - 経過措置の行ごとの追跡 file の件数と `ownerIssue`。
  - 0 件の `layer-files` の行の `id`。
- 表の置き場と名前は RP §4.1 の「置き場」に従う: `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-a.json` (表 A)、`issue2234-move-table-production-b.json` (表 B)。
- 生成器は純関数 (§10 の `rowsToMoves`) と、git を読んで file を書く薄い入口に分ける。入口の置き場は実装の PR が決める (提案: `src/restructure/move-table-generation.ts`)。

**行同士の整合** (行の定数の単体テストで確かめる。生成の前提)

- 目標構造の行の `target` は、RP §4.2 の排他と同じ規則を満たす。subtree の `target` 同士は祖先と子孫の関係に無く、file の `target` はどの subtree の `target` の下にも無い。例外は form `layer-files` の行同士で、同じ `target` を共有してよい (TPR-034・TPR-035)。
- 移動元 (`source`・`sourceDir`) 同士は、RP §4.1 の正規形で同じでも祖先・子孫でもない。例外は form `layer-files` の行同士で、同じ `sourceDir` を共有してよい (名前の先頭の `L<n>-` で分かれる)。
- 経過措置の行の `path` 同士も同じ排他を満たし、生成の対象の行の移動元と重ならない。
- `tool-root` の行の `target` は root 直下の file である。`product/`・`dev/` の下の `target` は `tool-root` でない。

## 6. 段階 3 の `classify`

段階 3 の registry は、本書の行から `classify` (RP §4.2 の port、`docs/design/harness/L6-function-design/placement-guard.md` §1) を作る。

**governed root**

- 段階 3 の governed root は、`product/`・`dev/` と旧 governed root の `src/`・`docs/`・`tests/`・`scripts/` の 6 つのままとする (RP §4 の「未知の種類」の列挙と同じ)。旧 governed root から外すのは、動かした移動元のルールだけである (§4)。
- 旧 governed root を governed root から外さないのは、動かした移動元に残った file や、stale な PR が足した file を `unplaced` にして、patrol の `misplaced` と guard の拒否に乗せるためである (RP §4.1 の「表に無い path」の 1 つ目と 2 つ目)。外すと `outside-governed` になり、報告されない。

**判定の順序** (RP §4.2 と同じ形)

1. `isIgnored(path)` が真: `outside-governed`。
2. 先頭の要素が governed root のどれでもない: `outside-governed` (`tool-root` の行の file を含む)。
3. `placementClass` が `tool-root` でない目標構造の行の `target`、または経過措置の行の `path` のどれかに当たる: `placed`。
4. それ以外: `unplaced`。

**`suggestedPaths`** (`unplaced` のときだけ)

- path が、生成の対象の form `path` の行の `source` に当たる (subtree なら下、file なら同じ path) とき、その行で動かした先の path を 1 件返す。例: `docs/governance/x.md` → `dev/docs/governance/x.md`。
- path が、生成の対象の form `layer-files` の行の `sourceDir` の直下で、名前が `L<fromLayer>-` で始まるとき、§5 の規則 4 で動かした先の path を 1 件返す。
- それ以外は 0 件 (deny の文面は「registry にルールを足してから書く」、placement-guard.md §2 の規則 7)。
- **不変条件**: `suggestedPaths` のどの path も、同じ registry で `placed` に判定される (RP §4.2 と同じ)。

**切り替えの時期**

- 行の定数は、`base_commit` より前に、段階 1 の registry と並べて置く。`resolvePlacementRegistry()` は段階 1 の registry を返したままにし、行は生成器の入力にだけ使う。
- `resolvePlacementRegistry()` を段階 3 の registry へ切り替えるのは、RP §4.1 の「切り替えの commit の列」の 3 (中身の振り直し) である。2 (移動) は codemod の出力だけにし、期待 tree の照合 (#2238) の対象を変えない。
- 段階 3 の registry では、RP §4.1 の CANDIDATE-PLACE-016 (すべての move の `to` が行にちょうど 1 つ当たる) を実行できる。§5 の規則で作った move の `to` は、作った行の `target` に当たる。

## 7. 本番の表の分け方と凍結の順序

**表を 2 つに分ける** (RP §4.1 の「連鎖・入れ替え・合流は表せない」の出口 2 と同じ、`base_commit` の違う 2 つの表を順に凍結する形)

- **表 A** (2026-12-10 の切り替え): §3 の「表」が A の行。層番号に触れず、移動先が RP §3.1 から一意に決まるものだけにする。
- **表 B 以降**: 層番号が変わる test-design の file (TPR-030〜037)、root の製品の説明と manifest (TPR-010〜014)、§8 の未決のうち決まったもの (`src/` の帯、vmodel の再配分、adapter)。表 B の `base_commit` は、表 A の exact head を merge した commit より後とする。
- **TPR-040〜042 (`tests/`・`scripts/`・`vitest.config.ts`) の条件**: 表 A の exact head で、`package.json` の scripts、`vitest.config.ts`、CI の workflow の参照が codemod (#2237) の書き換えで通る (typecheck と Vitest、RP §4.1 の「期待 tree とリハーサルの成功の定義」の 4) ことを、使い捨ての branch で確かめた場合だけ表 A に入れる。確かめられなければ表 B に回し、経過措置の行にする。

**凍結の順序** (RP §4.1 の「凍結の規則」を変えない)

1. 本書と対の L7 を pair-freeze する。
2. 行の定数・整合の検査・生成器を、code の PR で `main` に入れる (Red → Green)。
3. 前処理の commit (`.vscode/` の追跡の停止、O-14 など) を `main` に入れ、その後の commit を `base_commit` に決める。
4. 生成器が `base_commit` から表 A を作る。別の clean checkout (推奨は別の OS) で作り直した表と、バイト列が一致することを確かめる。報告 (経過措置の行ごとの件数と `ownerIssue`) を、凍結の PR の本文に書く。
5. 表の file を RP §4.1 の置き場に置き、digest (git blob の sha256、`git cat-file blob <commit>:<path> | sha256sum`) を求め、RP §4.1 の「凍結した表の一覧」に行を足す PR を出す (Issue #2234 の受入条件 3)。非著者 family の review を通って `main` に merge された時点で凍結する。
6. 実行の記録には、RP §4.1 の 3 つ (表の path と sha256、`base_commit`、codemod の commit) に加えて、生成器の commit の SHA と対象の行の ID の集合を残す。行は `base_commit` に含まれるので、行の版は `base_commit` で決まる。

- 凍結の後に行を変えたときは、表の版上げ (RP §4.1 の「凍結の規則」) になる。用途の名前を変えた新しい file (例: `issue2234-move-table-production-a-r2.json`) を生成し、一覧に行を足す。
- 表 A だけでは、UTV4-AC-083 (d) (旧 path が残らない) と UTV4-AC-082 (層番号の振り直し) は満たせない。経過措置の行が残る間、(d) の受入は経過措置の行の `ownerIssue` を担当として記録する。

## 8. 未決 (RP §3 が一意に定めない置き場)

次の置き場は、RP §3 が一意に定めないので目標構造の行にしない。決まるまでは経過措置の行 (§4) とする。決まったものは、本書を改訂して §3 に行を足してから生成の対象に入れる。

| ID | 対象 (現行) | 不明な点 | 推奨案 |
|---|---|---|---|
| O-01 | `src/` (直下の dir 44、file 3) | RP §3.1 は engine の 7 帯 (`b0-foundation`〜`b6-entry`) と kernel を名前だけで定め、component から帯への対応は repo のどこにも無い。`dev/release/` は import の到達性 (component ルール、RP §4.2 で 0.3.0 の後) で決まる | 表 A に入れない。帯の対応を import graph から生成して別の Issue で凍結し、1 回だけ動かす (帯を作らずに `product/engine/` の直下へ動かすと、後で帯へもう一度動かすことになり、RP §9 判断 5 の「2 回動かさない」に反する)。`src/kernel/` を `product/kernel/` へ動かさない (名前が同じだけで、RP §3.1 の kernel の中身 (gate-verdict・review-custody・admission) と別物である) |
| O-02 | `docs/adr/` | RP §3.1 は ADR を `dev/docs/governance/` に含めるが、下の名前を定めない | `dev/docs/governance/adr/` |
| O-03 | `docs/archive/` の `plans/` 以外 (`governance/`、`memory-legacy-2026-09/`、`v4-roadmap-pre-20261113/`、旧版の concept と requirements) | RP §3.1 は `archive/plans/` だけを定める | `dev/docs/archive/<同じ名前>` |
| O-04 | `docs/templates/vmodel/` (L0〜L14 の雛形 22 本、`optional/` と `review-examples/`) | RP §3.5 は dir の廃止を定めるが、中身は `templates/design/` (L1〜L6) と `templates/test-design/` (L7〜L14) の主な供給元であり、file ごとの行き先と層番号の付け替えを定めない。`docs/templates/design/` (1 本) と同じ種類の雛形が重なる (§2 矛盾 8) | 前処理の commit で重なりを統合し、残りを層で分けて file ごとの行にする (層番号が変わるので表 B) |
| O-05 | `docs/templates/adapter/` (`.claude/`、`.codex/`、`AGENTS.md`、`CLAUDE.md`) | RP §3.1 は `adapters/claude/`・`adapters/codex/` を定めるが、中の path (`.claude/` を残すか) を定めない | `.claude/` と `CLAUDE.md` を `adapters/claude/` の下へ、`.codex/` と `AGENTS.md` を `adapters/codex/` の下へ、中の名前を変えずに動かす (表 B) |
| O-06 | `docs/templates/ops-controls/` | RP §3.1 に無い | 配る部品なので `product/parts/templates/ops-controls/` (RP §3.1 の図に行を足す改訂が要る) |
| O-07 | `docs/test-design/harness/` の層番号で始まらない 2 件 (`proposal-document-coverage-routing.md`、`resource-kernel-fixture-manifest.yaml`) | 層の dir が決まらない | 各 file の frontmatter の層を確かめ、層の dir へ 1 件ずつ行にする |
| O-08 | `docs/design/harness/L10-ux/` (v3.1 の L10 UX の設計) | RP §3.1 の design は L1〜L6 だけで、#1791 の表は左腕に L10 を持たない | #1791 の表を引いて、右腕の L11 の設計とするか design に残すかを決める。決まるまで動かさない |
| O-09 | `docs/process/` | RP §3.5 は `docs/process/evidence/` の右腕の設計を層の dir へ戻すと定めるが、残りの行き先を定めない | 右腕の設計 2 件 (g11・g13) は前処理で層の dir へ動かし、残りは `dev/docs/process/` |
| O-10 | `docs/memory/`、`docs/handover/`、`docs/migration/`、`docs/reference/`、`docs/research/`、`docs/feedback-log.md`、`docs/improvement-backlog.md` | RP §3.1 に無い。`docs/memory/` は RP §3.1 の `dev/records/` (memory・決定の記録の正本) と役割が重なりうる | `docs/memory/` は中身 (README 1 本) を確かめて `dev/records/` との関係を決める。残りは `dev/docs/<同じ名前>` |
| O-11 | `tsconfig.json`、`tsconfig.node.json` | RP §3.1 は `product/tsconfig.json` と `dev/tsconfig.json` の 2 つを定める。現行は root に 2 つあり、分割は移動では表せない | 前処理で役割を分けてから行にする。決まるまで root に残す |
| O-12 | root の `package.json`・`package-lock.json`・`.node-version` と `product/` の manifest | RP §3.1 は root (開発用、npm workspaces) と `product/` の両方に manifest を置く。`product/package.json` は新しい中身で、移動では作れない。npm workspaces の lock は root に 1 つで、`product/package-lock.json` と緊張する。`.node-version` を動かすと、CI の参照 (`.github/` は規則 7 で動かせない) の書き換えが要る | root の 2 つは TPR-050・051 のまま残す。`product/` の manifest と lock の扱いは RP §3.1・§3.4 の改訂で決める。TPR-014 は表 B |
| O-13 | `.jscpd.json`、`ut-tdd.project.json` | RP §3.1 に無い | ツールが root を求めるかを確かめ、求めるなら tool-root の行にする |
| O-14 | `docs/design/.gitkeep`、`docs/test-design/.gitkeep` | 移動の後に空の dir を保つ意味が無い | 前処理の commit で削除する |

## 9. 設計判断の記録

advisor: `claude-fable-5-2` (design、2026-12-08、Issue #2412)。前提は `c3bcc82b9` で実測した。advisor の判定は「部分的に refuted」で、次の指摘を取り込んだ: `src/` を帯なしで一括して動かす案の不採用 (O-01)、`src/kernel/` を `product/kernel/` へ動かさない (O-01)、vmodel を重複ではなく供給元とする (O-04)、`docs/memory/` と `dev/records/` (O-10)、未対応の path の網羅と fail-close (§5 の規則 7、§4)、表を A と B に分ける (§7)。

1. **区分は行に持たせ、表には持たせない。** RP §4.1 の「表に書かないもの」と §9 判断 7 に従う。
2. **移動元を行に持たせる。** RP §4 の path ルールは置き場所 (目標) を定めるだけで、現行の path との対応を持たない。対応を別の表にすると、置き場所と対応の 2 か所が drift するので、1 つの行に目標と移動元を並べる。
3. **層番号の変わる file は `layer-files` の行で表す。** test-design の右腕の file は直下に平置きされている (実測 163 件)。file ごとに行を書くと、`L7-` の 151 件が registry に並ぶ。名前の先頭の層番号で選ぶ行にし、層の対応は #1791 の表の 1 行を 1 つの行に写す。
4. **旧 governed root は governed root に残し、動かした移動元のルールだけを外す。動かさない path は経過措置の行にする。** RP §4.1 の「表に無い path」は旧 governed root のルールを外すと定めるが、それは表がすべての path を動かす前提で書かれている。表 A だけで全ルールを外すと、`src/` などへの新しい file が止まり開発が止まる。動かした移動元のルールを外すことで、RP §4.1 が防ぎたい「切り替えの前に作った PR が旧 path へ新しい file を足しても conflict なしで merge できる」は、動かした path について防げる。経過措置の行に `ownerIssue` を必須にするのは、RP §4.1 の「残す理由と担当を書いた Issue」を行の段階で満たすためである。この読み方は RP §4.1 の文面の拡張なので、review で確かめる。
5. **網羅を fail-close にする** (§5 の規則 7)。未対応の path を表から黙って外すと、切り替えの後に `misplaced` で初めて見つかる。行の不足は生成の時点で止める。
6. **表を A と B に分ける** (§7)。層番号の振り直しは `test-design-naming` の例外の扱い (RP §4.1) と codemod の §9-4 の改訂 (#2323) に依存し、`src/` の帯は対応が未定である。12/10 に一度に動かすと、1 つの未決で全体が止まる。RP §4.1 の出口 2 (`base_commit` の違う 2 つの表を順に凍結) をそのまま使う。
7. **段階 3 の registry への切り替えは commit の列の 3 で行う。** 2 は codemod の出力だけにし、期待 tree の照合 (#2238) の入力を増やさない。
8. **RP §3 が一意に定めない置き場は行にしない** (§8)。行を推測で決めると、本番の表の凍結の review が RP §3 の改訂の review を兼ねてしまう。
9. **文書の置き場を L6 にした。** advisor は RP §4.3 (L4) と L9 の CANDIDATE-PLACE の拡張を推奨した。本書は control の指示 (L6 と L7 の組) に従い、凍結済みの RP を改訂せずに済む L6 とした。RP §4.2 も行の表を文書に持っており、文書の表は定数の review のための設計で、正本は定数である (§1)。

## 10. 関数契約 (DbC)

pre・post・invariant・oracle は凍結の対象である。関数名と型名は、実装の PR が変えてよい (変えたときは対応を PR の本文に書く)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `checkTargetPlacementRows(input: { rows: readonly TargetPlacementRow[]; transitional: readonly TransitionalPlacementRow[] }) => RowsCheckResult` | なし | `ok` は §5 の「行同士の整合」をすべて満たすときだけ真。違反は `{ code, ids }` で、`code` は `target_overlap`・`source_overlap`・`transitional_overlap`・`tool_root_misplaced`・`path_form_invalid`・`owner_missing` のどれか | 純関数。同じ入力から同じ結果 | CANDIDATE-U-TPREG-001〜003 |
| `rowsToMoves(input: { rows: readonly TargetPlacementRow[]; transitional: readonly TransitionalPlacementRow[]; selectedIds: readonly string[]; trackedFiles: readonly string[]; trackedTrees: readonly string[] }) => RowsToMovesResult` | 行は `checkTargetPlacementRows` に合格している。`trackedFiles`・`trackedTrees` は `base_commit` の追跡 file と tree | 成功なら、§5 の規則 1〜5 で作った move の列 (`from` のバイト列の昇順) と、報告 (経過措置の行ごとの件数、0 件の `layer-files` の行) を返す。規則 6・7 に当たれば `{ ok: false, code: "source_missing" \| "coverage_gap" \| "coverage_overlap", detail }` で、move を 1 件も返さない | 純関数。file system と git を読まない。入力の並びで結果が変わらない | CANDIDATE-U-TPREG-004〜009 |
| `classifyTargetPlacement(input: { rows: readonly TargetPlacementRow[]; transitional: readonly TransitionalPlacementRow[]; selectedIds: readonly string[]; isIgnored: (path: string) => boolean }) => PlacementRegistryPort` | 行は整合に合格している。path は repo 相対で `/` 区切り | §6 の判定の順序と `suggestedPaths` の規則に従う `classify` を返す | `suggestedPaths` のどの path も同じ registry で `placed`。同じ入力から同じ結果 | CANDIDATE-U-TPREG-010〜012 |
| 生成の入口 (`rowsToMoves`・`MoveTableSchema`・`serializeMoveTable` を組み合わせ、git を読んで file を書く) | `base_commit` が RP §4.1 の規則 1 を満たす | 表のバイト列が `MoveTableSchema` と RP §4.1 の規則 1〜7 に合格する。同じ入力 (§5 の 1〜4) から同じバイト列。失敗のときは file を書かない | 報告は表に入らない。working tree の行を読まない | CANDIDATE-U-TPREG-013〜014 |

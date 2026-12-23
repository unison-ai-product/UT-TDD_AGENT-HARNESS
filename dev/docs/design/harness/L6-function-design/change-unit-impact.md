---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_change_unit_impact
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-change-unit-impact-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2483
owner: PM
---

> 改訂履歴: Issue #2483 で 2026-12-10 に confirmed。Issue #2808 で §3(e) の root 拡張を提案中。状態は frontmatter を正とし、review PASS 後に L6/L7 を対で再確認する。

> **L6 contract marker**: 本書は UTV4-AC-102 (UTV4-FR-086) の「要件変更を 1 つの単位 (Issue) として扱い、影響一覧を添付し、一覧に未対応が残る間は閉じさせない」仕組みの契約である。対応 oracle は対の L7 の `U-CHGUNIT-001`〜`008`。

# 要件変更の単位と閉じる前の検査 — 関数設計 (Issue #2483)

## 1. 範囲と所有境界

- 対象: AC-102 の (a) 変更の単位 (GitHub Issue) に影響一覧を添付する command、(b) 影響一覧が無い単位は閉じられない、(c) 未対応の影響が 1 件でも残る単位は閉じられない、と、実際の要件変更を 1 件流す受入。
- 材料は既存の `analyzeTraceImpact(db, specId)` (`src/trace/impact.ts`) の上流・下流・test。trace の走査は作り直さない。`src/lint/change-impact.ts` はファイル集合の検査で、変更の単位ではないため触れない。
- 影響一覧の保存先は **Issue 本文の管理ブロック**とする。理由は、(1) FR-086 が「変更ごとの文書を正本の外に残さない」ため、リポジトリに変更ごとの file を足さない。(2) 閉じる検査が CI や別 clone から同じ本文を読める。`.ut-tdd/` 配下は未追跡の runtime 状態で、他者と共有できないため使わない。
- 範囲外: Issue を自動で close/reopen する GitHub 設定、CI workflow への組み込み (`.github/workflows/**` は触らない。組み込みは別 Issue)。

## 2. 管理ブロックの形式

Issue 本文に、次の目印で囲んだ 1 ブロックを置く。ブロックは最大 1 つ。

```
<!-- ut-tdd:change-impact root=<specId> -->
- [ ] <specId> | <kind> | <layer> | <direction> | <owner_path>
- [x] <specId> | ...
- [-] <specId> | ... | 対象外: <理由>
<!-- /ut-tdd:change-impact -->
```

`direction` は `upstream` / `downstream` / `test`。状態は `[ ]` 未対応、`[x]` 更新済み、`[-]` 対象外 (理由が空でないこと) の 3 つ。

## 3. 振る舞い

1. **添付 (`ut-tdd change attach --issue <N> --id <specId>`)**: DB を `analyzeTraceImpact` で引き、root が無い・projection が空なら exit 1 で添付しない。一覧は、上流・下流・test を重複なく並べる。本文に既にブロックがあれば置換し、同じ specId の既存の状態 (`[x]`・`[-]` と理由) は引き継ぐ (再添付で対応済みを失わない)。ブロックの外の本文は 1 byte も変えない。`--body-file` を渡すと GitHub へ書かず、結果の本文を標準出力へ出す (検査と test 用)。
2. **検査 (`ut-tdd change check --issue <N>`)**: 本文を取り出し、判定関数に渡す。判定は本文の行だけでなく、**trace から再計算した期待集合**と照合する。ブロックの root を `analyzeTraceImpact` で引き直し、root・上流・下流・test の全 specId がブロックに 1 件ずつ在ることを求める。閉じてよいのは次を全て満たすときだけ (exit 0)。(a) ブロックがある。(b) 項目が 1 件以上ある (一覧が空のブロックは「影響ゼロ」の主張になるため、root だけの要件変更でも root 自身を 1 項目として含める)。(c) 全項目が `[x]` か、理由つきの `[-]`。(d) 期待集合の specId が 1 つも欠けない。行を消して未対応を隠せない。root を引き直せない (DB が空・root 無し) ときは検証不能として閉じさせない (fail-closed)。(e) 正本の外に、この変更の単位が置いた file が残っていない。変更文書は**名前だけに頼らない** (許可外は名前に関係なく全て残存)。変更の単位の diff (`--base` (既定 origin/main) と HEAD の merge-base から HEAD までに追加・変更・改名した追跡 file) の**全 file**を対象にし、次の表の許可に当たらない path は全て残存文書とする (fail-closed)。許可は置き場ごとの**拡張子の allowlist** (小文字のみ) と完全一致の列挙だけで、「文書拡張子を除く」といった denylist は使わない。未知の形式を安全とみなさない。置き場 registry の `outside-governed`、root 直下の markdown、分類できない path は許可に含めない。名前パターンは allowlist に**重ねる補助の検出**であり、許可の根拠にはならない。

| 区分 | 許可 (これだけ) |
|---|---|
| 正本 doc root (`docs/design/` `docs/test-design/` `docs/governance/` `dev/docs/design/` `dev/docs/test-design/` `dev/docs/governance/`) | 拡張子 `md` `json` `yaml` `yml` `mjs` (小文字) |
| code・test・script・CI (`src/` `dev/tests/` `dev/scripts/` `.github/` `dev/tests/` `dev/scripts/`) | 拡張子 `ts` `mjs` `cjs` `json` `yaml` `yml` `ps1` `sh` (小文字)、file 名 `.gitkeep`。拡張子の途中に文書形式 (`x.md.ts` 等) を含む file は除く。旧 root と新 root の両方を許可するが、path・拡張子・file 名の制限は共通とする |
| 拡張子なしの実行 file | 完全一致の 6 本のみ: `dev/scripts/git-hooks/commit-msg` `dev/scripts/git-hooks/pre-push` `dev/scripts/ut-tdd` と移動後の `dev/scripts/git-hooks/commit-msg` `dev/scripts/git-hooks/pre-push` `dev/scripts/ut-tdd` |
| 設定 file（固定一覧） | リポジトリ root 相対 path の全体を完全一致で照合する固定一覧のみ (basename のみの一致は不可): `package.json` `package-lock.json` `tsconfig.json` `biome.json` `biome.jsonc` `.gitignore` `.gitattributes` `.editorconfig` `.nvmrc` `vitest.config.ts` `dev/vitest.config.ts` |
| 常に残存 (上記の許可より優先) | path の正規化崩れ (`..` や `.` の segment、空 segment、先頭 `/`、`:` や制御文字や `*?"<>|`、segment 末尾の空白や dot)、置き場の大文字小文字違い (`Docs/design/` 等)、変更文書らしい名前 (change/chg と番号の組、例 `change-unit-2483` `2483-change`。置き場・拡張子に関わらず) |

移動後 code root の許可は、移動表から導いた対象 root の集合を使って fixture 検証する。対象 root の一覧が空、または `dev/tests/` / `dev/scripts/` のいずれかが欠ける場合は検査失敗とする。実装の既存判定関数に root 引数を追加せず、設計・試験時に移動表の root 集合と許可 root 表を照合し、移動表から投影した全追跡 file について移動前後の結果を比較する。

閉じた変更は既存の正本へ合流させ、変更ごとの文書を残さない (FR-086)。diff または merge-base を解決できないときは検証不能として閉じさせない (fail-closed)。それ以外は exit 1 で、理由 (`no-impact-block` / `empty-impact-list` / `pending-impact` / `waiver-without-reason` / `malformed-block` / `missing-impact` / `impact-unverifiable` / `residual-change-document`) と該当項目を出す。`--issue` は必須。`gh` の取得失敗 (timeout・非 0 終了) は判定ではないため、理由 `gh-unavailable` を stderr に出して exit 2 で終わり、判定失敗 (exit 1) と区別する (#2608、`CANDIDATE-U-CHGUNIT-009`)。`--body-file` の読込失敗はこの限りでなく例外で終わる。
3. 判定関数は本文の文字列と、CLI 層が集めた入力 (期待の specId 集合・残存文書の path 一覧) だけを受ける純関数で、GitHub と DB に触れない。I/O は CLI 層だけが持つ。

## 4. 関数の契約 (DbC)

- `renderImpactBlock(result, prior?) => string`: 影響一覧のブロックを作る。`prior` は既存ブロックの解析結果で、同じ specId の状態を引き継ぐ。
- `attachImpactBlock(body, block) => string`: ブロックを置換または末尾に追加する。ブロックの外は不変。
- `parseImpactBlock(body) => ParsedBlock | undefined`: ブロックを解析する。目印が不揃い・複数なら `malformed`。
- `evaluateChangeClosure(body, { expectedIds, residualDocs }) => { ok, findings[] }`: §3.2 の判定。`expectedIds` または `residualDocs` が undefined なら検証不能。
- `expectedImpactIds(result) => string[] | undefined`: trace の結果から期待集合を作る (結果が ok でなければ undefined)。
- `findResidualChangeDocs(changedFiles) => string[] | undefined`: §3.2 (e)。diff の file のうち§3.2 (e) の表の許可 (置き場ごとの拡張子 allowlist・完全一致の列挙) に当たらないもの、または常に残存の path。`changedFiles` が undefined (diff を解決できない) なら undefined。

| contract point | 条件 |
|---|---|
| pre | `attach` は `analyzeTraceImpact(...).ok === true` |
| post | `check` が exit 0 のとき、trace の期待集合の全項目が本文にあり `[x]` か理由つき `[-]`、かつ残存文書が 0 件 |
| invariant | ブロックの外の本文を変えない。`check` は何も書かない |

## 5. 未決

- Issue の close を実際に止める経路 (CI の job や GitHub の設定) は、本書の範囲外。閉じる前に `change check` を通す運用で始め、組み込みは別 Issue で決める。

## 6. 手順と oracle の対応

| 振る舞い | oracle |
|---|---|
| 添付の描画と再添付の引き継ぎ | `U-CHGUNIT-001`、`U-CHGUNIT-002` |
| 添付の失敗 (root 無し) | `U-CHGUNIT-003` |
| 検査: ブロック無し・空 | `U-CHGUNIT-004` |
| 検査: 未対応・理由なしの対象外 | `U-CHGUNIT-005` |
| 検査: 全て対応済みで通る | `U-CHGUNIT-006` |
| 検査: 行の削除・検証不能 | `U-CHGUNIT-007` |
| 検査: 正本外の変更文書の残存 | `U-CHGUNIT-008` |
| 検査: gh 取得失敗の区別 (exit 2) | `CANDIDATE-U-CHGUNIT-009` |

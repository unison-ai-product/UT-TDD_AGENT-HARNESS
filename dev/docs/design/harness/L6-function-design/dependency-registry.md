---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_dependency_registry
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-dependency-registry-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 871
---

> **L6 contract marker**: `analyzeDependencyRegistry(input: DependencyRegistryInput) => DependencyRegistryResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。DbC は §9 にまとめる。oracle の詳細は `dev/docs/test-design/harness/L7-unit/L7-dependency-registry-test-design.md` の候補 ID `CANDIDATE-U-DEPREG-001`〜 が固定する。置き場は `src/lint/dependency-registry.ts` (純粋関数) と `src/lint/dependency-registry-inputs.ts` (I/O) を想定する。

# 依存の登録簿と lint — 関数設計 (issue #871、UTV4-AC-087)

## 1. 目的と範囲

`UTV4-AC-087` (v4 の必須の受入) は、登録簿に無い外部の依存を機械で止めることを求める。いまは `package.json` の依存に、新しく足してよいかの記録の置き場と機械の照合が無い。ゼロトラストダウンロード原則 (`dev/docs/governance/operating-rules-general.md`) は「入れる前に審査して記録する」と定める。

PO の決定 (2026-12-11、#2574 のコメント): 署名鍵と承認の暗号検証は採らない。依存の採否は、必要になったその場で PO が決める。エージェントはその場で PO に確認し、結果を登録簿の entry に記録する。PO に新しい手作業 (署名・別の承認の手順) を足さず、署名鍵や承認の暗号検証の仕組みも作らない。ただし HP-005 のとおり、decision の出どころは、既存の PO の指示 record の出どころ検査 (UTV4-FR-001、HP-008 と同じ機構) で機械検証する (§2、§7)。新しい検証機構は作らない。

本書は、JSON の正本 `dev/docs/governance/dependency-registry.json` と、PR で新しく増えた直接依存をそれに照合する lint を定める。

| AC-087 の項 | 内容 | 本書 |
|---|---|---|
| (a) | 登録簿に無い外部ライブラリへの依存を fail-close | §4 |
| (b) | ライセンスの記録。採否は PO がその場で決め、entry に残す (機械で承認を検証しない) | §2、§5 |
| (c) | 内部部品カタログ | **撤回** (本書は扱わない) |
| (d) | v4 の補強だけを理由とする依存を deny | §6 |

lint はネットワークを使わず、何も取得しない。

## 2. 登録簿 (`dev/docs/governance/dependency-registry.json`)

```json
{ "schema_version": "dependency-registry.v2",
  "entries": [
    { "name": "yaml", "version": "2.8.1", "license": "ISC", "purpose": "workflow と設定の YAML 構文解析", "decision": "adopted" },
    { "name": "left-pad", "version": "1.3.0", "license": "WTFPL", "purpose": "標準の padStart で足りる", "decision": "rejected" } ] }
```

- **entry の同一性**: `name` (npm の package 名)。同じ `name` の entry は 1 件だけ。
- **必須欄**: `name`、`version` (exact。`1.2.3` の形で、範囲 (`^` / `~` / `>=` / `*`) や tag は不可)、`license` (SPDX の単一 ID または複合式 (`OR` / `AND` / 括弧)。式は空白を 1 つに畳んで比較する)、`purpose` (採用または不採用の理由の文。空文字は不可)、`decision` (`adopted` または `rejected`)、`decision_record` (その決定を表す PO の指示 record の識別子)。
- **採否の記録**: `decision` は、PO がその場で決めた結果を、エージェントが書く。出どころは `decision_record` が指す PO の指示 record を、既存の出どころ検査 (UTV4-FR-001) へ渡して照合する (§7)。lint は署名・承認の暗号検証を行わない (§1)。`rejected` の entry は、同じ依存を再び提案しないための記録である。
- **決定台帳との束縛**: `decision_record` は既存の PO 決定台帳 (`dev/docs/governance/candidates/v4-decision-ledger.json`) の行の `decision_id` を指す。台帳は新設せず、行に任意項目 `dependency_decisions` (配列) を足す。1 要素は `{ "name": <依存名>, "version": <exact の版>, "target_digest": <entry の revision> }` で、PO の指示が対象の依存と版、採否の内容 (revision) を名指しする。`target_digest` は、その entry の revision 全体、すなわち `[name, version, license, purpose, decision]` の 5 要素をこの順に並べた JSON 配列 (`JSON.stringify`。`license` は空白を畳んだ式、各文字列の CRLF は LF に正規化) の UTF-8 の sha256 (小文字の 16 進) である (欄の順序は固定で正本。区切り文字の衝突を避けるため `|` 連結にしない)。`purpose` を含めるので、採用理由の文面を書き換えると別の revision になり、旧い record では検証済みにならない。`decision_record` 自体は含めない (自己参照になるため)。
- **照合 (adapter)**: 台帳は merge-base 側から読む (この PR が自分で足した行を根拠にさせない)。次をすべて満たす行があるときだけ、その依存の `decisionProvenance` を true とする。(1) `decision_id` が `decision_record` と一致する (どちらかが空文字なら、一致しても拒否する。照合の前に空の識別子を除く)、(2) 行が `status: active` かつ `verified: true` (HP-008 と同じ、発注者の言葉の引用として検証済みの行)、(3) `dependency_decisions` に `name`・`version`・`target_digest` がすべて一致する要素がある。台帳が読めない・JSON でない・配列でないときは全件 false (fail-close)。`license`・`purpose`・`decision` の書き換えは `target_digest` を変えるので、別 revision の流用になり拒否される。
- entry は `name` の code point 昇順で並べる (差分を読みやすくする。並びの乱れは §7 の `dependency-registry-unsorted`)。
- 登録簿は **全依存の台帳ではない**。既存の依存 (登録簿ができる前から入っているもの) の entry は要らない。新しく増えた直接依存だけが照合の対象である (§3)。baseline (既存違反の台帳) は持たない。

## 3. 入力の取り出し

`collectDirectDependencies(packageJsonText: string) => Record<string, string> | null` は、`package.json` の `dependencies` と `devDependencies` の `name → 値` を返す。解釈できなければ `null`。`peerDependencies` / `optionalDependencies`、`workspace:` / `file:` / `link:` の値 (repo 内の部品) は対象外。GitHub Actions の `uses:` と transitive な依存は対象外 (§10)。

`computeNewDependencies(base, head) => NewDependency[]` は、`head` にあって `base` に無い名前を返す (`NewDependency = { name, spec }`)。**`base` に名前が既にある依存の版の変更 (bump、dependabot を含む) は新しい依存ではない**。`dependencies` から `devDependencies` への移動も、名前が `base` にあるので新しい依存ではない。`base` は、PR の merge-base の `package.json` である。

`package-lock.json` は、新しい依存の `packages["node_modules/<name>"].license` を登録簿の `license` と照合するために読む (§5)。

`package.json` (base と head) が読めない・解釈できないときは `dependency-registry-input-unreadable` で fail-close する。

## 4. 規則 (a): 登録簿に無い新しい依存

`analyzeDependencyRegistry` は、新しい依存ごとに、`name` の entry を探す。

1. **`dependency-unregistered`** (fail-close): 新しい依存に entry が無い。メッセージに、足す entry の雛形 (`name`、`version`、`license`、`purpose`、`decision`) と、「採否は PO にその場で確認し、結果を entry に書く」旨を含める。
2. **`dependency-rejected`** (fail-close): entry の `decision` が `rejected`。不採用と記録された依存を入れない。採用へ変えるのは PO の新しい決定を受けた entry の書き換えとして行う。
3. **`dependency-registry-version-mismatch`** (fail-close): 新しい依存の `package.json` の値が entry の `version` と一致しない (exact の固定だけを許す。範囲や別の版は不可)。
4. **`dependency-registry-duplicate`** (fail-close): 同じ `name` の entry が 2 件以上。

登録簿に entry があるだけで、新しい依存が増えていないものは検査の対象にしない (未使用の entry は残してよい。`rejected` の記録がその典型)。

## 5. ライセンスの記録と照合

1. entry の `license` は SPDX の式として解釈できなければならない (壊れた式 `MIT OR` は不可。複合式は解釈できれば受け入れる)。lint は license の内外 (allowlist) を判定しない。採否は PO の決定 (`decision`) が表す。
2. **照合**: 新しい依存の `package-lock.json` の `license` と entry の `license` が (空白を畳んだ文字列として) 一致しなければ **`dependency-license-mismatch`** (fail-close)。登録簿の自己申告だけで実際のライセンスと食い違えないようにする。式の一部だけ (`MIT OR Apache-2.0` に対する `MIT`) を登録した entry は不一致である。lockfile にその package または `license` が無いときは **`dependency-license-unverifiable`** (fail-close。検証できないものは入れない)。

## 6. 規則 (d): v4 の補強だけを理由とする依存

entry の `purpose` が v4 の補強・強化・比較・参考を述べるだけの語 (`v4 の補強`、`reinforce`、`benchmark only`、`参考` を、正規化した文字列の部分一致で判定) のとき、`decision` が `adopted` なら **`dependency-reinforcement-only`** (fail-close)。判定語は定数 `REINFORCEMENT_MARKERS` に置き、追加は設計書の改訂で行う。`rejected` の entry の `purpose` は不採用の理由であり、この規則の対象外とする。参考にした OSS は、依存にせず名前と参考にした点だけを記録する (AC-087 (d))。記録の置き場は本書の範囲外。

## 7. その他の finding

- **`dependency-registry-schema-invalid`** (fail-close): `schema_version` が違う、必須欄が無い、`version` が exact でない、`decision` が許容値の外、`license` が SPDX の式として解釈できない。
- **`dependency-registry-unsorted`** (fail-close): entry が `name` の昇順でない。
- **`dependency-decision-provenance-unverified`** (fail-close): `decision_record` が無い、既存の PO の指示 record に無い、出どころが発注者の言葉の引用でない (AI・memory・session summary・AI の解釈)、または対象 (その entry の `name` と `version`) と revision に束縛されていない。エージェントが偽造した record を根拠に、license が lockfile と一致し `decision` が `adopted` の entry を足しても通さない。判定は adapter が既存の出どころ検査を呼んで得た結果を入力 (`decisionProvenance`) として受け取り、純粋関数は結果の写像だけを見る。
- **`dependency-registry-input-unreadable`** (fail-close): §3 の入力または登録簿を読めない。「登録簿が無い」を「依存なし」とみなさない。

`ok` は finding が 0 件のときだけ true。finding は `rule` / `name` の順で一意に並べる。`dependency-registry-unsorted` は入力の並びそのものの診断なので、入力の順序によって出る・出ないが変わってよい。それ以外の finding (意味的 finding) の集合と並びは、新しい依存と entry の入力順に依存しない。出力の末尾に `new=<新しい依存の数> registered=<entry 数> findings=<件数>` を出す。メッセージは修正の指示を含む。

## 8. 関数のシグネチャ

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `collectDirectDependencies` | `collectDirectDependencies(packageJsonText: string) => Record<string, string> \| null` | 文字列 | §3 の `name → 値`。解釈できなければ `null` | 純粋。入力順に依存しない | `CANDIDATE-U-DEPREG-001`, `CANDIDATE-U-DEPREG-002` |
| `computeNewDependencies` | `computeNewDependencies(base: Record<string, string>, head: Record<string, string>) => NewDependency[]` | collect の結果 | `head` にあり `base` に無い名前 | 純粋。名前の昇順 | `CANDIDATE-U-DEPREG-003` |
| `parseDependencyRegistry` | `parseDependencyRegistry(sourceText: string) => DependencyRegistry \| null` | 文字列 | §2 の形でなければ `null` | 壊れた入力を空の登録簿とみなさない | `CANDIDATE-U-DEPREG-004` |
| `analyzeDependencyRegistry` | `analyzeDependencyRegistry(input: DependencyRegistryInput) => DependencyRegistryResult` | §9 の Pre | `{ ok, findings, summary }` | 意味的 finding は入力順に依存しない (`dependency-registry-unsorted` だけは入力の並びの診断) | `CANDIDATE-U-DEPREG-005`〜`012` |
| `checkDependencyRegistry` | `checkDependencyRegistry(repoRoot: string) => { messages: string[]; ok: boolean }` | repo root | I/O を合成して `analyzeDependencyRegistry` を呼ぶ | 例外を握りつぶさない。書き込まない | `CANDIDATE-U-DEPREG-013` |

型: `NewDependency = { name: string; spec: string }`、`DependencyRegistryInput = { newDependencies: readonly NewDependency[]; registry: DependencyRegistry; lockfileLicenses: Readonly<Record<string, string | null>>; decisionProvenance: Readonly<Record<string, boolean>> }` (`max-source-params` に合わせて 1 つの object)。`registry` は parse 済みの登録簿。登録簿の parse 失敗は adapter が `dependency-registry-input-unreadable` へ写す。

## 9. 不変条件 (DbC)

- Pre: 入力は新しい依存、登録簿、lockfile の license の写像。読み取りだけを行い、ファイルを書かず、ネットワークを使わない。
- Post: `ok` は finding が 0 件のときだけ true。同じ入力から同じ出力。`dependency-reinforcement-only` と `dependency-rejected` は理由の文や記録の追加では解除できない (entry の `decision` / `purpose` の改訂だけが解除する)。署名・承認の暗号検証は行わない (§1)。出どころは既存の検査で照合する (§7)。
- Invariant: baseline を持たない。bump だけの PR は常に通る。

## 10. 配線・段階・範囲外

- **doctor**: check 名 `dependency-registry`。`src/doctor/check-definition-groups.ts` の `full(...)` に `checkDependencyRegistry(deps.repoRoot)` を登録する。専用 CLI は作らない。`base` は `git merge-base origin/main HEAD` の `package.json` で、`origin/main` に居るとき (merge-base が HEAD) は新しい依存が 0 件で通る。`origin/main` が解決できないときは `dependency-registry-input-unreadable` とし、黙って通さない。
- **段階**: (1) 契約 PR (本書と L7、候補 ID)。(2) Red PR。(3) Green PR: 純粋関数 + adapter + 空の登録簿 (`entries: []`) + doctor 配線を `fail-close` で入れる。既存の依存の entry は要らない。
- **範囲外 (後続)**: GitHub Actions の `uses:`、脆弱性・保守状況・provenance の審査 (#575 と #791 / #792 の領域)、`docker://`、transitive な依存、版の固定の検査 (#1741)、内部部品カタログ (撤回)、署名鍵・承認の暗号検証 (PO 決定で採らない。出どころ検査は §7 で既存機構を使う)。

## 11. 根拠

- issue #871、`UTV4-AC-087` (`dev/docs/governance/candidates/ut-tdd-concept-v4-acceptance.md`)、#2548 (AC-087 (b) の改訂、(c) の撤回)、PR #2574 の PO 決定 (2026-12-11)。
- `dev/docs/governance/operating-rules-general.md` ゼロトラストダウンロード原則 (4: 入れる前に審査して記録する)。
- 型の手本: `dev/docs/design/harness/L6-function-design/zero-trust-download-lint.md` (純粋関数と adapter の分離、finding の並び、doctor 配線)。

---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_dependency_registry
pair_artifact: docs/test-design/harness/L7-dependency-registry-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 871
---

> **L6 contract marker**: `analyzeDependencyRegistry(input: DependencyRegistryInput) => DependencyRegistryResult` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。DbC は §9 にまとめる。oracle の詳細は `docs/test-design/harness/L7-dependency-registry-test-design.md` の候補 ID `CANDIDATE-U-DEPREG-001`〜 が固定する。置き場は `src/lint/dependency-registry.ts` (純粋関数) と `src/lint/dependency-registry-inputs.ts` (I/O) を想定する。

# 依存の登録簿と lint — 関数設計 (issue #871、UTV4-AC-087)

## 1. 目的と範囲

`UTV4-AC-087` (v4 の必須の受入) は、登録簿に無い外部の依存を機械で止めることを求める。いまは `package.json` の依存 (実行時 7 / 開発用 7) と GitHub Actions の `uses:` に、使ってよいものの規則が無い。ゼロトラストダウンロード原則 (`docs/governance/operating-rules-general.md`) は「入れる前に審査して記録する」と定めるが、記録の置き場と機械の照合が無い。

本書は、JSON の正本 `docs/governance/dependency-registry.json` と、それを `package.json` / workflow と照合する lint を定める。AC-087 の各項と本書の対応は次のとおり。

| AC-087 の項 | 内容 | 本書 |
|---|---|---|
| (a) | 登録簿に無い外部ライブラリへの依存を fail-close | §4 |
| (b) | ライセンスは allowlist を機械で判定。内は PO の操作なし。外は PO の指示の record が要る (#2548 で機械判定に改訂) | §5 |
| (c) | 内部部品カタログ | **撤回** (FR-074 が後回し。本書は扱わない) |
| (d) | v4 の補強だけを理由とする依存を、承認記録の有無によらず deny | §6 |

新しい人の手順は足さない。例外は、ライセンスが allowlist の外のときの PO の指示だけである (ライセンスは `CLAUDE.md` §Safety Boundaries が定める PO 承認の境界であり、新設ではない)。lint はネットワークを使わず、何も取得しない (ゼロトラスト原則の対象外の純粋な照合)。

## 2. 登録簿 (`docs/governance/dependency-registry.json`)

```json
{ "schema_version": "dependency-registry.v1",
  "license_allowlist": ["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "BlueOak-1.0.0"],
  "entries": [
    { "ecosystem": "npm", "name": "yaml", "license": "ISC", "scope": "runtime", "purpose": "workflow と設定の YAML 構文解析" },
    { "ecosystem": "github-action", "name": "actions/checkout", "license": "MIT", "scope": "ci", "purpose": "CI で repo を取得する" } ] }
```

- **entry の同一性**: `(ecosystem, name)`。`ecosystem` は `npm` / `github-action`。`name` は npm の package 名、または Action の `owner/repo` (サブパス付き `github/codeql-action/analyze` は `github/codeql-action` に正規化)。
- **必須欄**: `license` (SPDX の単一 ID または複合式 (`OR` / `AND` / 括弧)。lockfile が複合式を持つ依存は同じ式をそのまま登録する。式は空白を 1 つに畳んで比較する)、`scope` (`runtime` / `dev` / `ci`)、`purpose` (この repo が必要とする理由の文。空文字は不可)。
- **任意欄**: `license_approval` (§5)。
- **許可 `license_allowlist`**: SPDX ID の配列。複合式 (`MIT OR Apache-2.0`) は、`OR` の選択肢のうち 1 つでも allowlist にあれば内、`AND` は全てが allowlist にあるときだけ内として判定する。括弧は内側から評価する (`AND` が `OR` より強い)。
- entry と allowlist は path の昇順 (`ecosystem`、`name`) で並べる (差分を読みやすくする。並びの乱れは §7 の `dependency-registry-unsorted`)。
- 版は登録簿に持たない。版の固定は #1741 の lint (`zero-trust-download`) と lockfile の責務であり、本書は「どの依存を使ってよいか」だけを決める。

## 3. 入力の取り出し

`collectDeclaredDependencies(sources: ManifestSources) => DeclaredDependency[]` は、次から依存を取り出す。`DeclaredDependency` は `{ ecosystem, name, scope, origin }` (`origin` は表示用の出どころ)。

| 出どころ | 取り出す内容 |
|---|---|
| `package.json` | `dependencies` (`runtime`)、`devDependencies` / `peerDependencies` / `optionalDependencies` (`dev`) の key。`workspace:` / `file:` / `link:` の値は repo 内の部品なので対象外 |
| `.github/workflows/**/*.yml` / `*.yaml` と `docs/templates/github/**/*.yml` | YAML を構文解析し、`jobs.*.steps[].uses` と composite action の `runs.steps[].uses`。`./` 始まり (repo 内) と `docker://` は対象外 (docker は別の ecosystem として後続、§10) |
| `package-lock.json` | 登録簿の `license` と照合するための `packages["node_modules/<name>"].license` (§5 の照合) |

YAML を構文解析できない workflow は、依存なしとみなさず `dependency-registry-input-unreadable` で fail-close する。`package.json` が読めない・解釈できないときも同じ。

## 4. 規則 (a): 登録簿に無い依存

`analyzeDependencyRegistry` は、宣言された依存ごとに `(ecosystem, name)` が登録簿の entry にあるかを見る。

1. **`dependency-unregistered`** (fail-close): 宣言があり entry が無い。メッセージに、登録簿へ足す entry の雛形 (`license` / `scope` / `purpose`) を含める。
2. **`dependency-registry-stale-entry`** (fail-close): entry があるのに、どの出どころにも宣言が無い。登録簿は「実際に使われているもの」だけを持つ (#871 の趣旨)。依存を外した PR が同じ PR で entry を消す。
3. **`dependency-registry-scope-mismatch`** (fail-close): entry の `scope` と宣言の `scope` が合わない (`dev` の登録で `dependencies` に入れるなど)。実行時に広がる依存を開発用の審査で通さないため。
4. **`dependency-registry-duplicate`** (fail-close): 同じ `(ecosystem, name)` の entry が 2 件以上。

## 5. 規則 (b): ライセンスの機械判定と PO の指示

ライセンスの判定は機械で行い、allowlist の内は人の操作を要求しない (#2548)。

1. **内**: `license` が allowlist に含まれる (複合式は §2 の規則)。`license_approval` は不要で、あっても無視する (人の操作を足さない)。
2. **外**: `license` が allowlist の外のとき、entry に `license_approval` が必要。形は `{ "source": "po-instruction", "ref": "<出どころの URL か Issue コメント ID>", "license": "<承認した SPDX ID>" }`。
   - **出どころの証拠** (信頼根は PO の署名鍵): アカウントや権限 (管理権限者を含む) は PO の発言の証拠にならない。エージェントが管理者の gh 認証でコメントや commit を作れるためである。信頼根は、PO だけが持つ秘密鍵の署名とし、公開鍵を `docs/governance/po-allowed-signers` (git の allowed signers 形式) に置く。`license_approval` は `{ source, ref, license, evidence }` で、`evidence` は `{ approval_commit, signer_fingerprint }`。`approval_commit` は、PO の鍵で署名した承認の commit (空 commit でよい) の sha で、commit message に依存名 (`<ecosystem>:<name>`) と承認した SPDX ID を含む。`ref` は `git:<approval_commit>`。lint 本体は検証しない純粋関数なので、署名の検証は adapter が注入する `ApprovalVerifier` が、`git verify-commit` (`gpg.ssh.allowedSignersFile` を `po-allowed-signers` に向ける。ネットワーク不要) で行い、結果を `approvalChecks` (§8) に詰める: commit が履歴にある、署名が有効、署名者が `po-allowed-signers` の鍵、message が依存名と SPDX ID を含む、commit が entry 追加の commit より前。`po-allowed-signers` の変更は、変更前の同じファイルの鍵で署名した commit だけを有効とする (エージェントが自分の鍵を足せない)。`approvalChecks` が `verified` 以外 (`not_found` / `signature_invalid` / `signer_not_po` / `message_mismatch` / `later_than_entry` / `unavailable`) の entry は **`dependency-license-approval-invalid`** (`unavailable` は検証できないので通さない)。架空の `ref`、署名の無い commit、管理者アカウント経由のエージェントの commit やコメント、エージェントが書いた record はこれで止まる。
   - `source` が `po-instruction` (出どころが発注者の言葉) でなければ **`dependency-license-approval-invalid`** (fail-close)。エージェントが自分で書いた record (`source: "agent"` や `source` 欠落) は承認にならない。
   - `ref` が空、または `license` が entry の `license` と一致しない承認も同じ finding で止める (別のライセンスへの承認を流用できない)。
   - 承認が無いときは **`dependency-license-not-allowed`** (fail-close)。
3. **照合**: npm の entry は、`package-lock.json` の同じ package の `license` と登録簿の `license` が一致しなければ **`dependency-license-mismatch`** (fail-close)。登録簿の自己申告だけで allowlist を通せないようにする。複合式の依存は、登録簿の式と lockfile の式が (空白を畳んだ文字列として) 一致すれば照合を通り、§2 の `evaluateLicense` で内外を判定する。式の一部だけ (`MIT OR Apache-2.0` に対する `MIT`) を登録した entry は不一致である。lockfile に `license` が無い package は不一致ではなく `dependency-license-unverifiable` (fail-close。検証できないものは入れない、ゼロトラスト原則の 2)。`github-action` は lockfile が無いので自己申告のままとし、照合しない (§10)。
4. allowlist 自体の変更は、設計書の保護の対象である `docs/governance/` の変更として通常の review を受ける。lint は allowlist の中身の良し悪しを判定しない。

## 6. 規則 (d): v4 の補強だけを理由とする依存

entry の `purpose` は、この repo が実行・検証・CI に必要とする理由を書く。`purpose` が次に当たる entry は、`license_approval` の有無によらず **`dependency-reinforcement-only`** (fail-close) とする。

- `purpose` が v4 の補強・強化・比較・参考を述べるだけの語 (`v4 の補強`、`reinforce`、`benchmark only`、`参考` を、正規化した文字列の部分一致で判定)。判定語は定数 `REINFORCEMENT_MARKERS` に置き、追加は設計書の改訂で行う。

参考にした OSS は、依存にせず、名前と参考にした点だけを記録する (AC-087 (d))。記録の置き場は本書の範囲外とし、登録簿に載せない。

## 7. その他の finding

- **`dependency-registry-schema-invalid`** (fail-close): `schema_version` が違う、必須欄が無い、`scope` / `ecosystem` が許容値の外、`license` が SPDX の式として解釈できない (複合式は解釈できれば受け入れる。`MIT OR` のような壊れた式は不可)。
- **`dependency-registry-unsorted`** (fail-close): entry または allowlist が昇順でない。
- **`dependency-registry-input-unreadable`** (fail-close): §3 の入力を読めない、または登録簿を解釈できない。「登録簿が無い」を「依存なし」とみなさない。

`ok` は finding が 0 件のときだけ true。finding は `rule` / `ecosystem` / `name` の順で一意に並べる。`dependency-registry-unsorted` は入力の並びそのものの診断なので、入力の順序によって出る・出ないが変わってよい。それ以外の finding (意味的 finding) の集合と並びは、宣言・entry・allowlist の入力順に依存しない。出力の末尾に `checked=<宣言された依存の数> registered=<entry 数> findings=<件数>` を出す。メッセージは修正の指示を含む。

## 8. 関数のシグネチャ

| Function | Signature | pre | post | invariant | oracle |
|---|---|---|---|---|---|
| `collectDeclaredDependencies` | `collectDeclaredDependencies(sources: ManifestSources) => DeclaredDependency[] \| null` | 入力は path と内容の組 | §3 の宣言の列。解釈できなければ `null` | 純粋。入力順に依存しない | `CANDIDATE-U-DEPREG-001`, `CANDIDATE-U-DEPREG-002` |
| `parseDependencyRegistry` | `parseDependencyRegistry(sourceText: string) => DependencyRegistry \| null` | 文字列 | §2 の形でなければ `null` | 壊れた入力を空の登録簿とみなさない | `CANDIDATE-U-DEPREG-003` |
| `evaluateLicense` | `evaluateLicense(license: string, allowlist: readonly string[]) => "allowed" \| "outside"` | SPDX 式 | §5 の 1 の判定 | 純粋 | `CANDIDATE-U-DEPREG-004` |
| `analyzeDependencyRegistry` | `analyzeDependencyRegistry(input: DependencyRegistryInput) => DependencyRegistryResult` | §9 の Pre | `{ ok, findings, summary }` | 意味的 finding は入力順に依存しない (`dependency-registry-unsorted` だけは入力の並びの診断) | `CANDIDATE-U-DEPREG-005`〜`014` |
| `checkDependencyRegistry` | `checkDependencyRegistry(repoRoot: string) => { messages: string[]; ok: boolean }` | repo root | I/O を合成して `analyzeDependencyRegistry` を呼ぶ | 例外を握りつぶさない。書き込まない | `CANDIDATE-U-DEPREG-015` |

型: `DeclaredDependency = { ecosystem: "npm" | "github-action"; name: string; scope: "runtime" | "dev" | "ci"; origin: string }`、`DependencyRegistryInput = { declared: readonly DeclaredDependency[]; registry: DependencyRegistry; lockfileLicenses: Readonly<Record<string, string | null>>; approvalChecks: Readonly<Record<string, "verified" | "not_found" | "signature_invalid" | "signer_not_po" | "message_mismatch" | "later_than_entry" | "unavailable">> }` (`approvalChecks` の key は `<ecosystem>:<name>`。adapter の `ApprovalVerifier` が allowlist 外の entry の承認だけを検証して詰める) (`max-source-params` に合わせて 1 つの object)。YAML の構文解析は既存依存の `yaml` を使う。

## 9. 不変条件 (DbC)

- Pre: 入力は宣言された依存、登録簿、lockfile の license の写像、承認の検証結果。読み取りだけを行い、ファイルを書かず、ネットワークを使わない。
- Post: `ok` は finding が 0 件のときだけ true。同じ入力から同じ出力。allowlist の内のライセンスに人の操作を要求しない。allowlist の外は、`po-instruction` の record と、`approvalChecks` が `verified` の証拠が無ければ必ず止まる。`dependency-reinforcement-only` は承認の有無で解除できない。
- Invariant: baseline (既存違反の台帳) を持たない。初回に登録簿の entry を全て揃えてから lint を入れる (§10)。

## 10. 配線・段階・範囲外

- **doctor**: check 名 `dependency-registry`。`src/doctor/check-definition-groups.ts` の `full(...)` に `checkDependencyRegistry(deps.repoRoot)` を登録する。専用 CLI は作らない。
- **段階**: (1) 契約 PR (本書と L7、候補 ID)。(2) Red PR。(3) Green PR: 純粋関数 + adapter + 登録簿の初期値 (main の依存 14 件と、使っている Action を実測で全件登録) + doctor 配線を `fail-close` で入れる (baseline が無いので advisory 段階は置かない)。実測で allowlist の外のライセンスが見つかったときは、PO の指示の record が得られるまで Green を止める。
- **範囲外 (後続)**: 脆弱性・保守状況・provenance の審査と定期の見直し (#575 と #791 / #792 の領域)、`docker://` の依存、Action の license の機械照合、transitive な依存の登録 (本書は直接の依存だけを対象にする)、版の固定の検査 (#1741)、内部部品カタログ (撤回)。

## 11. 根拠

- issue #871、`UTV4-AC-087` (`docs/governance/candidates/ut-tdd-concept-v4-acceptance.md`)、#2548 (AC-087 (b) の機械判定への改訂、(c) の撤回)。
- `CLAUDE.md` §Safety Boundaries (ライセンスは PO 承認の境界)、`docs/governance/operating-rules-general.md` ゼロトラストダウンロード原則 (4: 入れる前に審査して記録する)。
- 型の手本: `docs/design/harness/L6-function-design/zero-trust-download-lint.md` (純粋関数と adapter の分離、finding の並び、doctor 配線)。

---
title: "L7 dependency registry test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/dependency-registry.md
parent_doc: docs/design/harness/L6-function-design/dependency-registry.md
status: draft
owner: PM
updated: 2026-12-11
issue: 871
---

# 依存の登録簿と lint テスト設計 (issue #871、UTV4-AC-087)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/dependency-registry.md` である (未実装の目標契約)。
本書はその §3 入力の取り出し、§4 登録簿に無い依存、§5 ライセンスの機械判定と PO の指示、§6 v4 の補強だけを理由とする依存、§7 その他の finding、§9 不変条件を検証する oracle を定義する。
共有の `docs/test-design/harness/L7-unit-test-design.md` には索引行を足さない。本書が詳細の正本である。

この pair-freeze では候補 ID `CANDIDATE-U-DEPREG-001`〜`015` を宣言する。正式 ID への昇格は、citing test が main に入った後の昇格 PR で 1:1 に行う。oracle ファミリ ID `U-DEPREG` は既存の `U-` ファミリと重複しない。

## 2. fixture

- 001 から 014 は、宣言された依存、登録簿、lockfile の license の写像を直接渡す純粋関数の入力で作る。実 repo のファイルは読まない。
- 1 つの行は規則を 1 本だけ殺すように、入力の書き方を 1 つだけ変える。
- 001 の workflow は `jobs.x.steps[0].uses` を持つ最小の YAML 文書で作る。
- 015 は実 repo を読むので、`test-repository-isolation` の登録が要る (L6 §10)。

## 3. oracle 宣言の一覧

| ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-DEPREG-001` | `collectDeclaredDependencies` に、(a) `package.json` の `dependencies` に `yaml`、`devDependencies` に `vitest`、(b) workflow の `uses: actions/checkout@<sha>` と `uses: github/codeql-action/analyze@<sha>`、(c) `uses: ./.github/actions/x` と `uses: docker://alpine`、(d) `package.json` の値が `workspace:*` / `file:../x` の依存 | (a) `npm`/`yaml`/`runtime` と `npm`/`vitest`/`dev`、(b) `github-action`/`actions/checkout` と `github-action`/`github/codeql-action` (サブパスを正規化)、(c)(d) 出さない | `devDependencies` を `runtime` にする / サブパスを正規化しない / repo 内の `uses` や `workspace:` を外部依存として数える |
| `CANDIDATE-U-DEPREG-002` | `collectDeclaredDependencies` に、(a) YAML として壊れた workflow、(b) JSON として壊れた `package.json`、(c) 依存が 1 件も無い正常な `package.json` | (a)(b) `null` (読めない)、(c) 空配列 | 壊れた入力を依存なしとみなして通す / 依存なしを `null` にして誤って止める |
| `CANDIDATE-U-DEPREG-003` | `parseDependencyRegistry` に、(a) 正しい登録簿、(b) `schema_version` が違う、(c) entry の `purpose` が空文字、(d) `scope` が `reference`、(e) `ecosystem` が `pip`、(f) JSON として壊れた文字列、(g) entry が `ecosystem`、`name` の昇順でない、(h) `license` が `MIT OR Apache-2.0`、(i) `license` が `MIT OR` (壊れた式) | (a) 登録簿、(b)〜(f)(i) `null`、(h) 登録簿、(g) 登録簿は返すが `analyzeDependencyRegistry` が `dependency-registry-unsorted` を出す (005 の (h))。(b)〜(f)(i) の理由は `dependency-registry-schema-invalid` として表れる。(h) は登録簿を返す | 必須欄の欠落や許容値の外の `scope` を受け入れる / 壊れた入力を空の登録簿とみなす |
| `CANDIDATE-U-DEPREG-004` | `evaluateLicense` に、allowlist `["MIT","ISC","Apache-2.0"]` で (a) `MIT`、(b) `GPL-3.0-only`、(c) `MIT OR GPL-3.0-only`、(d) `MIT AND GPL-3.0-only`、(e) `MIT AND ISC`、(f) `mit` (小文字)、(g) 空文字、(h) `(MIT OR GPL-3.0-only) AND ISC`、(i) `(GPL-3.0-only OR LGPL-3.0-only) AND ISC` | (a)(c)(e)(h) `allowed`、(b)(d)(f)(g)(i) `outside` | `OR` を全て要求する / `AND` を 1 つでよしとする / 大文字小文字を丸める / 空を内とする |
| `CANDIDATE-U-DEPREG-005` | `analyzeDependencyRegistry` に、(a) 宣言 `npm`/`yaml`/`runtime` と同じ entry (ISC)、(b) 宣言があり entry が無い、(c) 宣言が無く entry がある、(d) entry は `dev` で宣言は `runtime`、(e) 同じ `(ecosystem, name)` の entry が 2 件、(f) 宣言が `github-action`/`actions/checkout` で entry が `npm`/`actions/checkout` (ecosystem 違い)、(g) 宣言も entry も 0 件、(h) entry の並びが昇順でない | (a)(g) finding 0 件で `ok=true`、(b) `dependency-unregistered`、(c) `dependency-registry-stale-entry`、(d) `dependency-registry-scope-mismatch`、(e) `dependency-registry-duplicate`、(f) `dependency-unregistered` と `dependency-registry-stale-entry`、(h) `dependency-registry-unsorted`。(b)〜(f)(h) は `ok=false` | 登録簿に無い依存を通す / 使われない entry を残す / scope の食い違いを通す / ecosystem を無視して名前だけで照合する |
| `CANDIDATE-U-DEPREG-006` | allowlist 内のライセンス (MIT) の entry で、(a) `license_approval` が無い、(b) `license_approval` が `source: "agent"` で付いている | (a)(b) finding 0 件。内では人の操作も承認の中身も要求しない | allowlist の内に承認を要求する / 内の entry の承認の不備で止める |
| `CANDIDATE-U-DEPREG-007` | allowlist 外のライセンス (`GPL-3.0-only`) の entry で、`license_approval` が (a) 無い、(b) `source: "po-instruction"`、`ref` あり、`license` が `GPL-3.0-only`、(c) `source: "agent"`、(d) `source` 欠落、(e) `source: "po-instruction"` だが `ref` が空、(f) `source: "po-instruction"`、`ref` あり、`license` が `LGPL-3.0-only` (entry と別)。(b) と同じ record に `evidence` と `approvalChecks` を付け、(g) `verified`、(h) `not_found` (架空の `ref`)、(i) `signature_invalid` (署名の無い commit。管理者アカウントでエージェントが作った commit やコメントを含む)、(j) `signer_not_po` (署名は有効だが `po-allowed-signers` に無い鍵。エージェント自身の鍵)、(j2) `message_mismatch` (message に依存名や SPDX ID が無い)、(k) `later_than_entry` (承認が entry 追加の commit より後)、(l) `unavailable` (検証できない)、(m) `evidence` が無い。さらに adapter の `ApprovalVerifier` を、一時 git repo で (n) PO の鍵で署名した承認 commit、(o) 管理権限のある別の鍵で署名した commit、(p) 無署名の commit、(q) `po-allowed-signers` に自分の鍵を足しただけの commit (その鍵の署名) で呼ぶ | (a) `dependency-license-not-allowed`、(b) `approvalChecks` が `verified` でなければ `dependency-license-approval-invalid` (承認の構造だけでは通らない)、(c)(d)(e)(f)(h)〜(m) `dependency-license-approval-invalid`、(g) finding 0 件。verifier は (n) だけ `verified`、(o)(p)(q) は `signer_not_po` または `signature_invalid`。(a)(c)〜(f)(h)〜(m) は `ok=false` | allowlist の外を承認なしで通す / エージェント自身の record を承認として受け入れる / 出どころの `ref` を要求しない / 別ライセンスへの承認を流用できる / 構造だけ整った架空の `po-instruction` record を通す / 検証できないもの (`unavailable`) を通す |
| `CANDIDATE-U-DEPREG-008` | npm の entry (`yaml`、登録簿の license `ISC`) で lockfile の license が (a) `ISC`、(b) `GPL-3.0-only`、(c) `null` (欄が無い)、(d) lockfile にその package が無い。登録簿の license が `MIT OR Apache-2.0` (allowlist に `MIT` と `Apache-2.0`) で lockfile が (e) `MIT OR Apache-2.0`、(f) `MIT`、(g) `MIT  OR  Apache-2.0` (空白違い)。(e)〜(g) は parse から analyze まで通して見る | (a)(e)(g) finding 0 件、(b)(f) `dependency-license-mismatch`、(c)(d) `dependency-license-unverifiable`。(b)(c)(d)(f) は `ok=false` | 自己申告の license だけで allowlist を通す / 検証できないものを通す / 複合式の依存を登録できない / 式の一部だけの登録を通す / 空白違いで誤検出する |
| `CANDIDATE-U-DEPREG-009` | `github-action` の entry (`actions/checkout`、license `MIT`) で lockfile の写像に何も無い | finding 0 件 (Action は照合しない。L6 §10 の範囲外) | Action に lockfile の照合を誤って要求する |
| `CANDIDATE-U-DEPREG-010` | entry の `scope` / `purpose` が、(a) `purpose: "v4 の補強のため"`、(b) `purpose: "REINFORCE the harness"` (大文字)、(c) `purpose: "workflow の YAML 構文解析"`、(d) (a) に `license_approval` (`po-instruction`) が付いている (ライセンスは内) | (a)(b)(d) `dependency-reinforcement-only` で `ok=false`、(c) finding 0 件 | 補強だけを理由とする依存を通す / 大文字小文字で回避できる / 承認の有無で解除できる |
| `CANDIDATE-U-DEPREG-011` | 全 finding の並びを確かめる入力 (複数の違反) を、宣言・entry・allowlist の順序を入れ替えて 2 回渡す。昇順の entry `[a,b]` に未登録依存 `c` を加えた入力と、`[b,a]` に入れ替えた入力 | `dependency-registry-unsorted` を除く意味的 finding は 2 回で一致し、`rule`、`ecosystem`、`name` の順で並ぶ。`[a,b]` は `unsorted` を出さず `[b,a]` だけが出す (005 (h) と矛盾しない) | 入力の順序で意味的 finding が変わる / 並びの診断を入力順に依存させない (並びの乱れを見逃す) |
| `CANDIDATE-U-DEPREG-012` | `ok` と summary を確かめる入力。(a) finding 0 件、(b) finding 3 件 | (a) `ok=true` で末尾が `checked=<n> registered=<n> findings=0`、(b) `ok=false` で `findings=3` | finding があるのに `ok=true` / summary の件数のずれ |
| `CANDIDATE-U-DEPREG-013` | allowlist の外のライセンスの entry に、PO の指示の record が有る (007 の (b))。同じ登録簿に、承認の無い別の外の entry も 1 件ある | 承認のある entry は通り、無い entry だけが `dependency-license-not-allowed`。承認は entry ごとで、他の entry に及ばない | 1 件の承認で登録簿全体の外のライセンスを通す |
| `CANDIDATE-U-DEPREG-014` | 登録簿の `license_allowlist` が (a) 空配列、(b) 昇順でない、(c) 重複を含む | (a) 全 entry が allowlist の外として扱われる (`dependency-license-not-allowed`)。(b) `dependency-registry-unsorted`。(c) `dependency-registry-schema-invalid` | 空の allowlist を「全て許可」と解釈する / allowlist の並びを検査しない |
| `CANDIDATE-U-DEPREG-015` | `checkDependencyRegistry(repoRoot)` を実 repo に対して呼ぶ | `ok=true` (main の依存が全て登録され、Green で揃える)。依存を足す PR は同じ PR で登録簿に足すので、特定の件数や名前を期待値に持たない | 実 repo の依存と登録簿のずれを検出できない / doctor に配線されない |

## 4. 昇格と引用の方針

- `CANDIDATE-U-DEPREG-001`〜`015` は、src/ を含まない昇格 PR で候補 ID から正式 ID へ 1:1 に昇格する (§1)。先頭セルの書き直しと Red のテスト名の引用の書き換えは同時に入れる。
- 015 は登録簿の件数や特定の値を期待値に持たない。依存の追加・削除の PR で改訂不要である。
- 006 の (b) は、内のライセンスでは `license_approval` の中身を見ないことを固定する oracle である。

## 5. 範囲外

- 脆弱性・保守状況・provenance の審査と定期の見直し、`docker://`、Action の license の機械照合、transitive な依存、版の固定の検査 (L6 §10)。
- 内部部品カタログ (AC-087 (c)、撤回済み)。
- 責務の分け方の意味的な良し悪し、メッセージ文言の細部。

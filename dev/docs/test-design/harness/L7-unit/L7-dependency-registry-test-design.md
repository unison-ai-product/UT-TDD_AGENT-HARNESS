---
title: "L7 dependency registry test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/dependency-registry.md
parent_doc: dev/docs/design/harness/L6-function-design/dependency-registry.md
status: confirmed
owner: PM
updated: 2026-12-11
issue: 871
---

# 依存の登録簿と lint テスト設計 (issue #871、UTV4-AC-087)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/dependency-registry.md` である (未実装の目標契約)。
本書はその §3 入力の取り出し、§4 登録簿に無い新しい依存、§5 ライセンスの記録と照合、§6 v4 の補強だけを理由とする依存、§7 その他の finding、§9 不変条件を検証する oracle を定義する。PO の決定 (2026-12-11) により、署名鍵・承認の暗号検証・`ApprovalVerifier` に関する oracle は持たない。
共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書が詳細の正本である。

この pair-freeze では候補 ID `CANDIDATE-U-DEPREG-001`〜`014` を宣言する。正式 ID への昇格は、citing test が main に入った後の昇格 PR で 1:1 に行う。oracle ファミリ ID `U-DEPREG` は既存の `U-` ファミリと重複しない。

## 2. fixture

- 001 から 012 は、`package.json` の文字列、新しい依存、登録簿、lockfile の license の写像を直接渡す純粋関数の入力で作る。実 repo のファイルは読まない。
- 1 つの行は規則を 1 本だけ殺すように、入力の書き方を 1 つだけ変える。
- 013 は実 repo を読むので、`test-repository-isolation` の登録が要る (L6 §10)。

## 3. oracle 宣言の一覧

| ID | 入力 | 期待 | 殺す mutation |
| --- | --- | --- | --- |
| `CANDIDATE-U-DEPREG-001` | `collectDirectDependencies` に、(a) `dependencies` に `yaml`、`devDependencies` に `vitest`、(b) `peerDependencies` と `optionalDependencies` だけにある名前、(c) 値が `workspace:*` / `file:../x` / `link:../y` の依存 | (a) `yaml` と `vitest` を `name → 値` で返す、(b)(c) 出さない | `peerDependencies` や repo 内の部品を外部依存として数える / `devDependencies` を見ない |
| `CANDIDATE-U-DEPREG-002` | `collectDirectDependencies` に、(a) JSON として壊れた文字列、(b) 依存が 1 件も無い正常な `package.json` | (a) `null` (読めない)、(b) 空の写像 | 壊れた入力を依存なしとみなして通す / 依存なしを `null` にして誤って止める |
| `CANDIDATE-U-DEPREG-003` | `computeNewDependencies(base, head)` に、(a) head にだけ `zod` がある、(b) `yaml` の値が `^2.0.0` から `^2.1.0` に変わる (bump)、(c) `vitest` が `devDependencies` から `dependencies` へ移る、(d) base にだけ `old` がある (削除)、(e) head に新しい依存が 3 つあり、base の並びと head の並びを入れ替える | (a) `zod` を返す、(b)(c)(d) 返さない、(e) 3 つとも名前の昇順で返し、入力の並びに依存しない | bump を新しい依存として数える (dependabot の PR が止まる) / 移動を新規とみなす / 削除を新規とみなす |
| `CANDIDATE-U-DEPREG-004` | `parseDependencyRegistry` に、(a) 正しい登録簿、(b) `schema_version` が違う、(c) `purpose` が空文字、(d) `decision` が `maybe`、(e) `version` が `^1.2.3` / `1.x` / `latest`、(f) JSON として壊れた文字列、(g) `license` が `MIT OR Apache-2.0`、(h) `license` が `MIT OR` (壊れた式)、(i) `license` が `(MIT OR ISC) AND Apache-2.0`、(j) entry が `name` の昇順でない、(k) `license` が `MIT+` / `GPL-2.0+ WITH Classpath-exception-2.0`、(l) `license` が `+` / `MIT++` / `MIT+Apache-2.0` (`+` は単一 ID の末尾にだけ 1 つ付く) | (a)(g)(i)(k) 登録簿、(b)〜(f)(h)(l) `null` (理由は `dependency-registry-schema-invalid`)、(j) 登録簿は返し、`analyzeDependencyRegistry` が `dependency-registry-unsorted` を出す (005 の (f)) | 必須欄の欠落や範囲指定の版を受け入れる / 壊れた入力を空の登録簿とみなす / 複合式を登録できない / 壊れた式を通す / `+` を途中や重ねて付けた license を通す |
| `CANDIDATE-U-DEPREG-005` | `analyzeDependencyRegistry` に、(a) 新しい依存 `zod` と同じ名前の `adopted` entry (版が一致)、(b) 新しい依存があり entry が無い、(c) 同じ `name` の entry が 2 件、(d) 新しい依存が 0 件で entry が 3 件 (使われない entry を含む)、(e) 新しい依存も entry も 0 件、(f) entry の並びが昇順でない | (a)(d)(e) finding 0 件で `ok=true`、(b) `dependency-unregistered` (メッセージに entry の雛形と「PO にその場で確認」の旨を含む)、(c) `dependency-registry-duplicate`、(f) `dependency-registry-unsorted`。(b)(c)(f) は `ok=false` | 登録簿に無い新しい依存を通す / 使われない entry を stale として止める / 同名の重複を通す |
| `CANDIDATE-U-DEPREG-006` | 新しい依存 `left-pad` の entry が (a) `decision: "rejected"`、(b) `decision: "adopted"` | (a) `dependency-rejected` で `ok=false`、(b) finding 0 件。`rejected` の entry があっても、その依存が新しくなければ finding 0 件 | 不採用の依存を通す / `rejected` を未登録と同じに扱って区別しない / `rejected` の entry が残っているだけで止める |
| `CANDIDATE-U-DEPREG-007` | 新しい依存の `package.json` の値が、entry の `version` `2.8.1` に対し (a) `2.8.1`、(b) `^2.8.1`、(c) `2.9.0`、(d) `latest` | (a) finding 0 件、(b)(c)(d) `dependency-registry-version-mismatch` | 範囲指定や別の版で登録の審査を回避する |
| `CANDIDATE-U-DEPREG-008` | 新しい依存 `yaml` の entry の `license` が `ISC` で、lockfile の license が (a) `ISC`、(b) `GPL-3.0-only`、(c) `null` (欄が無い)、(d) lockfile にその package が無い。entry の `license` が `MIT OR Apache-2.0` で lockfile が (e) `MIT OR Apache-2.0`、(f) `MIT`、(g) `MIT  OR  Apache-2.0` (空白違い)。(e)〜(g) は parse から analyze まで通して見る | (a)(e)(g) finding 0 件、(b)(f) `dependency-license-mismatch`、(c)(d) `dependency-license-unverifiable`。(b)(c)(d)(f) は `ok=false` | 自己申告の license だけで通す / 検証できないものを通す / 複合式の依存を登録できない / 式の一部だけの登録を通す / 空白違いで誤検出する |
| `CANDIDATE-U-DEPREG-009` | 新しい依存の entry の `purpose` が、(a) `v4 の補強のため` で `adopted`、(b) `REINFORCE the harness` (大文字) で `adopted`、(c) `workflow の YAML 構文解析` で `adopted`、(d) `v4 の補強のため` を理由にした `rejected` | (a)(b) `dependency-reinforcement-only` で `ok=false`、(c)(d) finding 0 件 | 補強だけを理由とする採用を通す / 大文字小文字で回避できる / 不採用の理由まで止める |
| `CANDIDATE-U-DEPREG-010` | 登録簿が空 (`entries: []`) で、新しい依存が 0 件 (既存の依存の bump だけの PR) | finding 0 件で `ok=true` (既存の依存の entry を要求しない。baseline 不要) | 既存の依存まで全件の登録を要求して main を赤にする |
| `CANDIDATE-U-DEPREG-011` | 全 finding の並びを確かめる入力 (複数の違反) を、新しい依存と entry の順序を入れ替えて 2 回渡す。昇順の entry `[a,b]` に未登録の新しい依存 `c` を加えた入力と、`[b,a]` に入れ替えた入力 | `dependency-registry-unsorted` を除く意味的 finding は 2 回で一致し、`rule`、`name` の順で並ぶ。`[a,b]` は `unsorted` を出さず `[b,a]` だけが出す (005 (f) と矛盾しない) | 入力の順序で意味的 finding が変わる / 並びの診断を入力順に依存させない (並びの乱れを見逃す) |
| `CANDIDATE-U-DEPREG-012` | `ok` と summary を確かめる入力。(a) finding 0 件、(b) finding 3 件 | (a) `ok=true` で末尾が `new=<n> registered=<n> findings=0`、(b) `ok=false` で `findings=3` | finding があるのに `ok=true` / summary の件数のずれ |
| `CANDIDATE-U-DEPREG-013` | `checkDependencyRegistry(repoRoot)` を (a) 実 repo、(b) 一時 repo (base に無い依存を `package.json` へ足し、entry を足さない)、(c) 一時 repo (`origin/main` が解決できない) に対して呼ぶ | (a) `ok=true` (main では新しい依存が 0 件)。特定の件数や名前を期待値に持たない、(b) `dependency-unregistered` で `ok=false`、(c) `dependency-registry-input-unreadable` で `ok=false` (黙って通さない) | 実 repo で新しい依存の増加を検出できない / base が無いのに通す / doctor に配線されない |
| `CANDIDATE-U-DEPREG-014` | 新しい依存 `zod` の `adopted` entry (license は lockfile と一致) の `decision_record` が、(a) 発注者の言葉の引用で対象と revision に束縛された PO の指示 record、(b) エージェントが偽造した record (出どころが AI の解釈。license は一致、`decision` は `adopted`)、(c) 既存の record に無い識別子、(d) `decision_record` が空文字、または台帳行の `decision_id` が空文字 (空同士が一致しても拒否。欄が無い entry は parse で `dependency-registry-schema-invalid`)、(e) 別の依存・別の版・別の revision (`target_digest` = `[name, version, license, purpose, decision]` の JSON 配列の sha256 が entry と異なる。`purpose` だけを書き換えた entry も旧 record では拒否) を名指す record、`dependency_decisions` を持たない行、`status` が `active` でない行、`verified` が true でない行。台帳は merge-base 側から読み、読めないときは全件未検証。入力 `decisionProvenance` は既存の出どころ検査 (UTV4-FR-001) の結果の写像 | (a) finding 0 件、(b)(c)(d)(e) `dependency-decision-provenance-unverified` で `ok=false` | 偽造した decision record を通す (license 一致と `adopted` だけで通す) / 出どころ検査を呼ばず自己申告を信じる / 別対象の record を流用できる |

## 4. 昇格と引用の方針

- `CANDIDATE-U-DEPREG-001`〜`014` は、src/ を含まない昇格 PR で候補 ID から正式 ID へ 1:1 に昇格する (§1)。先頭セルの書き直しと Red のテスト名の引用の書き換えは同時に入れる。
- 013 の (a) は登録簿の件数や特定の値を期待値に持たない。依存の追加・削除の PR で改訂不要である。

## 5. 範囲外

- PO の承認の機械検証 (署名鍵、`ApprovalVerifier`、`git verify-commit`、鍵のローテーション)。PO の決定 (2026-12-11) で採らない。採否はエージェントがその場で PO に確認し、entry に記録する。出どころの照合は暗号検証ではなく、既存の出どころ検査 (UTV4-FR-001) を使う (014)。
- GitHub Actions の `uses:`、脆弱性・保守状況・provenance の審査と定期の見直し、`docker://`、transitive な依存、版の固定の検査 (L6 §10)。
- 内部部品カタログ (AC-087 (c)、撤回済み)。
- 責務の分け方の意味的な良し悪し、メッセージ文言の細部。

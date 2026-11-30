---
title: "L7 unused export lint test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/unused-export-lint.md
parent_doc: docs/design/harness/L6-function-design/unused-export-lint.md
status: draft
updated: 2026-11-30
issue: 2042
---

# 未使用 export lint テスト設計 (issue #2042)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/unused-export-lint.md` (未実装の目標契約)。本書はその §2 import グラフ、§3 区分、§4 例外、§5 ratchet、§8 配線を検証する oracle を定義する。共有の `L7-unit-test-design.md` には索引行を足さない。

候補 ID `CANDIDATE-U-UNEXP-001`〜`026` を宣言する。oracle ファミリ ID `U-UNEXP` は `git grep U-UNEXP` で未使用を確認済み。正式 ID への昇格は zero-trust-download-lint の L6 §7 と同じ三段階 (昇格 PR で 1:1)。

## 2. fixture

- 001〜022 は、`{ path, text }` の組・入口・allowlist・baseline・比較元 baseline・severity を直接渡す純粋関数の入力で作る。ファイルは書かない。
- 1 行は mutation を 1 本だけ殺すように、入力を 1 か所だけ変える。
- 024 は temp directory に作った最小の repo (`src/cli.ts`、`package.json`、`tests/`) を読む。025 は実 repo を読むので `test-repository-isolation` への登録が要る (L6 §8)。
- path の例はすべて `/` 区切りで書く。Windows の `\` は 013 だけが入力に使う。

## 3. oracle 宣言の一覧

入力の `a.ts` は `src/a.ts` の略記 (他も同様)。「入口」は `src/cli.ts`。

| ID | 入力 | 期待 | 反例 (この入力では違反にしない / 通さない) |
| --- | --- | --- | --- |
| `CANDIDATE-U-UNEXP-001` | `extractModuleEdges` に (a) `import { a, b as c } from "./x.ts"`、(b) `import x from "./x.ts"`、(c) `import * as ns from "./x.ts"` | (a) x の `a` と `b` の使用 (`c` は別名で、元の `b` を使用とする)、(b) x の default、(c) x の全 export の使用 | (a) で `c` を x の export 名として数えない |
| `CANDIDATE-U-UNEXP-002` | `import type { T } from "./x.ts"`、`import { type T, v } from "./x.ts"` | `T` も `v` も x の使用 (型だけの import も使用) | 型 import を「実行時に使われない」として未使用にしない |
| `CANDIDATE-U-UNEXP-003` | `import "./x.ts"` (副作用のみ) | 到達性のエッジになるが、名前の使用は 0 | x の export を `used` にしない |
| `CANDIDATE-U-UNEXP-004` | `const m = await import("./x.ts")` と `import(\`./${n}.ts\`)` | 前者は x の全 export の使用、後者は解決せず使用 0 (`unresolved-dynamic` の件数だけ数える) | 後者で任意の file を `used` にしない |
| `CANDIDATE-U-UNEXP-005` | `require("./x.ts")` (文字列リテラル) と `require(name)` | 前者は x の全 export の使用、後者は使用 0 | 同上 |
| `CANDIDATE-U-UNEXP-006` | `export { a } from "./x.ts"`、`export * from "./x.ts"`、`export * as ns from "./x.ts"` | barrel のエッジ (`named a` / `star` / `star-as ns`) として取り出す | barrel の宣言を export 定義として数えない |
| `CANDIDATE-U-UNEXP-007` | specifier の解決: `./x.js` (`x.ts` が在る)、`./dir` (`dir/index.ts` が在る)、`node:fs`、`zod`、`./missing.ts` | 前 2 つは `x.ts` と `dir/index.ts`、後 3 つは解決しない (エッジなし。`missing` で例外を投げない) | bare specifier を repo 内 file に誤解決しない |
| `CANDIDATE-U-UNEXP-008` | コメント内 (`// import { a } from "./x.ts"`) と文字列内 (`"import { a } from './x.ts'"`) の import らしい文字列 | エッジなし | 字句の正規表現で拾わない (構文解析の確認) |
| `CANDIDATE-U-UNEXP-009` | `classifyExports`。入口が `a.ts` を import し、`a.ts` の `export const f` を `cli.ts` が import | `f` は `used` | `used` を数えない |
| `CANDIDATE-U-UNEXP-010` | `a.ts` の `export const g = 1` をどの file も import せず、`a.ts` の中にも `g` の出現が宣言だけ | `g` は `unreferenced` | `file-local` に入れない |
| `CANDIDATE-U-UNEXP-011` | `a.ts` の `export const h = 1; const z = h + 1;` をどの file も import しない | `h` は `file-local` | `unreferenced` にも `used` にもしない |
| `CANDIDATE-U-UNEXP-012` | `a.ts` の `export function t()` を `tests/a.test.ts` だけが import | `t` は `test-only`。件数は advisory に出て、ratchet の `counts` に入らない | `test-only` で `ok` を false にしない |
| `CANDIDATE-U-UNEXP-013` | `export function t()` を `tests/a.test.ts` と本番の `b.ts` (入口から到達) の両方が import | `t` は `used` (本番 importer が 1 つでもあれば `test-only` にしない) | `test-only` に分類しない |
| `CANDIDATE-U-UNEXP-014` | **誤検出の再現**。入口 `src/cli.ts` が複数行・`type` 修飾子つきで `import {\n  admitFinalBunRetirement,\n  type BunRetirementAdmissionReceipt,\n  collectFinalRetirementFindings,\n} from "./lint/bun-final-retirement.ts";` と、同様に `./lint/bun-permanent-ban.ts` の `runNodeBanAudit` を import。両 file の該当 export は他から import されない | `bun-final-retirement.ts` の `admitFinalBunRetirement`・`collectFinalRetirementFindings` と、`bun-permanent-ban.ts` の `runNodeBanAudit` は `used`。両 file は到達可能。`BunRetirementAdmissionReceipt` (type) も `used` | 両 file の export を `unreferenced` と報告しない (報告したら実装の失敗) |
| `CANDIDATE-U-UNEXP-015` | barrel。`index.ts` が `export { a } from "./x.ts"` と `export * from "./y.ts"`、入口が `import { a, yy } from "./index.ts"` (`yy` は y の export)。`x.ts` の `b` は誰も使わない | x の `a` と y の `yy` は `used` (伝播)、x の `b` は `unreferenced`。barrel の宣言は件数に入らない。`index.ts` ↔ `y.ts` の循環 re-export でも停止する | barrel 経由の `a` を `unreferenced` にしない。循環で無限ループしない |
| `CANDIDATE-U-UNEXP-016` | 孤立 file。入口から到達しない `orphan.ts` が `import { o } from "./c.ts"`、`c.ts` の `o` は他から import されない | `o` は `used` でなく (孤立 file は本番 importer でない)、`unreferenced` (または `file-local`) | 孤立 file からの import を本番の使用にしない (#2040 D を隠さない)。※ L6 論点 Q4 の確定で期待が変わりうる |
| `CANDIDATE-U-UNEXP-017` | `analyzeUnusedExports`。実測 `{ unreferenced: 2, file-local: 5 }` に対し baseline が同じ値 | `ok = true`、finding 0 件 | 同数で fail にしない |
| `CANDIDATE-U-UNEXP-018` | **増加**。baseline `{ unreferenced: 2, file-local: 5 }`、実測 `{ 3, 5 }` (新しい未使用 export が 1 件増えた) | `unused-export-grown`、`ok = false`。subject に増えた `path#name` を含む。`severity = advisory` なら messages に出して `ok = true` | 1 件の増加を通さない。別の区分の減少 (`file-local` が 1 減) で相殺しない |
| `CANDIDATE-U-UNEXP-019` | **縮小**。baseline `{ 2, 5 }`、実測 `{ 2, 3 }` | `unused-export-baseline-stale`、`ok = false`、messages に更新後の `counts` を出す | 縮小したのに baseline を据え置いたまま通さない |
| `CANDIDATE-U-UNEXP-020` | allowlist 3 態。(a) `{ path, export, reason: "src/cli/handlers.ts が文字列キーで参照 (#9)" }` で、その export が `unreferenced` に当たる、(b) `reason: ""` と `reason: "  "` と `reason: "todo"`、(c) `{ path: "src/*.ts", export: "*" }` | (a) その export は除外され件数に入らず、`ok = true`、(b) `unused-export-allowlist-no-reason`、(c) 完全一致しないので何にも当たらず `unused-export-allowlist-stale`。ワイルドカードとして展開しない | (b) の理由なし entry で除外しない。(c) で `src/` 配下を丸ごと除外しない |
| `CANDIDATE-U-UNEXP-021` | allowlist の stale。entry の export が (a) 実在しない、(b) 実は `used`、(c) 同じ `(path, export)` が 2 行 | (a)(b) `unused-export-allowlist-stale`、(c) `unused-export-allowlist-duplicate`。すべて `ok = false` | stale な entry を黙って残さない |
| `CANDIDATE-U-UNEXP-022` | 比較元 `previousBaseline` を渡し、現在の baseline が (a) 同じ、(b) `unreferenced` を増やした、(c) 減らした、(d) `previousBaseline = null` で merge-base の実測が `{ 2, 5 }`、現在の baseline が `{ 2, 6 }` | (a) pass、(b) `unused-export-baseline-grown`、(c) pass、(d) `unused-export-baseline-grown` | (b)(d) の baseline の引き上げで実測に追いつかせて通さない。初回でも比較を省かない |
| `CANDIDATE-U-UNEXP-023` | `parseUnusedExportBaseline` / `parseUnusedExportAllowlist` に (a) 有効な JSON、(b) `counts` が負・非整数・欠落、(c) `schema_version` が違う、(d) 途中で切れた JSON、(e) 空文字 | (a) 値、(b)〜(e) `null` (adapter が `unused-export-input-unreadable` / `-allowlist-unreadable` にする) | 壊れた入力を「違反 0」「例外なし」とみなさない |
| `CANDIDATE-U-UNEXP-024` | **Windows path**。`loadUnusedExportSources` / `extractModuleEdges` に、(a) `src\\lint\\x.ts` (バックスラッシュ) の source、(b) `import { a } from ".\\x.ts"` の specifier、(c) `\\\\?\\C:\\repo\\src\\a.ts` 形の絶対 path | すべて `/` 区切りの repo 相対 (`src/lint/x.ts` など) に正規化され、`/` 区切りの同じ file と同一のノードとして `used` / 区分を決める。`C:/repo/` の prefix を剥がして repo 外にしない。`tests/fixtures/`・`.claude/worktrees/`・`node_modules/` の除外が `\` 区切りでも効く | `\` を含む path で除外が外れたり、同じ file が 2 ノードに割れて `used` が `unreferenced` になったりしない |
| `CANDIDATE-U-UNEXP-025` | temp の最小 repo。`package.json` の `bin` が `./src/cli.ts`、`scripts` に `"x": "node scripts/run.ts"`、`scripts/run.ts` が `import { r } from "../src/r.ts"`、`.claude/hooks/h.ts` が `import { hh } from "../../src/h.ts"`、`tests/fixtures/f.ts` が `import { fx } from "../../src/f.ts"`、`.claude/worktrees/w/src/a.ts` が `src/w.ts` を import | `r` と `hh` は `used` (入口 = bin / scripts / hooks)。`fx` と `w` の使用は数えない (`f.ts` の `fx` は `unreferenced`)。`node_modules` 配下は走査しない | fixtures・worktrees からの import を使用にしない。scripts の `node <path>` を取りこぼさない |
| `CANDIDATE-U-UNEXP-026` | 配線と実 repo。(a) `src/doctor/check-definition-groups.ts` に `unused-export` が登録され、`profiles.ts` の一覧にもある、(b) `analyzeLintWiring` が `unused-export` / `unused-export-inputs` を `wired` か `deferred` に入れる (どちらでもなければ fail)、(c) 実 repo をコピーして、本番から使われない `export const zzUnused = 1` を 1 件足すと `checkUnusedExport` が grown (severity `fail-close` のとき `ok = false`)、(d) 実 repo (`origin/main`) で `src/lint/bun-permanent-ban.ts` と `src/lint/bun-final-retirement.ts` が `unreferenced` に出ない | (a)〜(d) の記述どおり | (c) の増加を doctor が見逃さない。(d) で 014 の誤検出が実 repo で再現しない |

## 4. 昇格と引用の方針

- 昇格 PR は `src/` を含まず、先頭セルの書き直しと Red のテスト名の引用の書き換えを同時に入れる。
- 025 の期待は baseline の件数に依存しない (初期値は Green の base commit で実測する、L6 §5)。#2040 の A / B の PR が先に入って件数が変わっても、025 と 026 は改訂不要。
- 012 (`test-only` は advisory) と 016 (孤立 file) は、L6 の論点 Q1 / Q4 が決まったら期待を改訂する。改訂は L6 と同じ PR で行う。
- 014 は実 repo の `src/cli.ts` に依存せず、複数行・`type` 修飾子つきの import という形を最小の入力で固定する。実 repo での再現確認は 026 (d)。

## 5. 範囲外

- `import(expr)` の解決、`ns.a` の個別追跡、`docs/` / `skills/` からの文字列参照 (L6 §7 の限界)。
- `scripts/` と `.claude/hooks/` の export の検査 (L6 論点 Q2)。
- 未使用 export の自動削除 (#2040 の B の機械変換は別 PR)。

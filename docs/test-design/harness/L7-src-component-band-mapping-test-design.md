---
title: "L7 src の component を engine の帯・kernel・dev へ振り分ける対応のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/src-component-band-mapping.md
status: draft
updated: 2026-12-08
issue: 2420
---

# `src/` の component を engine の帯・kernel・dev へ振り分ける対応のテスト設計 (Issue #2420)

状態: 草案 (2026-12-08、Issue #2420)。対の L6 と組で review する。oracle の刺激と期待結果は凍結の対象になるが、実装済み・Green・confirmed oracle とは扱わない。`CANDIDATE-U-SRCBAND-*` の番号は、Red の PR の最初の commit で `U-SRCBAND-*` に昇格し、Red を先に記録する。番号は昇格の前後で変えない。

対になる設計文書は `docs/design/harness/L6-function-design/src-component-band-mapping.md` (§4 対応の規則 R1〜R5、§6 判断表、§7 import の境界の制約、§8 行の形、§12 関数契約)。移動表の形式と検証の規則は RP (`docs/design/harness/L4-basic-design/repository-placement.md`) §4.1 が、生成器は `target-placement-registry.md` (PR #2416) §5 が持つ。本書はそれを複製しない。

本書の oracle の中心は、対応が**網羅的** (どの file も置き場を持つ) で**排他的** (どの file も置き場をちょうど 1 つ持ち、行き先が重ならない) であること、そして**逆向きの依存が 0** であることである。

## 1. fixture とテストレベル

- 単体テストは純関数 (`classifySrcReachability`・`deriveComponentBands`・`mapSrcFiles`・`checkSrcBandMapping`) を、fixture の file の一覧と import の辺で呼ぶ。git と file system を読まない。
- fixture の component は仮の名前 (`src/a/`、`src/b/`、`src/top.ts` など) で作り、実 repo の component の名前を固定しない。実 repo の定数 (`COMPONENT_FLOOR_ROWS`・`SRC_FILE_PLACEMENT_OVERRIDES`) は 010 で確かめる。
- 期待値は test 側で fixture から独立に組み立てる。実装の関数から期待値を作らない。
- 各 oracle は、他の入力を正しく保った単独の変異で検証する。決定性の case は同じ入力を 2 回実行し、入力の並びを入れ替えて結果を比べる。

## 2. 到達性の分類

`classifySrcReachability` (L6 §4 の R2、§12)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-SRCBAND-001 (分類の網羅と排他) | file: `src/cli.ts`、`src/a/x.ts`、`src/a/y.ts`、`src/b/z.ts`、`src/c/w.ts`、`src/d/v.ts`。辺: `src/cli.ts → src/a/x.ts`、`scripts/s.mjs → src/a/y.ts`、`scripts/s.mjs → src/a/x.ts`、`tests/t.test.ts → src/b/z.ts`、`src/b/z.ts → src/c/w.ts`、`import type` の辺 `src/a/x.ts → src/d/v.ts`。入口: consumer `src/cli.ts`、dev `scripts/s.mjs`、test `tests/t.test.ts`。(i) そのまま。(ii) 入力の並びを逆にする | (i) `src/cli.ts` C、`src/a/x.ts` C (dev からも到達するが C を優先)、`src/a/y.ts` D、`src/b/z.ts` T、`src/c/w.ts` T、`src/d/v.ts` C (型だけの辺でも到達に数える)。結果の key は `src/` の 6 件ちょうどで、各値は 1 つ。(ii) (i) と deep equal |

## 3. 帯の計算

`deriveComponentBands` (L6 §4 の R4、§12)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-SRCBAND-002 (floor と押し上げ) | floor: `a` b0、`b` b1、`c` b2、`d` b1。辺: `b → a`、`c → b`、`d → c`。(i) そのまま。(ii) 辺 `b → a` を `import type` だけにする。(iii) floor `a` を b3 にする | (i) `a` b0、`b` b1、`c` b2、`d` b2 (`c` に押し上げられる)。(ii) (i) と同じ (型だけの辺も数える)。(iii) `a` b3、`b` b3、`c` b3、`d` b3。どの場合も、結果のどの辺 `x → y` でも `band(x) ≥ band(y)` |
| CANDIDATE-U-SRCBAND-003 (失敗の条件) | (i) 辺 `a → b` で、`b` の floor が無い。(ii) 辺 `a → b`、`b → a` (循環)。(iii) floor が無いが辺も無い component `e` が file の一覧にある (`mapSrcFiles` 経由) | (i) `ok: false`、`code = floor_missing`、`detail` に `b`。(ii) `ok: false`、`code = component_cycle`、`detail` に `a` と `b`。(iii) `mapSrcFiles` が `floor_missing` で失敗し、置き場を 1 件も返さない |

## 4. 置き場の種類と行き先

`mapSrcFiles` (L6 §4 の R3・R5、§6、§12)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-SRCBAND-004 (種類の優先順位) | component `a` (floor b2) に `x.ts` (C)、`y.ts` (D、入口 `scripts/at-canary-1.mjs`)、`z.ts` (D、入口 `scripts/other.mjs`)、`k.ts` (C、override `kernel-pending`)、`r.ts` (T、override `dev-release`)、`t.ts` (T)。component `w` は `.gitkeep` だけ。release の入口は `scripts/at-canary-*.mjs` | `x.ts` → engine `product/engine/b2-domain/a/x.ts`。`y.ts` → `dev-release` `dev/release/a/y.ts`。`z.ts` → `dev-scripts-lib` `dev/scripts/lib/a/z.ts`。`k.ts` → `kernel-pending` (行き先は `src/a/k.ts` のまま)。`r.ts` → `dev-release` `dev/release/a/r.ts`。`t.ts` → engine `product/engine/b2-domain/a/t.ts`。`w/.gitkeep` → `delete-before-base`。どの file も種類をちょうど 1 つ持つ |
| CANDIDATE-U-SRCBAND-005 (行き先の形) | (i) 直下の file の component `src/top.ts` (floor b0)。(ii) component `kernel` に別名 `project-identity` の floor 行。(iii) 入れ子の file `src/a/sub/deep.ts`。(iv) 帯を押し上げる辺が dev の file から engine の file へ向く (`src/a/z.ts` (dev) → `src/b/q.ts`、`b` は b4) | (i) `product/engine/b0-foundation/top.ts`。(ii) `product/engine/<帯>/project-identity/<相対 path>` で、`kernel` を path に含まない。(iii) `product/engine/b2-domain/a/sub/deep.ts`。(iv) `a` の帯は floor のまま (dev の file の辺は帯を押し上げない) |
| CANDIDATE-U-SRCBAND-006 (排他: override と行き先) | (i) 同じ file に 2 つの override。(ii) `src/` に無い file への override。(iii) 別名 `B` の component と、名前 `b` の component が同じ帯に入る (正規形で行き先が同じ)。(iv) (iii) で帯が違う | (i) `ok: false`、`code = override_conflict`。(ii) `code = override_unknown_file`。(iii) `code = target_collision`、2 つの floor 行の ID。(iv) `ok: true`。いずれも失敗のときは置き場を 1 件も返さない |
| CANDIDATE-U-SRCBAND-007 (product は dev を import しない) | component `a` の T の file `t.ts` が、D の file `src/a/z.ts` を import する (`z.ts` は `scripts/other.mjs` からだけ到達) | `ok: false`、`code = product_imports_dev`、`detail` に `src/a/t.ts → src/a/z.ts`。辺を消すと `ok: true` |

## 5. 対応の検査

`checkSrcBandMapping` (L6 §4 の R5、§7 の I1・I2・I5・I7、§12)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-SRCBAND-008 (網羅と排他) | `mapSrcFiles` の成功の結果を、(i) そのまま。(ii) 1 件の file の置き場を取り除いて渡す。(iii) 1 件の file に置き場を 2 つ持たせて渡す。(iv) `.gitkeep` だけの component が `delete-before-base` のまま残っている | (i) `ok: true`。(ii) `coverage_gap`、その file。(iii) `coverage_overlap`、その file。(iv) `delete_pending`、その component (`base_commit` に残っていれば表 B を作らせない) |
| CANDIDATE-U-SRCBAND-009 (逆向きの依存 0 と凍結した帯) | floor `a` b1、`b` b2、辺 `b → a`。(i) 凍結した帯 `a` b1、`b` b2 を与える。(ii) 辺 `a → b` を足し (floor は同じ)、凍結した帯は (i) のまま。(iii) 凍結した帯 `b` を b3 にする | (i) `ok: true`。(ii) `ok: false`、`reverse_dependency` (`a → b`) と `band_mismatch` (`a` は計算で b2)。(iii) `band_mismatch`、`b`。凍結した帯を与えないときは `band_mismatch` を出さない |
| CANDIDATE-U-SRCBAND-010 (kernel 待ちの辺と実 repo の定数) | (i) 基準の辺 `src/a/x.ts → src/f/k.ts` (`k.ts` は kernel 待ち) を与え、HEAD の辺に `src/c/y.ts → src/f/k.ts` を足す。(ii) 実 repo の `COMPONENT_FLOOR_ROWS` と `SRC_FILE_PLACEMENT_OVERRIDES` を、実 repo の HEAD の `src/` の追跡 file と import の辺 (`src/lint/shared.ts` の解決で作る) で `mapSrcFiles` と `checkSrcBandMapping` に渡す | (i) `ok: false`、`kernel_pending_edge_added`、足した辺。(ii) `ok: true` (網羅・排他・逆向き 0・product は dev を import しない)。`src/` の直下に floor 行の無い component があれば `floor_missing` で失敗する (L6 §7 の I7)。件数は HEAD で変わるので期待値に固定せず、L6 §5 の表の件数は表 B の `base_commit` で生成器の報告と照らす |

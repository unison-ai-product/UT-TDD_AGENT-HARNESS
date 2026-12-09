---
title: "L7 目標構造の registry (段階 3) の行と本番移動表の生成器のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/target-placement-registry.md
status: draft
updated: 2026-12-08
issue: 2412
---

# 目標構造の registry (段階 3) の行と本番移動表の生成器のテスト設計 (Issue #2412)

状態: 草案 (r3、2026-12-08、Issue #2412・#2419)。r2 は pair-freeze 済み (r2 PASS)。r3 は §6 (CANDIDATE-U-TPREG-015〜018、L6 §7.1 の旧語の検査) だけを足し、§1〜§5 の oracle は変えない。対の L6 と組で凍結し直す。oracle の刺激と期待結果は凍結の対象だが、実装済み・Green・confirmed oracle とは扱わない。`CANDIDATE-U-TPREG-*` の番号は、Red の PR の最初の commit で `U-TPREG-*` に昇格し、Red を先に記録する。番号は昇格の前後で変えない。

対になる設計文書は `docs/design/harness/L6-function-design/target-placement-registry.md` (§2 行の形、§3 目標構造の行、§4 経過措置の行、§5 生成器、§6 段階 3 の `classify`、§7.1 AC-082 (a) の旧語、§10 関数契約)。移動表の形式と検証の規則は RP (`docs/design/harness/L4-basic-design/repository-placement.md`) §4.1 と、その対の L9 (CANDIDATE-PLACE-012〜017) が持つ。本書はそれを複製せず、生成した表がそれに合格することだけを確かめる。

## 1. fixture とテストレベル

- 単体テストは純関数 (`checkTargetPlacementRows`・`rowsToMoves`・`classifyTargetPlacement`) を、fixture の行と、fixture の追跡 file と tree の一覧で呼ぶ。git と file system を読まない。
- fixture の行は仮の path (`old/a/`、`new/a/` など) で作り、実 repo の path を固定しない。実 repo の行の定数 (`TARGET_PLACEMENT_ROWS`・`TRANSITIONAL_PLACEMENT_ROWS`・`PRODUCTION_ROW_IDS`) は 014 で確かめる。
- 期待値は test 側で fixture から独立に組み立てる。実装の関数から期待値を作らない。
- 生成の入口の case (013) は、temp の実 git repository (`tests/design-protection-repository-contract.test.ts` の `initRepo` と同じ作り方) で、commit した tree から表を作る。
- 各 oracle は、他の入力を正しく保った単独の変異で検証する。決定性の case は同じ入力を 2 回実行して結果を比べる。

## 2. 行同士の整合

`checkTargetPlacementRows` (L6 §5 の「行同士の整合」、§10)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-TPREG-001 (target の排他) | (i) subtree の `target` が `new/a/` と `new/a/b/` の 2 行。(ii) file の `target` `new/a/x.md` と subtree の `target` `new/a/`。(iii) form `layer-files` の 2 行が同じ `target` `new/l12/` を持つ。(iv) `new/A/` と `new/a/` (正規形で同じ) | (i)(ii)(iv) は `ok: false`、`code = target_overlap`、`ids` に 2 行の ID。(iii) は `ok: true` |
| CANDIDATE-U-TPREG-002 (移動元の排他) | (i) `source` が `old/` と `old/a/` の 2 行。(ii) form `layer-files` の 2 行が同じ `sourceDir` `td/` を持つ (`fromLayer` が違う)。(iii) 経過措置の行の `path` が、選んだ行の `source` の下にある。(iv) (iii) と同じだが、その行を `selectedIds` に含めない。(v) (ii) に form `path` の行 `td/opt/` と `td/README.md` を足す。(vi) (ii) に form `path` の行 `td/L8-x.md` (layer-files の `L8-` に当たる file) を足す | (i) `ok: false`、`code = source_overlap`。(ii) `ok: true`。(iii) `ok: false`、`code = transitional_overlap`。(iv) `ok: true`。(v) `ok: true`。(vi) `ok: false`、`code = source_overlap` |
| CANDIDATE-U-TPREG-003 (区分・形・担当) | (i) `tool-root` の行の `target` が `dev/x.json`。(ii) `system` の行の `target` が root 直下の `x.json`。(iii) `target` が `/new/a/` (先頭の `/`)、または subtree の `target` に対し `source` が file。(iv) 経過措置の行の `ownerIssue` が無い、または `reason` が空白だけ。(v) `source` `old/` の行の `keep` `old/k/` に当たる経過措置の行が無い。(vi) `keep` が `source` の外 (`other/k/`) | (i)(ii) `code = tool_root_misplaced`。(iii) `code = path_form_invalid`。(iv) `code = owner_missing`。(v)(vi) `code = keep_uncovered`。いずれも `ok: false`。(v) に経過措置の行 `old/k/` を足すと `ok: true` (経過措置の行と `keep` の重なりは `transitional_overlap` にならない) |

## 3. 生成 (行から move を作る)

`rowsToMoves` (L6 §5 の規則 1〜7、§10)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-TPREG-004 (form `path`) | 対象の行: (i) subtree `old/a/` → `new/a/`。(ii) file `old/x.md` → `new/x.md`。(iii) `source` が `null`。(iv) `source` と `target` が同じ file `keep.json`。(v) subtree `g/` → `new/g/`、`keep` `g/c/v/m/`。追跡 file は `g/a.md`、`g/b/x.md`、`g/c/d.md`、`g/c/v/e.md`、`g/c/v/f/y.md`、`g/c/v/m/t.json` | (i) `{ from: "old/a", to: "new/a", kind: "dir" }`。(ii) `{ from: "old/x.md", to: "new/x.md", kind: "file" }`。(iii)(iv) move を作らない。(v) move は `g/a.md`→`new/g/a.md` (file)、`g/b`→`new/g/b` (dir)、`g/c/d.md`→`new/g/c/d.md` (file)、`g/c/v/e.md`→`new/g/c/v/e.md` (file)、`g/c/v/f`→`new/g/c/v/f` (dir) の 5 件だけ。`g/c/v/m/` の下の file はどの move の `from` にも入らない |
| CANDIDATE-U-TPREG-005 (form `layer-files`) | `sourceDir` `td/` の直下に `L1-a.md`、`L10-b.md`、`L8-c.md`、`sub/L8-d.md` がある。行は `fromLayer 8 → toLayer 9`、`target` `new/l9/` と、`fromLayer 1 → toLayer 1`、`target` `new/l1/` | move は `td/L8-c.md` → `new/l9/L9-c.md` と `td/L1-a.md` → `new/l1/L1-a.md` の 2 件。`L10-b.md` は `L1-` の行に当たらない。孫の `sub/L8-d.md` は当たらない |
| CANDIDATE-U-TPREG-006 (0 件の `layer-files`) | `fromLayer 11` の行で、`sourceDir` に `L11-` の file が無い | 失敗しない。move は 0 件。報告の「0 件の行」にその行の ID が 1 件ある |
| CANDIDATE-U-TPREG-007 (移動元の不在) | (i) subtree の `source` `old/gone/` が `trackedTrees` に無い。(ii) file の `source` `old/gone.md` が `trackedFiles` に無い。(iii) `old/dir` が tree としてあるのに file の `source` として書かれている | いずれも `ok: false`、`code = source_missing`、`detail` に行の ID。move を 1 件も返さない (他の行の move も返さない) |
| CANDIDATE-U-TPREG-008 (並びと決定性) | (i) 同じ行の集合を逆の順で与える。(ii) 同じ入力を 2 回。(iii) `trackedFiles` の並びを入れ替える | 結果が deep equal。`moves` は `from` のバイト列の昇順 (`Z` が `a` より前) |
| CANDIDATE-U-TPREG-009 (網羅) | (i) どの行にも経過措置の行にも当たらない追跡 file `stray/x.md`。(ii) 経過措置の行 `old/` と、対象の行の移動元 `old/a/` の両方に当たる file (整合の検査を通さずに渡す)。(iii) `.github/workflows/x.yml`、`CLAUDE.md`、`AGENTS.md`、`selectedIds` に含めない `tool-root` の行の `keep.json`。(iv) 経過措置の行 `old/b/` の下に 3 件 | (i) `ok: false`、`code = coverage_gap`、`detail` に `stray/x.md`。(ii) `code = coverage_overlap`。(iii) 失敗しない。(iv) 報告の経過措置の行ごとの件数が `old/b/` で 3、`ownerIssue` を含む。報告の内容は表 (`moves`) に入らない |

## 4. 段階 3 の `classify`

`classifyTargetPlacement` (L6 §6、§10)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-TPREG-010 (判定の順序) | governed root を `src/`・`docs/`・`product/`・`dev/` とする fixture。対象の行 `docs/gov/` → `dev/docs/gov/`、経過措置の行 `src/`、`tool-root` の行 `package.json`。(i) `dev/docs/gov/new.md`。(ii) `docs/gov/new.md` (動かした移動元)。(iii) `src/x/new.ts` (経過措置)。(iv) `package.json`。(v) `isIgnored` が真の `dev/tmp.log`。(vi) `docs/unknown/new.md` | (i) `placed`。(ii) `unplaced`。(iii) `placed`。(iv) `outside-governed`。(v) `outside-governed`。(vi) `unplaced` |
| CANDIDATE-U-TPREG-011 (`suggestedPaths`) | 010 の fixture に、`layer-files` の行 (`docs/td/` の `L8-` → `dev/td/l9/` の `L9-`) を足す (`sourceDir` は governed root の下に置く)。(i) `docs/gov/sub/new.md`。(ii) `docs/td/L8-new.md`。(iii) `docs/unknown/new.md` | (i) `["dev/docs/gov/sub/new.md"]`。(ii) `["dev/td/l9/L9-new.md"]`。(iii) `[]` |
| CANDIDATE-U-TPREG-012 (不変条件と決定性) | 010・011 の fixture の全 path で `classify` を呼ぶ。同じ入力を 2 回 | `unplaced` の結果の `suggestedPaths` の各 path を同じ registry で `classify` すると `placed`。2 回の結果が deep equal |

## 5. 生成の入口と実 repo の行

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-TPREG-013 (入口の出力) | temp の git repository に `old/a/x.md`、`old/y.md`、`keep.json` を commit し、その commit を `base_commit` として、fixture の行 (`old/a/` → `new/a/`、`old/y.md` → `new/y.md`、`keep.json` は tool-root) から表を作る。2 回作る。別に、`source_missing` になる行で作る | 出力のバイト列が `serializeMoveTable` の結果と一致し、`MoveTableSchema` と RP §4.1 の規則 2〜7 (既存の `validateMoveTable`) に合格する。2 回のバイト列が一致し、git blob の sha256 が一致する。`source_missing` のときは出力の file が作られない。(追加) 表を書く path を `old/a/table.json` (move の `from` の下) にすると、規則 7 で失敗し file が作られない。`old/a/` の行に `keep` `old/a/mig/` と経過措置の行 `old/a/mig/` を与え、表を `old/a/mig/table.json` に書くと成功する。repository の HEAD が `base_commit` と違うときは失敗する |
| CANDIDATE-U-TPREG-014 (実 repo の行) | (i) 実 repo の `TARGET_PLACEMENT_ROWS` と `TRANSITIONAL_PLACEMENT_ROWS` を、`PRODUCTION_ROW_IDS` で `checkTargetPlacementRows` に渡す。(ii) 同じ定数と、それぞれの行の移動元を含む合成の tree (行の `source`・`sourceDir` の下に file を 1 件ずつ置いた一覧) を、`PRODUCTION_ROW_IDS` で `rowsToMoves` に渡す。(iii) 本番の表の置き場 `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production.json` | (i) `ok: true`。(iii) (ii) で作った move のどの `from` と `to` の下にも無く、経過措置の行のどれかに当たる。(ii) 作った move の `to` のそれぞれが、同じ行から作った段階 3 の `classify` で `placed` になる (RP の CANDIDATE-PLACE-016 と同じ性質を単体で確かめる)。実 repo の HEAD の tree に対する網羅 (`coverage_gap`) は、HEAD が切り替えの後に変わるので Vitest では確かめず、L6 §7 の凍結の順序の 4 で生成器が `base_commit` に対して確かめる |

## 6. AC-082 (a) の旧語の検査

`findOldLayerVocabulary` (L6 §7.1、§10)。fixture の registry は、base `c3bcc82b9` の `docs/process/vmodel-layer-registry.yaml` と同じ値を test 側で組み立てる (実 file を読まない)。`files` の path は切り替えの後の形 (`dev/...`・`product/...`) で与える。期待値の語彙は L6 §7.1 の表 A と表 B から test 側で書き写し、実装の定数から作らない。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-TPREG-015 (語彙の値と整合) | (i) 実装の定数 `V31_LAYER_TERMS` と `V4_LAYER_ALIASES`。(ii) fixture の registry から導いた OLD(n) と STANDALONE。(iii) 表 B の英語の slug と、実 repo の `TARGET_PLACEMENT_ROWS` の TPR-030〜038 の `target` の dir 名 `L<m>-<slug>/`。(iv) registry に辺 L13 → L14 (`L14` の `v31_layers` に `L13` を足す) を足す。(v) 表 A の L12 の組の語に `受入` を足した定数で呼ぶ。(vi) 表 A の L8 の組の語を空にした定数で呼ぶ。(vii) 単独の語に `UX` を足した定数で呼ぶ。(viii) registry の L9 の `name` を `結合試験` に変える | (i) L6 §7.1 の表 A・表 B と deep equal。(ii) OLD(L8) は `結合テスト`・`結合`・`integration` を含み `as-built` を含まない。OLD(L11) は `受入`・`UAT` を含む。OLD(L12) は `デプロイ`・`deploy` だけで `受入` を含まない。OLD(L7) は `実装`・`implementation` だけ。(iii) slug が一致する。(iv)〜(viii) はいずれも `ok: false`、`code = vocabulary_invalid`、`violations` を返さない |
| CANDIDATE-U-TPREG-016 (当たる例) | `dev/docs/x.md` の別々の行に、L6 §7.1.3 の「当たる例」をすべて 1 行ずつ置く。加えて `L8 の結合`、`L8（結合）`、`integration L8`、`L10: UX`、`l10 UX 磨き` (小文字の token で、単独の語 `UX 磨き` に当たる) | 各行で違反がちょうど 1 件。番号のある行は種別 `paired` で、報告の番号と語 (最も長い語) が期待どおり (例: `L10 UX 磨き` は `L10`・`UX 磨き`、`L8-integration-test-design.md` は `L8`・`integration`、`L9 総合テスト` は `paired` の 1 件で `standalone` に数えない)。番号の無い行と `l10 UX 磨き` は種別 `standalone`。行と列が刺激の位置と一致する |
| CANDIDATE-U-TPREG-017 (当たってはならない例) | `dev/docs/y.md` の別々の行に、L6 §7.1.3 の「当たってはならない例」をすべて 1 行ずつ置く。加えて `L1-integration`、`L120 結合`、`L8/L9 結合テスト`、`L12 デプロイ後検証`、`L8 integrations`、`L10 uxbridge`、`L8    結合テスト` (区切りが半角空白 4 文字) を置く。対照として別の `dev/docs/y2.md` に `L8   結合テスト` (区切りが半角空白 3 文字) を置く | 違反は `L12 デプロイ後検証` の 1 件 (`L12`・`デプロイ`、v4 の L12 に「デプロイ」の語は無い) だけ。他の行は 0 件 (`L8/L9 結合テスト` の `L8` は `L9` が間に入るので組にならず、`L9 結合テスト` は NEW(L9))。`L8 integrations`・`L10 uxbridge` は英語の語境界で 0 件 (英語を単なる前方一致にする変異を殺す)、`L8    結合テスト` は区切りが 3 文字を超えて 0 件 (区切りを無制限にする変異を殺す)。対照の `y2.md` は `paired` の違反がちょうど 1 件 (`L8`・`結合テスト`。3 文字の境界を含む) |
| CANDIDATE-U-TPREG-018 (範囲・許容・単位・報告) | (i) `dev/docs/a.md` に `v3.1 の L8 結合テスト` と `V3.1: L10 UX 磨き`。(ii) `dev/docs/a.md` に `旧 L8 結合テスト`。(iii) `allowedFiles` に入れた `dev/docs/b.md` に `L9 総合テスト` が 2 行。(iv) `dev/docs/c.md` に表の行 `| L8 結合テスト | L9 結合テスト |` と `| L8 | 結合テスト |`。(v) `src/x.ts` (経過措置の行 `src/`) に `L8 結合` が 2 行、`dev/docs/archive/plans/p.md` と `docs/governance/candidates/v4-roadmap/migration/t.json` と経過措置の行 `docs/design/harness/L10-ux/` の下の file に `L8 結合`。(vi) 同じ `files` を逆の順で 2 回 | (i) 違反 0、許容の `v3.1` の件数 2。(ii) 違反 1 (`旧` は許容の印にならない)。(iii) 違反 0、許容の `allowedFiles` の件数 2。(iv) 違反は 1 件目の行の最初のセルの 1 件だけで、2 件目の行は 0 件。(v) 違反 0、`srcCount = 2`。archive・移動表の置き場・`src/` 以外の経過措置の行の下は報告のどこにも数えない。(vi) 結果が deep equal で、`violations` が path のバイト列・行・列の昇順 |

---
title: "L7 目標構造の registry (段階 3) の行と本番移動表の生成器のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/target-placement-registry.md
status: confirmed
updated: 2026-12-18
issue: 2412
---

# 目標構造の registry (段階 3) の行と本番移動表の生成器のテスト設計 (Issue #2412)

改訂履歴: r3 は PR #2438 の review r2 PASS で pair-freeze した。r4 (2026-12-09、Issue #2412・#2419・#2196・#2443) は L6 §7 AC-082 (a) の対象外に過去時点の記録 path を追加し、その oracle を `L7-old-vocabulary-boundary-test-design.md` CANDIDATE-U-TPREG-023 に置いた。r5 (2026-12-18、Issue #2412 / #2844) は TPR-079 の実定数登録・本番採用と TRN-016 除去を確かめる CANDIDATE-U-TPREG-028/029 を追加した。r5 では既存 oracle の刺激・期待結果および既存 ID を変更していない。現在の文書状態は frontmatter `status` が正本であり、非著者 review 後に凍結する。Candidate oracle は実装済み・Green・confirmed oracle を意味せず、Red の PR で正式化する場合も ID を維持する。

対になる設計文書は `dev/docs/design/harness/L6-function-design/target-placement-registry.md` (§2 行の形、§3 目標構造の行、§4 経過措置の行、§5 生成器、§6 段階 3 の `classify`、§10 関数契約。AC-082 (a) の旧語は `old-vocabulary-boundary.md` が持つ)。移動表の形式と検証の規則は RP (`dev/docs/design/harness/L4-basic-design/repository-placement.md`) §4.1 と、その対の L9 (CANDIDATE-PLACE-012〜017) が持つ。本書はそれを複製せず、生成した表がそれに合格することだけを確かめる。

## 1. fixture とテストレベル

- 単体テストは純関数 (`checkTargetPlacementRows`・`rowsToMoves`・`classifyTargetPlacement`) を、fixture の行と、fixture の追跡 file と tree の一覧で呼ぶ。git と file system を読まない。
- fixture の行は仮の path (`old/a/`、`new/a/` など) で作り、実 repo の path を固定しない。実 repo の行の定数 (`TARGET_PLACEMENT_ROWS`・`TRANSITIONAL_PLACEMENT_ROWS`・`PRODUCTION_ROW_IDS`) は 014 で確かめる。
- 期待値は test 側で fixture から独立に組み立てる。実装の関数から期待値を作らない。
- 生成の入口の case (013) は、temp の実 git repository (`dev/tests/design-protection-repository-contract.test.ts` の `initRepo` と同じ作り方) で、commit した tree から表を作る。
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
| CANDIDATE-U-TPREG-009 (網羅) | (i) どの行にも経過措置の行にも当たらない追跡 file `stray/x.md`。(ii) 経過措置の行 `old/` と、対象の行の移動元 `old/a/` の両方に当たる file (整合の検査を通さずに渡す)。(iii) `.github/workflows/x.yml`、`CLAUDE.md`、`AGENTS.md`、`selectedIds` に含めない別の `tool-root` 行の `keep.json` と、TPR-056 を `selectedIds` に含めた `SECURITY.md`。(iv) (iii) の `SECURITY.md` を残したまま、`TARGET_PLACEMENT_ROWS` と `selectedIds` の双方から TPR-056 を除く。(v) 経過措置の行 `old/b/` の下に 3 件 | (i) `ok: false`、`code = coverage_gap`、`detail` に `stray/x.md`。(ii) `code = coverage_overlap`。(iii) 失敗しない。(iv) `ok: false`、`code = coverage_gap`、`detail` に `SECURITY.md`。(v) 報告の経過措置の行ごとの件数が `old/b/` で 3、`ownerIssue` を含む。報告の内容は表 (`moves`) に入らない |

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
| `U-A082-001` | committed-tree analyzer に、`docs/templates/vmodel/` 直下とその下層の tracked file、近接する別 path、prefix が似た無関係 path を与える | `vmodelTemplatePaths` は `docs/templates/vmodel/` の 2 file だけを相対 POSIX path で列挙し、`ac082.vmodel_templates_remaining` finding を返す |
| `U-A082-002` | committed-tree analyzer に、切替後の `product/parts/templates/` と `dev/docs/` の tracked file を与え、`docs/templates/vmodel/` の file は与えない | `vmodelTemplatePaths` は空で、`ac082.vmodel_templates_remaining` finding は無い |
| `U-A082-003` | 前処理前の committed tree に、既知の L6 雛形 `docs/templates/design/L6-function-spec-template.md` と `product/parts/templates/design/L6-function-spec.md` の双方を与える | `l6TemplatePaths` は両 path を昇順で返し、件数 2 の `ac082.l6_template_count` finding を返す |
| `U-A082-004` | 前処理後の tree に、既知の L6 雛形候補のいずれか一方だけを `product/parts/templates/design/` の下に与える。別ケースで既知名以外だけを与える | 既知候補 1 件はその path として返され、件数 finding は無い。既知候補が 0 件なら空集合と `ac082.l6_template_count` finding (actual 0) を返す |
| CANDIDATE-U-TPREG-013 (入口の出力) | temp の git repository に `old/a/x.md`、`old/y.md`、`keep.json` を commit し、その commit を `base_commit` として、fixture の行 (`old/a/` → `new/a/`、`old/y.md` → `new/y.md`、`keep.json` は tool-root) から表を作る。2 回作る。別に、`source_missing` になる行で作る | 出力のバイト列が `serializeMoveTable` の結果と一致し、`MoveTableSchema` と RP §4.1 の規則 2〜7 (既存の `validateMoveTable`) に合格する。2 回のバイト列が一致し、git blob の sha256 が一致する。`source_missing` のときは出力の file が作られない。(追加) 表を書く path を `old/a/table.json` (move の `from` の下) にすると、規則 7 で失敗し file が作られない。`old/a/` の行に `keep` `old/a/mig/` と経過措置の行 `old/a/mig/` を与え、表を `old/a/mig/table.json` に書くと成功する。repository の HEAD が `base_commit` と違うときは失敗する |
| CANDIDATE-U-TPREG-014 (実 repo の行) | (i) 実 repo の `TARGET_PLACEMENT_ROWS` に TPR-056 (`SECURITY.md`, `source = target`) があり、`PRODUCTION_ROW_IDS` がその ID を含むことを確かめ、実 repo の `TRANSITIONAL_PLACEMENT_ROWS` とともに `checkTargetPlacementRows` に渡す。(ii) 実 repo の全行と各移動元を含む合成 tree に tracked file `SECURITY.md` を含め、`PRODUCTION_ROW_IDS` で `rowsToMoves` に渡す。(iii) (ii) と同じ tree から `SECURITY.md` を残し、`TARGET_PLACEMENT_ROWS` と `PRODUCTION_ROW_IDS` の双方から TPR-056 を除いて `rowsToMoves` に渡す。(iv) 本番の表の置き場 `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production.json` | (i) 行の検査は `ok: true`。(ii) `SECURITY.md` の move は生成されず、他の path の生成結果も従来どおり。TPR-056 は移動を発生させず root に残る。(iii) `ok: false`、`code = coverage_gap`、`detail` に `SECURITY.md`。(iv) move のどの `from` と `to` の下にも無く、経過措置の行のどれかに当たる。(ii) 作った move の `to` のそれぞれが、同じ行から作った段階 3 の `classify` で `placed` になる (RP の CANDIDATE-PLACE-016 と同じ性質を単体で確かめる)。実 repo の HEAD の tree に対する網羅 (`coverage_gap`) は、HEAD が切り替えの後に変わるので Vitest では確かめず、L6 §7 の凍結の順序の 4 で生成器が `base_commit` に対して確かめる |
| CANDIDATE-U-TPREG-028 (実 repo の process 行) | (i) 実 repo の `TARGET_PLACEMENT_ROWS` に TPR-079 (`dev/docs/process/` → `dev/docs/process/`) があること、`PRODUCTION_ROW_IDS` が `TPR-079` を含むこと、`TRANSITIONAL_PLACEMENT_ROWS` に `dev/docs/process/` の行がないことを検査する。(ii) 実 repo rows と、28 tracked path を含む合成 `dev/docs/process/` fixture を使い `rowsToMoves` を呼ぶ。fixture には `dev/docs/process/evidence/g11-uat-review-design.md` と `g13-post-deploy-verification-design.md` を含め、移動先に既存衝突を置かない | (i) 3 条件を満たす。(ii) `dev/docs/process/` → `dev/docs/process/` の move が1件生成され、合成 fixture の28件すべてが subtree move の対象となる。未実装時の期待 Red は TPR-079 の登録欠落、本番 ID 欠落、または TRN-016 残存である。28件は fixture の件数であり実 repo の件数は固定しない |
| CANDIDATE-U-TPREG-029 (TRN-016 との併存拒否) | 実 repo の `TARGET_PLACEMENT_ROWS` と `PRODUCTION_ROW_IDS` をコピーし、実 repo の `TRANSITIONAL_PLACEMENT_ROWS` をコピーした後、その transitional copy に TRN-016 (`dev/docs/process/`) を変異注入して `checkTargetPlacementRows` に与える | 戻り値は `{ ok: false, violations }`。`violations` に `{ code: "transitional_overlap", ids: ["TPR-079", "TRN-016"] }` が入り、成功扱いしない |

## 6. AC-082 (a) の旧語の検査 (移動)

`findOldLayerVocabulary` の oracle (CANDIDATE-U-TPREG-015〜020) は、対の L6 `old-vocabulary-boundary.md` と組にするため、`dev/docs/test-design/harness/L7-unit/L7-old-vocabulary-boundary-test-design.md` へ移した。

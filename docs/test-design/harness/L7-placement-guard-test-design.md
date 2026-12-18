---
title: "L7 置き場の guard・ずれの報告・旧 path の不在検査・新 path の設計保護のテスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/placement-guard.md
status: draft
updated: 2026-12-18
issue: 2339
---

# 置き場の guard・ずれの報告・旧 path の不在検査・新 path の設計保護のテスト設計 (Issue #2339)

状態: この L7 文書は §5/§8 の追従改訂中で `draft`。001〜039 の freeze 履歴は [初回設計 PR #2349](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/pull/2349) に記録されている。040〜050 の各 oracle の履歴・判定も個別の記録に従い、この文書の draft 化で一括して confirmed 履歴を取り消さない。今回の差分だけが非著者 family review と pair-freeze 待ちである。特に 048 は、trusted t0 から固定 production move source set `(from, kind)` を展開して本番切替を判別し、移動先 `to` の差し替えでもその判別が変わらず readiness を通す必要を維持する。テスト側の expected source set を試験対象の可変 pin から導いてはならない。`CANDIDATE-U-PLACEGUARD-*` の番号は、Red の PR の最初の commit で `U-PLACEGUARD-*` に昇格し、Red を先に記録する。番号は昇格の前後で変えない (候補の番号と同じ数字を使う)。

対になる設計文書は `docs/design/harness/L6-function-design/placement-guard.md` (§2 (a) 置き場の guard、§3 (b) ずれの報告、§4 (d) 旧 path の不在、§5 (f) 新 path の設計保護、§8 関数契約)。対応する受入は `docs/governance/candidates/ut-tdd-concept-v4-acceptance.md` の UTV4-AC-083 の (a)(b)(d)(f) である。(c) 版上げ・(e) rollback・(g) 再編後の構成は本書の範囲外 (canary.16 の受入) である。

## 1. fixture とテストレベル

- registry は fake の `PlacementRegistryPort` で与える。fake は `classify(path)` を表で返し、`unplaced` のときの `suggestedPaths` を持つ。実 registry (`src/schema/file-placement.ts`) には依存しない (registry の実装は別の Issue)。置き場所の表を test の中で第 2 の正本として増やさず、fixture は 1 つの定数に集める。
- 移動表は RP §4.1 の形 (`schema_version: 1`、`from` / `to` / `kind`) の fixture を使う。path は仮の値 (`lib/` → `core/` など) で、実 repo の path を固定しない。切り替えの PR は本番の移動表を渡して同じ test を実行する。
- (f) の拒否の確認は、temp の実 git repository (`tests/design-protection-repository-contract.test.ts` の `initRepo` と同じ作り方) で `checkDesignProtection` を呼ぶ。`src/github/design-protection.ts` の定数と判定本体は変えない。
- 期待値は test 側で fixture の内容から独立に組み立てる。実装の関数から期待値を作らない。
- 各 oracle は、他の入力を正しく保った単独の変異で検証する。決定性の case は同じ入力を 2 回実行して結果を比べる。

## 2. (a) 置き場の guard

`evaluatePlacementWrite` / `evaluatePlacementWrites` (L6 §2)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-PLACEGUARD-001 (a: 未登録の置き場の拒否) | fake registry が `docs/scratch-notes/x.md` を `unplaced` (`suggestedPaths = ["docs/design/harness/x.md"]`) と返す。`targetExists=false`、`overrideReason=null` で評価する | `decision = deny`、`reason = unplaced`。`message` が対象 path `docs/scratch-notes/x.md` を含む。`updatedInput` に当たる書き換え先のフィールドが結果に無い |
| CANDIDATE-U-PLACEGUARD-002 (a: 正しい path を示す) | (i) `suggestedPaths` が 2 件 (`a/x.md`、`b/x.md`)。(ii) `suggestedPaths` が 0 件 | (i) `message` が 2 件とも、辞書順で含む。(ii) 候補の path を捏造せず、「registry にルールを足してから書く」旨を含み、override の方法 (理由つき marker) を含む |
| CANDIDATE-U-PLACEGUARD-003 (a: 既存 file の編集は通す) | 001 と同じ `unplaced` の path で `targetExists=true` | `decision = pass`、`reason = existing-file`。registry の `classify` は呼ばれない (呼び出し回数 0 の fake で観測する) |
| CANDIDATE-U-PLACEGUARD-004 (a: governed root の外は通す) | `.ut-tdd/state/x.json`、scratchpad、ignore 対象を `outside-governed` と返す fake。`targetExists=false` | `decision = pass`、`reason = outside-governed` |
| CANDIDATE-U-PLACEGUARD-005 (a: 登録済みの置き場は通す) | registry が `placed` と返す新規 path | `decision = pass`、`reason = placed`。`message` は空 |
| CANDIDATE-U-PLACEGUARD-006 (a: override は理由が必須) | 001 の入力に `overrideReason` を (i) `"hotfix の一時置き"`、(ii) `""`、(iii) 空白と改行だけ、(iv) `null` で与える | (i) `pass`、`reason = override`。(ii)(iii)(iv) は `deny`、`reason = unplaced`。hook の統合 (tests の fixture repo) では (i) のとき `.ut-tdd/logs/placement-overrides.jsonl` に path と理由が 1 行追記され、marker が消費される (2 回目は deny)。(ii)(iii) のとき追記も消費も起きない |
| CANDIDATE-U-PLACEGUARD-007 (a: registry の障害は fail-open) | `classify` が例外を投げる fake、`registry` が `undefined` の入力 | `pass`、`reason = registry-unavailable`。例外が外へ出ない。hook の統合では終了コード 0 |
| CANDIDATE-U-PLACEGUARD-008 (a: 純関数と空の対象) | (i) `targetPath = ""`。(ii) 同じ入力を 2 回。(iii) 評価の前後で入力の object を比べる | (i) `pass`、`reason = no-target`、`classify` は呼ばれない。(ii) 結果が deep equal。(iii) 入力は不変。環境変数 (`UT_TDD_ALLOW_FOREIGN_EDIT` を含む) を変えても結果が変わらない |
| CANDIDATE-U-PLACEGUARD-009 (a: 複数の対象) | `apply_patch` 形の 3 target (placed 1、unplaced 2) | 全体が `deny`。`message` が unplaced の 2 件とも列挙する (1 件目だけを示さない)。placed の target は列挙されない |
| CANDIDATE-U-PLACEGUARD-010 (a: 0 件・重複・順序) | (i) target 0 件。(ii) 同じ path の重複 2 件。(iii) 同じ集合を逆の順で与える | (i) `pass`、`reason = no-target`。(ii) 1 件にまとまる。(iii) 結果が deep equal (列挙は path の辞書順) |

## 3. (b) registry とのずれの報告

`reportPlacementDrift` / `checkFilePlacement` (L6 §3)。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-PLACEGUARD-011 (b: ずれの検出) | `trackedFiles` に placed 2 件、unplaced 2 件、outside-governed 1 件を入れる | `findings` は unplaced の 2 件だけで、`kind = misplaced`、path の辞書順。`suggestedPaths` を含む。placed と outside-governed は含まれない |
| CANDIDATE-U-PLACEGUARD-012 (b: 追跡されない file) | unplaced の path が `trackedFiles` に無い (untracked と ignore 対象を模す)。実 repo の fixture では `git ls-files` を入力に使い、untracked の file を working tree に置く | `findings` が 0 件。報告が `trackedFiles` に無い path を含まない |
| CANDIDATE-U-PLACEGUARD-013 (b: registry の障害) | `classify` が一部の path で例外を投げる fake | `registryAvailable = false`。例外が外へ出ない。例外の path を「placed」として数えない |
| CANDIDATE-U-PLACEGUARD-014 (b: 報告するが fail-close にしない) | ずれが 3 件ある `trackedFiles` で `checkFilePlacement` を呼ぶ | `ok = true`。`messages` が `file-placement - warning: misplaced:<path>` を 3 件 (辞書順)、`file-placement - misplaced=3` を 1 行含む。同じ入力から同じ bytes |
| CANDIDATE-U-PLACEGUARD-015 (b: ずれが無い) | ずれが 0 件 | `ok = true`。`messages` が `file-placement - OK (misplaced=0)` を含み、warning を含まない |
| CANDIDATE-U-PLACEGUARD-016 (b: doctor の終了コードを変えない) | (i) registry が読めない入力。(ii) doctor の check 登録を通した実行 (`file-placement` の check だけを `--scope` か check 関数の直接呼び出しで実行する。doctor の全 scope を別形式で再起動しない)。ずれのある fixture と、ずれの無い fixture を比べる | (i) `ok = true`、`file-placement - warning: registry-unavailable` を含み、「misplaced=0」の OK を出さない。(ii) 2 つの fixture で check の `ok` が同じで、ずれのある方は warning を含む。check の `ok` はどの入力でも `false` にならない |

## 4. (d) 旧 path の不在と非参照

`checkOldPathsAbsent` (L6 §4)。fixture の tree は fake の `TreeReaderPort` で与える。移動表は `lib/` → `core/` (`kind: dir`) と `lib/x.ts` を含まない別の `kind: file` の move (`tools/a.sh` → `scripts/a.sh`) を 1 件ずつ含む。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-PLACEGUARD-017 (d: file の旧 path の不在) | (i) 移動後の tree。(ii) `tools/a.sh` を残した tree | (i) `absentFailures` が空。(ii) `absentFailures` に `tools/a.sh` (`kind: file`) が 1 件、`ok = false` |
| CANDIDATE-U-PLACEGUARD-018 (d: dir の旧 path の不在) | (i) `lib/` の下に追跡 file が 0 件の tree。(ii) `lib/old/y.ts` が 1 件残る tree。(iii) `lib/` に似た別の dir (`lib2/y.ts`、`library/y.ts`) だけがある tree | (i)(iii) `absentFailures` が空。(ii) `lib/` (`kind: dir`) が 1 件、`ok = false`。前方一致の誤検知 (`lib2/`) が起きない |
| CANDIDATE-U-PLACEGUARD-019 (d: 参照が残らない) | tree のどの text blob にも旧 path が無い。移動先 (`core/`、`scripts/a.sh`) の参照だけがある | `ok = true`、`referenceFailures` が空 |
| CANDIDATE-U-PLACEGUARD-020 (d: path の境界) | 次の形を 1 つずつ別 file に置く。`import "lib/x"`、引用符の中の `"lib/x.ts"`、文末の `lib/.`、`lib/` の直後が path の文字 (`lib/a-b.ts`)、子孫 (`lib/x/y.ts`、`lib\x\y.ts`)。数えない形は、`xlib/x`、`lib2/x`、`lib-b/x`、`libx` を 1 つずつ別 file に置く。単独の `lib` は専用の file 1 つ (内容は `join(root, "lib")` と、行頭から行末までが `lib` だけの行) に置く | 境界で区切られた `lib/x`・`"lib/x.ts"`・`lib/.`・`lib/a-b.ts`・`lib/x/y.ts`・`lib\x\y.ts` は `referenceFailures` に入る (直後の `/` と `\` は子孫の区切りで数える)。**単独の `lib` (前後が path の文字でも `/` `\` でもない) も入る** (L6 §4 と同じ。dir への裸の参照を落とさない)。専用の file の出現は 2 件で、他の file の件数に混ざらない。`xlib/x`・`lib2/x`・`lib-b/x`・`libx` は入らない |
| CANDIDATE-U-PLACEGUARD-021 (d: 除外は呼び出し側が渡す) | 旧 path を (i) `docs/archive/a.md` (除外に渡す)、(ii) 除外の外の `docs/b.md` に置く。`excludedPrefixes` を (a) `["docs/archive/"]`、(b) `[]` で渡す | (a) (i) は数えず、(ii) だけが `referenceFailures`。(b) (i)(ii) の両方を数える (既定の除外を持たない)。`excludedPrefixes` を省略した呼び出しは型検査で失敗する (`@ts-expect-error` で固定) |
| CANDIDATE-U-PLACEGUARD-022 (d: keep は完全一致だけ) | 旧 path の出現が 2 件 (`docs/design/x.md` の `lib/x`、`docs/design/y.md` の `lib/x`)。`keepOccurrences` に前者の `{ path, text }` だけを渡す。対照として path だけ一致して text が違う keep、text だけ一致して path が違う keep を渡す | 完全一致した 1 件だけが残存に数えられない。後者の 1 件は `referenceFailures`。path か text の片方だけ一致する keep は効かない |
| CANDIDATE-U-PLACEGUARD-023 (d: 移動先の出現) | 移動表の 1 件が `src/a` → `product/engine/src/a`。tree の file に `product/engine/src/a/x.ts` の文字列がある。別に裸の `src/a/y.ts` がある | `product/engine/src/a/x.ts` の中の `src/a` は残存に数えない。裸の `src/a/y.ts` は `referenceFailures` に入る |
| CANDIDATE-U-PLACEGUARD-024 (d: 独立性と working tree) | (i) 実装の import graph を調べる。(ii) `node:fs` の読み取りと `git` の実行を投げて失敗させる環境 (module の mock と `child_process` の差し替え) で、port だけを渡して実行する。(iii) `readText` が `null` (テキストでない blob) を返す file を含める | (i) 走査と書き換えの module (codemod、`scanRestructureReferences` の実装) を import しない。(ii) port だけで完了し、`fs` と `git` の呼び出しが 0 回。working tree と index を読まない。(iii) その file は参照の検査から除かれ、失敗にならない |

## 5. (f) 新 path の設計保護

`derivePostMovePaths` / `checkPostMoveProtectionReady` と、既存の `checkDesignProtection` の組み合わせ (L6 §5)。移動表の fixture は、保護 path と判定 path を動かす仮の表 (`docs/design/` → `spec/design/`、`docs/test-design/` → `spec/test-design/`、`src/` → `product/`、`scripts/` は不動) を使う。

| Oracle ID | 刺激 | 期待結果 (観測可能) |
|---|---|---|
| CANDIDATE-U-PLACEGUARD-025 (f: prefix が dir の move と一致) | `current = { implementation: ["src/", "scripts/"], protected: ["docs/design/", "docs/test-design/"] }` に上の移動表を適用する | `{ ok: true, implementation: ["product/", "scripts/"], protected: ["spec/design/", "spec/test-design/"] }` (集合として一致) |
| CANDIDATE-U-PLACEGUARD-026 (f: prefix が move の子孫) | `protected: ["docs/design/harness/"]` と、`docs/design/` → `spec/design/` の move | `spec/design/harness/` に写る (子孫の部分を保つ) |
| CANDIDATE-U-PLACEGUARD-027 (f: 触れない prefix と空の移動表) | (i) move が prefix に触れない表。(ii) `moves` が空の表 | (i)(ii) `current` と集合として一致する。`current` の object は変更されない |
| CANDIDATE-U-PLACEGUARD-028 (f: prefix の一部だけが dir で出る) | `implementation: ["src/"]` と、`src/cli/` → `product/cli/` の move だけの表 | `{ ok: true, implementation: ["product/cli/"] }`。`src/` 自体は P の中に残る move が無いので結果に残さない (残りの file は readiness の条件 3 が検出する) |
| CANDIDATE-U-PLACEGUARD-029 (f: prefix の中の file が外へ出る) | `protected: ["docs/design/"]` と、`kind: file` の `docs/design/x.md` → `dev/x.md` の move | `prefix_split` (prefix = `docs/design/`) |
| CANDIDATE-U-PLACEGUARD-030 (f: 決定性) | 同じ入力を 2 回、move の並びを入れ替えた同じ表で 1 回 | 3 回とも集合として一致 (結果の並びは辞書順) |
| CANDIDATE-U-PLACEGUARD-031 (f: 版上げ後の表との一致) | 025 の導いた source logical roots と、`repository-structure.md` §3.1 の2表をその論理 root 値に直した文書 (`structureDoc`)、版上げ後 tree の `trackedFiles`。新 target prefix 下には移動対象 fileを置き、旧 `docs/test-design/` には登録済み TRN-013/014 のみを残す | `ok = true`。structure table は論理 rootのまま、新 target candidate は `dualRootDirs` 由来。表の行順を変えても `ok=true` |
| CANDIDATE-U-PLACEGUARD-032 (f: 表の不一致と読めない表) | 031 と同じ入力を基準にし、(i) §3.1 の論理 root 表を誤って移動後 candidate (`dev/docs/test-design/` など) に書き換えた文書、(ii) 表の見出しを変えた文書、(iii) 表の行を 0 件にした文書、(iv) 表に `lib/` を 1 行足した文書を個別に与える | (i)(iv) `structure_table_mismatch` で差分 prefix を示す。(ii)(iii) 表を読めないため失敗し、空集合同士の一致にしない。031 の正しい論理 root 表は同じ移動後 tree で `ok=true` となる |
| CANDIDATE-U-PLACEGUARD-033 (f: 新 prefix が空) | 新 prefix `spec/design/` の下の追跡 file が 0 件の `trackedFiles` (全部を別の dir へ動かした) | `prefix_empty` (prefix = `spec/design/`)。他の prefix は個別に判定される |
| CANDIDATE-U-PLACEGUARD-034 (f: 旧 prefix の未許可残留) | 旧 prefix `docs/design/` の下に transitional row に登録されていない追跡 file を1件残す `trackedFiles` (`oldPrefixes` に渡す)。対照 fixture は旧 `docs/test-design/` に TRN-013/014 の両方だけを残し、別 fixture はその片方を欠く | 未許可残留は `old_prefix_populated`。test-designの2件完全一致は許可、片方欠落は `old_prefix_transitional_mismatch` |
| CANDIDATE-U-PLACEGUARD-035 (f: 変更の無い場合) | 移動表が判定 path と保護 path に触れない (027 (i) の導いた値)。現行の `repository-structure.md` の実 file と実 repo の `git ls-files` | `ok = true`。structure table は論理 rootを保持し、`oldPrefixes` が空なら旧 root residual 検査は空集合一致となる |
| CANDIDATE-U-PLACEGUARD-036 (f: 新しい保護 path での設計の編集の拒否) | temp の実 git repository に `product/a.ts`、`spec/design/harness/x.md`、`spec/test-design/harness/y.md` を置く。025 の導いた値を `paths` に渡し、(a) `product/a.ts` と `spec/design/harness/x.md` を M、(b) `product/a.ts` と `spec/test-design/harness/y.md` の削除、(c) `product/a.ts` と `spec/design/harness/x.md` → `dev/x.md` の R | (a) 分類 `implementation`、`ok = false`、違反 `protected-modified` (path = `spec/design/harness/x.md`)。(b) `protected-deleted`。(c) `protected-renamed`。3 件とも別の違反に丸められない |
| CANDIDATE-U-PLACEGUARD-037 (f: 旧 path の保護の解除と既存 gate の据え置き) | 036 と同じ repository で、同じ `paths` のまま (a) `product/a.ts` と旧 path `docs/design/harness/z.md` (新規) を A、(b) `src/a.ts` の M だけ (旧 prefix の実装 path)。実 repo では `tests/design-protection-repository-contract.test.ts` の U-DPROT-027〜030 を実行する | (a) 旧 path は保護の対象外なので `protected-*` の違反が 0 件 (置き場の誤りは (a) の guard と patrol の責務)。(b) 判定 path の外なので `non-implementation`、`ok = true`。U-DPROT-027〜030 は定数を据え置いたまま Green のまま (本書の実装が定数と判定本体を変えていない) |
| CANDIDATE-U-PLACEGUARD-038 (f: P の中の改名) | `protected: ["docs/test-design/"]` と、`docs/test-design/harness/L8-a.md` → `docs/test-design/harness/L9-a.md` (`kind: file`)、`docs/test-design/L8` → `docs/test-design/L9` (`kind: dir`) の move | `{ ok: true, protected: ["docs/test-design/"] }` (`prefix_split` にならず、P は変わらない) |
| CANDIDATE-U-PLACEGUARD-039 (f: 複数の行き先への分割) | `implementation: ["src/"]` と、`src/k` → `product/kernel`、`src/e` → `product/engine`、`src/r` → `dev/release` の `kind: dir` の move | 結果が `product/kernel/`・`product/engine/`・`dev/release/` の 3 つ (集合として一致、P の `src/` は残さない)。部分的な値や `prefix_split` を返さない。move の並びを入れ替えても同じ |
| CANDIDATE-U-PLACEGUARD-040 (f: canonical root への file-level split) | `protected: ["docs/test-design/"]` と、(a) `docs/test-design/harness/L7-a.md` → `dev/docs/test-design/harness/L7-unit/L7-a.md`、(b) `docs/test-design/harness/L8-b.md` → `dev/docs/test-design/harness/L9-integration/L8-b.md` の `kind: file` moves | `protected` は `dev/docs/test-design/` 1 件となり、`protectedFileTargets` は (a)(b) の exact target 集合となる。`dev/docs/`・`dev/` のような祖先 prefix は返さず、move 順を変えても同じ結果 |
| CANDIDATE-U-PLACEGUARD-041 (f: 任意の共通祖先・別 root の拒否) | 040 の file move の一方を `dev/docs/governance/L8-b.md`、または `dev/test-design/L8-b.md` にする。別 fixture では root 外の `kind: dir` target を `dev/docs/governance/` にし、`checkPostMoveProtectionReady` へ渡す | file target が許可 candidate 外なら `{ ok: false, code: "prefix_split", prefix: "docs/test-design/" }`。directory target が candidate 外なら `structure_table_mismatch`。どちらも部分的な `protected` や membership を返さない |
| CANDIDATE-U-PLACEGUARD-042 (f: co-location / exact membership) | 040 の `derived` と `trackedFiles` に移動先 target file 2件を置く。旧 `docs/test-design/` に O-07 の TRN-013/014 の両方を残す。移動後の `dev/docs/test-design/` には target file 2件のみを置き、transitional file は置かない。structure table は論理 root `docs/test-design/` を維持する。別 fixture で (a) target root に `extra.md` を加える、(b) target 1件を欠落させる | 正常 fixture は `ok=true` で、新 root target集合は2件と完全一致、旧 logical root residual集合はTRN-013/014の2件と完全一致。target rootの余剰・欠落は `protected_file_membership_mismatch`。旧 rootの両pathは `dualRootDirs` の旧 candidateとして保護される |
| CANDIDATE-U-PLACEGUARD-043 (f: transitional exact set / old root residual) | 042 と同じ正常 fixture から、(a) `TRN-013` または `TRN-014` の一方を旧 root から除く、(b) 両方に加えて `docs/test-design/retained.md` を置く | (a) は `old_prefix_transitional_mismatch` (許可集合の片方欠落)、(b) は `old_prefix_populated` (許可されない余計な残留) とし、target membership が正しくても不一致を通さない |
| CANDIDATE-U-PLACEGUARD-044 (f: pin 付き production gate の preflight) | temporary git repo の old tree に `src/a.ts` と protected `docs/test-design/a.md`、O-07 の TRN-013/014 を置く。検証済み pin は、移動元集合 `(from, kind)` が t0 から展開した本番移動元集合と等しい本番切替の pin とし (tree は本番移動表の source に対応する最小の production 形 fixture。`a.md` は `docs/test-design/` の file move の 1 件として `dev/docs/test-design/harness/L7-unit/a.md` へ移る)、2 transitional paths は旧 root `docs/test-design/` にのみ残す。新 root `dev/docs/test-design/` には移動 targetだけを置く。structure table は論理 root `docs/test-design/` のまま。既存 production chainを呼ぶ | expected tree生成後にderive/readinessを行ったときだけ `restructure-move` を返す。logical root表は不変、新 root candidateは`dualRootDirs`照合、旧root残留はTRN-013/014 exact set、新root membershipは移動target exact setでそれぞれ一致 | readiness省略 / working tree table使用 / pin の移動元集合を本番と変える (部分移動扱いにして readiness を外す) / 移動先 `to` を同一性の鍵に含める / `src/` split先をdocs-root照合で拒否 / transitional fileを新root target集合へ算入 |
| CANDIDATE-U-PLACEGUARD-045 (f: production preflight fail-close) | 044 の本番切替の pin (移動元集合は本番と同一のまま) に、(a) 1 件の移動先 `to` だけを別 root の protected target に改変する (移動元は変えない)、(b) `dev/docs/test-design/extra.md` の同居 file、(c) old root に残る追加 tracked file、(d) TRN-013/014 の片方欠落、のいずれかを加える ((b)〜(d) は expected tree / tracked file の状態で作る)。CI の design-protection chain を呼ぶ | 各場合に restructure move を受理しない。gate finding は (a) `{code: "restructure-readiness-failed", path: "docs/test-design/", detail: "prefix_split"}`、(b) `restructure-readiness-protected_file_membership_mismatch`、(c) `restructure-readiness-old_prefix_populated`、(d) `restructure-readiness-old_prefix_transitional_mismatch` とする | readiness failure を無視する / failure `detail` を落とす / 手作りの祖先prefixで通す / source residualを許す / docs root照合を`src/`分割へ適用する |
| CANDIDATE-U-PLACEGUARD-046 (f: post-cutover の継続保護) | cutover 後の tree に `dev/docs/test-design/harness/L7-unit/a.md` があり、旧 `docs/test-design/` が空の temporary git repo で、pin の無い次の実装 PR がその file を M にする | 同じ CI design-protection step が `protected-modified` で BLOCK する。新 root の file を編集可能な隙間にしない | pin が無いと新 root を見ない / old root 空を理由に新 root protection を外す |
| CANDIDATE-U-PLACEGUARD-047 (f: 部分移動は従来保護のまま合格) | temporary git repo で、検証済み pin の移動表が本番移動表と異なる部分移動 (a) `docs/design/harness/x.md` → `design/harness/x.md` (`kind: file`)、(b) `src/a.ts` → `product/a.ts` (`kind: file`) の 2 系統を個別に与える (どちらも `docs/test-design/` の root 外への移動を含まない)。移動表のとおりに expected tree と一致する移動 PR を、CI の design-protection chain へ渡す | どちらも `restructure-move` として合格する (BLOCK しない)。`derivePostMovePaths` が `prefix_split` を返す入力でも、合否は pin の old→target 対応と tree 比較だけで決まり、readiness の結果を条件にしない。既存の 036〜040、045 の成功例と U-DPROT の既存 test は変更なしで Green のまま | 部分移動に readiness を要求して `prefix_split` で BLOCK する / 部分移動で pin の保護と tree 比較を省略する |
| CANDIDATE-U-PLACEGUARD-048 (f: 本番切替の source identity) | trusted t0 から固定 source set を作り、pin と同じ `(from, kind)` で移動先 `to` だけが異なる入力を `samePlacementMoveSources` に渡す。別 fixture では source または kind を変える | `to` のみ違う入力は本番 source set と一致する。source または kind が違えば一致しない。実 gate の full-production 成功は 044、wrong-root readiness 拒否は 045(a)、部分移動の従来成功との対比は 047 で検証する。これらの gate test で原因を固定する場合の code/detail は 045 の契約に従う | 本番 source set を可変 pin から導く / `to` を source identity の比較に含める / 048 単体に 044・045・047 の gate 比較を重複させる |
| CANDIDATE-U-PLACEGUARD-049 (f: 本番切替の判別は検証済み移動元集合で行い、test-design 移動は免除しない) | pin の移動元集合 `(from, kind)` を本番移動元集合から 1 件除いた (または足した) pin。(0) 行を 1 件除いても展開後の移動元集合が変わらない pin (例: 同じ移動を表す重複・包含行を除く。実測では 335 move が JSON 同一) は本番切替のまま readiness を要求する。(i) 除いた行が `src/` の move で、test-design 移動を含まない場合、(ii) test-design の root 外移動を 1 件でも含む場合を個別に与える。別に、path の名前だけ本番に似せた部分移動を与える | (i) は部分移動として 047 と同じ従来保護で判定する。(ii) は部分移動でも §5 の readiness を必須とし、`prefix_split` や membership の不一致があれば BLOCK する (無条件に免除しない)。移動元集合が同一な pin は (行の内容が readiness を失敗させるものでも) 必ず本番切替として readiness を要求する。判別できない入力は本番切替として扱い fail-close する | 自己申告の flag で readiness を迂回する / t0 を復元できない入力を部分移動として通す (fail-close で本番切替として扱う) / 行の増減だけで test-design 移動の readiness を免除する / readiness の結果自身で本番切替を判別する |
| CANDIDATE-U-PLACEGUARD-050 (f: test-design の root 外移動を含む部分移動は readiness 必須) | 本番移動表と移動元集合が異なる部分移動の pin で、`docs/test-design/harness/L7-a.md` を `kind: file` で root の外へ移す move を含む。(a) 移動先が `dev/docs/test-design/` の下で旧 root 残留が TRN-013/014 のみ、(b) 移動先が別 root (`dev/docs/governance/`)、(c) 同 root 内の改名 (`docs/test-design/L8-a.md` → `docs/test-design/L9-a.md`) だけ | (a) は readiness 1〜5 を満たして `restructure-move` を返す。(b) は `prefix_split` で `design-protection: BLOCK`。(c) は root 外移動を含まないので readiness を要求せず従来保護で合格する (038 と同じ) | test-design 移動を含む部分移動を無条件に免除する / root 内の改名にまで readiness を要求して 038 を壊す |
| CANDIDATE-U-PLACEGUARD-051 (f: root 外 directory move と root 内 rename の併存) | `docs/test-design/alpha/` → `dev/docs/test-design/alpha/` (`kind: dir`) と、`docs/test-design/kept.md` → `docs/test-design/renamed.md` (`kind: file`) を同時に含む move table。期待 tree では新 target directory と旧 root の rename target を追跡し、transitional row 以外の旧 root file が残る | `derivePostMovePaths` は `protected` に `docs/test-design/` と directory target を保持する。readiness 条件4は `docs/test-design/renamed.md` を許可 residual 外として `old_prefix_populated` で拒否する。現在の実装は P を保持しないため、この oracle は未実装・未達 | root 内 rename を見落として P を除く / condition 4 を省略する / TRN-013/014 以外の旧 root residual を許す |
| CANDIDATE-U-PLACEGUARD-052 (f: directory target exact membership) | root 外 directory move の target 下に expected tracked files を置く。 (a) `trackedFiles` と trusted `protectedMovedFiles` が一致、(b) target に余分な file、(c) target の expected file が欠落、(d) directory-only move で `protectedMovedFiles` を省略 | (a) は readiness を通す。(b)(c) は target prefix の `protected_file_membership_mismatch`。 (d) は期待集合が空となるため実 file があれば同 failure、実 file が無ければ prefix non-empty 条件により `prefix_empty` | directory target の membership を検査しない / 余剰・欠落を通す / 省略時に任意の実 file を許す |

## 6. 検証実行の境界

実装照合 (3be7d22d) の観測と未達: `derivePostMovePaths` の `prefix_split` は gate で `{code: "restructure-readiness-failed", path: prefix, detail: "prefix_split"}` に変換される。045(a) の入力はこの値を期待するが、現行 test は code のみを assert し detail を固定していない。現行 048 wired negative は全 test-design `to` を旧 root 内に alias する別入力で、readiness は `restructure-readiness-old_prefix_populated` になる (現行 test は readiness 系 code のみを assert)。047 の部分移動成功、044 の production 成功との対比は別々に保持する。051 の P 保持と condition 4、052 の directory membership は現行実装・テスト未達である。

- 変異の確認: guard の `existing-file` の分岐を外す (003)、`outside-governed` を deny に戻す (004)、空白だけの理由を通す (006)、registry の例外を伝播させる (007)、deny の文面から候補を落とす (002)、複数 target の 1 件目で止める (009)、drift check を `ok: false` にする (014)、untracked を入力に含める (012)、除外の既定値を持たせる (021)、keep を path だけで照合する (022)、dir の前方一致を `lib2/` に広げる (018)、移動先の出現を残存に数える (023)、`kind: file` が P の外へ出る move で `prefix_split` を返さない (029)、P の中の改名を失敗にする (038)、分割の行き先を 1 つに絞る (039)、表を読めないとき空集合を返す (032)、空の新 prefix を通す (033)。各変異で、対応する oracle が赤になる。
- (d) の実 repo への適用と、`excludedPrefixes` に渡す本番の除外の表の取得は、切り替えの PR (工程 ④-1) で行う。本書の unit の範囲では fixture までを扱う。
- Red の PR で入れないもの (Green の配線が要るものだけ。これ以外は Red に入れる): 006 の audit と marker の消費 (hook の I/O)、007 の hook の終了コード、016 の (ii) (doctor の check 登録)、024 の (i) の import graph の検査 (実装 file が無いと対象が無い。Green の PR の最初の commit で入れる)、035 の実 repo の `repository-structure.md` と `git ls-files` を読む部分 (fixture 版は Red に入れる)、037 の U-DPROT-027〜030 の再実行 (既存 test の据え置きの確認で、新しい test を足さない)。Red の PR に skip や空の test を置かない。
- L6 の関数が検査する対象と L7 の番号の対応は、L6 §8 の oracle の列が持つ。本書の凍結は docs のみの PR で行い、実装を含まない。Red → Green、対象回帰、typecheck は、実装の PR で行う。

---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_placement_guard
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-placement-guard-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2339
---

# 置き場の guard・registry のずれの報告・旧 path の不在検査・新 path の設計保護 (Issue #2339)

状態: 2026-12-07 の pair-freeze を基にした改訂提案 (Issue #2339)。本書は UTV4-AC-083 (UTV4-FR-070) のうち、再編の切り替え (版上げと rollback は canary.16 の受入) に依存しない 4 つの部分を定める。(a) 置き場の guard、(b) doctor による registry とのずれの報告、(d) 旧 path の不在検査、(f) 新 path の設計保護。本改訂 (2026-12-18、prefix split と pinned gate の呼出し) は提案中であり、非著者 family review と pair-freeze は未完了である。実装・テスト上の観測は設計の凍結を意味しない。本書は実装済みの API を記述するものではない。(c) 版上げ・(e) rollback・(g) 再編後の構成は本書の範囲外である。

## 1. 範囲と所有境界

| 部分 | 内容 | 本書が定めるもの | 本書が定めないもの |
|---|---|---|---|
| (a) | registry に無い置き場所への新規書き込みを guard が拒否し、正しい path を示す | 判定の純関数、deny の文面、hook への組み込み方、override | registry の中身 (ルールの表) |
| (b) | doctor が registry とのずれ (`misplaced`) を報告する。fail-close にしない | patrol の純関数、doctor check の結果の形、fail-close にしない規則 | `unreferenced`・`duplicate` の検出 (RP §6 の別の段) |
| (d) | 版上げの後、旧 path が tree に無く、参照も残らない | 入力 (移動表と tree)、不在・非参照の判定、除外・`keep` の扱い | 移動と書き換え (codemod、#2237)、consumer の版上げ (canary.16) |
| (f) | 新 path での設計の編集を、設計保護 gate が拒否する (#913 の条件 2 と対応) | 移動表から移動後の判定 path と保護 path を導く関数、導いた値の整合の検査 | gate の判定本体 (`src/github/design-protection.ts` を再利用し、複製しない) |

- **registry は 1 つである。** 置き場の registry の正本は、`dev/docs/design/harness/L4-basic-design/repository-placement.md` §4 が定める `src/schema/file-placement.ts` (単独の新しい JSON にしない、同 §9 判断 3) である。本書は registry の中身を定義せず、registry から次の 1 つの口 (port) だけを読む。口の実体は registry の実装 (Issue #2234 の系列) が提供する。
  - `PlacementRegistryPort.classify(path: string) => PlacementClassification`
  - `PlacementClassification` は `{ status: "placed" | "unplaced" | "outside-governed", suggestedPaths: readonly string[] }` とする。`governed root` の外 (scratchpad・`.ut-tdd/`・ignore 対象) は `outside-governed`、governed root の中でどのルールにも当たらないものは `unplaced`、当たるものは `placed` を返す (RP §4「未知の種類」)。`suggestedPaths` は `unplaced` のとき、ファイル名と種類から registry のルールが導く置き場の候補 (0 件以上、辞書順) である。
- **層の registry (UTV4-AC-079、Issue #2338) との関係。** 層の registry は L7〜L14 の並びと対 (L5↔L9 など) を検査する登録簿であり、置き場所の表を持たない。文書ルール (RP §4 の「frontmatter の `layer` から置き場所の層を決める」) が層を参照するときは、`src/schema/file-placement.ts` が層の registry を import する (層の並びを registry 側で複製しない)。両者が 1 つの file に同居するか別 module になるかは、#2338 の設計が決める。本書は **層の対応を含む置き場所の表を新たに定義せず**、上の port だけに依存するので、どちらの形でも本書は改訂不要である。置き場所の表の第 2 の正本を作らない。
- (d)(f) は、移動後の path を **入力に取る**。入力は凍結済みの移動表 (RP §4.1、`schema_version: 1`、`{ from, to, kind }` の列) とし、本書は path を固定値として持たない。切り替えの PR は、本番の移動表をそのまま渡す。
- `.claude/settings.json`・hook の配線は本書で変えない。本書が定めるのは hook の中で呼ぶ関数と判定の規則であり、配線の変更は実装の PR が `.claude/CLAUDE.md` §Hooks の一覧と同じ変更で行う (U-RDRIFT-007)。

## 2. (a) 置き場の guard

**入力と出力**

- 対象は `PreToolUse(Edit|Write|MultiEdit)` の書き込み先である。Claude の `file_path` と、Codex の `apply_patch` の `*** Add File:` / `*** Move to:` (既存の `extractEditTargets`、`src/runtime/work-guard.ts` が両形を吸収する) を同じ関数に渡す。
- 判定は純関数 `evaluatePlacementWrite` とし、hook (`.claude/hooks/work-guard.ts`) は I/O (存在確認、marker の読み取り、audit の追記) だけを持つ。foreign-edit の判定 (`evaluateWorkGuard`) とは別の関数にし、両方の結果の 1 つでも block なら exit 2 とする。
- 置き場所の判定は **新しい file** の書き込みだけに行う (RP §5)。既存 file の編集は、誤配置であっても通す (patrol が報告する、§3)。`apply_patch` の `*** Move to:` は、移動先を新しい file として扱う。

**判定の規則** (上から順に評価し、最初に当たったものを返す)

1. `targetPath` が空: `pass` (`no-target`)。
2. `registry` が読めない・port が例外を投げる: `pass` (`registry-unavailable`)。hook は fail-open である (`.claude/hooks/work-guard.ts` の方針)。ずれの検出は doctor (§3) が担う。
3. `targetExists` が真: `pass` (`existing-file`)。
4. port の `status` が `outside-governed`: `pass` (`outside-governed`)。
5. `status` が `placed`: `pass` (`placed`)。
6. `status` が `unplaced` で、`overrideReason` が空白を除いて 1 文字以上: `pass` (`override`)。hook は理由を `.ut-tdd/logs/placement-overrides.jsonl` へ追記し、marker (`.ut-tdd/state/placement-override`) を消費する (RP §4 の「例外」。新しい機構を作らず、foreign-edit override と同じ one-shot の形)。理由が空・空白だけの marker は override にならない。
7. それ以外 (`unplaced`): `deny` (`unplaced`)。`message` に、書き込もうとした path、`suggestedPaths` の全件 (0 件のときは「registry にルールを足してから書く」)、override の方法 (理由つき marker) を含める。**書き込み先を差し替える (`updatedInput`) ことはしない** (RP §9 判断 1)。agent は示された path で書き直す。

**複数 target**: `evaluatePlacementWrites` が各 target を評価し、1 つでも `deny` なら全体を `deny` とする。deny の文面は deny した target すべてを列挙する (`apply_patch` の 1 件目だけを示さない)。

**Codex 側と人の書き込み**: Codex の hook が deny とメッセージを返せるかは RP §5 の宿題 (実測が先) であり、本書で対称・非対称を決めない。人が直接置いた file は git の pre-commit (`scripts/git-hooks/`) が、staged の追加 (`A` と rename の移動先) を同じ `evaluatePlacementWrites` に渡して判定する。判定の関数は 1 つで、入口だけが 3 つ (Claude hook、Codex hook、pre-commit) になる。

## 3. (b) registry とのずれの報告 (doctor)

- doctor の check は、RP §6 の `file-placement` scope の `misplaced` だけを、本書が最初に実装する。`unreferenced` と `duplicate` は本書の範囲外で、出力の形 (`kind`) を足せるように `kind` を閉じた列挙にする。
- 入力は、追跡されている file の一覧 (`git ls-files`、working tree の untracked と ignore 対象を含めない) と registry の port である。各 file を port で判定し、`unplaced` を `misplaced` として報告する。`outside-governed` と `placed` は報告しない。
- **fail-close にしない。** check の結果は常に `ok: true` とし、ずれはメッセージ (`file-placement - warning: misplaced:<path>`) に書く。ずれが 0 件でも何件でも、doctor の終了コードを変えない。registry が読めないときも `ok: true` で、メッセージに `file-placement - warning: registry-unavailable` を書く (読めないことを「ずれ 0 件」として報告しない)。
- 件数は、全件の一覧と別に `misplaced=<N>` として 1 行で出す (SessionStart の digest が件数だけを使う、RP §6)。一覧は path の辞書順で、同じ入力から同じ bytes になる。
- 既存の `runtime-state-location` (`.ut-tdd` の入れ子の誤配置) は変えない。`file-placement` が一般化して置き換えるのは、本書の後の別の PR とする。

## 4. (d) 旧 path の不在と非参照

**入力**

- `moveTable`: RP §4.1 の移動表 (検証済みであること。形式と規則 1〜7 の検証は codemod 側の責務で、本書は再検証しない)。
- `tree`: 版上げ後の tree を読む口 (`TreeReaderPort`)。`listFiles() => readonly string[]` (追跡された file の path。`git ls-tree -r` 相当) と `readText(path: string) => string | null` (テキストでない blob は `null`)。working tree を読まない。
- `excludedPrefixes`: 参照を数えない領域 (過去の時点の記録)。**既定値を持たず、呼び出し側が渡す。** 切り替えの PR は、codemod の設計文書 (`restructure-codemod.md` §4 の除外の表) の集合を渡す。本書が除外の表の複製を持たない (表の第 2 の正本を作らない)。
- `keepOccurrences`: 旧 path がそのまま残ってよい出現 (`{ path, text }` の列。codemod の解決表の `keep` と同じもの。移動表の例示を書いた設計文書自身など)。空でよい。

**判定**

- **不在** (path の検査): `kind: file` の `from` は、`listFiles()` に無い。`kind: dir` の `from` は、`from + "/"` で始まる path が `listFiles()` に 1 件も無い (空の dir は git に載らないので、tree に無ければ不在)。
- **非参照** (内容の検査): `excludedPrefixes` の下ではない、テキストの file すべてで、`from` の path が **path の境界で区切られた形** で現れない。境界は、直前が path の文字 (英数字・`_`・`-`・`.`・`/`・`\`) でなく、直後が「path の文字、ただし `/` と `\` を除く」でないことである。直後の `/` と `\` は子孫の区切りであり、境界として扱って現れに数える (`xdocs/templates/prompts`、`docs/templates/promptsx`、`docs/templates/prompts-b` は数えず、`docs/templates/prompts/a.md`、`docs/templates/prompts\a.md` は数える)。
- 移動先の path の中に旧 path を含む出現 (例: `from` が `src/a`、`to` が `product/engine/src/a`) は、移動先の出現として数え、旧 path の残存に数えない (移動先の出現の範囲と重なる出現は除く)。
- `keepOccurrences` と一致する出現 (path と text が両方一致) は残存に数えない。一致しない出現は、その 1 件ごとに残存として報告する。`keep` を除外の抜け道にしない (除外の領域は `excludedPrefixes` だけが表す)。
- 結果は `{ ok, absentFailures, referenceFailures }` で、`absentFailures` は残っている `from` と `kind`、`referenceFailures` は `{ from, path, offset, text }` の列 (path・offset の順)。両方が空のときだけ `ok: true`。1 件でも残れば `ok: false` で、切り替えの記録を「成功」にしない。
- この検査は、codemod の走査と書き換えの module を import しない (独立した検査、`restructure-codemod.md` §9 の独立した参照検査の 6 と同じ考え方。2 つの実装が同じ漏れを共有しない)。
- 同じ関数を、consumer の版上げの後の tree (導入先) にも使える (入力が tree と移動表だけであるため)。consumer の版上げの canary 受入 (c) は canary.16 が持つ。

## 5. (f) 新 path の設計保護

設計保護 gate (`dev/docs/design/harness/L6-function-design/design-protection-diff-gate.md`) の判定本体 (`checkDesignProtection`、`classifyPullRequestChanges`) は、すでに `paths = { implementation, protected }` を引数に取れる (U-DPROT-028)。置き場の定数は `IMPLEMENTATION_PATH_PREFIXES` / `PROTECTED_PATH_PREFIXES` の 1 か所で、`dev/docs/governance/repository-structure.md` §3.1 の 2 つの表にある論理 root と集合として一致させる (U-DPROT-027)。dual-root 中の旧・新 candidate は #2754 の同じ `dualRootDirs` が展開し、本書で別実装を作らない。本書は既存 gate と candidate 展開を **再利用し、複製しない**。足すのは、移動表から移動後の値を導く部分と、切替時の readiness 呼出しだけである。

- `derivePostMovePaths` は、現在の `paths` の各 prefix P (末尾が `/` の dir) を、`from` と `to` の両方を見て、移動表の move で写す。通常の結果は prefix の集合である (1 つの P が複数の prefix に写ってよい)。保護 prefix の file-level split を許す場合は、prefix とその下に含める正確な file target 集合を一緒に返し、readiness が集合の過不足を検査する。
  - move の `from + "/"` が P と一致する (P 自体が動く): P を `to + "/"` に置き換える。
  - P が `from + "/"` の下 (`from` の子孫の dir) にある: 子孫の部分を保って `to` の下へ写す。
  - move の `from` が P の下にあり、`to` も P の下 (P の中での改名。例: 層番号の付け替え): P は変えない。
  - `kind: dir` の move の `from` が P の下で、`to` が P の外: `to + "/"` を結果に足す。複数の move が別々の行き先を持つ (P の分割) ときは、すべての `to + "/"` を足す。P 自体は、P の中に残る move (上の P の中での改名) が 1 件以上あるときだけ結果に残す。表に無い file が P の下に残るか否かは表から分からないので、ここでは判定せず、`checkPostMoveProtectionReady` の条件 4 で許可集合と完全照合する。P を保持した場合、旧 root の残留に許されるのは transitional rows の exact set だけである。root 内改名後の file も旧 root に残るため、条件 4 は `old_prefix_populated` で拒否する。対応 oracle は 051。**既知の未達**: 現行実装は test-design root 外の move を先に分離するため、root 外 `kind: dir` move と root 内改名が同じ表にある場合に P を保持しない。設計契約は P 保持を要求する。両方の move が同時にある gate fixture で P の保持と readiness 結果を検証するまで未達とする。
  - どの move にも触れない: そのまま残す。
  - `kind: file` の move の `from` が P の下で `to` が P の外: 一般の移動先や任意の共通祖先へ拡張せず、保護対象 `docs/test-design/` の全 file target が L4 `repository-placement.md` §4 の既定 root `dev/docs/test-design/` の下にある場合に限り、この root を保護 prefix として返す。同時に、その prefix の保護 membership として全 target file path を返す。1 件でも他 root へ出る場合は `prefix_split` とする。`checkPostMoveProtectionReady` は旧 prefix の追跡 file 集合が登録済みの経過措置 path 集合と完全一致することを検査し、登録済み path は許容しつつ未許可残留を拒否する。別途、移動後の追跡 file のうちこの新 root の下にある集合が target 集合と完全一致することを検査し、欠落・余剰・同居 file を拒否する。これで `dev/docs/` や `dev/` のような祖先 prefix への拡張を許さない。P の中の file の改名は P を変えない。
  - root 外 `kind: dir` move の target は同じ既定 candidate の下で `protectedDirectoryTargets` として保護する。`protectedMovedFiles` は全 repository の tracked file 集合ではなく、旧 `docs/test-design/` root から外へ移る file move の target と、trusted base の `trustedBaseFiles` に含まれる directory source subtree の各 file を move 先へ写して得る、独立した期待集合である。directory target のみの場合は、各 target 下の tracked file 集合とこの期待集合から同じ prefix で抽出した集合を exact 比較し、欠落・余剰を `protected_file_membership_mismatch` にする。`protectedFileTargets` と directory target が混在する場合は、directory ごとの比較ではなく、`dev/docs/test-design/` root 全体の tracked file 集合を `protectedMovedFiles` 全体と exact 比較する。省略時、file target のみなら `protectedFileTargets` を期待集合に使い、directory target があれば期待集合を空とするため、実 file があれば membership mismatch、無ければ既導出 prefix の `prefix_empty` で拒否する (oracle 052)。
  - 実の移動表 (層番号の改名が P の中、`src/` が `product/kernel/` `product/engine/` `dev/release/` へ分かれる) をそのまま渡せる。
- **設計 (保護 path) の編集は、移動後の path で拒否される**: 写した値を `checkDesignProtection` の `paths` に渡すと、実装 PR が新しい保護 path の既存 file を変更・削除・rename したとき `protected-modified` などで拒否される。旧 logical root に残る登録済み transitional files は移行中も dual-root candidate として保護し、それ以外の旧 root 残留は readiness で拒否する。
- **整合の検査** `checkPostMoveProtectionReady` は、導いた値が次の 5 つを満たすことを確かめる。§3.1 の表と定数は論理 root の正本として維持し、新 root は `dualRootDirs` が導く candidate として照合する。
  1. `derived.sourcePaths` が `repository-structure.md` §3.1 の 2 つの表と集合として一致する (表を読めないときは失敗し、空集合同士の一致にしない。U-DPROT-027 と同じ)。
  2. `docs/test-design/` の protected target だけは、その論理 root の `dualRootDirs` candidate に含まれることを確かめる。implementation prefix (`src/` など) の分割先はこの docs-root 照合に混ぜず、既存の導出規則で扱う。実装は gate と同じ helper を呼び、dual-root の写像規則を複製しない。
  3. 導いた各 post-move prefix の下に、版上げ後の trusted expected tree で追跡された対象 file が 1 件以上ある (U-DPROT-030 と同じ)。許可された transitional files はこの target membership に含めず、旧 logical root 側で条件 4 により照合する。
  4. 旧 logical root の追跡 file 集合が、正本の transitional placement rows から得る許可集合と完全一致する。`docs/test-design/` では O-07 の `TRN-013` / `TRN-014` の両方の正確な path だけを許し、両方が登録中は旧 root も gate の dual-root candidate として保護する。その他の残留は `old_prefix_populated`、許可行と実体の不足・余剰（片方欠落を含む）は `old_prefix_transitional_mismatch` で拒否する。該当 rows が退役した後は許可集合が空になり、旧 prefix も空でなければならない。
  5. file-level split で導いた `dev/docs/test-design/` の下にある追跡 file 集合が、移動対象の file target 集合と完全一致する。TRN-013/014 はこの新 root target 集合に含めず旧 logical root のみに残す。欠落・余剰・重複・同居 file は `protected_file_membership_mismatch` で拒否する。
- **本番の呼出し点と保護時期**: 通常の CI `design-protection` step (`node src/cli.ts github design-protection`) が使う `checkDesignProtection` の pin 経路、すなわち `evaluateRestructureMove` は、trusted codemod expected tree を作った後、再編移動を合格させる前に `derivePostMovePaths` と `checkPostMoveProtectionReady` を呼ぶ。`moveTable` は同じ検証済み pin から取り、`trackedFiles` と `structureDoc` はその expected tree から読み、logical roots の candidate set は gate と同じ `dualRootDirs` から得る。許可する残留 rows は同じ tree 状態に対応する `TRANSITIONAL_PLACEMENT_ROWS` から渡す。pre-cutover は現行保護 root と pin による old→target 対応を保持し、readiness が target membership と旧 root の許可残留だけを証明する。切替中は設計保護 gate の dual-root 契約で旧・新 root の双方を保護する。post-cutover も同じ CI step を継続し、新 root が標準 gate の保護対象に残ることを確かめる。readiness 不合格時に pin の移動を合格扱いしない。
- **readiness を要求する対象 (本番切替) と部分移動の区別**: `checkPostMoveProtectionReady` を全 pin に要求するのではない。要求するのは次の 2 種の pin である。(1) **本番切替の pin**: pin の実際の移動元集合 (各 move の `(from, kind)` の集合) が、本番移動元集合と一致する pin。本番移動元集合は、信頼できる base の正本の本番移動表 (t0) から展開して得る。(2) **test-design 移動を含む pin**: 部分移動でも、`docs/test-design/` の下の file を同 root の外へ移すものを 1 件でも含む pin (下記)。本番移動表は `src/schema/file-placement-table.ts` の表である (`docs/test-design/` の file 単位の移動と `src/` の分割を含む)。`RestructureMovePin` は `schema_version` / `base_commit` / `moves` だけを持ち、本番表の行との対応を持たないので、同一性は行の対応では決められない。pin が少ない行で書かれていても、展開後の移動元集合が本番と等しければ本番切替である (行の単純な増減は、展開後の移動元集合を変えるときだけ部分移動を意味する)。この pin は §5 の上記すべて (derive、readiness の 1〜5、readiness 不合格時の不合格) を満たさなければならず、1 件でも `prefix_split` なら合格させない。
  - **部分移動の pin** (移動表が本番移動表と異なるもの。例: `docs/design/harness/x.md` → `design/harness/x.md`、`src/a.ts` → `product/a.ts` の系統) は、従来の U-DPROT の成功契約のままとする。すなわち pin による old→target の対応保護と tree 比較 (`evaluateRestructureMove` の expected tree との照合) を維持し、`derivePostMovePaths` / `checkPostMoveProtectionReady` の結果 (`prefix_split` を含む) を合否の条件にしない。これらは現行の導出では `prefix_split` になるが、従来どおり合格する (U-DPROT の既存 test と CANDIDATE-U-PLACEGUARD の 036〜040、045 の成功例を変えない)。
  - **test-design 移動の例外**: 部分移動でも、`docs/test-design/` の下の file を同 root の外へ移す move (改名や root 内の移動は含まない) を 1 件でも含む pin は §5 の readiness を必須とする。部分移動が §5 を免除されるのは、そのような test-design 移動を含まないときだけである。したがって行の追加・除外で本番切替でなくなっても、test-design 移動を含む限り無条件には免除されない。
  - 本番切替かどうかは、**検査 (derive / readiness) の結果に依存せず**、pin の実際の移動元集合 `(from, kind)` と、信頼できる t0 から展開した本番移動元集合との比較だけで決める。移動先 `to` は比較の鍵に含めない。移動元集合が等しければ、移動先を変えても (readiness を失敗させる内容でも) 本番切替である。呼び出し側の自己申告や path の名前では決めない。t0 を復元できないなど同一性を確立できないときは本番切替として扱い (fail-close)、readiness を要求する。
- 現在の `paths` と導いた値が等しい (移動が判定 path と保護 path に触れない) 場合は、変更なしで成功する。

## 6. 実装の置き場

置き場は実装の PR が決めてよい。本書の提案は次のとおりである。いずれも新しい module を作り、`src/github/design-protection.ts` の定数と判定本体を変更しない。

| module (提案) | 関数 |
|---|---|
| `src/placement/placement-guard.ts` | `evaluatePlacementWrite`、`evaluatePlacementWrites` |
| `src/placement/placement-drift.ts` | `reportPlacementDrift`、doctor の `checkFilePlacement` |
| `src/placement/old-path-absence.ts` | `checkOldPathsAbsent` |
| `src/placement/post-move-protection.ts` | `derivePostMovePaths`、`checkPostMoveProtectionReady` |

- 各 file は 500 行以下とする。code-size の baseline に新しい entry を足さない。
- hook (`.claude/hooks/work-guard.ts`) への組み込みと doctor の check の登録は、Green の PR で行う。Red の PR は、純関数の契約を test で固定するだけで、hook と settings を変えない。

## 7. 設計判断の記録

1. **registry の port だけに依存する** (§1)。理由: registry の実装 (RP §4) と層の registry (#2338) が別の Issue で進んでおり、本書が置き場所の表を持つと第 2 の正本になる (RP §9 判断 3)。port は 1 本 (`classify`) に絞り、registry 側の形の変更が本書に波及しないようにした。
2. **guard の判定は純関数、hook は I/O だけ** (§2)。理由: 既存の `evaluateWorkGuard` と同じ分け方であり、hook の fail-open (検証不能なら通す) を保ったまま、判定を unit test できる。
3. **doctor は常に `ok: true`** (§3)。理由: AC-083 (b) が「fail-close にはしない」と定めている。RP §9 判断 2 の「最初は報告だけ」とも一致する。ずれの件数が誤配置の発生率の計測になる。
4. **(d) は除外を呼び出し側に渡す** (§4)。理由: 除外の表は codemod の契約 (`restructure-codemod.md` §4) が持つ。本書に複製すると、2 か所の表が drift する。
5. **(f) は gate を再利用し、移動表から導く関数だけを足す** (§5)。理由: U-DPROT-027〜030 がすでに単一定義点・別構成の判定・空の prefix の検出を契約している。判定の本体を複製すると、gate と本書で結果が食い違う。
6. **from と to の両方で分類する** (§5)。理由: 実の移動表は P の中の改名 (層番号) と、P の複数の行き先への分割 (`src/`) を含むので、from だけで失敗にすると実の表を渡せない。dir の prefix に写せない file の流出だけを `prefix_split` で止める。
7. **test-design の file-level split は正本の root と完全 membership が一致するときだけ許す** (§5)。理由: production r2 move table は `docs/test-design/` の file を複数の層別 directory に移すが、全 target は既定 root `dev/docs/test-design/` の下にあり、root 内へ別用途の file を同居させない。任意の共通祖先へ保護を広げず、完全な file 集合照合で residual と over-protection を拒否する。

## 8. 関数契約 (DbC)

pre・post・invariant・oracle は凍結した契約である。関数名と型名は、実装の PR が変えてよい (変えたときは、対応を PR の本文に書く)。oracle は対の L7 の番号を示す。

| 関数 | pre | post | invariant | oracle |
|---|---|---|---|---|
| `evaluatePlacementWrite(input: { targetPath: string; targetExists: boolean; registry: PlacementRegistryPort; overrideReason: string \| null }) => PlacementWriteDecision` | `targetPath` は repo 相対で、`/` 区切りに正規化済み (呼び出し側が `normalizeRepoRelative` を通す) | `deny` は「新しい file」かつ `unplaced` かつ override が無いときだけ。`deny` の `message` は `targetPath` と `suggestedPaths` の全件を含む。`pass` の `reason` は §2 の規則 1〜6 のどれか 1 つ | 純関数。file system・環境変数・時刻を読まない。`registry` が投げた例外は `registry-unavailable` の `pass` にして外へ出さない。同じ入力から同じ結果 | CANDIDATE-U-PLACEGUARD-001〜008 |
| `evaluatePlacementWrites(input: { targets: readonly { targetPath: string; targetExists: boolean }[]; registry: PlacementRegistryPort; overrideReason: string \| null }) => PlacementWritesDecision` | 各 target が上の pre を満たす | どれか 1 つが `deny` なら全体が `deny` で、`message` が `deny` したすべての target を列挙する。target が 0 件なら `pass` (`no-target`)。重複した target は 1 つにまとめる | 入力の順序で結果の列挙が変わらない (path の辞書順) | CANDIDATE-U-PLACEGUARD-009〜010 |
| `reportPlacementDrift(input: { trackedFiles: readonly string[]; registry: PlacementRegistryPort }) => PlacementDriftReport` | `trackedFiles` は `git ls-files` 相当で、重複が無い | `findings` は `unplaced` の file だけを `{ kind: "misplaced", path, suggestedPaths }` で、path の辞書順に返す。`registryAvailable` は port が全件で例外なく動いたときだけ真 | `trackedFiles` に無い path を報告しない。同じ入力から同じ結果 | CANDIDATE-U-PLACEGUARD-011〜013 |
| `checkFilePlacement(input: { trackedFiles: readonly string[]; registry: PlacementRegistryPort }) => LintResult` | 同上 | 常に `ok: true`。ずれが 1 件以上なら、`file-placement - warning: misplaced:<path>` を 1 件ごとと `file-placement - misplaced=<N>` を含む。registry が読めないなら `file-placement - warning: registry-unavailable`。0 件なら `file-placement - OK (misplaced=0)` | doctor の終了コードを変えない (`ok` は決して `false` にならない) | CANDIDATE-U-PLACEGUARD-014〜016 |
| `checkOldPathsAbsent(input: { moveTable: MoveTable; tree: TreeReaderPort; excludedPrefixes: readonly string[]; keepOccurrences: readonly { path: string; text: string }[] }) => OldPathAbsenceResult` | `moveTable` は RP §4.1 の検証に合格している。`excludedPrefixes` は呼び出し側が渡す (既定値なし) | `ok` は `absentFailures` と `referenceFailures` が両方空のときだけ真。`referenceFailures` は除外と `keepOccurrences` の外の出現だけで、`from` ごとに path・offset の順に並ぶ | working tree と codemod の走査・書き換えの module を読まない・import しない。除外の既定値を持たない | CANDIDATE-U-PLACEGUARD-017〜024 |
| `derivePostMovePaths(input: { current: DesignProtectionPaths; moveTable: MoveTable }) => DerivedPostMovePaths` | `moveTable` は検証済み。`current` は `repository-structure.md` の論理 root 値で、prefix は末尾が `/` | 成功なら `sourcePaths`、post-move `implementation` / `protected` prefixes、許可した file-level split の exact `protectedFileTargets`、および root 外へ移る test-design directory の `protectedDirectoryTargets` を返す。file target が既定 candidate 外なら `{ ok: false, code: "prefix_split", prefix: "docs/test-design/" }` で失敗し、部分的な値を返さない | `current` を変更しない。同じ入力から同じ結果 | CANDIDATE-U-PLACEGUARD-025〜030、038〜043、051〜052 |
| `checkPostMoveProtectionReady(input: { derived: DerivedPostMovePathsSuccess; dualRootPaths: DesignProtectionPaths; transitionalRows: readonly TransitionalPlacementRow[]; structureDoc: string; trackedFiles: readonly string[]; oldPrefixes: readonly string[]; protectedMovedFiles?: readonly string[] }) => PostMoveProtectionReadiness` | `derived` は成功値 (`protectedFileTargets` / `protectedDirectoryTargets` を含む)。`dualRootPaths` は gate と同じ `dualRootDirs` の出力、`transitionalRows` は正本 `TRANSITIONAL_PLACEMENT_ROWS` から得る。tree 入力は trusted expected tree。`protectedMovedFiles` は trusted base `trustedBaseFiles` と move table から独立計算した、test-design root 外移動の期待 target 集合 | `ok` は §5 の 1〜5 がすべて成り立つときだけ真。失敗は `{ code: "structure_table_mismatch" \| "prefix_empty" \| "old_prefix_populated" \| "old_prefix_transitional_mismatch" \| "protected_file_membership_mismatch", prefix }` で返す。test-design file/directory target が `dualRootDirs` candidate 外なら `structure_table_mismatch` で停止する | raw logical roots は §3.1 表と集合一致。新 target candidates は既存 `dualRootDirs` と照合し、transitional residual と moved target は別々の exact set で検証する。working tree を読まない | CANDIDATE-U-PLACEGUARD-031〜035、040〜046、051〜052 |
| 組み合わせ (CI `design-protection` → `checkDesignProtection` → pin があるとき `evaluateRestructureMove`; readiness は本番切替 pin または `docs/test-design/` の file を root 外へ移す部分 pin に要求する。oracle 044〜052) | `evaluateRestructureMove` は trusted expected tree を生成し、検証済み pin の move table を使う | 本番切替 pin と test-design root 外移動を含む部分 pin は、再編移動を合格させる前に post-move readiness を実行する。それ以外の部分 pin は従来の old→target 対応と tree 比較を維持する。pre-cutover は既存 old→target mapping、cutover 中は dual-root gate、post-cutover は標準 gate の新 root によって保護を続け、readiness failure があれば対象 pin の restructure move を合格にしない。derive が `{code: "prefix_split", prefix}` を返すと gate finding は `{code: "restructure-readiness-failed", path: prefix, detail: "prefix_split"}` になる | readiness は trusted expected tree の `structureDoc` / tracked file と正本 placement registry rows のみを使う。既存 CI gate を省略しない。本番切替の判別は trusted t0 から得る固定 production move source set `(from, kind)` で行い、pin の `to` や検査結果から推定しない | CANDIDATE-U-PLACEGUARD-044〜052 |

---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_doctor_test_design_naming_root
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-doctor-test-design-naming-root-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-18
issue: 2843
---

> **L6 contract marker**: `checkTestDesignNaming(repoRoot, options?) => { messages: string[]; ok: boolean }` は既存の doctor check 名と registration を保ち、配置段階を一意に解決してから既存の `loadTestDesignDocs(repoRoot)`・`loadTestDesignLayerSets(repoRoot)`・`analyzeTestDesignNaming(docs, layers, options)` を呼ぶ。
> pre: `repoRoot` は checkout root で、root pair marker が検査可能。`options` は省略または既存 `TestDesignNamingOptions`。
> post: 一意な配置 pair だけを同じ base root で読み、`{ ok, messages }` を返す。pair 欠落・混在・unreadable・analyzer violation は `ok:false`。
> invariant: 通常運用で件数を固定せず、registry と docs の間で root fallback しない。④-C/DではT0由来 `expectedChecked`、#2339残留照合、別familyが出す④-Bの独立 path 多重集合一致の全てが必要。
> oracle: 対の L7 文書の `CANDIDATE-U-TDNROOT-001`〜`019` が固定する (未昇格候補)。

# doctor `test-design-naming` の配置 root 配線 — 関数設計 (Issue #2843、#2807 / #2833)

## 1. 目的と範囲

`check-definition-groups.ts` は現在 `deps.repoRoot` を `checkTestDesignNaming` に渡す。再編前はその root から旧 `docs/` を読み、再編後は配置 resolver が loader 用 root を `dev/` に選び、その root 内の `docs/test-design/harness/` と `dev/docs/process/vmodel-layer-registry.yaml` を同時に読む必要がある。`dev/` は loader に渡す root であり、内部 path に `dev/dev/` を重ねない。片方を別 root から補うと、異なる配置段階の文書と registry が混ざり、0 件や誤った許可層でも成功し得る。

本書は test-design-naming doctor check の root 選択と再編受入の期待照合だけを定める。既存 lint の命名・coverage 判定、doctor check 名・通常 profile、他の doctor check の root は変えない。新しい設定、状態台帳、profile、移動表は設けない。

target 配置は、#2412/#2844 の TPR-079 が本番 target placement rows に実装され、旧 `dev/docs/process/` の TRN-016 が退役した後だけ有効とする。TPR-079 の移動元・target が凍結 move table に入り、TRN-016 が `TRANSITIONAL_PLACEMENT_ROWS` から除かれていなければ、target pair は未準備として fail-close する。現行 rows は `dev/docs/process/` を移動しないため、その状態を target fixture の成功条件に使わない。

## 2. 既存契約との境界

| 既存正本 / API | 本書での扱い |
| --- | --- |
| #2807 の L6/L7 `test-design-naming` ペア | 命名、許可層、coverage、列挙、load failure の契約を維持する。本書は配置 root の doctor wiring に限る |
| `resolveVModelRoots(repoRoot)` (`src/shared/design-root.ts`) | 既存の配置段階候補を得るため使う。候補の存在確認だけで fallback を許す用途には使わず、§3 の完全な root pair 検証と併用する |
| `loadTestDesignDocs` / `loadTestDesignLayerSets` / `analyzeTestDesignNaming` (`src/lint/test-design-naming.ts`) | 既存 API を選択済み base root に対して使う。registry と Markdown を別 root から読み合わせない |
| `TestDesignNamingOptions.expectedChecked` | 既存 analyzer の任意照合値。④-C/D受入時に呼び出し引数で一時的に渡し、通常 doctor 用の設定や永続状態にはしない |
| #2339 `placement-guard.md` §5 と `TRANSITIONAL_PLACEMENT_ROWS` | 旧 logical root の残留集合、および `TRN-013` / `TRN-014` の完全一致の正本。本書は path やmembership規則を複製しない |
| #2237 `restructure-codemod.md` / #2238 期待 tree | 承認 move table、T0、codemod 出力、expected tree / exact tree hash の正本。これらは独立 path 多重集合 verifier の実装ではない |
| #2238 `restructure-codemod.md` §9 検査4 | exact `H_move` における新規 `test-design-naming` finding と T0 から導く期待違反集合 D の照合。D は④-C/Dで許されるものではなく、その検査段階・exact head に限る |
| #2811 PR body (未合流) | ④-Bを④-A出口と④-C入口で実行し、比較機構は別 family が定義する提案。本repoに実装済みcheckerは存在しない。control c7833363717により#2843 doctor実装はClaude、④-B比較はCodex担当。未実装中は④-A/④-C受入を完了扱いしない |

`check-definition-groups.ts` の `test-design-naming` 登録を維持し、この check だけに選択済み配置 root を渡す。他の定義は引き続き `deps.repoRoot` を使う。

## 3. 配置段階と root pair の選択

配置段階は既存 `resolveVModelRoots(repoRoot).testDesignRoot` を候補選択に使い、次の必須資産を照合する。

| 段階 | test-design root | registry |
| --- | --- | --- |
| 旧配置 | `<repoRoot>/docs/test-design/harness/` | `<repoRoot>` 基準の `docs` 配下の `process/vmodel-layer-registry.yaml` |
| 目標配置 (TPR-079実装後) | `<repoRoot>/dev/docs/test-design/harness/` | TPR-079 の target path (現在の案: `<repoRoot>` 基準の `dev/docs` 配下の `process/vmodel-layer-registry.yaml`) |

旧配置の選択は、旧 pair の directory と registry file が両方あり、target側に marker が無い場合に限る。target pair は TPR-079 が有効で TRN-016 が退役済みのときだけ候補にする。再編中は旧 `docs/test-design/harness/` directory が残っていても、それだけで旧配置の marker とみなさない。旧 registry は TPR-079 の移動元として扱い、旧 root の registry は target mode と混ぜない。旧 test-design root の実 file が active `TRANSITIONAL_PLACEMENT_ROWS` のうち当該 root 配下にある正確な path だけで構成される場合、その root は target 配置に付随する経過措置残留として許す。現行 O-07 rows は `TRN-013` と `TRN-014`。この残留は旧配置の文書として読まず、target の `checked` / coverage に加えない。

`TRANSITIONAL_PLACEMENT_ROWS` と T0 から期待残留を作り、#2339 `checkPostMoveProtectionReady` の条件4で実体と完全一致を検証する。再編④-C/Dでは、期待残留は承認T0に存在し移動表後も残る登録済み path の多重集合である。旧 root が無いときの実残留は空として比較し、T0 が必要とする TRN path の欠落を検出する。旧 root がある場合も、片方のTRN欠落・余計な残留は `old_prefix_transitional_mismatch` / `old_prefix_populated` により失敗する。

target pair が配置候補または選択結果となった場合、TPR-079未実装/TRN-016現役、target pair と旧registryの混在、target pair の一部欠落、target root の欠落、不明・類似basenameの旧残留、旧現役文書、保護対象の読取不能、resolver候補と完全pairの不一致はfail-closeとする。旧残留の未知pathや読取不能はdoctor自身が `ok:false` と識別可能な `tdn.root_layout_residual_invalid` / `tdn.root_layout_residual_unreadable` を返す。通常の旧配置は現行TRN-016を含む現行placement rowsに従って選択・検査し、これらtarget-mode条件で拒否しない。通常doctorはT0や凍結move tableを要求せず、配置段階の選択にだけ現行配置定義とpair markerを使う。④-C/D受入時に限り、旧rootの状態がtarget-onlyかTRN付きかを区別し、T0由来の期待残留と完全一致させる。片方の読み込み失敗を他方で補わない。`resolveVModelRoots` の first-existing fallback だけを root の証明として扱わない。

配置解決失敗は `checkTestDesignNaming` の `ok: false` と識別可能な violation message にする。選択後も `loadTestDesignDocs` の `tdn.root_missing`、`loadTestDesignLayerSets` の `tdn.registry_unreadable`、analyzer の `tdn.zero_targets` 等をそのまま失敗として返す。空の読み込みを pass に変換しない。

## 4. 通常 doctor と再編受入

- 通常運用では配置段階で選択した root 内の既存 Markdown を列挙し、既存の命名・registry 検査を行う。通常の新規追加・退役を妨げる固定 `expectedChecked` は渡さない。実行時の `checked` は読み込まれた対象数 (既存の命名 allowlist を除く) として報告する。
- `check-definition-groups.ts` の通常登録は既存どおり `deps.repoRoot` を受け、migration context を持たない。④-C/Dの受入呼び出しは同じ `checkTestDesignNaming` に一時的な `expectedChecked` option を渡して analyzer に転送する。新しい CLI flag、doctor setting、台帳には保存しない。
- target mode の受入入力には、#2412/#2844 TPR-079 が本番 placement rows と凍結 move table に反映済みで、TRN-016 が退役済みであることを含める。この前提がない間、target fixture は成功例でなく未準備として拒否する。
- ④-C/D の exact-head 受入では、承認済み T0 と凍結 move table から既存 migration oracle が導く full `test-design-naming` checked set を使い、既存 analyzer の `options.expectedChecked` に照合する期待件数を渡す。期待値は T0 の追跡 source path と移動表写像から導出し、設計本文の定数・HEAD 現物の件数・新規台帳を使わない。既存 allowlist は checker の規則だけを適用し、独自の除外一覧を作らない。
- 同じ④-C/D受入で、T0にある `TRANSITIONAL_PLACEMENT_ROWS` 該当 path のうち移動後も残す必要のある残留集合を `checkPostMoveProtectionReady` 条件4で完全照合する。root が消えた場合も期待残留が空でなければ fail し、現TRN行だけが残る場合はその全件一致を確かめる。TRN残留は target `checked` 件数および④-Bのtarget path multisetから除く。
- ④-B は別familyの独立検査として④-A出口と④-C入口でそれぞれ実行する (#2811 PR body、未合流)。このrepoには比較器も既存の実行主体もないため、以下を別familyの受入契約として定義し、その実装・合流までは④-A/④-Cを完了と判定しない。
- 独立検査の入力は承認済みT0 tree、凍結move tableとdigest、#2238 expected-treeの識別子、checkpoint (`4A-exit` または `4C-entry`)、検査するexact HEADである。期待target multisetはT0の追跡対象source pathに凍結表を適用して導出し、actual multisetはそのHEADのtarget rootを再帰列挙して導出する。旧root残留multisetは別欄とし、#2339 readiness結果と照合する。出力はcheckpoint/HEAD/T0/table digest/expected-tree識別子を束縛したexpected/actual pathと各pathのcount、missing/extra/duplicate tuples、およびpass/failを含む。binding不一致、列挙不能、重複、missing、extraのいずれもfail。単なる総数一致やSet化は不可。
- ④-Bの出力は各checkpointのexact HEADに束縛し、別HEADへの再利用を拒否する。`checkTestDesignNaming`自身はroot選択と既存analyzer/expectedCheckedを担当し、source scanner・move-table reader・独自path台帳・④-B比較を追加しない。通常doctorはT0や移動表に依存しない。
- `restructure-codemod.md` §9 検査4の D は④-C開始前の `H_move` において期待される命名 finding 集合で、T0・凍結表・exact HEADに束縛して照合する。この段階ではdoctor `ok:false` が期待され得るが、Dと完全一致した場合だけ検査4を通過する。最終 `H_final` では rename/fix 後の D は空でなければならず、doctor `ok:true`、T0由来 `expectedChecked` 一致、#2339残留完全一致、④-Bの `4C-entry` 出力passを全て満たす。`H_move` のD照合結果を最終headへ流用しない。

## 5. 関数契約 (DbC)

| Function | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- |
| root selection inside `checkTestDesignNaming(repoRoot, options?)` | repoRoot は存在する checkout。通常はT0/凍結表不要。target時だけTPR-079反映済み/TRN-016退役済みを確認 | 通常旧pair、target-only、target-with-residuals を一意に区別し、docs/registry を同じbase rootから読む。target前提未達や不正layoutは `ok:false` | targetに付随する旧rootは登録済みTRN残留だけ。④-C/Dの残留集合はT0と完全一致し、通常modeにT0依存を持ち込まない | 001〜007、013〜019 |
| existing `loadTestDesignDocs` + `loadTestDesignLayerSets` | §3 で一意に選んだ base root | document entries と registry-derived layers を既存形式で返す | 二つの loader は同じ base root を使い、TRN旧残留をtarget docs扱いせず、空・unreadable は fail-close | 001〜007、013〜018 |
| existing `analyzeTestDesignNaming(docs, layers, options)` | docs/layers は選択済み root 由来。通常は `expectedChecked` 未指定、④-C/D では T0 由来値を指定 | 既存 `{ ok, checked, violations }` | ④-C/D ではcount equality、#2339 residue check、別family④-B verifier passの全てが揃うまで受入不可 | 006〜012、019 |

## 6. 範囲外

- 命名・許可層・coverage の変更 (#2807 の責任)。
- 移動表の作成・修正、T0 承認、④-B 独立検査本体の変更。
- test-design-naming 以外の doctor checks の配置変更、doctor profile や新しい永続設定の追加。

## 7. Oracle

正本は `dev/docs/test-design/harness/L7-unit/L7-doctor-test-design-naming-root-test-design.md` の `CANDIDATE-U-TDNROOT-001`〜`019`。いずれも候補 ID であり、設計文書だけでは実装・受入済みを主張しない。

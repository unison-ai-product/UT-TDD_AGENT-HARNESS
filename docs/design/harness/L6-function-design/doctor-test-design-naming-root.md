---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_doctor_test_design_naming_root
pair_artifact: docs/test-design/harness/L7-doctor-test-design-naming-root-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-18
issue: 2843
---

> **L6 contract marker**: `checkTestDesignNaming(repoRoot, options?) => { messages: string[]; ok: boolean }` は既存の doctor check 名と registration を保ち、配置段階を一意に解決してから既存の `loadTestDesignDocs(repoRoot)`・`loadTestDesignLayerSets(repoRoot)`・`analyzeTestDesignNaming(docs, layers, options)` を呼ぶ。
> pre: `repoRoot` は checkout root で、root pair marker が検査可能。`options` は省略または既存 `TestDesignNamingOptions`。
> post: 一意な配置 pair だけを同じ base root で読み、`{ ok, messages }` を返す。pair 欠落・混在・unreadable・analyzer violation は `ok:false`。
> invariant: 通常運用で件数を固定せず、registry と docs の間で root fallback しない。④-C/DではT0由来 `expectedChecked` と④-Bの独立 path 多重集合一致の両方が必要。
> oracle: 対の L7 文書の `CANDIDATE-U-TDNROOT-001`〜`018` が固定する (未昇格候補)。

# doctor `test-design-naming` の配置 root 配線 — 関数設計 (Issue #2843、#2807 / #2833)

## 1. 目的と範囲

`check-definition-groups.ts` は現在 `deps.repoRoot` を `checkTestDesignNaming` に渡す。再編前はその root から旧 `docs/` を読み、再編後は配置 resolver が loader 用 root を `dev/` に選び、その root 内の `docs/test-design/harness/` と `docs/process/vmodel-layer-registry.yaml` を同時に読む必要がある。`dev/` は loader に渡す root であり、内部 path に `dev/dev/` を重ねない。片方を別 root から補うと、異なる配置段階の文書と registry が混ざり、0 件や誤った許可層でも成功し得る。

本書は test-design-naming doctor check の root 選択と再編受入の期待照合だけを定める。既存 lint の命名・coverage 判定、doctor check 名・通常 profile、他の doctor check の root は変えない。新しい設定、状態台帳、profile、移動表は設けない。

## 2. 既存契約との境界

| 既存正本 / API | 本書での扱い |
| --- | --- |
| #2807 の L6/L7 `test-design-naming` ペア | 命名、許可層、coverage、列挙、load failure の契約を維持する。本書は配置 root の doctor wiring に限る |
| `resolveVModelRoots(repoRoot)` (`src/shared/design-root.ts`) | 既存の配置段階候補を得るため使う。候補の存在確認だけで fallback を許す用途には使わず、§3 の完全な root pair 検証と併用する |
| `loadTestDesignDocs` / `loadTestDesignLayerSets` / `analyzeTestDesignNaming` (`src/lint/test-design-naming.ts`) | 既存 API を選択済み base root に対して使う。registry と Markdown を別 root から読み合わせない |
| `TestDesignNamingOptions.expectedChecked` | 既存 analyzer の任意照合値。④-C/D受入時に呼び出し引数で一時的に渡し、通常 doctor 用の設定や永続状態にはしない |
| #2339 `placement-guard.md` §5 と `TRANSITIONAL_PLACEMENT_ROWS` | 旧 logical root の残留集合、および `TRN-013` / `TRN-014` の完全一致の正本。本書は path やmembership規則を複製しない |
| `restructure-codemod.md` §9 検査3、④-B独立検査、§9 検査4 | T0・承認移動表から導く文書集合と path 写像の唯一の正本。新たな path 台帳や重複 scanner は作らない |

`check-definition-groups.ts` の `test-design-naming` 登録を維持し、この check だけに選択済み配置 root を渡す。他の定義は引き続き `deps.repoRoot` を使う。

## 3. 配置段階と root pair の選択

配置段階は既存 `resolveVModelRoots(repoRoot).testDesignRoot` を候補選択に使い、次の必須資産を照合する。

| 段階 | test-design root | registry |
| --- | --- | --- |
| 旧配置 | `<repoRoot>/docs/test-design/harness/` | `<repoRoot>/docs/process/vmodel-layer-registry.yaml` |
| 目標配置 | `<repoRoot>/dev/docs/test-design/harness/` | `<repoRoot>/dev/docs/process/vmodel-layer-registry.yaml` |

旧配置の選択は、旧 pair の directory と registry file が両方あり、target側に marker が無い場合に限る。target pair は同様に両方必要だが、再編中は旧 `docs/test-design/harness/` directory が残っていても、それを直ちに旧配置の marker とみなさない。旧 registry `<repoRoot>/docs/process/vmodel-layer-registry.yaml` は無く、旧 test-design root の実 file が active `TRANSITIONAL_PLACEMENT_ROWS` のうち当該 root 配下にある正確な path だけで構成される場合、その root は target 配置に付随する経過措置残留として許す。現行 rows は `TRN-013` と `TRN-014`。この残留は旧配置の文書として読まず、target の `checked` / coverage に加えない。

`TRANSITIONAL_PLACEMENT_ROWS` と T0 から期待残留を作り、#2339 `checkPostMoveProtectionReady` の条件4で実体と完全一致を検証する。再編④-C/Dでは、期待残留は承認T0に存在し移動表後も残る登録済み path の多重集合である。旧 root が無いときの実残留は空として比較し、T0 が必要とする TRN path の欠落を検出する。旧 root がある場合も、片方のTRN欠落・余計な残留は `old_prefix_transitional_mismatch` / `old_prefix_populated` により失敗する。

次は全て fail-close とする: 旧 registry と target pair の混在、pair 内の registry 欠落、target root の欠落、不明な/類似 basename の旧残留、旧現役文書、保護対象の読取不能、resolver 候補と完全 pair の不一致。旧 root が無い target-only と、登録済みTRNだけを残す target-with-residuals は別の状態として判定し、④-C/Dではどちらも T0 期待残留との完全一致が必要。片方の読み込み失敗を他方で補わない。`resolveVModelRoots` の first-existing fallback だけを root の証明として扱わない。

配置解決失敗は `checkTestDesignNaming` の `ok: false` と識別可能な violation message にする。選択後も `loadTestDesignDocs` の `tdn.root_missing`、`loadTestDesignLayerSets` の `tdn.registry_unreadable`、analyzer の `tdn.zero_targets` 等をそのまま失敗として返す。空の読み込みを pass に変換しない。

## 4. 通常 doctor と再編受入

- 通常運用では配置段階で選択した root 内の既存 Markdown を列挙し、既存の命名・registry 検査を行う。通常の新規追加・退役を妨げる固定 `expectedChecked` は渡さない。実行時の `checked` は読み込まれた対象数 (既存の命名 allowlist を除く) として報告する。
- `check-definition-groups.ts` の通常登録は既存どおり `deps.repoRoot` を受け、migration context を持たない。④-C/Dの受入呼び出しは同じ `checkTestDesignNaming` に一時的な `expectedChecked` option を渡して analyzer に転送する。新しい CLI flag、doctor setting、台帳には保存しない。
- ④-C/D の exact-head 受入では、承認済み T0 と凍結 move table から既存 migration oracle が導く full `test-design-naming` checked set を使い、既存 analyzer の `options.expectedChecked` に照合する期待件数を渡す。期待値は T0 の追跡 source path と移動表写像から導出し、設計本文の定数・HEAD 現物の件数・新規台帳を使わない。既存 allowlist は checker の規則だけを適用し、独自の除外一覧を作らない。
- 同じ④-C/D受入で、T0にある `TRANSITIONAL_PLACEMENT_ROWS` 該当 path のうち移動後も残す必要のある残留集合を `checkPostMoveProtectionReady` 条件4で完全照合する。root が消えた場合も期待残留が空でなければ fail し、現TRN行だけが残る場合はその全件一致を確かめる。TRN残留は target `checked` 件数および④-Bのtarget path multisetから除く。
- 同じ④-C/D 受入では④-Bの独立 path 多重集合照合も必須とし、count check とANDで判定する。比較対象は T0 の追跡 source path に承認 move table の写像を適用して得る期待 target path 多重集合と、選択した target root の実列挙 path 多重集合である。path と出現回数を比較し、集合化で重複を隠さない。count が一致しても path 多重集合不一致なら受入失敗。
- ④-Bの照合は独立検査の既存 owner に委ねる。本 check は独自の source scanner / move-table reader / path 台帳を追加せず、④-B の不在・失敗を合格扱いしない。通常 doctor は移動表や T0 に依存しない。

## 5. 関数契約 (DbC)

| Function | pre | post | invariant | oracle |
| --- | --- | --- | --- | --- |
| root selection inside `checkTestDesignNaming(repoRoot, options?)` | repoRoot は存在する checkout。root pair とTRN残留を既存配置表・T0に照らす | 旧 pair、target-only、target-with-residuals を一意に区別し、docs/registry を同じ base root から読む。その他は `ok:false` | targetに付随する旧rootは登録済みTRN残留だけ。④-C/Dの残留集合はT0と完全一致し、fallbackしない | 001〜007、013〜018 |
| existing `loadTestDesignDocs` + `loadTestDesignLayerSets` | §3 で一意に選んだ base root | document entries と registry-derived layers を既存形式で返す | 二つの loader は同じ base root を使い、TRN旧残留をtarget docs扱いせず、空・unreadable は fail-close | 001〜007、013〜018 |
| existing `analyzeTestDesignNaming(docs, layers, options)` | docs/layers は選択済み root 由来。通常は `expectedChecked` 未指定、④-C/D では T0 由来値を指定 | 既存 `{ ok, checked, violations }` | ④-C/D で count equality と④-B multiset equality の両方を満たすまで受入不可 | 006〜012 |

## 6. 範囲外

- 命名・許可層・coverage の変更 (#2807 の責任)。
- 移動表の作成・修正、T0 承認、④-B 独立検査本体の変更。
- test-design-naming 以外の doctor checks の配置変更、doctor profile や新しい永続設定の追加。

## 7. Oracle

正本は `docs/test-design/harness/L7-doctor-test-design-naming-root-test-design.md` の `CANDIDATE-U-TDNROOT-001`〜`018`。いずれも候補 ID であり、設計文書だけでは実装・受入済みを主張しない。

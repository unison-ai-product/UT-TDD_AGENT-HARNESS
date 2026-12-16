---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_trace_gates
pair_artifact: docs/test-design/harness/L7-unit-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 971
---

> **L6 contract marker**: G1-trace / G3-trace の consumer 分岐 (`analyzeConsumerG1Trace(reader) => ConsumerTraceResult` / `analyzeConsumerG3Trace(reader) => ConsumerTraceResult`、出力の形は §8) は unit-test-granularity contract である。DbC pre/post/invariant は §10 にまとめる。oracle の索引は共有の `docs/test-design/harness/L7-unit-test-design.md` (§consumer trace gate) に置き、詳細 (CANDIDATE-U-CTRACE-001〜055、§14 の画面 ID の名前空間は 042〜045、§15 の G3-trace の文書不在時の縮退は 046〜050、§6.3 の範囲展開上限は 051〜055) は `docs/test-design/harness/L7-consumer-trace-gates-test-design.md`、#2440 L3/G2 契約 (056〜059) は専用 pair が固定する。

# consumer trace gate (G1-trace / G3-trace の consumer 分岐) — 関数設計 (issue #971 / #972 / #880)

## 1. 目的

consumer (clean Pack を入れた製品 repo) で `ut-tdd gate G1` / `G3` と doctor の G1/G3 trace check を意味のある検査にする。最終 S7 では PLAN lint CLI を提供しない。
現状には次の 3 つの欠陥がある。

- #971: G1-trace は画面 ID を `(?:PM|HM|GD)-\d{2}` に固定して抽出する (`src/lint/g1-trace.ts` の `screenIds`)。consumer の画面 ID (例: `SC-001`) を読めない。
- #972: G3-trace は harness 専用の `docs/design/harness/L3-functional/business-detail.md` と `nfr-grade.md` を必須として読む (`src/lint/g3-trace.ts` の `loadDocs`)。consumer のテンプレートにはこの文書が無い。G1-trace も harness 専用の `business-requirements.md` / `screen-requirements.md` を必須として読む (`src/lint/g1-trace.ts` の `loadG1TraceDocs`)。
- #880: G1-trace は全集合が空でも `passed=true` を返す (`g1TraceOk` は孤児の件数しか見ない)。

本書は control が決定した方式 (advisor `claude-fable-5-1`、design。A1 / B2 / C1) を関数契約に落とすだけで、方式を変えない。実装は v4 工程 ③ で行う。本 PR は契約だけを freeze する。

## 2. 入口と契約の置き場所

契約は既存の G1/G3 trace helper に置く。public gate と doctor が同じ helper を直接呼び、trace の結果を共有する。最終 S7 では PLAN lint の互換入口を残さない。

| 入口 | 経路 |
|---|---|
| `ut-tdd gate G1` / `G1-TRACE` | `src/gate/static.ts` → `src/lint/g1-trace.ts` の `lintG1Trace(repoRoot)` → trace と layer-pair result の別々の合成 |
| `ut-tdd gate G3` / `G3-TRACE` | `src/gate/static.ts` → `src/lint/g3-trace.ts` の `lintG3Trace(repoRoot)` → trace と layer-pair result の別々の合成 |
| doctor の G1/G3 trace | `src/doctor/process-quality.ts` → 同じ `lintG1Trace(repoRoot)` / `lintG3Trace(repoRoot)` を直接呼ぶ |
| 最終 S7 後の `plan lint --gate G1-trace` / `G3-trace` | PLAN lint CLI と G1/G3 PLAN branch は削除され、互換入口を持たない |

- 分岐 (§3) と trace 読取は各既存 trace helper (`lintG1Trace` / `lintG3Trace`) が担う。public gate と doctor は PLAN lint を経由せず helper を直接呼ぶ。
- public gate の結果は trace helper の結果と layer-pair gate (`evaluateLayerPairGate(..., "L1" | "L3", ...)`) を別々に合成する。doctor は trace helper の結果を直接使い、pair result と合成しない。契約上の一致対象は trace helper の `ok` と `messages` に限り、aggregate の `passed` を trace の `ok` と同値にしない。

## 3. 分岐の規則 (A1)

分岐は design root の layout だけで決める。既存の G9 / G10 の分岐 (`src/gate/static.ts:316`、`:338` の `resolveDesignRoot(repoRoot) === "docs/design/harness"`) と同じ判定を使う。

- `resolveDesignRoot(repoRoot) === "docs/design/harness"` なら **harness 分岐**、それ以外なら **consumer 分岐**。`resolveDesignRoot` は `docs/design/harness` が存在すればそれを優先する (`src/shared/design-root.ts` の `DESIGN_ROOT_CANDIDATES` と `firstExistingRoot`)。
- 分岐は文書の中身・PLAN の有無・profile では決めない。

### 3.1 harness 分岐 (A4 G1 退役境界)

consumer 分岐の導入に伴う変更対象外である点は維持する。ただし A4 (#1168) では PLAN 専用の G1 検査を退役する。残す harness G1 契約は BR / UX / P0 FR と画面の trace だけであり、L3 PLAN の読み込みや `requires` の欠落検査は契約しない。L1→L3 の全件降下は、PLAN を使わない別の検査 (§13、issue #1196) が持つ。G1-trace の PLAN 専用判定を退役した代わりに降下の保証を G1 側へ戻すことはしない。

- G1-trace: screen-requirements §5.1 / §5.3 / §5.5 の BR / UX / P0 FR ↔ 画面 trace、`(?:PM|HM|GD)-\d{2}` の画面 ID。BR / UX 13 件・15 画面・P0 FR 19 件の全件条件は OT-45 R1〜R3 で保持する。PLAN を読み込まず、`l3Plans` / `missingL3Requires` を API または message に出さない。
- G3-trace: L1 FR-L1 → L3 FR (carry 宣言を含む)、L3 FR → AC (business-detail の `AC-FR-BR21-*` を含む)、AC → AT、AT-FR → AC の逆引き、L1 NFR 15 件 → L3 nfr-grade。
- harness G1 の件数・全件保証は OT-45 (`docs/test-design/harness/L14-operational-test-design.md:87`) の R1〜R3 が持つ。harness 分岐には §7 の空集合規則を足さない。
- 既存の抽出関数 (`extractL3FrIds` / `extractAcIds` / `extractAtIds` / `extractL3NfrIds`) は `src/gate/right-arm-static.ts:3` からも使われている。本契約はこれらの挙動を変えない。

### 3.2 consumer 分岐

consumer 分岐は consumer のテンプレート catalog が用意する core 文書 (§4) だけを読む。harness 専用の文書 (business-requirements / screen-requirements / nfr / business-detail / nfr-grade) は、存在しても読まない。

## 4. 同じ gate 名の 2 つの意味

consumer 分岐の G1 / G3 は、表の列の参照 trace である。harness の OT-45 (BR / UX 13 件、15 画面、P0 19 件の件数を伴う業務 ⇔ 画面の双方向 trace) とは別の保証である。同じ gate 名で 2 つの意味を隠さないため、次のように区別する。

| 分岐 | G1-trace の保証 | G3-trace の保証 |
|---|---|---|
| harness | OT-45 の R1〜R3 (BR / UX 13 件・15 画面・P0 FR 19 件の業務 ⇔ 画面 trace) | L1 FR-L1 → L3 FR → AC → AT と L1 NFR → L3 nfr-grade の孤児 0 |
| consumer | §6 の T1 / T2 (L1 業務要求を L3 非画面から逆参照し、L2 画面の関連機能が実在する) と §7 の空集合拒否 | §6 の T3 / T4 (L3 非画面のトレース元と既存 L12 テスト参照が実在する) と §7 の空集合拒否 |

- 出力の 1 行目に分岐を書く (§8)。consumer の PASS を harness の OT-45 の PASS と読み違えないためである。
- consumer 分岐は件数の下限 (13 / 15 / 19) を持たない。持つのは「必須集合が空でない」ことだけである。

## 5. consumer 分岐で読む文書

読む文書は `docs/governance/vmodel-document-catalog.md` §1 の core 行に限る。4 行とも `requirement_class=core`、`default_status=required`、`profile_controlled=false` である。

| `doc_type_id` | catalog の `authoring_source_path` | consumer layout での path | テンプレート | 読む gate |
|---|---|---|---|---|
| `DOC-L1-REQUIREMENTS` | `docs/design/harness/L1-requirements/functional-requirements.md` | `docs/design/L1-requirements/business-requirements.md` | `docs/templates/vmodel/L1-requirements.md` | G1、G3 |
| `DOC-L2-SCREEN` | `docs/design/harness/L2-screen/screen-list.md` | `docs/design/L2-screen/screen-list.md` | `docs/templates/vmodel/L2-screen-list.md` | G1、G3 |
| `DOC-L3-FUNCTIONAL` | `docs/design/harness/L3-functional/functional-requirements.md` | `docs/design/L3-functional/functional-requirements.md` | `docs/templates/vmodel/L3-functional-requirements.md` | G1、G3 |
| `DOC-L12-ACCEPTANCE` | `docs/test-design/harness/L12-acceptance-test-design.md` | `docs/test-design/L12-acceptance-test-design.md` | `docs/templates/vmodel/L12-acceptance-test-design.md` | G3 |

- consumer L1 の path は prerequisite pair `consumer-l1-profile.md` §3.2 の profile-specific contract を使い、DOC-L1-REQUIREMENTS は `docs/design/L1-requirements/business-requirements.md` を読む。harness-self は catalog の `authoring_source_path` を維持する。現行 `resolveAuthoringSourcePath` と `loadTemplateSources` は catalog suffix mapping を行うため consumer profile override に未対応であり、#2440 runtime implementation で G1/G3 resolution と setup template destination の双方を profile-aware にする。旧 `functional-requirements.md` へ fallback / union しない。残る文書の写像と template file / `doc_type_id` 対応は `docs/templates/vmodel/README.md` §1 による。
- 読んだ文書の frontmatter `doc_type_id` が表の値と一致することを確かめる。一致しなければ `doc_type_mismatch:<doc_type_id>` とする。frontmatter で文書を同定する先例は G10 の `l2ScreenIds` (`src/gate/right-arm-static.ts:618`) である。
- 文書が無いときは fail-close にし、理由 `missing_core_doc:<doc_type_id>` を返す。`not_applicable` や skip で green に見える結果は返さない。4 文書とも `profile_controlled=false` で、profile で外せないからである。
- 文書の読み取りは注入可能な reader (`(relativePath) => string | undefined`) を通す。テストで、harness 専用の文書が一度も要求されないことを確かめるためである (テスト設計 CANDIDATE-U-CTRACE-019)。

## 6. 表の固定と ID の抽出 (B2)

ID は表の列から取る。既存 L2 `画面ID` は任意 prefix、新 L1/L3 typed ID は専用 consumer L3/G2 contract §1 の prefix を検証する。表は `doc_type_id` + 章見出し + 必須列名で同定する。G10 の `l2ScreenIds` と `REQUIRED_L2_SCREEN_COLUMNS` (`src/gate/right-arm-static.ts:192`、`:615-637`) と同じ方式である。

### 6.1 固定する見出しと列

| `doc_type_id` | 章見出し (行全体の完全一致) | 必須列 (全列) | ID 列 | 参照列 | テンプレートの行 |
|---|---|---|---|---|---|
| `DOC-L1-REQUIREMENTS` | prerequisite pair `consumer-l1-profile.md` §3.2 の6列表が文書全体にちょうど1つ | `要求ID` `要求名` `目的` `対象業務` `優先度` `出典` | `要求ID` | なし | `consumer-l1-profile.md` §3.2 |
| `DOC-L2-SCREEN` | `#### 第4章 画面一覧` | `画面ID` `画面名称` `概要` `関連機能` `ロール` | `画面ID` | `関連機能` | `L2-screen-list.md:21`、`:23` |
| `DOC-L3-FUNCTIONAL` | `##### 3-1 機能一覧` | `機能ID` `機能名` `概要` `ロール` `トレース元` | `機能ID` | `トレース元` | `L3-functional-requirements.md:53`、`:55` |
| `DOC-L12-ACCEPTANCE` | `#### 第3章 テストケース一覧` | `テストID` `分類` `テスト項目` `検証内容/手順` `期待結果` `トレース元` | `テストID` | `トレース元` | `L12-acceptance-test-design.md:49`、`:53` |

- L2 の必須列は `REQUIRED_L2_SCREEN_COLUMNS` と同じ 5 列である。consumer trace はこの定数を共有して使い、別の定義を作らない。L1 selector / 6列は prerequisite pair §3.2 を参照する。
- 必須列は全列とする。テンプレートの見出しか列名を 1 つでも変えると、表を同定できずに赤になる (§6.2)。これが列の freeze である。

### 6.2 表の読み取り規則

- 章の範囲は、見出し行 (前後の空白を除いて完全一致) の次の行から、同じかそれより浅い見出し (`#` の数が同じか少ない行) の直前までとする。範囲の外の表は読まない。L2 テンプレートの `diagrams.yaml` 節にある `SC-001 サインアップ` などのラベル (`L2-screen-list.md:47-55`) は範囲の外なので ID に数えない。
- 範囲の中で、必須列を全て含む最初の表の header 行を使う。列の順序は問わず、余分な列は許す (`l2ScreenIds` と同じ `every(column => cells.includes(column))`)。
- header 行の次の区切り行を飛ばし、`|` で始まらない行の直前までをデータ行とする。セルの分割は `tableCells` (`src/gate/right-arm-static.ts:201`) と同じ規則を使う。
- 見出しか header 行が見つからなければ、理由 `required_table_missing:<doc_type_id>:<章見出し>` を返す。空集合として扱わない。
- ID セルの値は前後の空白を除いた文字列そのものである。値が空か `<` で始まる行 (placeholder の `<記入>` など) は除外する。先例は `src/gate/right-arm-static.ts:633` (`if (id && !id.startsWith("<"))`) である。

### 6.3 参照セルの分解

- 参照セルは `,` `、` `/` `・` と空白で token に分ける。`<` で始まる token は placeholder として捨てる。
- 範囲表記 `X〜Y` / `X～Y` を展開する。先例は `src/lint/g3-trace.ts:116` の `extractL3CarryFrL1Ids` (`FR-L1-21〜35` を 21〜35 に展開) である。consumer では prefix を仮定しないので、次のように一般化する。
  - `X` を「末尾の数字列 `d` とそれより前の prefix `p`」に分ける。`Y` は数字列だけ、または同じ prefix `p` を持つ ID とする。`d` から `Y` の数字までを展開し、各値を `d` の桁数で 0 埋めする (`SC-001〜012` は `SC-001`〜`SC-012`)。g3-trace の `padStart(2, "0")` (`src/lint/g3-trace.ts:124`) は harness の 2 桁 ID 専用であり、consumer 分岐では使わない。
  - 次のいずれかの場合は、理由 `invalid_range:<doc_type_id>:<token>` を返す (新しい理由の種類は足さない)。(1) `X` に数字列が無い。(2) prefix が違う。(3) 終わりが始まりより小さい。(4) 展開の件数が `MAX_RANGE_EXPANSION` (下記) を超える。(5) 始まりか終わりの数字列が安全整数 (`Number.isSafeInteger`) を超える。
  - **展開の件数の上限 (#971、PR #1847 の review 指摘)**: 1 つの範囲の展開の件数の上限は、名前つきの定数 `MAX_RANGE_EXPANSION = 1000` の 1 個とする。件数は `Y − d + 1` (`d` と `Y` は数値化した始まりと終わり) の算術で求め、**展開の前に判定する** (ループや配列の確保の後で判定しない)。(5) は数値化の前に判定し、安全整数を超える数字列を算術へ渡さない。ちょうど 1000 件は展開し、1001 件は `invalid_range` とする。 上限を超えた範囲は (1)〜(3) と同じ扱いで、範囲の token は placeholder ではなく token として数え、`invalid_range` 1 件だけを返して展開しない。同じ行のほかの token は通常どおり照合し (dangling なら個別に `dangling_reference`)、範囲の token だけの行は token が 0 個ではないので `missing_reference` を返さない。 範囲の展開に由来する理由 (不正なら `invalid_range` 1 件、展開できれば展開した ID の照合の理由) は、範囲の token 1 個につき最大 `MAX_RANGE_EXPANSION` 件で、総数は範囲の token の数 × `MAX_RANGE_EXPANSION` 以下である。通常の token の `dangling_reference`、`missing_reference`、文書の診断はこの上限の対象外で、それぞれ入力の token 数・行数に線形である。 根拠: consumer のテンプレートの ID は 3 桁 (`SC-001`) で名前空間は最大 999 件、実際の範囲は数十件程度 (Pack#10 は `SC-01〜16`) である。参照先の集合より件数が多い範囲は鳩の巣原理で必ず dangling を含むので、上限で弾いても通るはずの文書は赤にならない。限界: 参照先が 1000 件を超える consumer は、1000 件を超える範囲を書けず、範囲を分けて書く。

## 7. trace 規則と空集合 (B2 / C1)

### 7.1 trace 規則

集合の記号: `R` = L1 の `要求ID`、`S` = L2 の `画面ID`、`F` = L3 の `機能ID`、`T` = L12 の `テストID`。

| 規則 | gate | 内容 | 参照先 | テンプレートの根拠 |
|---|---|---|---|---|
| T1 | G1 | 各 L1 業務要求 ID が L3 非画面要件 (F/NFR/IF) の `トレース元` に1回以上参照される | `L3 non-screen trace refs → R` | 既存 consumer DEC-1 を G1 coverage に使う。L1 に `展開先` を要求しない |
| T2 | G1 | 各 L2 画面の `関連機能` token が参照先に実在する | `R ∪ F` | 第4章 画面一覧の `関連機能` 列 (`L2-screen-list.md:23`) |
| T3 | G3 | 各 L3 非画面要件 (F/NFR/IF) の `トレース元` token が L1 `R` に実在する | `R` | A9/A8 の参照型は専用 consumer L3/G2 pair §1 が定める |
| T4 | G3 | 各 L12 テストの `トレース元` の token が全て参照先に実在する | `R ∪ S ∪ F` | 第3章の注記「トレース元列で設計工程まで追跡可能」(`L12-acceptance-test-design.md:51`) |

- 参照先に無い token は `dangling_reference:<doc_type_id>:<行の ID>:<列名>:<token>` とする。
- placeholder を捨てた後に token が 0 個の行は `missing_reference:<doc_type_id>:<行の ID>:<列名>` とする。参照の無い行を孤児として扱う harness の規則 (`g1-trace.ts` の `orphan*` は trace の件数 0 を孤児とする) と同じ扱いである。
- テンプレートに列が無い規則は作らない。たとえば「全 L3 機能が L12 テストで被覆される」は、L3 側に対応テストの列が 3-1 機能一覧に無いので本契約に含めない (§11)。

### 7.2 空集合 (C1、#880)

consumer 分岐では、必須集合が空なら違反とし、理由 `empty_required_set:<doc_type_id>:<列名>` を返す。

| 集合 | 理由 | gate |
|---|---|---|
| `R` (L1 要求) | `empty_required_set:DOC-L1-REQUIREMENTS:要求ID` | G1、G3 |
| `S` (L2 画面) | `empty_required_set:DOC-L2-SCREEN:画面ID` | G1 |
| `F` (L3 機能) | `empty_required_set:DOC-L3-FUNCTIONAL:機能ID` | G1、G3 |

- placeholder 行だけのテンプレートをそのまま置いた状態は、3 集合とも空なので赤になる。
- consumer 分岐は PLAN を読み込まず、PLAN 件数・`requires` を G1 の結果に含めない。harness 分岐でも A4 により G1 は PLAN を読み込まず、`l3Plans` / `missingL3Requires` を返さない (§3.1)。
- harness 分岐の非空の保証は OT-45 が持ち、本節は harness 分岐に適用しない。

## 8. 出力

consumer 分岐の analyzer は次を返す。対応する trace helper が既存どおり `{ ok, messages }` へ変換し、public gate と doctor が利用する。

| field | 内容 |
|---|---|
| `branch` | `"consumer"` (harness G1 は §3.1 の PLAN 由来の項目だけを除き、その他の結果型は維持する。harness G3 の結果型は現行のまま) |
| `violations` | §5〜§7 の理由文字列の配列。辞書順で全件返し、最初の 1 件で打ち切らない |
| `totals` | `requirements` / `screens` / `functions` (G1)、`requirements` / `functions` / `tests` (G3) の件数 |

- `ok` は `violations` が 0 件のときだけ `true`。
- message は、OK なら `g1-trace - OK (consumer column trace: requirements=<n>, screens=<n>, functions=<n>)`、違反なら `g1-trace - violation (consumer column trace): <理由>; <理由>...`。G3 も同じ形で `g3-trace` とする。`consumer column trace` を必ず含め、harness の OT-45 と区別する (§4)。
- A4 後の harness G1 が OK の場合、message は `g1-trace - OK (business=<n>, screens=<n>, p0Fr=<n>)` とする。現 repo での実例は `g1-trace - OK (business=13, screens=15, p0Fr=19)`。PLAN 由来の件数は含めない。既存 oracle `tests/gate-static.test.ts:53` / `tests/pack-canary-acceptance.test.ts:2017` の期待と `scripts/pack-canary-acceptance.mjs:215` の parser はこの形式へ追従し、parser は business / screens / p0Fr の各件数を引き続き `>=1` とする。A4 で退役する PLAN 専用判定を除き、BR / UX・画面・P0 FR の orphan fail-close、G3、共有 gate serialization の形式と合否は変更しない。
- 読み取り例外を「required docs could not be read」に丸めない。core 文書の欠落は §5 の `missing_core_doc` で返す。

## 9. 実装方式

- `src/lint/consumer-trace.ts` に表の抽出 (§6)、規則 (§7)、`analyzeConsumerG1Trace(reader)` / `analyzeConsumerG3Trace(reader)` を純粋関数として置く。
- 既存 `src/lint/g1-trace.ts` / `src/lint/g3-trace.ts` の `lintG1Trace(repoRoot)` / `lintG3Trace(repoRoot)` が、harness / consumer の分岐、repository read、trace 診断を返す。`src/gate/static.ts` と `src/doctor/process-quality.ts` はこれらを直接呼ぶ。PLAN lint の handler や compat facade を挟まない。
- `REQUIRED_L2_SCREEN_COLUMNS` と `tableCells` は `src/gate/right-arm-static.ts` から export して共有する (挙動は変えない)。
- harness の抽出関数 (`extractG1*` / `extractFrL1Ids` など) は consumer 分岐で使わない。prefix 固定の正規表現を持つからである。

### 9.1 既存 oracle との衝突 (U-RCDEV-027)

`docs/test-design/harness/L7-release-consumer-dev-start-test-design.md:91` の U-RCDEV-027 と、その実装 `tests/release-consumer-gates.test.ts` の `writeConsumerGateFixture` は、consumer layout に harness 専用の文書 (business-requirements / screen-requirements / business-detail / nfr-grade) と harness 形式の ID (`**FR-L1-01**`、`PM-01`) を置いて G1 / G3 を green にしている。(vi) は `required doc not created: docs/design/harness/L1-requirements/business-requirements.md` を期待している。

本契約の consumer 分岐では、この fixture は §7.2 で赤になり、(vi) の message は出なくなる。U-RCDEV-027 の期待 (test-design の行) は本契約と同じ PR で改訂した (`L7-release-consumer-dev-start-test-design.md` の U-RCDEV-027 行)。`tests/release-consumer-gates.test.ts` の fixture の改訂は、設計書保護 diff gate の運用 (`design-protection-diff-gate.md` §10.2) に従い、工程 ③ の src を含まない契約 PR + Red で行う。実装 PR で test-design を書き換えない。

## 10. 不変条件 (DbC)

| contract point | 不変条件 |
|---|---|
| pre | `repoRoot` は directory である (既存 `evaluateStaticGate` の検査) |
| post (分岐) | 分岐は `resolveDesignRoot(repoRoot)` だけで決まる。A4後の harness G1 は PLAN を読み込まず、`l3Plans` / `missingL3Requires` を API / message に含めない。BR / UX / P0 FR ↔ 画面 trace は本契約どおり fail-close し、件数条件は OT-45 R1〜R3 が担う。harness G3 の結果と messages は変更しない |
| post (読み取り) | consumer 分岐は §5 の 4 文書 (G1 は L1 / L2 / L3、G3 は 4 つ全て) だけを要求する。harness 専用の文書を要求しない |
| post (fail-close) | core 文書の欠落、`doc_type_id` の不一致、表の欠落、範囲表記の不正、必須集合の空は、いずれも `ok=false`。範囲の展開は件数が `MAX_RANGE_EXPANSION` (1000) 以下で、件数の判定は `Y − d + 1` の算術により展開 (ループ・配列の確保) の前に行い、安全整数を超える数字列は算術に入れず `invalid_range` とする (停止性と資源の上限。範囲の展開に由来する理由は範囲の token の数 × 1000 以下で、通常の token・行・文書の診断は対象外) |
| post (trace) | §7.1 の各規則の違反 1 件 (token 1 個または参照 0 個の行 1 件) につき理由 1 件 |
| invariant (prefix) | L2 画面IDは表から抽出し任意prefixを許す。L1/L3の新型別IDはconsumer-l3-requirements.md §1でprefixを検査し、表のID列からのみ抽出する |
| invariant (入口の一致) | 同じ repo に対して、trace helper と public gate の trace-filtered messages は一致する。helper の `ok` は fixture の期待値で確かめ、aggregate gate の `passed` と比較しない |
| invariant (読み取り専用) | lint は文書を書き換えない |
| invariant (降下検査の読み取り) | 降下検査 (§13) は、consumer 分岐では §5 の文書だけを読む。harness 分岐では、§13.2 の L1 / L3 文書に加え、除外台帳を持つ本設計文書 (`docs/design/harness/L6-function-design/consumer-trace-gates.md`) を 1 path 読む。上の「harness 専用の文書を要求しない」は consumer 分岐に限る |

## 11. 範囲外と後続

- doctor の文書 lint。doctor の source 系 profile は source 専用であり (`src/doctor/profiles.ts:176-185` の `source-full` は `sourceOnly: true`)、consumer profile は toolchain と setup-smoke だけである (`:204-221`)。
- harness 固定 path を持つ他の箇所 (後続の issue で扱う):
  - `src/state-db/projection-writer.ts:2569` の画面 projection (`docs/design/harness/L2-screen/screen-list.md` 固定)。
  - `src/lint/l14-close-audit.ts:136`、`src/vmodel/lint.ts:278`、`src/task/proposal-document-packs-core.ts:24` の screen-list path。
- L1 第5章 非機能要求 (`L1-requirements.md:59-63`、`要求ID` と `展開先` を持つ) の trace。本契約は第4章 機能要求だけを扱う。
- L3 テンプレートの ZIP-DOC-043 節 (第2章 要求一覧の `展開先(要件)`、第3章 要件一覧の `トレース元` / `対応テスト`、`L3-functional-requirements.md:167-183`) の trace。
- ID の重複検査、L3 機能のテスト被覆 (逆方向)、L12 の空集合。
- consumer の setup guide の文言。

## 12. 根拠

- issue #971 / #972 / #880 と control の決定 (advisor `claude-fable-5-1`、design。A1 / B2 / C1)。
- `docs/governance/vmodel-document-catalog.md` §1 と `docs/templates/vmodel/` の 4 テンプレート。
- G9 / G10 の harness / consumer 分岐の先例 (`src/gate/static.ts:316`、`:338`、`src/gate/right-arm-static.ts:192`、`:615-637`)。

## 13. L1 から L3 への降下検査 (issue #1196)

### 13.1 目的と既存検査との境界

L1 の BR / UX / FR / 画面の ID が 1 件でも L3 の設計文書に現れなくても、G1 は通る。この穴は A4 (#1168) の前からあった。BR から L3 への降下は、PLAN の `requires` を見る `missingL3Requires` を通してしか確かめられておらず、L1 の ID が L3 の設計文書に降りることは一度も直接には確かめられていない。A4 が PLAN 専用の判定を退役しても保証は減らないが、この穴を埋める検査は `analyzeG1Trace` の側に無いままである。本節は降下を確かめる検査 (`analyzeL1L3Descent`) の契約である。方式は既存の検査を再利用し、新しい ID の抽出器を作らない (最小実装)。

| 検査対象 | 降下の検査 | 担当 |
|---|---|---|
| FR-L1 (51 件、P0 は 19 件) | L1 から L3 への active obligation | 既存の `descent-obligation` (doctor hard gate)。本節では再実装しない |
| BR / UX (13 件) | L3 の設計文書での引用 | 本節 (§13.2〜§13.7) |
| 画面 (PM / HM / GD、15 件) | L3 の設計文書での引用 | 本節 (§13.2〜§13.7) |
| consumer の要求 / 画面 | L3 機能表での引用 | 本節 (§13.8) |

- FR-L1 の降下は `src/lint/descent-obligation.ts` の `generateObligations` が `DEFAULT_DESCENT_ADJACENCY` の L1 から L3 の規則で持つ。本節の検査は FR を二重に数えない。実 repo で FR の降下が 0 件欠落であることは、テスト設計の `CANDIDATE-U-CTRACE-033` が実 repo に対して固定する。
- 本検査は `analyzeG1Trace` の結果型と message を変えない。G1 の OK message の 3 件形式 (§8) もそのままである。

### 13.2 入力 (harness 分岐)

- L1: `docs/design/harness/L1-requirements/business-requirements.md` から BR / UX、`docs/design/harness/L1-requirements/screen-requirements.md` から画面。抽出は `src/lint/g1-trace.ts` の `extractG1BusinessIds` と `extractG1ScreenIds` をそのまま呼ぶ。ID の形 (`BR-NN` / `UX-NN` / `PM|HM|GD-NN`) を本節で再定義しない。
- L3: `docs/design/harness/L3-functional/` の `*.md` のうち `README.md` と `roadmap.md` を除く 5 文書 (`functional-requirements.md` / `business-detail.md` / `nfr-grade.md` / `screen-functional.md` / `upstream-schedule-reconciliation.md`)。`README.md` は索引、`roadmap.md` は検証の工程表であり、設計の降下先ではない。
- 画面の ID 集合は harness 分岐では現行の `PM|HM|GD` 固定のままである。#971 の consumer の画面 ID は §13.8 で扱う。

### 13.3 降下したとみなす条件

- ID が L3 の対象文書のどれかに、単独の ID として 1 回以上現れること。照合は単語境界つきの完全一致で行い、`BR-01` と `BR-010` や `XBR-01Y` を取り違えない (ID の前後が英数字・`-`・`_` の出現は、その ID の引用に数えない)。単語境界だけでは `BR-01〜05` の `BR-01` に一致してしまう (`〜` は単語を構成しない文字) ので、次の照合規則を本節が持つ: ID の出現の直後が `〜` / `～` / `~` である場合 (範囲の先頭) と、範囲の末尾側の ID は、引用に数えない。末尾は `BR-01〜BR-05` の `BR-05` も `BR-01〜05` の `05` も、どちらの書き方でも数えない。
- `BR-01〜05` のような範囲表記は、範囲の端点も途中も降下に数えない。`descent-obligation` が範囲展開だけに由来する trace key を薄い被覆として扱う方針と揃える。範囲の裏にある ID は、単独の引用か除外台帳 (§13.5) で扱う。
- 現れる場所は問わない。表のセルか本文かは区別しない (§13.9 の決定 DEC-5)。
- 引用が現れる文書が `status: placeholder` / `park` の場合は数えない。

### 13.4 出力と fail-close

`analyzeL1L3Descent(reader)` は次を返す。`reader` は §5 と同じ注入可能な読み取り関数である。

| field | 内容 |
|---|---|
| `branch` | `"harness"` または `"consumer"` |
| `violations` | 理由文字列の配列。辞書順で全件を返し、最初の 1 件で打ち切らない |
| `totals` | 検査した件数 (`br` / `ux` / `screens`、consumer は `requirements` / `screens`) |

違反の理由は次のとおり。1 件の欠落につき 1 件を返す。

| 理由 | 条件 |
|---|---|
| `l3_descent_missing:<kind>:<id>` | L3 に降りていない ID (`kind` は `br` / `ux` / `screen`) |
| `empty_l1_set:<kind>` | L1 から取れた ID 集合が空 (空集合を PASS にしない。§7.2 と同じ考え方) |
| `missing_l3_docs` | L3 の対象文書が 1 本も読めない |
| `exclusion_invalid:<id>:<列名>` | 除外台帳の行に必須列が欠ける |
| `exclusion_stale:<id>` | 除外された ID が、L1 に存在しない、または L3 に既に降りている |

- `ok` は `violations` が 0 件のときだけ `true`。
- message は、OK なら `l1-l3-descent - OK (br=<n>, ux=<n>, screens=<n>, excluded=<n>)`、違反なら `l1-l3-descent - violation: <理由>; <理由>...`。
- 読み取り例外を丸めない。L1 文書が無いときは `missing_core_doc:<doc_type_id>` ではなく `required doc not created: <path>` を harness の既存形式のまま返す。

### 13.5 除外の宣言と退役 ID

- 退役した ID は、L1 の抽出対象から外れていれば検査対象にならない。例: `screen-requirements.md` の旧 `SCR-NN` は `extractG1ScreenIds` が拾わないので対象外である。
- 意図的に L3 へ降ろさない現役の ID は、下の除外台帳に 1 行ずつ書く。宣言先は本設計文書であり、PLAN・`src/` の許可リスト・テストの fixture に置かない。

現在の除外は 0 件である。台帳の表はデータ行を持たない (見出し行と区切り行だけ)。データ行が 0 件の台帳は違反ではなく、`excluded=0` の正常な状態である。

| 除外 ID | 種別 | 理由 | 解除条件 | owner |
|---|---|---|---|---|

- 検査は本節の台帳の表を `除外 ID` `種別` `理由` `解除条件` `owner` の見出しで同定して読む。5 列のどれかが空の行は `exclusion_invalid` とする。先例は `descent-obligation` の `validDefer` (解除条件と owner が空の defer を免責しない) である。
- 台帳の行が L1 に存在しない ID、または L3 に既に降りている ID を指すときは `exclusion_stale` とする。台帳が腐って除外の根拠が消えるのを止める。
- 台帳に行を足す変更は設計文書の変更であり、設計書保護 diff gate (`design-protection-diff-gate.md` §10.2) と非著者の review の対象になる。

### 13.6 現状の測定値と Green の前提

契約 PR の時点 (HEAD `a01d2d680`) で、L3 の対象 5 文書に対して測定した値。

| 集合 | 件数 | L3 に降りていない件数 | 降りていない ID |
|---|---|---|---|
| BR | 10 | 7 | `BR-01` `BR-02` `BR-03` `BR-04` `BR-05` `BR-06` `BR-07` |
| UX | 3 | 2 | `UX-02` `UX-03` |
| 画面 | 15 | 0 | なし |
| FR-L1 (参考、既存 `descent-obligation` の範囲) | 51 | 0 | なし |

- `BR-01` は `nfr-grade.md` の範囲表記 `BR-01〜05` にしか現れず、§13.3 では降下に数えない。範囲を数える場合の欠落は BR 2 件 (`BR-06` `BR-07`) と UX 2 件だが、範囲は数えないと決めた (§13.9 の決定 DEC-2)。
- 実装の Green より前に、この 9 件を (a) L3 の設計文書へ単独の ID で降ろす、または (b) §13.5 の台帳へ理由つきで除外する、のどちらかで 0 件にする。実装側に許可リストを置いて通さない。(a)(b) のどちらにするかは ID ごとの設計判断であり、本契約 PR では決めない。
- 測定は 1 回限りの使い捨て script で行った。lint 本体の出力と照合するのは `CANDIDATE-U-CTRACE-033` の実 repo テストである。

### 13.7 実装方式

- 新規 `src/lint/l1-l3-descent.ts` に、`analyzeL1L3Descent(reader)` を純粋関数として置く。L1 の ID 抽出は `extractG1BusinessIds` / `extractG1ScreenIds` を呼び、consumer の表の抽出は §9 の `src/lint/consumer-trace.ts` の関数を呼ぶ。新しい ID の抽出器は追加しない。範囲表記を引用に数えない照合規則 (§13.3) は本節が持つ。
- FR-L1 は呼ばない (§13.1)。
- 入口の配線は G1-trace の追加の規則とする (§13.9 の決定 DEC-1)。`lintG1Trace(repoRoot)` が `analyzeG1Trace` に続けて `analyzeL1L3Descent` を呼び、§13.4 の `l1-l3-descent - ...` の message を別の行として足す。`g1-trace - OK (...)` の行は変えない。public gate と doctor は同じ helper を直接呼ぶ。gate-static の期待では trace の追加 message を扱い、aggregate gate `passed` を helper `ok` と比較しない。

### 13.8 consumer の ID 体系 (#971 / #972)

consumer 分岐は表の ID 列から値を取る。#2440前の旧L1 path/schemaは移行後にfallbackせず、新しいL1 selectorは prerequisite pair `consumer-l1-profile.md` §3.2が正本。L2は任意prefix、型別L1/L3 IDは `consumer-l3-requirements.md` §1を参照する。降下の規則は次の2つで、harnessのBR / UX / 画面の規則に対応する。

| 規則 | 内容 | 理由の形 |
|---|---|---|
| DEC-1 | L1 の各 `要求ID` が、L3 非画面要件 (F/NFR/IF) の `トレース元` token に現れる (§6.3 の分解と範囲展開を使う) | `l3_descent_missing:DOC-L1-REQUIREMENTS:<要求ID>` |
| DEC-2 | L2 の各 `画面ID` の `関連機能` に、L3 の `機能ID` の token が 1 つ以上ある | `l3_descent_missing:DOC-L2-SCREEN:<画面ID>` |

- consumer は §6.3 により範囲表記を展開する。参照セルは列で固定された表の中の宣言であり、範囲の裏の ID も意図した参照だからである。harness の本文照合 (§13.3) とは入力の性質が違うので、扱いが異なることを意図して残す。
- D2 は L3 が画面を引用する形ではなく、L2 が L3 機能を引く形で降下を見る。T3 の参照先が `R` だけであり (§7.1)、L3 の `トレース元` に画面 ID を書くと `dangling_reference` になるためである。この方向は決定 DEC-3 のとおりである。D2 は T2 に「`機能ID` の token が 1 つ以上ある」を足したもので、T2 の理由 (`dangling_reference` / `missing_reference`) と重なる理由を返さない。
- 必須集合が空のときは §7.2 の `empty_required_set` が先に赤になるので、本節の規則は空集合に対して追加の理由を返さない。
- consumer 分岐は除外台帳を持たない (consumer のテンプレートに宣言の表が無い)。欠落は全件違反とする (§13.9 の決定 DEC-4)。必要になれば後続の Issue で扱う。
- harness 専用の文書は読まない。§5 の reader で 4 文書だけを要求する不変条件 (§10) は保つ。
- L2 の必須列と見出しは §6.1 のままで維持する。新しいL1 selectorはprofile pair、新しいL3 logical sectionsは専用consumer L3/G2 pairで定める。

### 13.9 決定 (control の決定、advisor claude-fable-5-1、2026-10-21)

| ID | 決定 | 理由 |
|---|---|---|
| DEC-1 | 入口は G1-trace の追加の規則にする | doctor の full profile は G1-trace を呼び、consumer は `ut-tdd gate G1` でしか届かないため。`g1-trace - OK (...)` の行と OT-45 の件数条件は変えない |
| DEC-2 | 範囲表記は降下に数えない (§13.3 の照合規則) | 範囲の裏の ID の降下が一度も確かめられなくなるのを避ける。`descent-obligation` の薄い被覆と揃う |
| DEC-3 | consumer の画面の降下は L2 の `関連機能` で見る | T3 の参照先を広げる契約改訂を避ける。降下規則 D2 は T2 の理由と重ならない |
| DEC-4 | consumer に除外台帳を認めない | テンプレートに宣言の表が無い。必要になれば後続の Issue |
| DEC-5 | 引用の場所は表のセルに限らない | 最小の実装。`status: placeholder` / `park` の文書を数えないことを最小の防御とする |

## 14. 画面 ID の名前空間 (issue #1273)

### 14.1 目的と前提

consumer の画面 ID は `PM-` / `HM-` / `GD-` に限らない (例: `SC-01`、Pack issue unison-ai-product/UT-TDD_AGENT-HARNESS-Pack#10)。G1-trace が画面 ID の名前空間をどこから受け取るかを本節で固定する。方式は §6 (B2、control の決定、advisor `claude-fable-5-1`) から一意に決まるので、本節は新しい方式判断をしない。§6 の規則が画面 ID について何を意味するかを、harness 側の固定 prefix と fail-close の扱いを含めて明文化する。新しい gate・新しい理由文字列・新しい設定項目は足さない。

### 14.2 名前空間の出どころ

| 分岐 | 画面 ID の名前空間 | 出どころ |
|---|---|---|
| consumer | `DOC-L2-SCREEN` の `#### 第4章 画面一覧` の `画面ID` 列に書かれた値の集合 `S` (§6.1、§6.2) | consumer 自身の L2 文書。この列が consumer の「名前空間の宣言」である |
| harness | `(?:PM\|HM\|GD)-\d{2}` | `src/lint/g1-trace.ts` の `screenIds` と §5.5 の行の照合。harness 自身の ID 体系であり、OT-45 R1〜R3 の件数条件 (15 画面) がこれを前提にする |

- consumer 分岐の宣言は L2 文書の表だけである。prefix を設定 (`package.json`、`.ut-tdd/`、環境変数など) で渡す方式や、harness 形式の `screen-requirements.md` の §1 の表から拾う方式は採らない。§6 の決定どおり、ID の抽出は列で行い、正規表現の prefix に依存しない (§10 invariant「prefix 非依存」)。
- 参照の照合は、§6.3 で分解と範囲展開をした token と `S` の要素との文字列の完全一致で行う。大文字小文字・0 埋めの桁数・全角半角を正規化しない (`SC-01` と `SC-001` と `sc-01` は別の ID)。範囲表記 `SC-01〜16` は §6.3 により `SC-01`〜`SC-16` (始点の桁数で 0 埋め) へ展開してから照合する。
- 複数の prefix を同じ `画面ID` 列に混在させてよい (例: `SC-01` と `ADM-01`)。列に書かれた値がそのまま名前空間になる。

### 14.3 宣言が無いときの fail-close

consumer 分岐では、画面 ID の宣言が取れないときに別の出どころへ縮退しない。次のいずれも `ok=false` であり、理由は既存の §5〜§7 のものを使う。

| 状態 | 理由 |
|---|---|
| L2 文書が無い | `missing_core_doc:DOC-L2-SCREEN` |
| L2 文書の frontmatter `doc_type_id` が違う | `doc_type_mismatch:DOC-L2-SCREEN` |
| `#### 第4章 画面一覧` か必須列の header が無い | `required_table_missing:DOC-L2-SCREEN:#### 第4章 画面一覧` |
| `画面ID` 列が placeholder 行だけ | `empty_required_set:DOC-L2-SCREEN:画面ID` |

- 宣言が取れないとき、汎用の正規表現 (例: `[A-Z]+-\d+`)、harness の `(?:PM|HM|GD)-\d{2}`、L2 文書の表の外 (`diagrams.yaml` 節のラベルなど、§6.2)、harness 形式の文書 (`screen-requirements.md`) のいずれからも `S` を補わない。汎用正規表現で集合を補わず、L2 表を画面IDの唯一の正本として保つ。
- このとき、L3 画面要件の `画面ID` は G2 `dangling_reference:<doc_type_id>:<SR>:画面ID:<token>` (SR定義文書の実際の型) 、L12 `トレース元` の画面 ID は G3 T4 の `dangling_reference` として報告する。宣言の欠落を隠すための理由の抑止はしない。

### 14.4 harness 形式の文書を置いた consumer (Pack#10 の形)

Pack#10 の consumer は、consumer layout (`docs/design/L1-requirements/`) に harness 形式の `business-requirements.md` と `screen-requirements.md` (§5.1 `BR/UX → 画面` に `SC-01〜16、SC-20`) を置いて `gate G1` を回し、harness の `analyzeG1Trace` から `orphanBusiness=...` / `orphanP0Fr=...` を受け取った。§3 の分岐の導入後は次のとおりである。

- 分岐は `resolveDesignRoot` だけで決まり、`docs/design/harness/` が無いので consumer 分岐になる。consumer 分岐は `analyzeG1Trace` を呼ばず、harness 形式の文書を存在しても読まない (§3.2、§10 の「harness 専用の文書を要求しない」)。したがって `orphanBusiness` / `orphanScreen` / `orphanP0Fr` を含む message は consumer 分岐から出ない。
- 結果は §5 の core 文書だけで決まる。core 文書が無ければ `missing_core_doc` で赤になる。harness 形式の文書の中身で青にも赤にもならない。
- harness 形式の文書から consumer の画面 ID を移す作業 (L2 の `画面一覧` への記入) は consumer 側の作業であり、gate は移行を自動で行わない。

### 14.5 harness 側の固定 prefix を変えない範囲

- `src/lint/g1-trace.ts` の `screenIds` と §5.5 の行の照合の `(?:PM|HM|GD)-\d{2}` は harness 分岐の規則であり、本節で一般化しない。一般化すると harness の `screen-requirements.md` に書かれた別の ID (例: 退役した `SCR-NN`、§13.5) を画面に数え、OT-45 の 15 画面の条件と §13 の降下検査の対象が変わる。
- `src/lint/doc-consistency.ts` の `SCREEN_ID_REGEX` は doctor の `doc-consistency` からだけ呼ばれ、この検査は `source-full` profile (`src/doctor/profiles.ts` の `sourceOnly: true`) にだけ載る。consumer の profile (`consumer-toolchain` / `consumer-setup-smoke`) では走らないので、consumer の名前空間の契約の対象にしない。harness の文書の整合検査として現行のまま残す。
- `src/state-db/projection-writer.ts` の画面 projection は §11 のとおり範囲外である。

### 14.6 検証

テスト設計 `docs/test-design/harness/L7-consumer-trace-gates-test-design.md` の `CANDIDATE-U-CTRACE-042`〜`045` が本節を固定する。042 は Pack#10 の形の再現、043 は宣言が無いときの縮退の禁止、044 は完全一致の照合、045 は harness 分岐の prefix 固定の保持である。

## 15. G3-trace の文書不在時の縮退 (issue #1274)

### 15.1 目的と前提

当時 consumer で `ut-tdd gate G3` を回すと、`g3-trace - violation: required docs could not be read (Error: required doc not created: docs/design/harness/L3-functional/business-detail.md)` で毎回赤になる (Pack unison-ai-product/UT-TDD_AGENT-HARNESS-Pack#11、#972)。`src/lint/g3-trace.ts` の `loadDocs` は、5 文書を `resolveAuthoringSourceAbsolutePath` で consumer layout へ写したうえで、1 本でも無ければ `throw new Error("required doc not created: <path>")` する。当時の `src/plan/lint.ts` の G3-trace handler はこの例外を `required docs could not be read (...)` に丸めていた。`src/lint/g1-trace.ts` の `loadG1TraceDocs` も同じ形である。

真因は、文書の配布漏れではなく、文書が無いときの縮退の分岐が無いことである。path の写像は効いているが、写した先に harness 専用の文書が無いときに、何を検査し何を報告するかが決まっていない。本節はこの縮退を G3-trace について固定する。方式は §3 (A1) と §5 から一意に決まるので、本節は新しい gate・新しい理由の種類・新しい設定項目を足さない。

### 15.2 G3-trace が読む文書の 2 つの種類

harness の `loadDocs` が読む 5 文書と consumer 分岐が読む L2 を、consumer での位置付けで 2 つに分ける。

| 文書 (`loadDocs` の field) | 写像後の consumer path | 種類 | consumer 分岐での扱い |
|---|---|---|---|
| `l1Functional` | `docs/design/L1-requirements/business-requirements.md` | core (`DOC-L1-REQUIREMENTS`) | §5 の reader で読む。無ければ `missing_core_doc:DOC-L1-REQUIREMENTS` |
| (`loadDocs` は読まない) | `docs/design/L2-screen/screen-list.md` | core (`DOC-L2-SCREEN`) | 同上 (T4 の参照先 `S`、§7.1)。無ければ `missing_core_doc:DOC-L2-SCREEN` |
| `l3Functional` | `docs/design/L3-functional/functional-requirements.md` | core (`DOC-L3-FUNCTIONAL`) | 同上。無ければ `missing_core_doc:DOC-L3-FUNCTIONAL` |
| `l12AcceptanceTest` | `docs/test-design/L12-acceptance-test-design.md` | core (`DOC-L12-ACCEPTANCE`) | 同上。無ければ `missing_core_doc:DOC-L12-ACCEPTANCE` |
| `l3BusinessDetail` | `docs/design/L3-functional/business-detail.md` | harness 専用 | 入力にしない。要求も報告もしない |
| `l3NfrGrade` | `docs/design/L3-functional/nfr-grade.md` | harness 専用 | 入力にしない。要求も報告もしない |

- 縮退は、文書が無いときに「その文書を飛ばす」ことではなく、consumer 分岐の入力を core 4 文書へ切り替えることである。切り替えは §3 の分岐 (`resolveDesignRoot(repoRoot)`) だけで決まり、個々の文書の有無では決めない。
- core 4 文書の不在は finding (`missing_core_doc`) であり、`ok=false` にする (§5、§10 post (fail-close))。黙って通さない。
- harness 専用の 2 文書は consumer 分岐の入力ではない。consumer に置かれていても読まず (§3.2)、無くても finding にしない。

### 15.3 判断と理由

harness 専用の文書が無いときの扱いには、次の 3 案があった。

| 案 | 内容 | 採否 |
|---|---|---|
| (a) consumer が書くべき文書として要求する | 雛形とセットアップガイドに business-detail / nfr-grade を足し、無ければ `missing_core_doc` 相当で赤にする | 採らない |
| (b) 不在を finding として出す | 文書が無いことを違反または警告の理由として毎回返す | 採らない |
| (c) consumer 分岐の入力から外し、同じ段の保証を core 文書の列 trace (T3 / T4) で持つ | 本節の決定 | 採る |

- (a) を採らない理由: 2 文書の中身は harness 自身の ID 体系そのものである。business-detail は `AC-FR-BR21-*` (BR-21 由来の AC)、nfr-grade は L1 NFR 15 件 (`extractL1NfrIds` の `NFR-01`〜`NFR-17`、欠番 09 / 10) の被覆を持つ。consumer に要求すると、consumer は harness の prefix と件数を写した文書を書かされ、§6 (B2) の「prefix を仮定しない」と §10 invariant (prefix 非依存) に反する。catalog (`docs/governance/vmodel-document-catalog.md` §1) の core 行にもテンプレート (`docs/templates/vmodel/`) にも無い文書を、gate の都合で必須にすることになる。
- (b) を採らない理由: consumer 分岐では、2 文書が無いのが正常な状態である。不在を違反にすると、consumer の G3 は (a) と同じく恒常的に赤になる。警告にすると、全 consumer の全実行に同じ行が出続け、本当に見るべき `missing_core_doc` を埋もれさせる。どちらも状態を区別しない。
- (c) を採る理由: §3.2 と §5 が既に「consumer 分岐は core 4 文書だけを読む」と決めており、本節はその帰結を文書不在の場面に書き下すだけである。黙って通さないことは、次の 2 つで担保する。
  1. core 文書が無ければ fail-close する (§15.4)。consumer の G3 が保証する範囲 (T3 / T4) の入力は全て必須である。
  2. 保証の範囲が harness と違うことを出力に書く。message は常に `consumer column trace` を含む (§4、§8)。consumer の G3 が持たない保証 (L3 FR → AC の段、AC → AT の段、L1 NFR → L3 nfr-grade の被覆) は §15.6 に列挙し、consumer の PASS をこれらの PASS と読ませない。

### 15.4 縮退したときの診断

consumer 分岐の G3-trace の診断は、§8 の形をそのまま使う。

| 状態 | `violations` に入る理由 | message |
|---|---|---|
| core 4 文書が全てあり、規則の違反が無い | (なし) | `g3-trace - OK (consumer column trace: requirements=<n>, functions=<n>, tests=<n>)` |
| core 文書の 1 本以上が無い | 無い文書ごとに `missing_core_doc:<doc_type_id>` を 1 件。辞書順で全件 | `g3-trace - violation (consumer column trace): <理由>; <理由>...` |
| harness 専用の文書が無い | (理由を足さない) | 他の状態の message のまま |

- 無い文書が 2 本以上でも、全てを返す。最初の 1 本で打ち切らない (§8 の「辞書順で全件」)。`loadDocs` のように最初の欠落で例外を投げる形を consumer 分岐に残さない。
- 無い core 文書について、`missing_core_doc` 以外の理由 (`doc_type_mismatch`、`required_table_missing`、`empty_required_set`) を重ねない。1 つの原因に 1 つの理由とする (§14.3 の表と同じ扱い)。無い文書の ID 集合は空として扱い、`totals` の該当の件数は 0 にする。
- 無い文書の ID 集合を参照先とする token は、§7.1 の `dangling_reference` をそのまま返す。宣言の欠落を隠すための理由の抑止はしない (§14.3 と同じ)。たとえば L3 が無いとき、L12 の `トレース元` に書かれた `F-01` は `dangling_reference:DOC-L12-ACCEPTANCE:<テストID>:トレース元:F-01` になる。
- 診断に `required doc not created` と `required docs could not be read` の文字列を使わない (§8 の「読み取り例外を丸めない」)。consumer の利用者は、無い文書を §5 の `doc_type_id` で同定する。
- harness 専用の文書の path (`business-detail.md` / `nfr-grade.md`) は、consumer 分岐の message に現れない。

### 15.5 harness 分岐 (repo root) の不変条件

- harness 分岐は `analyzeG3Trace(loadDocs(repoRoot))` を現行のまま呼ぶ (§9)。5 文書のどれかが無ければ、現行と同じく `loadDocs` が最初に見つけた欠落で例外を投げ、handler が `g3-trace - violation: required docs could not be read (Error: required doc not created: <path>)` の 1 行に丸める。`<path>` は `loadDocs` に渡す harness の path (`docs/design/harness/...` / `docs/test-design/harness/...`) である。
- harness 分岐では、business-detail と nfr-grade を任意にしない。無いときに空として扱う、飛ばす、`missing_core_doc` に置き換える、のいずれも行わない。harness の G3 の保証 (§4 の表の harness 行) はこの 2 文書に依存するからである。
- 本節の縮退は consumer 分岐にだけ適用する。`docs/design/harness/` を持つ repo は、consumer 4 文書を持っていても harness 分岐であり、harness 専用の文書が無ければ上の 1 行で赤になる (`CANDIDATE-U-CTRACE-002`)。
- G1-trace の `loadG1TraceDocs` (`src/lint/g1-trace.ts`) の同じ例外は、consumer 分岐では §3.2 と §14.4 により呼ばれない。harness 分岐の G1 の例外の扱いは本節で変えない。

### 15.6 consumer の G3 が保証しないもの

consumer の G3-trace の PASS は、次を保証しない。これは縮退の結果であり、§4 の「同じ gate 名の 2 つの意味」の G3 の行を、文書の側から言い直したものである。

| harness の G3 の検査 (`src/lint/g3-trace.ts`) | 依存する harness 専用文書 | consumer での扱い |
|---|---|---|
| R2 (L3 FR → AC) と R3 / R3-rev (AC ↔ AT) の、`AC-FR-BR21-*` を含む AC の段 | business-detail | consumer のテンプレートに AC の段が無い。L3 機能 → L12 テストの直接の列 trace (T4 の参照先 `F`) だけを持つ。逆方向 (全機能のテスト被覆) は §11 の範囲外 |
| R4 (L1 NFR 15 件 → L3 nfr-grade) | nfr-grade | consumer の L1 第5章 非機能要求の trace は §11 の範囲外 |

- 後続で consumer にこれらの保証を足すときは、consumer のテンプレートの列で表せる規則として本設計文書を改訂する。harness 専用の文書を consumer に要求する形では足さない (§15.3 の (a) を採らない理由)。

### 15.7 DbC

| contract point | 条件 |
|---|---|
| pre | `repoRoot` は directory である。consumer 分岐の reader は §5 の 4 文書の path に対して、文書が無ければ `undefined` を返し、例外を投げない |
| post (縮退の入力) | consumer 分岐の G3-trace は、§5 の 4 文書だけを reader に要求する。`business-detail.md` と `nfr-grade.md` は、consumer layout と harness layout のどちらの path でも要求しない。文書が置かれていても結果を変えない |
| post (fail-close) | core 文書が 1 本でも無ければ `ok=false`。無い文書ごとに `missing_core_doc:<doc_type_id>` を 1 件返し、辞書順で全件返す |
| post (理由の重ね) | 無い core 文書について `doc_type_mismatch` / `required_table_missing` / `empty_required_set` を返さない。その文書の集合を参照先とする token の `dangling_reference` は返す |
| post (診断の形) | consumer 分岐の message は `consumer column trace` を含み、`required doc not created` / `required docs could not be read` を含まない。harness 専用の文書が無いことは、理由も message も増やさない |
| post (入口の一致) | 同じ repo に対して `lintG3Trace(repoRoot)` と public `ut-tdd gate G3` の trace-filtered messages は一致する。helper の `ok` は fixture の期待値で検証し、aggregate gate `passed` と比較しない (§10 invariant (入口の一致)) |
| invariant (harness 不変) | harness 分岐の G3-trace は、5 文書が揃った状態でも、1 本が無い状態でも、現行と同じ `ok` と messages を返す。無い状態の message は `g3-trace - violation: required docs could not be read (Error: required doc not created: <harness の path>)` の 1 行である |
| invariant (分岐の決め方) | 縮退の有無は §3 の分岐だけで決まる。個々の文書の有無で、harness 分岐の中に consumer の縮退を持ち込まない |

### 15.8 検証

テスト設計 `docs/test-design/harness/L7-consumer-trace-gates-test-design.md` の `CANDIDATE-U-CTRACE-046`〜`050` が本節を固定する。046 は Pack#11 の形の再現と helper/public gate の trace-filtered messages、047 は harness 専用文書が置かれた consumer での同じ比較、048 は core 文書の入力クラスごとの欠落と理由の重ね、049 は複数欠落の全件報告、050 は harness 分岐の不変である。既存の `CANDIDATE-U-CTRACE-019` (harness 専用文書を要求しない) と `021` (core 文書の欠落の fail-close) は、本節の前提として引き続き有効である。

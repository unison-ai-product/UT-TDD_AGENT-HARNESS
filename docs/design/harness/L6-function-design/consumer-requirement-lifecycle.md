---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_consumer_requirement_lifecycle
pair_artifact: docs/test-design/harness/L7-consumer-requirement-lifecycle-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2440
---

> **L6 contract marker**: `resolveRequirementLifecycle(input: RequirementLifecycleInput) => RequirementLifecycleResult`、`evaluateProvisionalScope(input: ProvisionalScopeInput) => ProvisionalScopeResult`、`routePrototypeFinding(input: PrototypeFindingRouteInput) => PrototypeFindingRouteResult` は unit-test-granularity contracts である。前提・事後・不変条件は §8、候補 oracle は対の L7 `CANDIDATE-U-CREQL-001〜015` が固定する。

# 導入先要件の暫定状態・範囲・プロト発見の関数設計 (issue #2440)

## 1. 目的

#2440 A12〜A14 のうち、consumer の要件行に付ける `provisional` / `frozen`、部分先行の範囲宣言、画面プロトで得た発見の還元先を定める。要求を AI が確定扱いにしたり、範囲外の変更やプロト発見を別の要件系統へ黙って流したりしない。

本書は設計契約だけを定める。新しい record、台帳、frontmatter key、command、gate、validator は追加しない。実装は FR-058 と既存の G3 consumer trace 経路へ接続する後続作業である。

## 2. 対象と境界

本契約は導入先 consumer の L3 要件で使う。L3 の既存分類を `functional` (非画面)、`screen-functional` (画面)、`connection` (接続) とする。harness 自身の L1・既存 trace の判定や shared `VALID_SUB_DOCS` は変更しない。

L1 の A8 BR 表は6列 `要求ID|要求名|目的|対象業務|優先度|出典` のまま保つ。A12 の状態列をこの表へ足さず、別の状態表も作らない。BR の表示状態は FR-058 の既存要求 record / IR の同じ `requirement ID + revision` に束縛された状態から投影する。record が無い、ID または revision が一致しない、複数候補が一致する場合は `frozen` を表示せず `provisional` とする。

A8 の BR 行だけでは revision を特定できず、現在の main に FR-058 の record provider / IR 実装は無い。実装側は既存 record / IR の対象 ID と revision を使うこと。ID・revision の新しい書式、手書きの同期表、別保管場所をこの設計で作らない。実在する正本から一意に同定できない場合は provisional のままにする。

frontmatter の文書状態 (`draft` / `confirmed` 等) と、個別の要求・要件の状態 (`provisional` / `frozen`) は別概念である。A12 は行単位で適用し、文書の状態を読み替えない。

## 3. 入力と結果

`resolveRequirementLifecycle` は要件 ID と revision に束縛された既存要求 record / IR、行の表示状態、および凍結根拠を入力する。`evaluateProvisionalScope` は既存の L2 木、frontmatter の範囲宣言、変更された L2 section ID、L3 からの参照を入力する。`routePrototypeFinding` はプロトから得た発見と A14 の還元先を入力する。

3 関数は決定的な結果と既存 lint に載せられる finding を返す。finding code は consumer lint の `<domain>.<snake_case>` 命名に合わせ、次をこの契約の出力名として使う。

| code | 種類 | 条件 |
|---|---|---|
| `requirements.lifecycle_record_unresolved` | `warn` | BR 状態の対象 ID / revision に一致する既存 record / IR が無い、または一意に定まらない。状態表示は `provisional`。 |
| `requirements.freeze_evidence_invalid` | `deny` | `frozen` への要求が FR-058 の根拠条件を満たさない。 |
| `requirements.provisional_scope_missing_at_g3` | `warn` | G3 判定時に `provisional_scope` key が無い。 |
| `requirements.provisional_scope_reference_overlap` | `warn` | 宣言範囲外の変更 section が、範囲内 L2 section も参照する L3 要件行から参照される。 |
| `requirements.prototype_route_unknown` | `deny` | prototype finding の還元先が欠落または許可集合外。 |

`warn` は非 blocking で情報を失わず、G2 reasoned hold の証跡ではない。`deny` は提案された状態遷移・routeを拒否し、既存 Lint 結果に理由を載せる。新しい command / gate を作る意味ではない。

## 4. 要件行の状態 (A12 / UTV4-FR-058)

L3 の各要件行は `状態` 列に `provisional` または `frozen` を持つ。省略値は `provisional`。状態は requirement record / IR 単位であり、行や文書全体を一括 freeze しない。文書一括 freeze は L3 / L4 owner の明示宣言がある場合だけ扱う。宣言は一括対象を示すもので、各 requirement ID / revision の FR-058 根拠条件を免除しない。

`frozen` への遷移は、FR-058 の次のどちらかを機械検証できる場合だけ許す。

1. 出どころが発注者の言葉である PO 指示 record が対象の requirement ID と revision に束縛され、その出どころと束縛が FR-001 と同じ検証を通る。
2. 対象の PoC ticket に結論と根拠を含む判定記録があり、その対象・revision に対する非著者 family review が `PASS` である。

AI lane の判断、review verdict 単独、出どころが agent 解釈の record、別 ID / revision の根拠は freeze を成立させない。freeze ごとの追加人間 decision record や ack は要求しない。条件を満たさない `frozen` 指定は deny し、状態は `provisional` のままにする。

provisional 要求から作った ticket は既存 FR-058 の `provisional_dependency` を保持する。view と製本物は両状態を見分けられる表示にする。要求の更新に応じた ticket の自動再作成はしない。

## 5. 部分先行の範囲 (A13 / #2303)

部分範囲を先行するとき、consumer の L3 文書 frontmatter に既存 key `provisional_scope:` を置き、既存 L2 木の section ID の集合で境界を宣言する。ID の文法や別 registry は作らない。未宣言と明示的な空集合は区別し、`[]` は部分先行範囲なし、key 不在は範囲未宣言とする。

G3 の判定時に key が無ければ `warn` を出す。宣言された範囲の外で L2 木が変更され、その section が宣言範囲内の L2 section も参照する L3 要件行から参照されていれば `warn` を出す。宣言済みの範囲内だけの変更、または参照されていない範囲外変更は、この overlap warning を出さない。

これらは部分先行の参照整合性を知らせる警告であり、G2 の出口や理由つき hold の要件を置き換えない。G2 の項目・hold の根拠は #2303 の正本に従い、本書はそれを追加・省略・合成しない。

## 6. プロト発見の還元先 (A14)

画面プロトで得た各発見は還元先を一つ持つ。許可値と L3 family の対応は次のとおり。

| A14 の値 | 還元する L3 family | 要件を再検討する対象 |
|---|---|---|
| `screen` | `screen-functional` | 対応する画面要件 |
| `non_screen` | `functional` | 対応する非画面要件 (機能・データ・権限・非機能) |
| `connection` | `connection` | 対応する接続要件 |

還元先は要件の系統を示す分類であり、採否ではない。#2441 の基礎調査 finding が持つ `adopt` / `reject` / `hold` という処置とは別軸である。#2316 の反復 feedback 型分類とも別で、相互に代用しない。還元先の記録だけで要件を改訂・freeze せず、FR-058 と通常の要件改訂経路を適用する。`non_screen` は非画面要件を再検討する唯一の A14 値であり、他の値から非画面要件を開き直さない。

## 7. 関数契約

| 関数 | unit contract |
|---|---|
| `resolveRequirementLifecycle(input: RequirementLifecycleInput) => RequirementLifecycleResult` | **前提**: 対象 ID / revision と、照合対象となる既存 record / IR 群を入力に持つ。record が無い場合もあり得る。freeze 根拠は FR-058 の PO 指示 record または PoC 判定記録 + 非著者 family `PASS` のいずれかである。**事後**: 状態省略は `provisional`。対象 ID / revision に一致する record が一意で、検証済み根拠も同じ ID / revision に束縛されるときだけ `frozen`。欠落・不一致・曖昧な BR record は `requirements.lifecycle_record_unresolved` と `provisional`、無効な freeze 根拠は `requirements.freeze_evidence_invalid` として deny。L1 BR view は既存 record / IR の状態を一意に投影し、6列 A8 table と別状態表を変更しない。**不変条件**: `provisional` の ticket は `provisional_dependency` を保持し、view は状態を視覚的に区別する。 |
| `evaluateProvisionalScope(input: ProvisionalScopeInput) => ProvisionalScopeResult` | **前提**: scope key、L2 tree section IDs、L2 change IDs、L3 requirement references、G3 判定コンテキストを受け取る。**事後**: G3 で宣言欠落なら `requirements.provisional_scope_missing_at_g3`、宣言範囲外変更が in-scope L3 参照に触れたら `requirements.provisional_scope_reference_overlap` を warning として返す。該当しない場合は warning 0。**不変条件**: warning は非 blocking で G2 reasoned hold を表現・解消せず、G2 結果を変えない。 |
| `routePrototypeFinding(input: PrototypeFindingRouteInput) => PrototypeFindingRouteResult` | **前提**: 1 件の prototype finding と A14 値を受け取る。**事後**: 3値を正しい L3 family に対応付ける。未指定または未知値は `requirements.prototype_route_unknown` として deny し、要件を更新しない。**不変条件**: `non_screen` だけが非画面要件の再検討を開く。分類を採否・#2316 feedback 型・freeze 判定に流用しない。 |

## 8. 不変条件と失敗時の扱い

- A8 の BR 表は6列のまま、BR 状態は既存 FR-058 record / IR の ID・revision 結合から投影する。補助 table / registry / state ledger は作らない。
- `provisional` が既定であり、根拠不在・破損・ID / revision 不一致・独立 review 条件不成立は `frozen` へ倒さない。
- G3 の `provisional_scope` warning は G2 の reasoned hold と独立で、hold を暗黙に作らない。
- A14 はプロト発見の要件 family routing だけを担い、調査 finding の採否や反復 feedback の分類を置き換えない。
- いずれの関数も情報不足を成功扱いせず、状態更新は出力結果を消費する既存経路に任せる。

## 9. 依存と未実装事項

UTV4-FR-058 / UTV4-AC-071 は v4 candidate の要件である。FR-016 は discovery event store と deterministic L3 compiler を作らないと定めている。現 main に `provisional` / `frozen` / `provisional_dependency` の runtime 実装は無い。A12〜A14 の consumer 実装は本書の freeze 後の別工程であり、FR-058 の既存要求 record / IR から ID・revision・状態・検証済み根拠を読み取る接続点を確定する。接続点を現状の L1 table や新設 registry で代替しない。

実装前に candidate AC と consumer template / lint の配布面を揃える。L1 profile の BR 表選択は #2658 の対設計に属し、G2 入口・hold 条件は #2303、feedback の反復通知は #2316、基礎調査の採否は #2441 の責務である。これらの責務を本書へ複製しない。

## 10. 範囲外

- harness 自身の L1 表・trace の変更、L1 consumer profile の再設計、A8 の列変更。
- G2 の exit criteria と reasoned hold の構造 (#2303)、調査対象・取得範囲・採否 (#2441)、反復 feedback の型・計数 (#2316)。
- record / IR、template、lint、schema、runtime の実装および既存正本に無い ID / revision の新しい文法。

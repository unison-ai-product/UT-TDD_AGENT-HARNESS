---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_consumer_requirement_lifecycle
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-requirement-lifecycle-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2440
---

> **L6 contract marker**: `resolveRequirementLifecycle(input: RequirementLifecycleInput) => RequirementLifecycleResult`、`evaluateProvisionalScope(input: ProvisionalScopeInput) => ProvisionalScopeResult`、`routePrototypeFinding(input: PrototypeFindingRouteInput) => PrototypeFindingRouteResult` は unit-test-granularity contracts である。前提・事後・不変条件は §7、候補 oracle は対の L7 `CANDIDATE-U-CREQL-001〜018` が固定する。

# 導入先要件の暫定状態・範囲・プロト発見の関数設計 (issue #2440)

## 1. 目的

#2440 A12〜A14 のうち、consumer の要件行に付ける `provisional` / `frozen`、部分先行の範囲宣言、画面プロトで得た発見の還元先を定める。要求を AI が確定扱いにしたり、範囲外の変更やプロト発見を別の要件系統へ黙って流したりしない。

本書は設計契約だけを定める。A13 の `provisional_scope` は #2303 の範囲宣言を consumer L3 文書で表すために新設する frontmatter key であり、既存 key ではない。新しい record、台帳、command、gate、validator は追加しない。実装は FR-058 と既存の G3 consumer trace 経路へ接続する後続作業である。

## 2. 対象と境界

本契約は導入先 consumer の L3 要件で使う。consumer 契約上の family は `functional` (非画面)、`screen-functional` (画面)、`connection` (接続) とする。`functional` と `screen-functional` は shared `VALID_SUB_DOCS.L3` に既存の値だが、`connection` は新設する consumer family であり、現 main の shared schema には無い。実装時は harness 自身の文書判定を変えず consumer profile を分けた上で consumer 用 L3 schema に追加する必要がある。本書は実装・schema 変更自体は行わない。

L1 の A8 BR 表は #2658 の未 merge 対設計に依存する提案であり、その案が採択された場合は6列 `要求ID|要求名|目的|対象業務|優先度|出典` とする。A12 の状態列をこの表へ足さず、別の状態表も作らない。BR の表示状態は FR-058 の既存要求 record / IR の同じ `requirement ID + revision` に束縛された状態から投影する。record が無い、ID または revision が一致しない、複数候補が一致する場合は `frozen` を表示せず `provisional` とする。A8 の列構成は #2658 の未 merge 対設計に依存する提案であり、表形式を既存・凍結済みの契約とは扱わない。

A8 の BR 行だけでは revision を特定できず、現在の main に FR-058 の record provider / IR 実装は無い。実装側は既存 record / IR の対象 ID と revision を使うこと。ID・revision の新しい書式、手書きの同期表、別保管場所をこの設計で作らない。実在する正本から一意に同定できない場合は provisional のままにする。

frontmatter の文書状態 (`draft` / `confirmed` 等) と、個別の要求・要件の状態 (`provisional` / `frozen`) は別概念である。A12 は行単位で適用し、文書の状態を読み替えない。

## 3. 入力と結果

`resolveRequirementLifecycle` は要件 ID と revision に束縛された既存要求 record / IR、行の表示状態、および凍結根拠を入力する。文書一括 freeze を要求する場合は、対象 L3 / L4 owner の明示宣言と対象文書を同じ呼出しに入力する。`evaluateProvisionalScope` は既存の L2 木、frontmatter の範囲宣言、変更された L2 section ID、L3 からの参照を入力する。`routePrototypeFinding` はプロトから得た発見と A14 の還元先を入力する。

3 関数は決定的な結果と既存 lint に載せられる finding を返す。finding code は consumer lint の `<domain>.<snake_case>` 命名に合わせ、次をこの契約の出力名として使う。

| code | 種類 | 条件 |
|---|---|---|
| `requirements.lifecycle_record_unresolved` | `warn` | BR 状態の対象 ID / revision に一致する既存 record / IR が無い、または一意に定まらない。状態表示は `provisional`。この場合は freeze 根拠の評価より先に本 finding を返し、`requirements.freeze_evidence_invalid` は重ねない。 |
| `requirements.freeze_evidence_invalid` | `deny` | 一意な対象 record / IR が解決済みで、`frozen` への要求が FR-058 の根拠条件を満たさない。 |
| `requirements.bulk_freeze_declaration_invalid` | `deny` | 文書一括 freeze 要求に対象 L3 / L4 owner の明示宣言が無い、または宣言対象文書と要求対象が一致しない。 |
| `requirements.provisional_scope_missing_at_g3` | `warn` | G3 判定時に `provisional_scope` key が無い。 |
| `requirements.provisional_scope_reference_overlap` | `warn` | 宣言範囲外の変更 section が、範囲内 L2 section も参照する L3 要件行から参照される。 |
| `requirements.prototype_route_unknown` | `deny` | prototype finding の還元先が欠落または許可集合外。 |

`warn` は非 blocking で情報を失わず、G2 reasoned hold の証跡ではない。`deny` は提案された状態遷移・routeを拒否し、既存 Lint 結果に理由を載せる。新しい command / gate を作る意味ではない。

## 4. 要件行の状態 (A12 / UTV4-FR-058)

L3 の各要件行は `状態` 列に `provisional` または `frozen` を持つ。省略値は `provisional`。状態は requirement record / IR 単位であり、行や文書全体を暗黙に一括 freeze しない。L3 / L4 owner が対象文書の一括 freeze を明示的に要求した場合だけ、個々の行の遷移要求へ展開する。一括宣言は対象集合を示す要求であり、各 requirement ID / revision の FR-058 根拠条件を免除せず、それ自体を freeze 根拠として使わない。owner 宣言が無い一括要求は受理しない。

`frozen` への遷移は、FR-058 の次のどちらかを機械検証できる場合だけ許す。

1. 出どころが発注者の言葉である PO 指示 record が対象の requirement ID と revision に束縛され、その出どころと束縛が FR-001 と同じ検証を通る。
2. 対象の PoC ticket に結論と根拠を含む判定記録があり、その対象・revision に対する非著者 family review が `PASS` である。

AI lane の判断、review verdict 単独、出どころが agent 解釈の record、別 ID / revision の根拠は freeze を成立させない。freeze ごとの追加人間 decision record や ack は要求しない。対象 record が欠落・不一致・多重一致なら `requirements.lifecycle_record_unresolved` のみを返して評価を終える。一意な record があり、要求状態が `frozen` で FR-058 条件を満たさない場合は `requirements.freeze_evidence_invalid` を deny として返す。いずれも状態は `provisional` のままにする。

provisional 要求から作った ticket は既存 FR-058 の `provisional_dependency` を保持する。view と製本物は両状態を見分けられる表示にする。要求の更新に応じた ticket の自動再作成はしない。

## 5. 部分先行の範囲 (A13 / #2303)

部分範囲を先行するとき、consumer の L3 文書 frontmatter に新設 key `provisional_scope:` を置き、既存 L2 木の section ID の集合で境界を宣言する。ID の文法や別 registry は作らない。未宣言と明示的な空集合は区別し、`[]` は部分先行範囲なし、key 不在は範囲未宣言とする。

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
| `resolveRequirementLifecycle(input: RequirementLifecycleInput) => RequirementLifecycleResult` | **前提**: 対象 ID / revision と、照合対象となる既存 record / IR 群を入力に持つ。record が無い場合もあり得る。freeze 根拠は FR-058 の PO 指示 record または PoC 判定記録 + 非著者 family `PASS` のいずれかである。**事後**: 状態省略は `provisional`。対象 ID / revision に一致する record が一意で、検証済み根拠も同じ ID / revision に束縛されるときだけ `frozen`。文書一括 freeze request は owner 宣言と対象文書の一致を要し、各行を個別評価へ展開する。宣言不在・対象不一致は `requirements.bulk_freeze_declaration_invalid` として一括要求のみを拒否し、単一行の通常判定は変えない。欠落・不一致・曖昧な BR record は `requirements.lifecycle_record_unresolved` と `provisional`、無効な freeze 根拠は `requirements.freeze_evidence_invalid` として deny。L1 BR view は既存 record / IR の状態を一意に投影し、A8 の6列表提案 (#2658 の未 merge 対設計に依存) と別状態表を変更しない。**不変条件**: `provisional` の ticket は `provisional_dependency` を保持し、view は状態を視覚的に区別する。 |
| `evaluateProvisionalScope(input: ProvisionalScopeInput) => ProvisionalScopeResult` | **前提**: scope key、L2 tree section IDs、L2 change IDs、L3 requirement references、G3 判定コンテキストを受け取る。**事後**: G3 で宣言欠落なら `requirements.provisional_scope_missing_at_g3`、宣言範囲外変更が in-scope L3 参照に触れたら `requirements.provisional_scope_reference_overlap` を warning として返す。該当しない場合は warning 0。**不変条件**: warning は非 blocking で G2 reasoned hold を表現・解消せず、G2 結果を変えない。 |
| `routePrototypeFinding(input: PrototypeFindingRouteInput) => PrototypeFindingRouteResult` | **前提**: 1 件の prototype finding と A14 値を受け取る。**事後**: 3値を正しい L3 family に対応付ける。未指定または未知値は `requirements.prototype_route_unknown` として deny し、要件を更新しない。**不変条件**: `non_screen` だけが非画面要件の再検討を開く。分類を採否・#2316 feedback 型・freeze 判定に流用しない。 |

## 8. 不変条件と失敗時の扱い

- A8 の BR 表は6列のまま、BR 状態は既存 FR-058 record / IR の ID・revision 結合から投影する。補助 table / registry / state ledger は作らない。
- `provisional` が既定であり、根拠不在・破損・ID / revision 不一致・独立 review 条件不成立は `frozen` へ倒さない。
- G3 の `provisional_scope` warning は G2 の reasoned hold と独立で、hold を暗黙に作らない。
- A14 はプロト発見の要件 family routing だけを担い、調査 finding の採否や反復 feedback の分類を置き換えない。
- いずれの関数も情報不足を成功扱いせず、状態更新は出力結果を消費する既存経路に任せる。

## 9. 依存と未実装事項

UTV4-FR-058 / UTV4-AC-071 は v4 candidate の要件である。FR-016 は discovery event store と deterministic L3 compiler を作らないと定めている。現 main に `provisional` / `frozen` / `provisional_dependency` / `provisional_scope` の runtime または frontmatter schema 実装は無い。`connection` も現 main の shared L3 schema には無い。#2440 A5 は consumer 用に新設する family としており、後続実装で consumer profile と shared harness schema の境界を保って追加する。A12〜A14 の consumer 実装は本書の freeze 後の別工程であり、FR-058 の既存要求 record / IR から ID・revision・状態・検証済み根拠を読み取る接続点を確定する。接続点を現状の L1 table や新設 registry で代替しない。

実装前に candidate AC と consumer template / lint の配布面を揃える。L1 profile の BR 表選択は #2658 の対設計に属し、G2 入口・hold 条件は #2303、feedback の反復通知は #2316、基礎調査の採否は #2441 の責務である。これらの責務を本書へ複製しない。L3 / L4 間の解釈齟齬や AI lane 間の解釈齟齬を受けたときの discrepancy record 作成と上流 owner への還元も本書の実行契約には含めず、FR-058 / AC-071 (d) を所有する既存の discrepancy 経路に従う。

## 10. 範囲外

- harness 自身の L1 表・trace の変更、L1 consumer profile の再設計、A8 の列変更。
- G2 の exit criteria と reasoned hold の構造 (#2303)、調査対象・取得範囲・採否 (#2441)、反復 feedback の型・計数 (#2316)。
- record / IR、template、lint、schema、runtime の実装および既存正本に無い ID / revision の新しい文法。

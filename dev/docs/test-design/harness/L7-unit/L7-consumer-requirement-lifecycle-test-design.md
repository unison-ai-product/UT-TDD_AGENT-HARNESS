---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
owner: PM
artifact_role: topic_consumer_requirement_lifecycle_test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-requirement-lifecycle.md
issue: 2440
---

# 導入先要件の暫定状態・範囲・プロト発見のテスト設計 (#2440)

## 1. 位置付け

対の L6 は `dev/docs/design/harness/L6-function-design/consumer-requirement-lifecycle.md` である。本書は L6 §4〜§8 の3関数を単体テスト粒度で固定する。次の ID は候補であり、実装済み・凍結済みの oracle を意味しない。

候補 family は `CREQL`、ID は `CANDIDATE-U-CREQL-001〜018` とする。L6 は A12〜A14 の単位契約と依存を所有し、L7 は関数境界の入力・出力・negative oracle を所有する。共有 `L7-unit-test-design.md` に別の oracle 索引を増やさない。

## 2. fixture と測定対象

- lifecycle fixture は、対象 ID / revision を持つ1件の requirement record、同じ対象を表示する consumer L3 row、および別 ID / revision の対照 record を使う。PO provenance と PoC / review evidence は、それぞれ独立に差し替えられる。
- A8 fixture は #2658 の未 merge 対設計に依存する提案列 `要求ID|要求名|目的|対象業務|優先度|出典` の6列を使う。列数・列名はこの候補 fixture 内で比較し、#2658 の採択前に既存の L1 table 契約とはみなさない。状態を追加列にも別の状態表にも出さず、record / IR に一致する状態だけを view へ投影する。
- scope fixture は既存 L2 tree fixture が持つ section ID を入力する。`scope-a` 等のテスト値は fixture 内だけの識別子であり、section ID の文法を定めない。A8 の6列 table は #2658 の未 merge 対設計に依存する提案であり、この L7 の fixture では列数・列名の候補だけを比較する。明示 `[]` は部分範囲なし、key 不在は未宣言として扱う。
- overlap fixture は L3 requirement ID から参照する L2 section ID を持たせ、同じ変更を「参照先あり / 参照先なし」で比較する。
- prototype fixture は同じ prototype observation を3値で各1回入力し、L3 family の routing 結果を比較する。欠落値・未知値は別fixtureにする。

## 3. 要件状態の候補 oracle

| 候補ID | 対象 | 入力と期待結果 | 殺す mutation |
|---|---|---|---|
| CANDIDATE-U-CREQL-001 | `resolveRequirementLifecycle` | 行状態が省略された対象 record / IR は `provisional` を返す。 | 省略状態を `frozen` や空状態で返す。 |
| CANDIDATE-U-CREQL-002 | 同上 | 検証済み PO 指示 record の出どころ、対象 ID、revision が対象 requirement record / IR と全て一致すると `frozen` を返す。 | source だけ、または対象 ID だけを照合し revision mismatch を通す。 |
| CANDIDATE-U-CREQL-003 | 同上 | PO 指示の出どころが agent 解釈、未検証、別 target ID、別 revision のどれかなら `requirements.freeze_evidence_invalid` で `frozen` を deny し `provisional` を返す。 | AI の解釈や別 revision の根拠で freeze する。 |
| CANDIDATE-U-CREQL-004 | 同上 | PoC ticket に対象・結論・根拠があり、同じ target ID / revision に admission 済み非著者 family review `PASS` があると `frozen` を返す。 | review が同 family / author、別 target、または別 revision でも受理する。 |
| CANDIDATE-U-CREQL-005 | 同上 | PoC 判定記録または結論・根拠が無い、review が欠落 / `FLAG` / 同 family のいずれかなら `requirements.freeze_evidence_invalid` で freeze を deny する。record / IR が解決できない場合は `requirements.lifecycle_record_unresolved` のみを返し、根拠評価は行わない。 | PoC のみ、または不適格 review で freeze する。 |
| CANDIDATE-U-CREQL-006 | 同上 | AI lane の判断または review verdict 単独は freeze 根拠として拒否する。別の人間 ack を必要条件にせず、FR-058 が定める2経路だけを受ける。 | AI/verdict 単独を許可する、またはFR-058が廃止した人間 ack を追加要求する。 |
| CANDIDATE-U-CREQL-007 | `resolveRequirementLifecycle` と view projection | provisional requirement から派生した ticket は `provisional_dependency` を保持し、view は `provisional` と `frozen` を見分けられる。要求更新時に ticket を自動再作成しない。 | dependency を落とす、同じ表示にする、自動再作成する。 |
| CANDIDATE-U-CREQL-008 | A8 BR view projection (#2658 未 merge 対設計への依存) | 6列の A8 table を変更せず、同一 requirement ID / revision に結び付く既存 record / IR の状態を表示する。record欠落・不一致・多重一致では `requirements.lifecycle_record_unresolved` warning と `provisional` を返し、freeze 根拠の評価は行わない。補助状態表は生成しない。 | A8へ第7列を足す、状態表を作る、IDのみで異 revision を結合する、未解決を `frozen` にする。 |

## 4. 部分範囲の候補 oracle

| 候補ID | 対象 | 入力と期待結果 | 殺す mutation |
|---|---|---|---|
| CANDIDATE-U-CREQL-009 | `evaluateProvisionalScope` | 宣言集合 `{scope-a}`、変更集合 `{scope-a}`、全 L3 requirement references `{scope-a}` → overlap warning 0。 | 範囲内の変更または全参照が宣言内の要件にも警告する。 |
| CANDIDATE-U-CREQL-010 | 同上 | 宣言範囲の L2 section と範囲外 section の両方を参照する L3 requirement があり、その範囲外 section が変更される → `requirements.provisional_scope_reference_overlap` warning 1。範囲外変更が宣言範囲内の L3 reference に触れなければ warning 0。 | 参照 overlap を見落とす、または全ての範囲外変更を無条件 warning にする。 |
| CANDIDATE-U-CREQL-011 | 同上 | G3 で `provisional_scope` key 自体が無い → `requirements.provisional_scope_missing_at_g3` warning 1。key があり値が明示 `[]` → missing warning 0。両方とも非 blocking であり、G2 reasoned hold の有無・根拠・判定は変えない。 | 宣言欠落を黙認する、`[]` を未宣言として扱う、warning を G2 hold として数える、または G2 の独立した hold 判定を迂回する。 |

## 5. プロト発見の候補 oracle

| 候補ID | 対象 | 入力と期待結果 | 殺す mutation |
|---|---|---|---|
| CANDIDATE-U-CREQL-012 | `routePrototypeFinding` | `screen` → `screen-functional`、`non_screen` → `functional`、`connection` → `connection` をそれぞれ返す。 | いずれかの値を別 family へ送る。 |
| CANDIDATE-U-CREQL-013 | 同上 | 還元先が欠落または未知値 → `requirements.prototype_route_unknown` deny finding、route先・要件更新なし。 | 不明値を既定familyへ黙って流す。 |
| CANDIDATE-U-CREQL-014 | 同上 | `non_screen` だけが非画面要件の再検討を開く。`screen` と `connection` はそれぞれ対応する系統だけを指し、`connection` は新設する consumer family として consumer profile/schema でのみ許可し、shared `VALID_SUB_DOCS.L3` の既存値とは扱わない。非画面要件を開き直さない。 | screen / connection 発見で非画面要件を再検討する。 |
| CANDIDATE-U-CREQL-015 | routing 境界 | prototype finding の A14 値を、#2441 research finding の `adopt` / `reject` / `hold`、または #2316 recurring-feedback 型として受理・変換しない。 | 3つの異なる判断軸を同じenumやrecordへ統合する。 |

## 6. 文書一括 freeze の候補 oracle

| 候補ID | 対象 | 入力と期待結果 | 殺す mutation |
|---|---|---|---|
| CANDIDATE-U-CREQL-016 | `resolveRequirementLifecycle` の一括要求展開 | L3 / L4 owner の明示宣言が対象文書を指定する (呼出し入力としてその宣言を渡す。新しい永続 record は作らない)。一括要求の各行は通常の ID / revision 単位で FR-058 根拠を個別検証し、有効な行だけ `frozen`、根拠の無い行は `requirements.freeze_evidence_invalid` deny と `provisional` を返す。一括宣言を個別根拠の代用にしない。 | 一括宣言を全行の根拠として扱い、FR-058 未充足の行を frozen にする。 |
| CANDIDATE-U-CREQL-017 | 同上 | 同じ一括要求に対し L3 / L4 owner の明示宣言が無い、または対象文書が一致しない → `requirements.bulk_freeze_declaration_invalid` deny で一括要求を拒否し、既存行の状態を一括変更しない。単一行の独立した FR-058 根拠経路は影響を受けない。 | owner 宣言無し・別文書の宣言を一括 freeze として受理する、または拒否時に単一行の通常判定まで変更する。 |

## 7. finding の優先 oracle

| 候補ID | 対象 | 入力と期待結果 | 殺す mutation |
|---|---|---|---|
| CANDIDATE-U-CREQL-018 | `resolveRequirementLifecycle` | 要求状態が `frozen` でも対象 ID / revision の record / IR が無い・不一致・多重一致なら `requirements.lifecycle_record_unresolved` warning のみを返し、`provisional` とする。freeze 根拠は評価せず、`requirements.freeze_evidence_invalid` は併記しない。 | 解決不能時に `freeze_evidence_invalid` を重ねる、または未解決要求を `frozen` にする。 |

## 8. 受入範囲と候補状態

これらは L6 の関数契約を検証可能な形にした unit oracle 候補である。実装の有無、candidate AC の凍結、G3 lint 配線、G2 の受入完了を主張しない。G2 exit と hold の理由付き受入は #2303 の担当であり、A13 warning の候補をその代用にしない。

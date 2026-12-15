---
layer: L6
artifact_type: design_doc
status: draft
owner: PM
sub_doc: function-spec
artifact_role: topic_consumer_l3_requirements
pair_artifact: docs/test-design/harness/L7-consumer-l3-requirements-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2440
---

> **L6 contract marker**: Consumer L3 logical requirement layout, typed identifiers, connection references, and G2 A19 warning contract for issue #2440. DbC pre/post/invariant are in §1.7; candidate oracle details are in the paired L7 document.

# Consumer L3 requirements and connections — function design (issue #2440)

## 1. Consumer L3 の三系統と接続検査 (issue #2440 A6/A7/A9/A10/A11/A19)

### 1.1 目的と所有境界

consumer の L3 要件を、非画面・画面・接続の3つの論理区分に分ける。非画面と画面はそれぞれ要件本文を定義する場所であり、接続は両側の ID を結ぶ参照専用の場所である。新しい layer、gate command、CLI command は追加しない。G2 の出力へ接続検査を載せ、G1/G3 の既存 trace helper と harness 分岐は後述の差分以外を変えない。

consumer profile と L1 業務要求表の入力は対の `consumer-l1-profile.md` を正本とする。本書は L3 の path・logical section・ID・接続関係と、G2 が消費する3 warningの意味を固定する。A8 の BR table は `展開先` 列を持たず、既存 DEC-1 の逆参照を G1 coverage に使う。L2 の `画面ID` は `consumer-trace-gates.md` §14 の表由来・任意 prefix を維持し、A10 は L3 `SR` と L2 の画面 ID を別の識別子として扱う。

### 1.2 L3 の文書配置 (A6 / A7)

非画面の physical document は既存の `L3-functional-requirements.md` / `DOC-L3-FUNCTIONAL` を流用する。別ファイル形式の template path と consumer layout path は次のとおりである。

| 論理区分 | template path | `doc_type_id` | consumer layout path |
|---|---|---|---|
| 非画面 | `docs/templates/vmodel/L3-functional-requirements.md` (既存) | `DOC-L3-FUNCTIONAL` (既存) | `docs/design/L3-functional/functional-requirements.md` (既存) |
| 画面 | `docs/templates/vmodel/L3-screen-requirements.md` (新規) | `DOC-L3-SCREEN-REQUIREMENTS` (新規) | `docs/design/L3-functional/screen-requirements.md` (新規) |
| 接続 | `docs/templates/vmodel/L3-connection-requirements.md` (新規) | `DOC-L3-CONNECTION` (新規) | `docs/design/L3-functional/connection-requirements.md` (新規) |

A7 の小規模配置は、既存 `docs/design/L3-functional/functional-requirements.md` (`DOC-L3-FUNCTIONAL`, `sub_doc: functional`) を唯一の physical container とし、同じ3つの logical section heading の下に各区分の表を置く。複合 `sub_doc` / 新しい複合 `doc_type_id` は作らない。別ファイル配置では各ファイルが対応する1区分の見出しと表を持つ。

| 配置 | 必須条件 | 不許可 |
|---|---|---|
| 別ファイル | 3 path の各文書が存在し、各 `doc_type_id` と logical section/table が1つずつ一致する | いずれか1文書だけ無いのに単一ファイルへ fallback する |
| 小規模 bundled | `DOC-L3-FUNCTIONAL` の1文書に `#### 非画面要件` / `#### 画面要件` / `#### 接続要件` の各 section と各必須表が1つずつ存在し、screen / connection の separate path は無い | 1〜2 section だけの部分 bundled、別ファイルと bundled section の混在、同じ表の複数宣言 |

どちらの配置にも一致しない、または両配置を混在させた場合は `ok=false` とし、layout ambiguity / missing section を診断する。内容の union、path fallback、同一 ID の重複を配置選択の合図に使わない。new doc type の catalog row と clean Pack template registration は Green implementation の前提であり、本 docs-only design PR では変更しない。

### 1.3 L3 の定義表と ID (A9 / A10 / A11)

表は section heading と全必須列で同定する (§6.2 と同じ読み取り規則)。ID は列から抽出し、指定の型別 prefix を別途検証する。数字の桁数は固定しない。L2 の `画面ID` はこの prefix 検査の対象にしない。

| 定義サイト | heading | 必須列 | ID 列と値 |
|---|---|---|---|
| 非画面: 機能 | `##### 3-1 機能一覧` (既存) | `機能ID` `機能名` `概要` `ロール` `トレース元` | `機能ID`: `F-<digits>` |
| 非画面: 非機能 | `##### 非機能要件一覧` | `ID` `分類` `要件内容` `トレース元` | `ID`: `NFR-<digits>` |
| 非画面: 外部 IF | `##### 外部インターフェース一覧` | `IF-ID` `名称` `方式` `相手` `トレース元` | `IF-ID`: `IF-<digits>` |
| 画面 | `##### 画面要件一覧` | `画面要件ID` `画面ID` `要件内容` `操作` `状態` | `画面要件ID`: `SR-<digits>`。`画面ID` は L2 §6.1 の `S` への参照 |
| 接続 | `##### 接続要件一覧` | `接続ID` `画面要件ID` `操作` `非画面要件ID` `返るもの` `状態` (A11 の6列) | `接続ID`: `CN-<digits>`。参照列は `画面要件ID` と `非画面要件ID` |

`F` / `NFR` / `IF` / `SR` の表は定義サイトで、定義 ID は全サイトを通じて一意である。接続表は定義サイトではない。A11 の `操作` と `返るもの` は参照行を読むための短い既存ラベルであり、要件本文・仕様・受入条件を書き直す欄ではない。追加列に定義本文を置かない。

型別 prefix に合わない token は `invalid_id:<doc_type_id>:<ID列>:<token>` として違反にし、ID set に入れない。定義 ID の重複は §1.5 の `connection.duplicate_definition` warning として全件返す。L2 `画面ID` は型別 prefix の検査対象外である。

### 1.4 L3 の参照方向 (A8 / A10 / A11)

| 始点 | 列 | 参照先 | gate / 判定 |
|---|---|---|---|
| L1 business requirement (`R`) | 参照列なし | L3 非画面の各 `トレース元` が `R` を逆参照 | G1 T1 が各 R を少なくとも1回要求。L1 に `展開先` を新設しない |
| L2 screen (`S`) | `関連機能` | L3 非画面機能 (`F`) | G1 T2 を維持 |
| L3 screen requirement (`SR`) | `画面ID` | L2 screen (`S`) | G2 が存在を照合。未実在は標準 `dangling_reference` |
| L3 connection (`CN`) | `画面要件ID` | L3 screen requirement (`SR`) | G2 の `connection.dangling_ref` |
| L3 connection (`CN`) | `非画面要件ID` | L3 `F ∪ NFR ∪ IF` | G2 の `connection.dangling_ref` |
| L3 non-screen definition (F/NFR/IF) | `トレース元` | L1 business requirement (`R`) | G3 T3 が全 token を検証。SR/CN はこの列を持たず、CN は BR を直接参照しない |
| L12 acceptance (`T`) | `トレース元` | `R ∪ S ∪ F` | 既存 G3 T4 を維持。SR/CN graph は G2 §1.5 が検査する |

接続は `SR → CN → F/NFR/IF` であり、`CN` に BR token を重ねない。G1 T1 の逆参照 coverage、G1 T2、G3 T3/T4 は独立に残し、接続 warning を理由にこれらを skip しない。

### 1.5 A19 warning の決定規則

接続 analyzer は1件ごとに warning を返し、3種の finding code を使う。warning 自体は L3 要件本文を書き換えず、意味的な同等性を主張しない。

| finding | 正確な発火条件 |
|---|---|
| `connection.operation_unmapped:<SR>` | 画面要件表の `操作` が空でない SR について、同じ `画面要件ID` と同じ `操作` label を持つ CN row が0件 |
| `connection.dangling_ref:<CN>:<列>:<token>` | CN row の `画面要件ID` が `SR` set に無い、`非画面要件ID` が `F ∪ NFR ∪ IF` に無い、SRに属する既存の `操作` label と CN の label が一致しない、または `返るもの` が空。空値は `<empty>` と記録する。各finding対象につき1件 |
| `connection.duplicate_definition:<ID>` | 同じ定義 ID が複数の定義行にある。定義site (`F/NFR/IF/SR`) 全体で検出し、同じ ID を1 finding targetとして報告する。本文一致・意味的類似性・言い換えは検出対象にしない |

connection table は A11 の6列をその順序で持つ。列が足りない場合は `required_table_missing`、余分な列は `unexpected_table_column:<doc_type_id>:<column>` として fail-close する。余分な列のうち `要件内容` / `概要` / `説明` / `受入条件` / `期待結果` のいずれかを定義列として使う場合は、加えて `connection.duplicate_definition:<CN>:<column>` warning を出す。A11 の `操作` / `返るもの` は値の短い既存ラベル参照で、`返るもの` は空にできない。参照先の意味的な妥当性は既存レビューに委ね、analyzer は推測しない。意味解釈の具体的な既存レビュー欄は12/17の照合未決とする。

### 1.6 G2 出口との接続 (A19 / #2303)

3つの `connection.*` code は analyzer 上で warning のままにする。既存 `ut-tdd gate G2` は同じ connection result を出力に含め、別の command や gate name を作らない。G2 exit 条件は、warning 0件、または既存 G2 decision evidence が個々の finding code/target ID と非空の理由を同一 hold として結び付けることである。証拠の無い warning は unresolved gap として G2 を exit-ready と扱わない。A19 warning の severity は fail code に変更しない。

A12-A14 (`provisional`/`frozen`、`provisional_scope`、prototype finding destination) は別契約として参照するだけで、本節の warning や hold の代わりにしない。G2 hold を記録する既存の evidence path / shape は現行 docs/source からまだ確定していないため、12/17 の凍結前に照合する。既存 record に finding ID と理由を結び付ける欄が無いと確認された場合、本設計は新 schema を足して完了扱いにせず、未決として残す。

### 1.7 DbC / 検証

| contract point | 条件 |
|---|---|
| pre | analyzer reader は document が無ければ `undefined` を返し、例外を投げない。consumer/harness 分岐は既存の `resolveDesignRoot` のみで決める |
| post (layout) | A6 separate layout か A7 bundled layout のどちらか一方だけを受理し、どちらでも同じ logical sets と findings を返す。mixed/partial layout、欠落表、誤った `doc_type_id` は fail-close |
| post (typed ID) | F/NFR/IF/SR/CN の prefixを各表の ID列で検証し、不正 token は `invalid_id` として違反にする。定義 ID重複は `connection.duplicate_definition` warning。L2 の画面 ID namespace は既存どおり表由来で任意 prefix |
| post (warning) | A19 の3 warningを全件返す。`返るもの` の空値は dangling finding、参照先としての意味は既存 review に残す。G2 exit は 0件または既存の finding-bound reasoned hold だけを許す |
| invariant (read-only) | G1/G2/G3 analyzer は文書を変更せず、G2 warningをG1/G3 outputやharness resultへ混ぜない |
| invariant (hold evidence) | `provisional` / `provisional_scope` だけで A19 warning をhold済みにしない。12/17照合で見つかった既存 evidence record の finding ID と理由のみを参照する |

L7 の `CANDIDATE-U-CTRACE-056`〜`059` が、A6/A7 layout、A8逆参照、A9〜A11 typed references、A19 finding と G2 warning/hold projection を固定する。G2 hold record の path / field が12/17時点で確認できない場合、059 は「証拠のないholdはexit-readyでない」を oracle にし、存在しない保存先を仮定しない。

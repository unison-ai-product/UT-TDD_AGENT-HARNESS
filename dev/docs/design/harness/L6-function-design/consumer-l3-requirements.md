---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_consumer_l3_requirements
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-l3-requirements-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2440
---

> **L6 contract marker**: issue #2440 の consumer L3 三系統・型別ID・接続参照と G2 A19 warning の契約。`analyzeConsumerL3Connections(reader: DocumentReader) => ConsumerL3ConnectionResult` を定める。DbC は §1.7、oracle は対の L7 文書を参照。

# consumer L3 要件と接続 — 関数設計 (issue #2440)

## 1. Consumer L3 の三系統と接続検査 (issue #2440 A6/A7/A9/A10/A11/A19)

### 1.1 目的と所有境界

consumer の L3 要件を、非画面・画面・接続の3つの論理区分に分ける。非画面と画面はそれぞれ要件本文を定義する場所であり、接続は両側の ID を結ぶ参照専用の場所である。新しい layer、gate command、CLI command は追加しない。G2 の出力へ接続検査を載せ、G1/G3 の既存 trace helper と harness 分岐は後述の差分以外を変えない。

consumer profile と L1 業務要求表の入力は対の `consumer-l1-profile.md` を正本とする。本書は L3 の path・logical section・ID・接続関係と、G2 が消費する3 warningの意味を固定する。L1 selector とその G1/G3 coverage は #2658 のpairが所有し、本書では再定義しない。L2 の `画面ID` は `consumer-trace-gates.md` §14 の表由来・任意 prefix を維持し、A10 は L3 `SR` と L2 の画面 ID を別の識別子として扱う。

### 1.2 L3 の文書配置 (A6 / A7)

非画面の physical document は既存の `L3-functional-requirements.md` / `DOC-L3-FUNCTIONAL` を流用する。別ファイル形式の template path と consumer layout path は次のとおりである。

| 論理区分 | template path | `doc_type_id` | consumer layout path |
|---|---|---|---|
| 非画面 | `product/parts/templates/design/L3-functional-requirements.md` (既存) | `DOC-L3-FUNCTIONAL` (既存) | `docs/design/L3-functional/functional-requirements.md` (既存) |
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

### 1.4 L3 の参照方向 (A10 / A11)

| 始点 | 列 | 参照先 | gate / 判定 |
|---|---|---|---|
| L2 screen (`S`) | `関連機能` | L1 business requirement (`R`) または L3 非画面機能 (`F`) | G1 T2 の参照先は `R ∪ F` |
| L3 screen requirement (`SR`) | `画面ID` | L2 screen (`S`) | G2 が存在を照合。未実在は標準形 `dangling_reference:<doc_type_id>:<SR>:画面ID:<token>`。`doc_type_id` は配置ごとのSR定義文書の型 |
| L3 connection (`CN`) | `画面要件ID` | L3 screen requirement (`SR`) | G2 の `connection.dangling_ref` |
| L3 connection (`CN`) | `非画面要件ID` | L3 `F ∪ NFR ∪ IF` | G2 の `connection.dangling_ref` |
| L3 non-screen definition (F/NFR/IF) | `トレース元` | L1 business requirement (`R`) | 既存 G3 T3 契約を維持。本pairでは対象集合を変更しない |
| L12 acceptance (`T`) | `トレース元` | `R ∪ S ∪ F` | 既存 G3 T4 を維持。SR/CN graph は G2 §1.5 が検査する |

接続は `SR → CN → F/NFR/IF` であり、`CN` に BR token を重ねない。#2658 pairが所有するL1 selector/coverageと、既存G1 T2/G3 T3/T4はそれぞれの契約を維持し、接続 warning を理由にこれらを skip しない。

### 1.5 A19 warning の決定規則

接続 analyzer は1件ごとに warning を返し、3種の finding code を使う。warning 自体は L3 要件本文を書き換えず、意味的な同等性を主張しない。

| finding | 正確な発火条件 |
|---|---|
| `connection.operation_unmapped:<SR>` | 画面要件表の `操作` が空でない SR について、同じ `画面要件ID` と同じ `操作` label を持つ CN row が0件 |
| `connection.dangling_ref:<CN>:<列>:<token>` | CN row の `画面要件ID` が `SR` set に無い、`非画面要件ID` が `F ∪ NFR ∪ IF` に無い、SRに属する既存の `操作` label と CN の label が一致しない、または `返るもの` が空。空値は `<empty>` と記録する。各finding対象につき1件 |
| `connection.duplicate_definition:<ID>` | 同じ定義 ID が複数の定義行にある。定義site (`F/NFR/IF/SR`) 全体で検出し、同じ ID を1 finding targetとして報告する。本文一致・意味的類似性・言い換えは検出対象にしない |

connection table は A11 の6列をその順序で持つ。列が足りない場合は `required_table_missing`、余分な列は `unexpected_table_column:<doc_type_id>:<column>` として fail-close する。余分な列に定義本文があっても、追加の `connection.duplicate_definition` warning は出さない。`connection.duplicate_definition:<ID>` は複数の定義行に同じIDがある場合だけに使う。A11 の `操作` / `返るもの` は値の短い既存ラベル参照で、`返るもの` は空にできない。参照先の意味的な妥当性は既存レビューに委ね、analyzer は推測しない。意味解釈の具体的な既存レビュー欄は12/17の照合未決とする。

### 1.6 G2 出口との接続 (A19 / #2303)

3つの `connection.*` code は analyzer 上で warning のままにする。warning のある入力では、analyzer は `ok: true` (構造・型違反が無い場合)、`violations: []`、該当する exact code を持つ `warnings` を返す。warning を理由に analyzer の意味上の成功を fail code に変えない。

現行 main の `evaluateStaticGate({gate: "G2"})` は L2 layer-pair だけを評価し、`StaticGateResult` は `passed` / `applicable` / `messages` で、connection warning や hold projection の field を持たない。#2303 issue、関連 design docs、`src/gate/static.ts` と `src/` の現行実装を照合したが、connection warning を保留する既存 decision evidence の path/shape は見つからなかった。したがって本pairは hold 例外を認めず、A19 warning が残る場合に G2 を exit-ready と報告できる経路を定義しない。warning は analyzer `warnings` に残り、G2 の exit readiness は未達のままとする。現行 G2 出力へどう投影するかは #2303 の gate-output contract で決めるまで未確定であり、このpairでは新 field / schema / evidence pathを作らない。

A12-A14 (`provisional`/`frozen`、`provisional_scope`、prototype finding destination) は別契約であり、hold evidence や A19 warning の解消証明には使わない。将来 hold 例外が必要になった場合も、finding ID と対象revisionを結ぶ保存先・fieldが承認された別契約で定まるまで認めない。これは既存 path を推測しない fail-closed な判断であり、本pairの凍結時は #2303 の既存契約照合結果または「hold例外なし」の明示決定を添える。

### 1.7 DbC / 検証

`DocumentReader = (relativePath: string) => string | undefined`、`ConsumerL3ConnectionResult = { ok: boolean; violations: string[]; warnings: string[] }` とする。`ok` は構造・型違反が0件のとき true であり、A19 warnings はG2判断用に分けて保持する。

| Function(s) | Signature | pre | post | invariant | oracle | 契約の補足 |
|---|---|---|---|---|---|---|
| consumer L3/G2 connection analyzer | `analyzeConsumerL3Connections(reader: DocumentReader) => ConsumerL3ConnectionResult` | reader は欠落文書に `undefined` を返し、例外を投げない。分岐は `resolveDesignRoot` で決める | A6/A7のどちらか一方だけを受理する。構造/型違反は `violations`、A19 findingは `warnings` に全件返す。`ok` は violations が空のときだけ true | 読み取り専用。G2 warnings をG1/G3やharness結果へ混ぜない。`provisional` / `provisional_scope` 単独でhold済みにしない | CANDIDATE-U-CTRACE-056〜059 | A6〜A11/A19のunit契約 |

G2 exit-ready 条件は warning 0 件とする。warning がある結果は analyzer の `warnings` に保持されるが、G2 exit-ready 条件を満たさない。現行 main に hold evidence path/shape または G2 warning field は存在しないため、本pairはその新設を提案せず、#2303 の既存 gate-output contract が定まる前に freeze しない。

L7 の `CANDIDATE-U-CTRACE-056`〜`059` が、A6/A7 layout、A9〜A11 typed references、A19 findingを固定する。L1 selector/coverageは#2658 pairに委ねる。059のG2 hold projectionは、現行mainに該当契約が存在しないため、新たな path/shape を決める #2303 の合意まで未決であり、このpairの凍結やGreen判定の根拠にしない。

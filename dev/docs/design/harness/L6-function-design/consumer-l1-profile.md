---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_consumer_l1_profile
owner: PM
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-consumer-l1-profile-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2440
---

> **L6 contract marker**: `resolveConsumerL1RequirementInput(input: ConsumerProfileInput) => ConsumerL1RequirementResult` は consumer G1/G3 共通の L1 input 抽出を担う単体契約である (内部の分割・関数名は実装で変えてよい。public API は追加しない)。pre: `profile` は既存 V-model root resolver の結果、`read` は選択文書を読む read-only port。post: consumer は A8 の一意な表から非空 BR ID 集合を返すか、finding 付き失敗を返す。invariant: consumer/harness profile は文書の有無で切り替えず、G1/G3 の source path と BR ID 集合は同一で、旧 path・A15 調査資料・A21 警告対象の別表を集合へ混ぜない。oracle は L7 `dev/docs/test-design/harness/L7-unit/L7-consumer-l1-profile-test-design.md` の `CANDIDATE-U-CL1-001`〜`011` が固定する。Issue #2440 A1/A3/A4/A5 のうち、導入先 consumer の L1 契約、G1/G3 入力、sub-doc profile 分離を定義し、harness 自身の L1・雛形・実装は変更しない。本書と既存 `consumer-trace-gates.md` の consumer L1 入力記述が異なる箇所では、本書を #2440 の目標契約として優先し、既存記述は現行実装の記録として扱う。

# consumer L1 profile — 関数設計 (issue #2440)

## 1. 目的と範囲

導入先 consumer では L1 を業務要求に絞る一方、UT-TDD harness 自身は現行の L1 文書群と sub-doc を維持する。両方を同じ schema 層名 `L1` で扱うため、単一の context-free な許可リストを consumer と harness の双方の契約に使うと、consumer の許可範囲を狭める変更が harness の既存文書を拒否するか、harness の許可範囲が consumer に漏れる。

この契約は次を定める。

1. V-model root の解決結果による consumer / harness 自己適用 profile の分離 (§2)。
2. L1/L3 の sub-doc 許可範囲 (§3)。
3. consumer G1/G3 の L1 入力文書と読み取り規則 (§4)。
4. 旧配置からの移行時に誤った green を作らない条件 (§5)。

対象外: 接続要件の表構造・操作網羅 oracle と G2 出口 (#2303)、L3 新規テンプレートの path (#2440 A6)、SR/CN の採番・表定義 (#2440 A10/A11)、暫定状態とプロト差し戻し (#2440 A12-A14)、consumer migration Pack (#2440 A29)。新しい層、gate、command は追加しない。本書は設計契約のみで、catalog、resolver、setup writer の実装変更は含めない。profile-aware path routing を実装する #2440 runtime implementation slice は、consumer L1 reader と setup template destination の双方に本書の path selection を適用する。

## 1.1 単体契約の入出力と不変条件

| operation (内部契約名) | input / pre | output / post | invariant | oracle |
|---|---|---|---|---|
| `resolveConsumerL1RequirementInput(input: ConsumerProfileInput) => ConsumerL1RequirementResult` | `input.profile` は `consumer` / `harness-self` のいずれかで、既存 root resolver の選択結果から決める。`input.read(path)` は文書 text / missing / unreadable を返す read-only port。consumer profile では §3.2 の canonical path を読む。本 operation は consumer profile でのみ呼び、`harness-self` では既存 G1/G3 入力経路を使う | 成功は `{ok: true, path, docTypeId, requirementIds, warnings}`。失敗は `{ok: false, findings}`。空集合を成功として返さない。consumer 成功時の `path` と `docTypeId` は §3.2 の値、`requirementIds` は A8 表から抽出した非空 BR ID 集合 R | profile は root 選択だけで決まり、個別文書の有無から変更しない。G1/G3 は同じ成功結果を使う。read は文書・repo・harness DB を変更しない | `CANDIDATE-U-CL1-001`〜`011` |

以下は unit-test-granularity の振る舞いを示す契約名で、実装の public/exported API を固定しない。consumer profile では `DOC-L1-REQUIREMENTS` と一意な A8 6列表だけを受理し、必須表欠落・複数・列不一致・ID 0件は失敗にする。`l1.non_business_section` は別表への warning であり、成功した A8 表がある場合でも BR集合へ追加しない。A8 表が無い場合は、そのwarningや `DOC-L1-BASE-RESEARCH` が存在しても失敗する。harness-self profile は既存 G1/G3 入力と結果を維持する。

## 2. Profile の選択と互換境界

profile は利用者の手入力や文書内容から推測せず、既存の V-model root 選択と同じ規則で決める。`docs/design/harness` を優先する現在の root resolver の結果が harness root なら `harness-self`、それ以外なら consumer root として扱う。両 root が存在する fixture では、既存 root resolver の選択結果を使い、個々の文書名や frontmatter の値で分岐を切り替えない。

| profile | root | この契約での sub-doc 範囲 | 入力契約 |
|---|---|---|---|
| `harness-self` | `docs/design/harness` | 既存 harness schema をそのまま維持 | harness の L1/L3 文書・trace 入力は既存設計に従う |
| `consumer` | consumer の `docs/design` | L1=`business`。L3=`functional`, `screen-functional`, `connection` | G1/G3 は §4 の consumer 入力を読む |

`harness-self` と `consumer` はこの設計上の profile 名であり、CLI option、設定ファイルの値、追加 gate 名ではない。`src/schema/index.ts` の `VALID_SUB_DOCS` は現状 harness と自己適用の正本である。これを consumer の狭い許可範囲へ置換してはならない。実装は vocabulary と profile ごとの layer 許可範囲を区別し、consumer を harness の許可リストへ暗黙に合流させない。consumer に `connection` を認めても、harness の L3 に同 kind を許可したことにはならない。

この分離は consumer の schema / vmodel lint 境界にも適用する。root から profile を渡せない validator は、consumer 文書に harness の L1 許可値を適用して PASS させてはならない。正確な内部関数名・引数形は実装設計で決める。本書は public API を追加しない。

### 2.1 harness 自己適用を変えない根拠

現行 `VALID_SUB_DOCS.L1` は `business`, `functional`, `nfr`, `technical`, `screen` を許可する。harness の L1 はこれらを含む複数の正本文書からなり、FR-L1 trace chain は repo 全体に広く存在する (#2440 control comment c7538245954)。この PR は consumer 導入先のみを変更対象とし、harness L1 を 1.0.0 で移行しない。`gate-design.md` §1 の harness G1、`consumer-trace-gates.md` §3.1/§13 の harness 側降下、同書 §15 の consumer G3 縮退は本契約では変更しない。

## 3. Consumer sub-doc と L1 内容

### 3.1 L1/L3 許可値

| layer | consumer が使う sub-doc | 意味 |
|---|---|---|
| L1 | `business` のみ | A4 の `sub_doc` 制約は requirements sub-doc に適用する。業務要求、体験の原則、受入条件を含む L1 文書に限り、機能・画面・非機能・技術 sub-doc を独立した L1 文書として許可しない |
| L3 | `functional`, `screen-functional`, `connection` | `functional` が非画面要件 (機能・データ・権限・非機能を含む)、`screen-functional` が画面要件、`connection` が両者を参照で結ぶ接続要件 |

`business` は既存 sub-doc kind の再利用である。`connection` は consumer L3 profile に追加される kind であり、L1 kind ではない。L3 `business` と standalone `nfr` はこの consumer profile の値に含めない。非画面要件における NFR は `functional` に含めるという A5 の定義に従う。screen/connection の ID namespace と行列は本書では確定しない。

### 3.2 L1 文書識別と業務要求表

consumer の L1 文書は `doc_type_id: DOC-L1-REQUIREMENTS` を維持する。consumer 配置は `docs/design/L1-requirements/business-requirements.md` とする (旧配置は §5)。この文書に業務要求・体験の原則・受入条件を置き、L1 の機能要求、画面要求、非機能要求、技術要求の独立 sub-doc は設けない。

path の正本は profile ごとに選ぶ。harness-self は `dev/docs/governance/vmodel-document-catalog.md` の `DOC-L1-REQUIREMENTS.authoring_source_path` を使い、既存 `resolveAuthoringSourcePath` の root mapping を維持する。consumer は本節の `docs/design/L1-requirements/business-requirements.md` を profile override として使う。catalog の現在の authoring path と `resolveAuthoringSourcePath` は harness-self の値であり、この consumer override を導出しない。#2440 runtime implementation slice の責任で、G1/G3 の input reader と `src/setup/vmodel-template-writer.ts` の consumer template destination の両方に同じ profile 選択を実装する。両方がこの profile override を使うまで consumer setup を完了扱いにしない。

新 path に置かれた文書の型検証は path 選択後に行う。したがって Pack#10 のように新 consumer path に存在する harness-formatted `DOC-L1-REQUIREMENTS` は、旧 oracle `CANDIDATE-U-CTRACE-042` の「harness-formatted document を consumer input として読まない」期待にかかわらず、この契約では `doc_type_mismatch` 相当で拒否する。#2440 の新しい consumer input 契約が優先し、別 path の harness 文書へ fallback しない。

A4 の consumer L1=`business` は要求用 sub-doc の許可範囲である。A15 の `DOC-L1-BASE-RESEARCH` は調査資料であり、requirements sub-doc、G1/G3 の canonical L1、BR ID source のいずれにも数えない。調査資料の存在は consumer profile を切り替えず、G1/G3 の BR 集合へ混ぜない。

G1/G3 の L1 ID 集合 R は業務要求の表から得る。表を一意に選ぶ条件は `doc_type_id` と、文書全体で A8 の6列 `要求ID`, `要求名`, `目的`, `対象業務`, `優先度`, `出典` だけを持つ header である。列順は問わない。該当表が0件または複数件、必須列の欠落、余分な列 (旧 `展開先` を含む) があれば fail-close し、他表や旧形式へ fallback しない。header は6列の完全一致を要求し、subset 判定で受理しない。`要求ID` は `BR-` の後に1桁以上の数字を持つ値とし、重複 ID、namespace 外の値、空値、`<記入>` 等の placeholder があれば表全体を fail-close する。ゼロ埋め桁数は未確定のままとする。体験の原則と受入条件は R に加算しない。

A1 で指定された 3 つの内容区分は維持する。区分の見出しの正確な Markdown 文字列と、業務要求表を含む章番号は #2440 のこの根拠だけでは freeze されていないため、実装前に L1 雛形の契約で確定する。G1/G3 は見出し番号を推測して空集合扱いしてはならず、識別された L1 文書で要求表が欠ける場合は既存 trace gate の fail-close 規則に従う。

A21 の `l1.non_business_section` は必須 BR 表以外に追加された機能・画面・非機能の別表を警告する契約である。警告対象表を BR input や A8 表の代替として扱わない。A8 の一意な必須表が欠落・不正なら、その警告の有無にかかわらず G1/G3 は fail-close する。A21 の警告と A8 required-table missing は別の判定である。

## 4. Consumer G1/G3 入力契約

既存 G1/G3 command と analyzer の役割は変えない (#2440 A28)。ここで固定するのは consumer profile が解決された場合の L1 入力だけである。G1/G3 の他の core input、trace 規則、出力形式は `consumer-trace-gates.md` の各節を引き続き正本とする。

| gate | L1 input | 読む内容 | L1 の役割 |
|---|---|---|---|
| G1 | §3.2 の `DOC-L1-REQUIREMENTS` 文書、L3 非画面要件表、L2 画面一覧 | L1 の BR ID 集合 R、L3 の `トレース元`、L2 の `関連機能` | R の各 BR は L3 非画面要件から1回以上参照される。L2→L3 の機能 ID は既存 T2 で検査する。A8 の L1 表に無い `展開先` は要求しない |
| G3 | 同じ `DOC-L1-REQUIREMENTS` 文書と L3/L12 | 同一の BR ID 集合 R | L3 `トレース元` の各 token が R に存在することを検査する |

- G1 と G3 は同一の profile-specific canonical L1 path / document identity / BR ID 集合 R を使う。別 path の同名ファイルを gate ごとに使い分けない。canonical path の出どころと setup template destination の実装責任は §3.2 に従う。
- path は consumer profile の配置契約であり、`DOC-L1-REQUIREMENTS` は既存 ID のまま保つ (A2)。文書に誤った/missing `doc_type_id` があれば、既存の `doc_type_mismatch` / `missing_core_doc` 相当で拒否する。
- L1 業務要求表は #2440 A8 の6列だけを持ち、`展開先` 列を持たない。G1 はその列を要求しない。L3 非画面要件の `トレース元` が R の全 BR を少なくとも1回含むことを coverage とし、L2 `関連機能`→L3 機能 ID は既存 T2 の関係を維持する。G1 は R の各 BR が少なくとも1回参照されること (orphan 不在) を検査する。G1 は L3 に現れる未宣言 BR token の検査を担当せず、G3 が各 token の R membership を照合して dangling を fail-close する。したがって、参照済みの宣言 BR に加えて未宣言 BR を置く場合、G1 coverage は pass し G3 が dangling で fail-close する。CN は BR を直接参照せず、CN→SR/F/NFR/IF の存在、操作対応、重複定義の3 warningは G2 の consumer-trace-gates 契約が所有する。L3/L2 の exact table selectors、finding code と G2 hold evidence は対応する #2440 consumer-trace-gates pair の正本で定め、本書から別定義しない。
- G1/G3 は L1 の業務要求表を必須入力とし、空表、表欠落、要求 ID 0 件を PASS としない。A8 の列を無断で増やさず、旧 G1 `展開先` が無いことを理由に空集合・skip として green にしない。
- profile を解決した後、consumer input を harness L1 の path へ fallback しない。入力の存在で profile 自体を切り替えない。
- G1/G3 の両方で L1 ID 集合を同じ規則で抽出する。片方だけ新旧 path が違う契約は禁止する。

## 5. 移行と互換性

旧 consumer L1 path は `docs/design/L1-requirements/functional-requirements.md`、旧 G1/G3 table は `#### 第4章 機能要求一覧` と `要求ID|要求名|要求内容|優先度|展開先` である (`consumer-trace-gates.md` §5/§6、現行 `consumer-trace.ts`)。新 contract は次の一方向切替を行う。

1. 既存の L1 文書の各内容を、A1 の L1 内容区分と下流 layer の確定済み契約へ対応づけてから新しい L1 canonical file を作る。内容を自動で捨てたり、`BR` へ機械的に改名したりしない。
2. 新 L1 文書が正しい `doc_type_id`、非空の業務要求表、G1/G3 に必要な参照を備えるまで gate は赤のままとする。
3. profile 切替後の G1/G3 は新 path だけを読む。旧 path だけがある場合、新旧両方がある場合も、旧 path を fallback/merge source としない。両方ある時は新 path の値だけを検査し、旧文書を含む件数合算・ID union はしない。
4. 古い L1 文書群の削除、移動順、L3 への各内容の振分け、rollback procedure は移行手順 (#2440 A29) の責任とする。本書は旧ファイルの削除を許可しない。

この境界により旧 path が残る期間も、consumer の検査が空入力を正常と誤認しない。`consumer-trace-gates.md` §15 の G3 consumer が harness 専用 business-detail/nfr-grade を読まず正常な consumer 入力を維持する縮退は、別の条件であり本節の必須 L1 欠落を緩和しない。

## 6. 未決・後続契約

- A1 三区分の確定見出し文字列と BR ID の具体的なゼロ埋め桁数。
- A5 `connection` の配布、schema mirror、validator 実装の具体的な internal API。profile 判定の意味は §2 で固定し、実装は consumer/harness 両方の既存 call site を列挙して行う。
- A6 L3 templates/paths と A10/A11 の SR/CN ID・列 contract、および G1/G3 の新しい相互参照規則。
- `functional-requirements.md` から `business-requirements.md` への全件移行手順、並行する #2303 G2 条件、Pack 更新。
- consumer path override を catalog で表現するか別の profile mapping source にするかの実装方式、およびその runtime change の具体的な PR は後続 #2440 runtime implementation slice の責任とする。本書の canonical consumer path は確定済みであり、実装時は G1/G3 reader と setup template destination の双方へ適用する。
- #2234 move table を再生成するとき、本書と本書の対 L7 `L7-consumer-l1-profile-test-design.md` を tracked source inventory に含める。新 L7 は naming lint の L7 subset に該当するため、明示 kind=file move row が必要であり、既存 frozen table への手動追加や inventory 除外で扱わない。

12/17 凍結への依存: profile 分離、L1 path、sub-doc kind、G1/G3 の fail-close/旧path禁止はこの pair で freeze 可能。見出し・ID 列の完全な雛形表と A6/A10/A11 の依存が期限までに確定しない場合、実装開始を止め、受入範囲を縮めて green に見せるのではなく該当契約を保留する。

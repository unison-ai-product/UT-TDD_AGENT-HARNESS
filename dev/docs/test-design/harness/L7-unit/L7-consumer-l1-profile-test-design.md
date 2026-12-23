---
title: "L7 consumer L1 profile test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-l1-profile.md
status: confirmed
owner: PM
updated: 2026-12-15
issue: 2440
---

# consumer L1 profile テスト設計 (issue #2440)

## 1. 位置付け

対になる L6 は `dev/docs/design/harness/L6-function-design/consumer-l1-profile.md`。この文書は consumer / harness-self の sub-doc 分離、consumer L1 の canonical input、G1/G3 の共有、旧配置 fail-close を検証する oracle を定義する。

本 pair は候補 ID (`CANDIDATE-U-CL1-*`) を宣言する。テスト実装、候補昇格、実装はこの PR に含めない。既存 `consumer-trace-gates.md` §13 の harness L1→L3 descent、§15 の G3 consumer 縮退と既存 oracle は維持する。候補 001/002/010 は harness 側不変を明示して誤った全体変更を検出する。

この候補専用文書が oracle の正本であり、draft の間は共有 `L7-unit-test-design.md` に索引行を追加しない。正式 ID への昇格と共有索引の登録は、テスト実装の候補昇格 PR で 1:1 に同時実施する。これは `L7-consumer-definition-of-ready-test-design.md` の候補段階と同じ分割である。

## 2. Fixture / test boundary

- すべて temp repo または純粋な入力 fixture で行い、main の harness 文書や実 consumer repoを入力として読まない。
- profile 解決の試験には synthetic root を作る。harness fixture は `docs/design/harness/`、consumer fixture は `docs/design/` を置く。両方を置く fixture の優先結果は既存 root resolver の値と一致させる。
- consumer L1 fixture は `doc_type_id: DOC-L1-REQUIREMENTS`、業務要求表 (BR ID 列と A8 の列)、体験の原則、受入条件を持つ。G1/G3 に必要な L2/L3/L12 fixture は各既存 trace gate の基底に合わせる。
- harness fixture は従来の L1 business/functional/nfr/technical/screen 群、L3 の現行許可値と必要な trace 文書を最小構成で持つ。
- 各 Red oracle は入力差を 1 点にし、test setup の失敗と期待する gate/schema rejection を別の通常 assertion で区別する。

## 3. Oracle 候補

| ID | 種別 | 入力 | 期待 | 殺す mutation |
|---|---|---|---|---|
| `CANDIDATE-U-CL1-001` | regression | harness fixture を root resolver へ渡す。consumer の `docs/design/L1-requirements/business-requirements.md` に異なる BR ID を置いた比較版も作る | どちらも harness profile となり、G1/G3 は従来の harness L1 文書を参照する。同じ harness fixture では baseline と result/messages が一致。consumer side doc の追加で L1→L3 descent (#1196) を変えない | `business-requirements.md` の存在で consumer branch へ切り替える / L1 path を harness 側にも適用する / harness 降下を削除する |
| `CANDIDATE-U-CL1-002` | profile regression | harness profile の有効な L1 `business`, `functional`, `nfr`, `technical`, `screen` と現行 L3 kind 群を検証する。consumer profile の同等 fixture では kind を 1 つずつ差し替える | harness は既存許可値を全て保持。consumer L1 は `business` のみ受理し、他4 kindを拒否。profile が違うと同じ入力の許否が異なる | context-free な harness allowlist を consumer に再利用する / consumer allowlist で harness を狭める |
| `CANDIDATE-U-CL1-003` | profile Red | consumer profile の L3 を `functional`, `screen-functional`, `connection` で個別に検証し、各ケースで他値は変えない。consumer L3 `business` と standalone `nfr`、harness L3 `connection` も個別検査する | consumer の3値は受理。consumer の `business` / standalone `nfr` は拒否。harness L3 `connection` は拒否され、既存 harness L3 許可値は維持 | consumer L3 へ `connection` を加えない / `connection` を全 profile へ無条件追加 / standalone `nfr` を A5 に反して残す |
| `CANDIDATE-U-CL1-004` | G1/G3 Red | consumer root のみを持つ完備 fixture の L1 を §3.2 path に配置。正しい `DOC-L1-REQUIREMENTS` と A8 の6列だけを持つ一意な BR table を置く。別 fixture は列順を変え、さらに別 fixture は table を別の A1 section heading の下に置き、同じ G1/G3 を実行 | G1/G3 が同じ新 L1 path / document identity を要求し、L1 要求 ID 集合に表の BR ID のみを使う。列順・章見出しが変わっても結果は同じで、両 gate の L1 source が同じ | 一方の gate だけ旧 path を使う / L1 business 以外の文書を新 source とする / DOC-L1 ID を変更する / 列順または未確定のheading文字列に依存する |
| `CANDIDATE-U-CL1-005` | G1 Red | consumer L1 の業務要求表に BR ID を1件置き、A8どおり `展開先` 列は置かない。L3 非画面要件の `トレース元` がこのBRを参照する正常版と参照を欠く orphan 版を作る。第三版では同じL3入力に宣言済みBRへの参照を保ったまま未宣言BR tokenを追加する。体験の原則・受入条件にも別の文字列 ID を置き、L2 `関連機能`→L3 機能 ID を正常に保つ | 正常版と「宣言済みBR + 未宣言BR」版は G1 pass。orphan 版は G1 fail-close。未宣言BR版は G1 coverage では fail にせず、G3 の dangling 検査で fail-close する。G1 はBR setをL1業務要求表だけから取り、原則/受入条件の文字列を要求IDに数えず、L1の`展開先`を要求しない。L2→L3 T2 は独立に維持する | L1に展開先列を足して旧T1をそのまま使う / BR coverage なしを通す / G1にdangling判定を混ぜる / 3区分の文字列を全てBR集合に混ぜる / T2を落とす |
| `CANDIDATE-U-CL1-006` | G3 Red | 同じ consumer L1 BR ID を L3 の `トレース元` と L12 の既存 trace 列から正しく参照する完備 fixture を作り、G3 を実行。別版ではL3 `トレース元` だけに未宣言BRを置く | G3 は G1 と同じBR ID集合 R を参照先に使い、各 L3 `トレース元` token の membership と L3/L12 の既存 trace 規則を維持する。A8表に無い`展開先`は要求しない | G3 のみ旧 functional ID を参照先にする / G1/G3 の source set が異なる / 未宣言BR token を通す / A8に列を足して通す |
| `CANDIDATE-U-CL1-007` | fail-close | consumer fixture に旧 `functional-requirements.md` だけを置き、新 canonical business path を欠落させて G1/G3 を実行 | 両方が新 canonical `DOC-L1-REQUIREMENTS` の欠落として fail-close。`ok=true`、空集合 green、旧 path の代用成功を返さない | 旧 path fallback / missing input を empty set として成功 / G1 と G3 で異なる fallback |
| `CANDIDATE-U-CL1-008` | no merge / type precedence | 新旧両 L1 path を置き、同じ BR ID は新 path だけに記述する。旧 path には別 ID/壊れた参照を置く。別ケースでは新 path に Pack#10 形式の harness document を置く | G1/G3 は新 path だけを読み、旧 ID を集合に足さず、旧 path の行だけを理由に結果を変えない。新 path の行だけを壊した対照版では fail-close。新 path の harness-formatted doc は `doc_type_mismatch` 相当で拒否し、旧 harness doc を読む oracle `CANDIDATE-U-CTRACE-042` はこの新契約では適用しない | 新旧 ID union / 旧 path の表を優先 / 片方の input を合算して移行中の不整合を隠す / 新 path に誤った document type があるのに fallback |
| `CANDIDATE-U-CL1-009` | malformed input | 新 path に (a) wrong/missing `doc_type_id`, (b) A8 header の BR 表なし, (c) BR 表はあるが ID 0件, (d) A8 の6列 header が複数表に重複, (e) 旧 `展開先` を含む余分な列, (f) 必須6列のうち `出典` を欠く header, (g) namespace 外 `F-001`, duplicate BR ID, `<記入>` placeholder の各版を作る。1版につき1欠陥 | 全版 G1/G3 が fail-close。既存 diagnostic family (`doc_type_mismatch`, `required_table_missing`, `empty_required_set` 相当) または duplicate/extra/missing-column/invalid-ID header の拒否を返し、空集合 PASS や別表 fallback をしない | 文書同定・表・非空・必須列・ID validity のいずれかを省略して成功 / subset 判定で必須列欠落を通す / namespace 外、重複、placeholder の ID を受理 / 複数入力欠陥を理由に検査を skip / first-match で重複表を黙って選ぶ / 旧 `展開先` 列を許す |
| `CANDIDATE-U-CL1-010` | regression | 通常の consumer fixture に business-detail / nfr-grade を欠いた版を別途作り、既存 `consumer-trace-gates` §15 の G3 oracle を同一入力で実行する | §15 の consumer G3 optional-doc 縮退の期待は従来どおり。だが §4 の mandatory consumer L1 欠落を optional 扱いへ変えない。harness G3 側の required-doc behavior も維持 | mandatory L1 を optional 化する / consumer へ harness business-detail・nfr-grade を要求する / harness G3 の missing-doc 挙動を緩める |
| `CANDIDATE-U-CL1-011` | A21 warning / required input separation | 正常な一意 A8 BR 表に、機能・画面・非機能を表す追加の別表を持つ consumer L1 を作る。対照 fixture は A8 BR 表を欠き、A21 の警告対象となる別表だけを置く。`DOC-L1-BASE-RESEARCH` も BR ID と異なる値で配置する | 追加の別表は `l1.non_business_section` warning 対象となるが BR 集合 R に入らず、A15 調査資料も requirements input / BR source にならない。A8 表がある版はその表だけから R を作る。欠落版は extra table や research doc があっても `required_table_missing` 相当で G1/G3 fail-close する | extra table / research doc を BR input に混ぜる / warning を必須表の代替として green にする / A8 欠落を warning のみで通す / A4 の business sub-doc 制約を research doc に誤適用する |

## 4. 昇格と実装の分割

候補を正式 oracle へ昇格するときは各 case の test name から候補 suffix を外し、候補を 1:1 に正式 ID へ置換する。Red は consumer/harness 共通の実実装を変更せず、期待する profile behavior 1 点ごとの通常の失敗を確認する。Green は profile resolver・schema validation・G1/G3 input reader の実装差分を行う。

実装時は、G1/G3 の consumer input を新 path へ切り替える test と、harness 自身の旧 path/input の test を別々に保持する。`it.fails` が import/setup failure を隠さないよう、fixture 作成成功と各 source path の読み取り記録を独立に assertion する。候補 007/008 は read log を使い旧 path が読まれないことを検査する。

## 5. Required review evidence

- profile allowlist の差分表を L6 §3 と照合し、harness の既存値が全て同じであること。
- consumer G1/G3 それぞれの source read trace。新 path のみ、同一 ID 集合であること。
- missing/wrong/empty/malformed の個別 fail-close の証拠、旧 path fallback と新旧 union を殺す Red log。
- `consumer-trace-gates.md` §13/#1196 と §15/#1274 の既存 harness descent・G3縮退 oracle が実装差分後にも残ること。
- G1 の BR coverage は `展開先`列の存在に依存せず、宣言 BR の orphan のみを検出すること。宣言済み BR を参照しつつ未宣言 BR を追加した入力では G1 coverage が通り、G3 が dangling を検出する。L2 T2 と G2 の CN checks は独立 oracle で保持すること。
- consumer の profile-specific canonical L1 path は L6 §3.2 の値を使い、G1/G3 の reader と setup template destination が同じ profile selection を共有すること。既存 catalog/resolver が自動的に新 path を生成すると扱わないこと。

この pair のみでは A1 の三つの章見出し文字列、A6 の L3 file paths、A10/A11 の SR/CN ID と列、A29 の移行完了を合格としない。それぞれの正本が freeze された後に対応する oracle を別途追加する。

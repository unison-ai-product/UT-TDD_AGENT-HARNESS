---
layer: L6
artifact_type: design_doc
sub_doc: function-spec
artifact_role: topic_utv4_ac046_draft_issue_readiness
status: draft
owner: PM
pair_artifact: docs/test-design/harness/L7-draft-issue-readiness-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2477
---

# AC-046 下書き Issue の開始可否 — 関数設計草案

## 1. 目的と範囲

UTV4-AC-046 / UTV4-FR-035 の現行文は、`draft` ラベルが付いた Issue を着手させないことに加え、上流設計の path と revision が確定文書へ追跡でき、非著者 family の review が PASS してから着手可能にすることを求める。本書は、既存の `ut-tdd roadmap next` の選定を開始可否の境界として、根拠が欠ける Issue を候補から除外する契約の草案を定める。

既存の `src/roadmap/next.ts` は `draft` ラベルがある Issue を除外する。`src/github/issue-form-lint.ts` は `forward.yml` に `upstream_design` 欄が存在し必須であることを検査するが、Issue の記入値や、その revision が確定設計・非著者 review に結び付くことは検査しない。本書は既存の開始選定を拡張する案であり、GitHub の label を追加・削除する操作、Issue 作成 workflow、token permission の追加は含めない。

> **L6 contract marker (draft)**: `evaluateDraftReadiness(input: DraftEvidenceInput) => DraftReadiness` と `selectNext(input: RoadmapNextInput) => Selection` は unit-test 粒度の契約候補である。候補 oracle は対になる L7 の `CANDIDATE-U-DRAFTREADY-001`〜`008` が固定する。review receipt の正本と境界に関する control 判断が済むまでは draft のままとする。

## 2. 提案する開始条件

開始可否は次の両条件を満たすときだけ `ready` とする。

1. Issue に完全一致の `draft` ラベルが無い。ラベルが残っている間は既存規則どおり、他の根拠が揃っていても `draft` 理由で除外する。
2. Issue の `upstream_design` にある全参照が、path と full commit SHA に分解でき、その revision の文書が `status: confirmed` であり、現行 `main` に含まれる。さらに、その exact revision に対する非著者 family の PASS 証拠が検証済みである。

`draft` ラベルが人手で先に外されていても、2 の検証結果が `ready` でなければ `roadmap next` は Issue を候補に含めない。根拠を読み取れない場合は `unknown` とし、開始不可に倒す。単にフォーム欄が存在すること、本文に自己申告の verdict / reviewer family を書くこと、または Issue label の変化だけを PASS 根拠にしない。

上記は選定時の deny 契約である。GitHub 上のラベル変更そのものを防止する契約ではない。ラベル変更自体の機械的な強制が AC の必須条件なら、write permission を追加せずに満たせるかを別途 control が判断する。

## 3. 関数境界の草案

`selectNext` は GitHub、filesystem、時計を直接読まない純粋関数のまま保つ。取得層は Issue ごとに検証済みの draft readiness を `RoadmapNextInput` へ渡す。

```ts
interface DraftEvidenceInput {
  sourceChecks: DraftReadiness[];
  reviewChecks: DraftReadiness[];
}

type DraftReadiness =
  | { state: "ready" }
  | { state: "blocked"; reason: string }
  | { state: "unknown"; reason: string };
```

`evaluateDraftReadiness` は各 source reference と review receipt の検査結果を集約する純粋関数である。`sourceChecks` が空なら `source-reference-missing`、`reviewChecks` が空なら `review-receipt-missing` で `blocked` を返す。どちらかに `blocked` があれば最初に固定順 (source, review) で見つかった理由を返し、blocked が無く `unknown` があれば `unknown` を返す。全件 `ready` の場合だけ `ready` を返す。例外や外部 I/O はこの関数の外で `unknown` に正規化する。

```ts
interface IssueSnapshot {
  // 既存項目に加え、開始根拠の取得結果を持つ案
  draftReadiness: DraftReadiness;
}
```

選定順では、完全一致 `draft` label の既存除外を維持し、その後、開始根拠が `blocked` または `unknown` の Issue を固定理由 `draft-evidence` で除外する。理由の詳細は標準出力へ露出せず、検査結果または診断にだけ残す。`ready` でも `draft` label が残っていれば開始させない。

`selectNext` は既存の state / parent / dependency / lane / priority 条件を先に緩めず適用し、開始根拠の判定を既存 `draft` exclusion の直後に行う。選定結果に追加する除外理由は `draft-evidence` 一つとし、既存の候補順・通常 selection の tie-break は変えない。`selectNext` と `evaluateDraftReadiness` は入力値のみを読み、GitHub / filesystem / clock を参照しない。

source resolver は各 `<path>@<revision>` を検証する。path の欠落・重複・範囲外、40桁でない revision、対象 blob の欠落、revision 上で `status: confirmed` でない文書、現行 `main` に含まれない revision はすべて `blocked` とする。複数参照は全件の成功を要求する。

## 4. review 証拠の扱い (未決)

review は、review custody が検証した request / receipt / verdict に束縛し、author と reviewer の family が異なること、verdict が `PASS` であること、対象が参照 revision と一致することを確認する案である。本文中の reviewer 名、label、Issue の作成者、または同一 GitHub account は family 判定に使わない。

現在の `roadmap next` 入力には Issue body と review custody の exact-head receipt が無い。さらに `<path>@<revision>` からレビュー対象 PR / request への対応付け、最新 receipt の読み取り場所、stale / FLAG / PASS-WEAK の扱いは既存 L6/L7 契約で定義されていない。取得元とその権威を決めるまで resolver は `unknown` を返し、開始を許可しない。

## 5. 除外理由と不変条件

| 条件 | 結果 | 理由 |
|---|---|---|
| `draft` label がある | 除外 | `draft` |
| source path / revision が欠落・不正 | 除外 | `draft-evidence` |
| source が未確定、main 外、複数参照の一部が不適格 | 除外 | `draft-evidence` |
| review receipt が無い、FLAG、同 family、別 revision、読取不能 | 除外 | `draft-evidence` |
| 根拠入力が unknown | 除外 | `draft-evidence` |
| label が無く全 source と review が exact revision で有効 | 通常選定へ進む | 既存の他条件を適用 |

この追加判定は親 stage・依存・lane・priority の既存条件を緩めない。`draft` の比較は完全一致を維持し、`draft-ready` 等を `draft` と同一視しない。Issue label はすでに除外した Issue の根拠を補強するだけで、source / review proof の代替にはしない。

## 6. control 判断が必要な点

実装に進む前に、次を既存の決定または control の回答で確定する。

1. **review receipt の正本と join key**: `.ut-tdd/review` の custody record、main 上の merge 経路、または別の既存証跡のどれで PR exact head を証明するか。新しい GitHub write permission は仮定しない。
2. **対象 Issue の識別**: `draft` label を早期に外された Issue を、label が無い状態でもどの属性で AI draft と識別するか。`forward` 全件へ必須適用する場合の既存 Issue / legacy の扱いを含む。
3. **verdict の許容値**: AC 本文の `PASS` に `PASS-WEAK` を含めるか。FLAG と同 family は開始不可とする。
4. **ラベル変更と開始可否の境界**: 本書案は開始 gate の deny のみを定める。label remove 自体の deny が要求される場合、既存の read-only gateだけで充足できるかを決める。

これらを未決のまま確定契約・実装に読み替えない。

## 7. 範囲外

AC-040、owner / author identity の認可、Issue label の書込み、Issue Form の新規 workflow、共通 AC 台帳、release acceptance の宣言は本書の範囲外である。AC-046 の `roadmap next` 以外の入口が存在する場合、その入口の一覧と同じ判定への接続は R07 の受入時に別途照合する。

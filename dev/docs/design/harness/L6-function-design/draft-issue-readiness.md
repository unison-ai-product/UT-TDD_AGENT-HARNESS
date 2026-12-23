---
layer: L6
artifact_type: design_doc
sub_doc: function-spec
artifact_role: topic_utv4_ac046_draft_issue_readiness
status: confirmed
owner: PM
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-draft-issue-readiness-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2477
---

# AC-046 下書き Issue の開始可否 — 関数設計

## 1. 目的と範囲

UTV4-AC-046 / UTV4-FR-035 の (a)〜(c)、(e) を、`ut-tdd roadmap next` の開始選定契約にする。対象は、`forward` ラベルを完全一致で持つ Issue、または `forward.yml` 由来の `### 上流の設計 revision` 節が本文にある Issue とする。後者により、`forward` ラベルが外れてもフォームの起草元欄が残る限り対象を識別できる。両方の marker が無い Issue は、この契約で AC-046 対象と識別しない。`draft` ラベルを書き換える操作、GitHub write permission、認可主体の追加は行わない。

現状、`src/roadmap/next.ts` は `draft` ラベルを除外する一方、Issue 本文の `upstream_design` と review evidence は選定に使わない。`src/github/issue-form-lint.ts` が検査するのはフォーム欄の存在と必須性であり、提出値の妥当性ではない。本契約は既存の `roadmap next` 入口で、根拠の無い `forward` Issue が開始候補へ入るのを防ぐ。

> **L6 contract marker (draft)**: `evaluateDraftReadiness(input: DraftEvidenceInput) => DraftReadiness` と、既存の `selectNext(input: RoadmapNextInput) => Selection` による除外判定を固定する。L7 の候補 oracle `CANDIDATE-U-DRAFTREADY-001`〜`012` が本契約を照合する。文書の `status: confirmed` は非著者 family の closing review と status-only freeze 後にだけ設定する。

## 2. 開始条件

選定の除外順で既存の `draft` 判定を維持する。その後、`forward` Issue は起草元 evidence が `ready` の場合だけ既存の候補判定へ進む。

起草元 evidence が `ready` となるのは、以下のすべてが満たされる場合に限る。

1. 本文に `forward.yml` が生成する `### 上流の設計 revision` 節がちょうど 1 つあり、1 行以上の参照を持つ。各行は repo 相対の設計文書 path と小文字 40 桁の commit SHA を結ぶ `<path>@<revision>` として完全一致で parse できる。path は `docs/design/` または `docs/test-design/` 配下で、空・重複・絶対 path・`.` / `..` の segment・余分な文字を拒否する。
2. 各 revision が現在の `main` に含まれ、参照 path がその revision に存在し、文書がその revision で `status: confirmed` である。さらに、同じ path の `main` 上の現在の内容が参照 revision の blob と一致する。main 外の revision、文書欠落・未確定、または後続改訂で古くなった参照は不一致として拒否する。履歴上の古い文書内容を現行文書の代用にしない。
3. 各参照 revision に対し、既存の canonical review receipt resolver が検証した terminal receipt がある。receipt は既存の request / receipt / verdict / `attempt_completed` custody 間の digest と identity を検証済みで、request と receipt の PR・exact head・review revision が一致し、その exact head が当該 `<revision>` と一致する。request の author family と receipt の reviewer family が異なり、verdict が `PASS` である。Issue 本文の自己申告、レビュー担当者名、Issue の author、GitHub login、ラベルは receipt の代わりにならない。

複数参照は全件必須である。1 件でも不正・古い・不確実なら Issue 全体を候補から除外する。`PASS-WEAK` は AC-046 の明記する `PASS` ではないため、この開始 gate では通さない。既存 receipt を読み取れない、request と receipt が一意に結合できない、または canonical resolver が不確実を返す場合も許可しない。

この境界は #2477 の control 決定 (2026-12-15、comment 7719737878) に従う。draft label の remove 自体は制御しない。label が外れていても、起草元・confirmed source trace・異 family PASS receipt のいずれかが欠ける、unknown、または不一致なら `roadmap next` が fail-closed で除外する。将来 label write を機械拒否する必要が出た場合は別設計・別承認とする。

## 3. 関数と取得境界

`selectNext` は引き続き純粋関数であり、GitHub、filesystem、Git、時計、review custody を直接読まない。`next-inputs` の取得層が Issue 本文と label を読み、`isAc046Target` を `forward` label の完全一致または `upstream_design` 節の存在から決める。`isAc046Target` の Issue だけ source / receipt 検査を既存 reader に委ね、次の判定値を `IssueSnapshot` に渡す。

```ts
type DraftReadiness =
  | { state: "ready" }
  | { state: "blocked"; reason: string }
  | { state: "unknown"; reason: string };

interface DraftEvidenceInput {
  sourceChecks: DraftReadiness[];
  reviewChecks: DraftReadiness[];
}

interface IssueSnapshot {
  // forward label または upstream_design 節で AC-046 対象と識別した Issue。
  isAc046Target: boolean;
  draftReadiness?: DraftReadiness;
}
```

`evaluateDraftReadiness` は I/O を行わず、source check とそれぞれに対応する review check を決定的に集約する。参照が無い場合は `blocked/source-reference-missing`、source と review の件数が対応しない場合は `blocked/evidence-cardinality-mismatch` とする。source、review の順に検査し、最初の `blocked` を返す。`blocked` が無く `unknown` があれば最初の `unknown` を返し、全件 `ready` の場合だけ `ready` を返す。入力順は本文の行順で固定する。

取得層は既存の canonical review receipt resolver を使い、receipt の意味・digest・attempt を再実装しない。受入対象は exact revision に結合された有効な terminal `PASS` receipt だけである。source path の Git / `main` 照合または receipt resolver の読み取りが失敗した場合は `unknown` とする。新しい review ledger、GitHub write API、token permission は追加しない。

`roadmap next` が GitHub 取得失敗後に古い snapshot を返す既存動作であっても、cached `ready` evidence を開始許可に再利用しない。cache から入力を復元する層が、stale と判定した `forward` Issue の readiness を `unknown` に置き換えてから選定へ渡す。新鮮な取得で判定不能な `forward` Issue も同じく除外する。非 `forward` Issue はこの追加判定を受けず、従来の他条件に従う。

## 4. 選定結果と出力

選定順で完全一致 `draft` label を従来どおり評価し、その直後に `isAc046Target` が true の Issue の readiness を評価する。`forward` label または節のどちらかの marker があるのに readiness が欠落している場合も `unknown` と同様に扱う。`blocked` / `unknown` は一律 `excluded: { number, reason: "draft-evidence" }` とし、他の候補・tie-break 条件は変えない。`ready` の Issue は既存の依存・入口・着手状態条件へ進む。`draft` label がある Issue は readiness の内容にかかわらず既存理由 `draft` が優先する。

`draft-evidence` は既存の `RoadmapNextResult.excluded` に含め、text 表示では標準エラーに `warning: draft-evidence #<n>` を Issue 番号の昇順で出す。`--json` の `excluded[].reason` も `draft-evidence` とする。path、revision、receipt の内部情報は出力しない。新しい通知経路は作らない。

## 5. 不変条件

- `forward` label または `upstream_design` 節のどちらかを持つ Issue は、`draft` が外れたことだけでは開始可能にならない。
- 各 source path はその exact revision で確認し、現在の `main` と内容が異なる旧 revision を使わない。
- valid な receipt は各参照 revision ごとに必要で、author / reviewer family が異なる `PASS` のみを受け入れる。
- `blocked`、`unknown`、入力欠落、取得失敗、stale snapshot はすべて開始不可。
- `draft` / `forward` の完全一致判定、候補の順序、既存の除外条件、両 marker が無い Issue の挙動は変えない。
- 判定関数は値のみを読み、I/O を行わない。raw Issue body や review evidence の詳細を選定結果へ複製しない。

## 6. 範囲外

label の作成・削除、Issue Form の write workflow、認可主体の識別、Issue 全般への制約拡大、`roadmap next` 以外の開始入口は対象外である。AC-046 の label 文面の読み替えは #2471 の文面改訂に追記する。実装と正式 oracle ID への昇格はこの L6/L7 pair freeze 後の別作業とし、本書だけで AC 合格とはしない。

---
title: "L7 draft issue readiness test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/draft-issue-readiness.md
parent_doc: dev/docs/design/harness/L6-function-design/draft-issue-readiness.md
status: confirmed
updated: 2026-12-15
issue: 2477
owner: PM
---

# AC-046 下書き Issue の開始可否 — テスト設計

## 1. 位置付け

対になる関数設計は `dev/docs/design/harness/L6-function-design/draft-issue-readiness.md`。本書は UTV4-AC-046 / UTV4-FR-035 の (a)〜(c)、(e) を、`roadmap next` の選定・出力で検証する oracle 候補にする。#2477 の control 決定 (2026-12-15、comment 7719737878) により、label remove 自体の制御は行わず、根拠が無いまま label が外れた Issue の開始を fail-closed で拒否する。文書は非著者 family の closing review 前なので `status: draft` とし、候補 ID は正式 oracle ID ではない。

対象 Issue は完全一致 `forward` label を持つか、`forward.yml` 由来の `### 上流の設計 revision` 節が本文にある Issue。どちらかの既存 marker が残れば対象を識別できるため、`forward` label が外れていても節が残る Issue は readiness を評価する。両 marker が無い Issue には AC-046 readiness を適用しない。

## 2. Fixture と境界

- `selectNext` と `evaluateDraftReadiness` は値を直接受け取る純粋関数 fixture とする。GitHub、Git、filesystem、review custody をテストから直接呼ばない。
- 取得層 fixture は fake Issue body / labels、fake main tree lookup、既存 canonical review receipt resolver の fake を注入する。receipt fixture は request, receipt, verdict, `attempt_completed` を含む有効な custody 形を使い、単独で手書きした receipt object を有効証拠にしない。
- source fixture の SHA は full 40 桁 lowercase commit SHA とし、revision 内の文書 frontmatter、pair artifact、main tree の blob を固定する。
- 標準出力・標準エラー・`--json` の期待は文字列または object の完全一致で書く。path、revision、review 内容は `draft-evidence` の出力に含めない。
- 候補 fixture は実テストの実行記録ではない。実装・CI・AC 合格を示さない。

## 3. 候補 oracle

| ID | 入力 | 期待 | 殺す変異 |
|---|---|---|---|
| `CANDIDATE-U-DRAFTREADY-001` | `forward` Issue に `draft` label があり、source / receipt は ready | `excluded` 理由は `draft`。evidence 検査結果で label 判定を覆さない | readiness が ready なら `draft` を無視する |
| `CANDIDATE-U-DRAFTREADY-002` | `forward` label があり `draft` 無し。`upstream_design` 節が無い、空、重複、または `<path>@<sha>` 形式でない | readiness は blocked、`excluded` に `{ number, reason: "draft-evidence" }`。text stderr は `warning: draft-evidence #<n>` | 必須欄の定義だけで ready にする、値を緩く parse する |
| `CANDIDATE-U-DRAFTREADY-003` | 参照 path が許可外 / 絶対 / traversal / 重複 / blob 無し。revision の文書が `confirmed` でない | blocked で `draft-evidence` 除外 | path や SHA の一部だけを検査する、現在の文書状態で過去 revision を補う |
| `CANDIDATE-U-DRAFTREADY-004` | revision が main に無い、source artifact / declared pair artifact が欠ける・未確定、または main の path blob が revision と不一致 | blocked で `draft-evidence` 除外 | main 外の commit や旧 revision を有効扱いする、pair 状態を見ない |
| `CANDIDATE-U-DRAFTREADY-005` | source は confirmed だが canonical resolver が receipt 無し、stale exact head、request/receipt identity 不一致、または読み取り不能を返す | blocked または unknown のどちらでも候補から除外し `draft-evidence` を出力 | receipt 無しを PASS 扱いする、別 revision / 古い receipt を使う |
| `CANDIDATE-U-DRAFTREADY-006` | 有効 receipt だが author / reviewer が同 family、verdict が FLAG または PASS-WEAK | blocked で `draft-evidence` 除外 | login が違えば別 family とみなす、FLAG / PASS-WEAK を PASS とみなす |
| `CANDIDATE-U-DRAFTREADY-007` | source revision は main にあり、path と declared pair がその revision で confirmed、main blob と一致。canonical resolver は同じ exact head に対する有効 terminal PASS、異 family | readiness は ready。Issue は draft label がなく、既存の他条件を満たせば候補へ入る | 有効な exact revision PASS まで一律 deny する、body の自己申告だけで ready にする |
| `CANDIDATE-U-DRAFTREADY-008` | 複数の `upstream_design` refs のうち 1 件は ready、もう 1 件は stale または review 不在 | Issue 全体を `draft-evidence` で除外 | 最初の 1 件だけ検査する、成功数で部分許可する |
| `CANDIDATE-U-DRAFTREADY-009` | draft が外れた `forward` Issue に不正 / 不明 evidence | JSON `excluded` に `draft-evidence`、text stderr に番号を含む固定警告。raw path / revision / reviewer 情報は出さない | label が無いだけで候補に入れる、理由を出さない、機密でない必要情報まで出す |
| `CANDIDATE-U-DRAFTREADY-010` | `draft` / `forward` label が無く、`upstream_design` 節も無い Issue に malformed body と unknown receipt port を与える | readiness port は呼ばれず、Issue はこの判定で除外されない | AC-046 を全 Issue へ拡張する |
| `CANDIDATE-U-DRAFTREADY-011` | GitHub 取得失敗後に cache から復元した `forward` Issue の prior `ready` snapshot | stale source のため `draft-evidence` で除外する。非 `forward` Issue への従来の stale 処理は維持 | stale cache の ready を開始許可に再利用する |
| `CANDIDATE-U-DRAFTREADY-012` | `evaluateDraftReadiness`: refs 無し、source / review cardinality 不一致、blocked と unknown 混在、全 ready | 順に `source-reference-missing`、`evidence-cardinality-mismatch`、固定順の最初の blocked、unknown、ready を返す。入力順が同じなら結果は決定的 | 欠落や unknown を ready にする、配列順で理由が不定になる |
| `CANDIDATE-U-DRAFTREADY-013` | `forward` label と `draft` label は無いが、Issue body に `forward.yml` の `### 上流の設計 revision` 節が残り、source evidence が欠落または unknown | Issue は AC-046 対象として readiness を評価し、`draft-evidence` で除外する | `forward` label の欠落だけで対象外として素通しする |

## 4. 検証範囲と未実行の確認

`001`〜`012` は AC-046 の開始選定契約を固定する候補である。フォーム lint の required-field 検査だけで値・revision・review を通す実装、raw custody record を既存 resolver の検証なしで読む実装は受け入れない。Issue Form の write 動作、label remove の権限制御、GitHub permission の変更は fixture に含めない。

実装後は oracle を正式 ID に昇格させ、pure-function / resolver integration / CLI output の各境界に置く。対象の unit tests と CI を実行するまでは AC-046 を達成済みと判定しない。

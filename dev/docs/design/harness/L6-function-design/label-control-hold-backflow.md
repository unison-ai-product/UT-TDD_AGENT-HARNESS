---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_label_control_hold_backflow
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-label-control-hold-backflow-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2477
owner: PM
---

> **L6 contract marker**: `extractIssueRefs(body: string) => number[]`、`evaluateHold(facts: HoldFacts) => HoldDecision`、`lintIssueForm(form: unknown, rule: FormRule) => FormFinding[]`、`normalizeDesignPath(raw: string) => string | null`、`findBackflowDuplicates(issues: IssueSnapshot[]) => BackflowDuplicate[]` は unit-test-granularity contract である (未実装の目標契約。実装は本書の凍結後)。置き場は `src/feedback/merge-hold.ts` (純粋関数)、`src/feedback/merge-hold-github.ts` (`gh` の取得)、`src/github/issue-form-lint.ts` (純粋関数)、`src/github/backflow-duplicates.ts` (純粋関数) である。oracle は `dev/docs/test-design/harness/L7-unit/L7-label-control-hold-backflow-test-design.md` の候補 ID `CANDIDATE-U-LBLCTL-001`〜 が固定する。

# label による merge の制御 (hold) と backflow の重複検査 — 関数設計 (issue #2477、親 #2470、UTV4-FR-037 / FR-048)

## 1. 目的と範囲

UTV4-AC-049 (b) は「incident が open の間に、影響下のチケットを merge する」を、UTV4-AC-060 (b) は「`backflow` Issue が open の間に、依存する下流チケットを merge する (`hold` ラベルで止める)」を deny することを求める。UTV4-AC-060 (a) は「同じ契約へ 2 つの lane が別々に還流を起こす」を 1 件に集めることを、UTV4-AC-046 (c) は起草元 (path と revision) の無い下書きを出さないことを求める。本書はこの 4 項目を、GitHub の状態の fixture だけで判定できる関数の契約にする。`draft` による着手の除外 (AC-046 (b)) は `roadmap-next.md` が定め、実装済みである。

**AC の文言の改訂は #2471 (W0) で PO が確かめる。** `hold` を「影響下のチケットか PR に付ける」とする解釈は、正本 (FR-037 / AC-049、`docs/governance/candidates/` 配下) に明文が無い。本書は control の 2026-12-10 の判断 (#2477 のコメント) に従って実装する契約を定める。文言の 1 行の明記は #2471 で追う。PO の確認で解釈が変わったときは、本書の §2 と L7 を改訂する。

範囲外: AC-049 (a)(c) の改訂・撤回 (W0)。AC-049 (d) の hotfix branch への直接 push の拒否は branch protection の設定であり、本書は関数を定めない (既存の `harness-check.yml` の `hotfix-postmortem-missing` はそのまま)。依存 graph からの影響判定は作らない (FR-037)。

## 2. hold の判定 (AC-049 (b)、AC-060 (b))

`hold` は、影響を受けるチケット (Issue) か PR そのものに付ける。incident / backflow の Issue 自身には付けない。`ut-tdd pr merge` は、次のどちらかに当たる PR だけを deny する。それ以外の PR は通す。

1. PR 自身のラベルに `hold` がある。
2. PR が `Closes` / `Refs` する Issue のうち、state が `OPEN` で `hold` ラベルを持つものがある。

| 論点 | 決定 |
|---|---|
| ラベルの比較 | 完全一致 `hold` (大文字小文字を区別する) |
| PR が参照する Issue | `closingIssuesReferences` の Issue 番号と、PR 本文の `extractIssueRefs` の結果の和集合。本文の解析が要るのは、`gh` の `closingIssuesReferences` が `Refs` を拾わないため (`roadmap-next.md` §1 の実測) |
| `extractIssueRefs` | キーワード `close(s|d)` / `fix(es|ed)` / `resolve(s|d)` / `ref(s)` (大文字小文字を区別しない) の直後の `#N` を拾う。`, #M` / `and #M` / `/ #M` で続く番号も拾う。キーワードの無い `#N`、`owner/repo#N` (他 repo)、URL、コードブロックと引用の中は拾わない。昇順・重複なしで返す |
| 閉じた Issue | state が `OPEN` でない Issue の `hold` は無視する (解消済み) |
| hotfix の例外 | 作らない。修正 PR は `hold` の無い incident Issue を Closes するだけなので通る |
| 取得の失敗 | PR のラベル、または参照した Issue のラベル・state を読めなかったときは deny する (fail-close)。読めないまま通さない。参照した Issue が 1 件でも読めなければ、他が読めていても deny する |
| deny の理由 | `hold_pr_label` / `hold_issue:#N` (番号の昇順) / `hold_labels_unreadable`。複数あれば並べる |
| 評価の位置 | `runPrMerge` で PR の観測の直後、review の入力を読む前。deny 時は `gh pr merge` を呼ばず、`merge_result` の receipt に reason を残す。review が merge_ready でも hold は覆せない |

```ts
interface HoldFacts {
  prLabels: string[];
  issues: { number: number; state: "OPEN" | "CLOSED"; labels: string[] }[]; // 参照した Issue。読めた分だけ
  unreadable: number[];   // 取得に失敗した参照 Issue。非空なら deny
  labelsReadable: boolean; // PR のラベルを読めたか
}
interface HoldDecision { deny: boolean; reasons: string[] }
```

取得は `GhPrMergePorts.readHoldFacts(pr)` (必須のポート。型で省略を許さない) が行い、`createGhPrMergePorts` が実装を与える。ポートが例外を投げたとき、またはポートが無い (型を迂回した注入) ときは `hold_labels_unreadable` で deny する (fail-close)。評価しない経路は無い。

## 3. Issue Form の lint (AC-046 (c)、AC-060 (a))

`lintIssueForm(form, rule)`: `form` は `.github/ISSUE_TEMPLATE/*.yml` を parse した値。`rule = { labels: string[]; requiredInputs: string[] }`。`labels` の全部が form の `labels` に含まれ、`requiredInputs` の各 id が `body` の input / textarea として存在し `validations.required === true` であることを確かめる。欠けたものを `form_label_missing:<l>` / `form_input_missing:<id>` / `form_input_not_required:<id>` で返す。

| form | rule |
|---|---|
| `forward.yml` (AC-046 (c)) | labels `forward`、requiredInputs `upstream_design` (起草元の `<path>@<commit>`) |
| `backflow.yml` (AC-060 (a)、新規) | labels `backflow`、requiredInputs `design_path` |

`backflow.yml` は `incident.yml` と同じ共通欄 (`hierarchy_role`、`parent_issue`、`closure_condition`) に、`design_path` (input、必須。ラベル `Design path`。還流先の契約文書の path) と `observed_state` (textarea、必須) を持つ。ラベルは `ut-tdd` と `backflow`。`hold` は付けない (§2)。`backflow` と `hold` のラベルは repo に作る (Green の手順)。

## 4. backflow の重複検査 (AC-060 (a))

`normalizeDesignPath(raw)`: 前後の空白を除き、`\` を `/` に直し、先頭の `./` を除く。空、`..` を含む、絶対 path (`/` か `X:` で始まる)、改行を含むものは `null` (不正)。大文字小文字は変えない。

`findBackflowDuplicates(issues)`: `issues` は `{ number, state, labels, body }`。state が `OPEN` でラベル `backflow` を持つものだけを対象にし、body の `### Design path` 節の最初の非空行を `normalizeDesignPath` に通す。同じ正規化 path を持つ対象が 2 件以上あれば、番号の最小のものを正とし、他を `{ path, canonical, duplicate }` で返す (昇順)。`design_path` が読めない (節が無い、不正) 対象は `backflow_design_path_invalid:#N` を別に返し、通さない。2 件目は新しい Issue を作らず、正の Issue への event (コメント) として集める運用とする。closed の backflow は重複に数えない (同じ path への再度の還流を許す)。

### 4.1 実入口 `ut-tdd github backflow-check` (AC-060 (a))

既存の `ut-tdd github` に 1 サブコマンド `backflow-check` を足す。置き場は `src/github/backflow-check.ts` とし、`runBackflowCheck(ports)` (`ports.listBackflowIssues(): IssueSnapshot[]`、`ports.listIssueComments(n): string[]` (正の Issue の既存コメント本文。`gh issue view N --json comments` の読み取り)、`ports.commentOnIssue(n, body): void`) が次を行う。

1. 既定の port は `gh issue list --label backflow --state open --limit 1000 --json number,state,labels,body` を `execFileSync` (注入可) で呼ぶ。取得が非 0、JSON が不正、配列でない場合は結果を作らず exit 非 0 (`backflow_issue_list_unreadable`)。「読めない」を「重複なし」にしない (fail-close)。取得件数が上限 (1000) に達したら一覧が切れている可能性があるため不完全として `backflow_issue_list_truncated` で exit 非 0 とする (ページ送りはしない)。
2. 取得結果を `findBackflowDuplicates` に渡す。`backflow_design_path_invalid:#N` があれば finding として返す (コメントは付けない)。
3. 重複があれば、正の Issue ごとに、その `duplicate` の番号を並べた 1 件のコメント (event) を正の Issue へ付ける。コメントは `backflow-duplicate: #21, #22` の 1 行で始め、`ports.listIssueComments` で得た正の Issue の既存コメントに同じ行があれば再投稿しない (冪等)。コメントを読めなければ `backflow_comments_unreadable` で exit 非 0 とし、投稿しない。2 件目以降の Issue は閉じず、新しい Issue も作らない。
4. 重複または不正 path があれば finding を標準出力に出して exit 非 0。無ければ何も出さず exit 0。
5. 新しい ledger・記録ファイルは作らない。コメントが唯一の記録である。

## 5. 制約

- 純粋関数 (`merge-hold.ts` の判定、`issue-form-lint.ts`、`backflow-duplicates.ts`) は fs / network / 時計を読まない。
- `gh` の取得は `merge-hold-github.ts` に閉じ、`execFileSync` を注入できる (`review-merge-github.ts` と同じ)。実 repo の ラベルを読むのは実運用だけで、テストは読まない。
- 既存の merge gate の review 判定、exact HEAD 束縛、第二観測、check run の選択規則は変えない。
- 重複検査の入口は §4.1 の `ut-tdd github backflow-check` だけとする。doctor には入れない (network を読むため)。workflow への自動配線は本書の範囲外とする。

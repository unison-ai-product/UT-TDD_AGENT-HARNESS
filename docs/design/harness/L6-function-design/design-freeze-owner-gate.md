---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_design_freeze_owner_gate
pair_artifact: docs/test-design/harness/L7-design-freeze-owner-gate-test-design.md
related_l0: docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-15
issue: 2479
owner: PM
---

> **L6 contract marker**: `checkDesignFreezeOwner(input) => DesignFreezeOwnerResult` (L3 / L4 の設計文書が `draft` から `confirmed` へ変わる PR で、freeze commit の family が文書の owner の family と一致するかを見る純関数。`src/github/design-freeze-owner.ts` に置く) は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input.freezes` は freeze 遷移 1 件につき 1 要素の `{ path, ownerText, freezeCommitMessage }` の配列 (同じ path が複数回 freeze されれば複数要素) で、入力を書き換えない。post: 違反は finding の配列で返し、例外を投げない。invariant: owner の数え方は既存の `countOwners` を再利用し、別の数え方を持たない。oracle は `docs/test-design/harness/L7-design-freeze-owner-gate-test-design.md` の `CANDIDATE-U-DFRZ-001`〜`012` が固定する (正式 ID への昇格は src を含まない昇格 PR で行う)。

# L3 / L4 設計文書の freeze を owner 以外に許さない gate — 関数設計 (Issue #2479、親 #2470、AC-040 (b))

## 1. 目的

AC-040 (b) は「owner 以外が L3 / L4 の文書を freeze する」ことを deny とする。AC-040 (a) の lint (`design-doc-owner-lint.md`) は owner の数だけを見て、誰が freeze したかを見ない。本書は、freeze の瞬間 (`status: draft` から `status: confirmed` への変更) に、freeze した者の family が owner の family と一致することを CI で確かめる最小の検査を定める。新しい台帳や仕組みは足さず (lint 級の trailer 検査に留める)、人の手順も足さない。

## 2. 「freeze」の定義と対象

freeze は repo 内に専用の入口を持たない。`operating-rules-review-merge.md` §設計 doc の status を confirmed にする条件のとおり、著者が `status: draft` から `status: confirmed` へ 1 行だけを変える freeze commit を積む運用である。したがって検査点は、その commit を含む PR の diff に置く。既存の CI step `github design-protection` (`.github/workflows/harness-check.yml`) は base と head を既に受け取っているので、同じ入口から呼ぶ (§5)。

- 対象 path は `docs/design/harness/L3-*/**/*.md` と `docs/design/harness/L4-*/**/*.md` (AC-040 の文言どおり L3 / L4 に限る。L0〜L2 と L5 以降は対象外で、AC-040 (a) の lint が別に見る)。
- freeze と見なす条件は、merge-base..head の区間で path に触れる commit を古い順にたどり、commit の親側の blob の `status` が `confirmed` でなく (または path が無い)、その commit の blob の `status` が `confirmed` である遷移 1 つ 1 つである。merge-base と head の両端だけを比べない。base が `confirmed` の文書を PR 内で `draft` に戻し、再び `confirmed` にした場合も、再び `confirmed` にした commit が freeze 遷移として検査される (両端が `confirmed` でも素通りさせない)。`status` を変えない編集は freeze ではない。
- rename は旧 path と新 path の両方で判定する (改名で対象外の path へ逃がせない)。

## 3. freeze した者の family と owner の family

| 項目 | 内容 |
| --- | --- |
| freeze commit | `git log --format=%H%x00%B merge-base..head -- <path>` のうち、区間内の各 freeze 遷移について、status 行を `confirmed` へ変えた commit (遷移ごとに 1 つ)。各遷移を §3 の規則で別々に検査し、1 つでも不適合なら deny。特定できなければ deny (`dfrz.freeze_commit_unresolved`) |
| freeze した者の family | freeze commit の本文の `Co-Authored-By:` trailer を読む。値が `Claude` で始まれば `claude`、`Codex` または `OpenAI` または `GPT` で始まれば `codex`。trailer が無い・どちらでもない・両方ある場合は `unknown` |
| owner の family | 文書 frontmatter の `owner:` の値の丸括弧の中の語 (`owner: PM (claude)` なら `claude`、`PM (codex)` なら `codex`)。丸括弧が無い・どちらでもない場合は `unknown` |

- `owner: PM` を新たに割り当てた文書を次に freeze するときは、実担当 family を括弧内に記す (`owner: PM (claude)` または `owner: PM (codex)`)。
- owner の数は既存の `countOwners` を再利用し、数が 1 でなければ deny (`dfrz.owner_count_invalid`)。`countOwners` は丸括弧の中を数えないので、AC-040 (a) の判定は変わらない (CANDIDATE-U-DOWN-006 / 018 が固定済み)。
- freeze した者または owner のどちらかの family が `unknown` なら deny (`dfrz.family_unknown`)。判定できないことを通過扱いにしない。
- 両方が既知で一致しなければ deny (`dfrz.freezer_not_owner`)。
- 一致すれば finding なし。

## 4. 既存 owner 欠落文書の扱い

AC-040 は猶予を認めない。この gate は猶予の一覧を持たない。freeze の瞬間だけを見るので、既に `confirmed` で `owner:` を持たない文書は、status を変えない限り評価されない。そうした文書が再び freeze される (draft に戻して confirmed へ) ときは、その PR で `owner:` を 1 名付与し、実担当 family を記さなければ deny になる。

AC-040 (a) は別で、owner lint は `design-doc-owner-baseline.json` の縮小のみの一覧を使う。今回 L0〜L4 の既存文書 30 件へ `owner: PM` を付け、該当 path を一覧から除いた。残る owner 欠落文書は一覧の対象であり、新しい文書を追加して一覧を増やすことはできない。

## 5. 関数契約と配線

| 関数 | シグネチャ | 事後条件 | oracle |
| --- | --- | --- | --- |
| `familyOfCommit` | `familyOfCommit(message) => "claude" \| "codex" \| "unknown"` | §3 の trailer 規則 | 001〜003 |
| `ownerFamily` | `ownerFamily(ownerText) => "claude" \| "codex" \| "unknown"` | §3 の丸括弧規則 | 004 |
| `checkDesignFreezeOwner` | `checkDesignFreezeOwner({ freezes }) => { ok, findings }` | §3 の規則で finding を返す。`findings` は path と code の辞書順。`ok` は finding が空のときだけ true | 005〜012 |

- 入口は `src/github/design-protection.ts` の `runDesignProtectionCommand` で、既存の `checkDesignProtection` の後に呼び、終了 code は両方の `ok` の論理積で決める (どちらかが false なら 1)。freeze の読み取り (区間内の commit ごとの status の変化を `git log` と `git show` で取る) は既存の `GitCommandPort` を再利用し、読めない場合は `git-command-failed` 相当で fail-close にする。
- finding の code は `dfrz.owner_count_invalid`、`dfrz.family_unknown`、`dfrz.freezer_not_owner`、`dfrz.freeze_commit_unresolved`。メッセージに path を含める。

## 6. 信頼の限界 (正直な前提)

- freeze commit の family は commit trailer の自己申告である。`provider-family-authority.ts` は commit trailer を custody の信頼根として受理しないと定めており、本 gate も custody ではない。CI を通すための lint であり、故意の偽装は防げない (「運用を支える」方針。偽装の防止は provider 別 GitHub App などの外部権限設計で、PO の承認を要する別件)。
- 実 repo の commit author と committer は全て同一の GitHub user で、runtime を区別できるのは trailer だけである。
- owner の値は `PM` のような役割名で、family を含まない。AC-040 (b) を機械で見るには、freeze される文書が owner の family を `owner: PM (claude)` の形で宣言する新しい書式を要する。この書式は新規 freeze にだけ求め、既存の `owner: PM` の 72 件は freeze し直すときに直す。

## 7. 非スコープ

- L0〜L2 と L5 以降の freeze の owner 検査。
- owner の値が実在する人・役割かの検証。
- 猶予の一覧の解消と、AC-040 (a) の文言改訂。

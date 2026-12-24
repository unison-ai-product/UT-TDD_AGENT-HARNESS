---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_design_freeze_owner_gate
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-design-freeze-owner-gate-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-15
issue: 2479
updated: 2026-12-17
owner: PM
---

> **L6 contract marker**: `checkDesignFreezeOwner(input) => DesignFreezeOwnerResult` (L3 / L4 の設計文書が `draft` から `confirmed` へ変わる PR で、freeze commit の family が文書の owner の family と一致するかを見る純関数。`src/github/design-freeze-owner.ts` に置く) は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input.freezes` は freeze 遷移 1 件につき 1 要素の `{ path, ownerText, freezeCommitMessage }` の配列 (同じ path が複数回 freeze されれば複数要素) で、入力を書き換えない。post: 違反は finding の配列で返し、例外を投げない。invariant: owner の数え方は既存の `countOwners` を再利用し、別の数え方を持たない。oracle は `dev/docs/test-design/harness/L7-unit/L7-design-freeze-owner-gate-test-design.md` の `U-DFRZ-001`〜`010` と `CANDIDATE-U-DFRZ-011`〜`017` が固定する (正式 ID への昇格は src を含まない昇格 PR で行う)。同じ module に、L0〜L7 の `confirmed` 文書の本文を `draft` に戻さずに変える commit を拒む `confirmedBodyChangeCode(beforeText, afterText) => code | null` を置く (Issue #2784、§2.1)。pre: 2 つの引数は同じ path の commit 前後の文書全文 (path が無い側は `null`)。post: §2.1 の規則で finding の code か `null` を返し、例外を投げない。

# L3 / L4 設計文書の freeze を owner 以外に許さない gate — 関数設計 (Issue #2479、親 #2470、AC-040 (b))

## 1. 目的

AC-040 (b) は「owner 以外が L3 / L4 の文書を freeze する」ことを deny とする。AC-040 (a) の lint (`design-doc-owner-lint.md`) は owner の数だけを見て、誰が freeze したかを見ない。本書は、freeze の瞬間 (`status: draft` から `status: confirmed` への変更) に、freeze した者の family が owner の family と一致することを CI で確かめる最小の検査を定める。新しい台帳や仕組みは足さず (lint 級の trailer 検査に留める)、人の手順も足さない。

## 2. 「freeze」の定義と対象

freeze は repo 内に専用の入口を持たない。`operating-rules-review-merge.md` §設計 doc の status を confirmed にする条件のとおり、著者が `status: draft` から `status: confirmed` へ 1 行だけを変える freeze commit を積む運用である。したがって検査点は、その commit を含む PR の diff に置く。既存の CI step `github design-protection` (`.github/workflows/harness-check.yml`) は base と head を既に受け取っているので、同じ入口から呼ぶ (§5)。

- 対象 path は `docs/design/harness/L3-*/**/*.md` と `docs/design/harness/L4-*/**/*.md` (AC-040 の文言どおり L3 / L4 に限る。L0〜L2 と L5 以降は対象外で、AC-040 (a) の lint が別に見る)。
- freeze と見なす条件は、merge-base..head の区間で path に触れる commit を古い順にたどり、commit の親側の blob の `status` が `confirmed` でなく (または path が無い)、その commit の blob の `status` が `confirmed` である遷移 1 つ 1 つである。merge-base と head の両端だけを比べない。base が `confirmed` の文書を PR 内で `draft` に戻し、再び `confirmed` にした場合も、再び `confirmed` にした commit が freeze 遷移として検査される (両端が `confirmed` でも素通りさせない)。`status` を変えない編集は freeze ではない。
- rename は旧 path と新 path の両方で判定する (改名で対象外の path へ逃がせない)。

### 2.1 confirmed 文書の本文保護 (Issue #2784)

`operating-rules-review-merge.md` §設計 doc の status を confirmed にする条件は、本文を改訂する間は `status: draft` に戻し、非著者 family の PASS の後に status 行だけを変える freeze commit を積むと定める。2026-12-17 に、`confirmed` のまま L6 / L7 の本文を変えた PR が 6 件出て、2 件がそのまま merge された。規則を reviewer の注意だけに頼らず、同じ入口で機械的に止める。owner 検査 (§3) の対象 path は L3 / L4 のまま変えない。本文保護は別の対象 path と別の finding を持つ。

- 対象 path は `docs/design/harness/L[0-7]-*/**/*.md` と `docs/test-design/harness/L[0-7]-*.md` である。`L1` の後に数字が続く `L10` などは対象外とする (層番号の後は `-` に限る)。rename は旧 path と新 path のどちらかが対象なら対象とする。
- 本文は、文書全文から frontmatter (先頭の `---` で囲まれた区間) の中の最初の `status:` 行を 1 行だけ除いた文字列である。frontmatter の他の行 (`updated:` など) と frontmatter の外の `status:` 行は本文に含める。status は frontmatter を YAML として読んだ `status` の値で、読めなければ「値なし」とする。
- 判定は merge-base..head の区間の commit ごとに、対象 path の commit 前 (親) と commit 後の文書で行う。commit 前の文書が無い (追加) か commit 後が無い (削除) なら判定しない。本文が同じなら finding なし。本文が違うときは次のとおり。
  - commit 前の status が `confirmed` で、commit 後の status が `draft` でない (`confirmed` のまま、status 行の削除、他の値を含む) → `dfrz.confirmed_body_changed`。
  - commit 前の status が `confirmed` でなく、commit 後の status が `confirmed` → `dfrz.freeze_not_status_only` (freeze commit が status 行以外も変えた)。
  - それ以外 (`confirmed` を `draft` に戻しつつ本文を変える、`draft` のまま本文を変える) → finding なし。
- merge commit は親ごとに上の判定をし、すべての親で finding になるときだけ finding とする。片方の親と同じ本文を取り込むだけの merge (main の取り込みや、CI が作る PR の merge commit) は止めず、どの親とも違う本文を merge の解決で作った場合は止める。
- この規則で次が決まる。本文を変えて `confirmed` のまま → deny。`draft` に戻して本文を変える → 通過。PASS の後に status 行だけを `confirmed` にする freeze commit → 通過 (区間の両端が `confirmed` でも、commit ごとに見るので通る)。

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
| `confirmedBodyChangeCode` | `confirmedBodyChangeCode(beforeText, afterText) => "dfrz.confirmed_body_changed" \| "dfrz.freeze_not_status_only" \| null` | §2.1 の規則で 1 つの commit の 1 つの path の判定を返す | 013〜017 |

- 入口は `src/github/design-protection.ts` の `runDesignProtectionCommand` で、既存の `checkDesignProtection` の後に呼び、終了 code は両方の `ok` の論理積で決める (どちらかが false なら 1)。freeze の読み取り (区間内の commit ごとの status の変化を `git log` と `git show` で取る) は既存の `GitCommandPort` を再利用し、読めない場合は `git-command-failed` 相当で fail-close にする。
- 本文保護 (§2.1) の commit ごとの読み取りは、freeze の読み取りと同じ区間の走査 (`diff-tree -m`) と `GitCommandPort` を使う。finding は owner 検査の finding と同じ `findings` に入れ、同じ path と code の組は 1 つにまとめる。
- finding の code は `dfrz.owner_count_invalid`、`dfrz.family_unknown`、`dfrz.freezer_not_owner`、`dfrz.freeze_commit_unresolved`、`dfrz.confirmed_body_changed`、`dfrz.freeze_not_status_only`。メッセージに path を含める。

## 6. 信頼の限界 (正直な前提)

- freeze commit の family は commit trailer の自己申告である。`provider-family-authority.ts` は commit trailer を custody の信頼根として受理しないと定めており、本 gate も custody ではない。CI を通すための lint であり、故意の偽装は防げない (「運用を支える」方針。偽装の防止は provider 別 GitHub App などの外部権限設計で、PO の承認を要する別件)。
- 実 repo の commit author と committer は全て同一の GitHub user で、runtime を区別できるのは trailer だけである。
- owner の値は `PM` のような役割名で、family を含まない。AC-040 (b) を機械で見るには、freeze される文書が owner の family を `owner: PM (claude)` の形で宣言する新しい書式を要する。この書式は新規 freeze にだけ求め、既存の `owner: PM` の 72 件は freeze し直すときに直す。

## 7. 非スコープ

- L0〜L2 と L5 以降の freeze の owner 検査。
- 本文保護 (§2.1) での文書の追加と削除。`confirmed` で新しく追加する文書と、文書の削除 (退役は `design-protection-retirement.ts` が見る) は判定しない。
- L8 以降の文書の本文保護。
- owner の値が実在する人・役割かの検証。
- 猶予の一覧の解消と、AC-040 (a) の文言改訂。

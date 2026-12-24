---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_design_doc_owner_lint
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-design-doc-owner-lint-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-10
issue: 2479
owner: PM
---

> **L6 contract marker**: `checkDesignDocOwners(input) => DesignDocOwnerResult` (設計文書の frontmatter `owner:` を数える純関数。`src/lint/design-doc-owner.ts` に置く) と、doctor check `design-doc-owner` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよいが、契約の意味は変えない)。pre: `input.docs` は `{ path, text }` の配列、`input.config` は猶予の設定 (現在の一覧と、比較元の一覧) で、入力を書き換えない。post: 違反は finding の配列で返し、例外を投げない。invariant: file を読まず、owner の値の意味 (人が実在するか) を判定しない。oracle は `dev/docs/test-design/harness/L7-unit/L7-design-doc-owner-lint-test-design.md` の `CANDIDATE-U-DOWN-001`〜`019` が固定する (正式 ID への昇格は、src を含まない昇格 PR で行う)。

# 設計文書の owner frontmatter lint — 関数設計 (Issue #2479、親 #2470)

## 1. 目的と位置付け

AC-040 (a) は「設計文書に owner を 1 名だけ持たせる」を求める。現状は `owner:` を数える lint が無く、`docs/design/harness/` と `docs/test-design/harness/` の文書は frontmatter に `owner:` を持たない。本書は、frontmatter の `owner:` の数え方、対象範囲、既存文書の扱い、doctor での報告を定める。

RACI の表と RACI lint は #770 の範囲で本書は触れない。本書は「各文書の owner が 1 名である」ことだけを見る (#770 と同じ束 W10 で連動させるが、検査は独立に実行する)。assignee は表示用の印であり排他の鍵ではない (`github-issue-hierarchy.md`)。本 lint の owner も排他の鍵ではなく、文書の責任者の宣言にとどめる。

## 2. owner の数え方

- 対象は frontmatter (文書先頭の `---` で囲まれた YAML) の `owner:` key だけである。本文中の「owner」の語は数えない。
- 値が文字列のとき、区切り (`/`、`,`、`、`、`+`、`&`、` and `) で分けた空でない要素の数を名の数とする。丸括弧 (半角・全角) の中は区切りも含めて無視する (`PM (Opus)` は 1 名、`PM (Opus / Sonnet)` も 1 名)。値が配列のときは空でない要素の数とする。
- 名の数が 1 なら ok、0 (key が無い・空文字・空配列) なら `down.owner_missing`、2 以上なら `down.owner_multiple` とする。frontmatter 自体が無い文書は `down.owner_missing` とする。
- YAML が壊れている文書は `down.frontmatter_unreadable` とし、例外を投げない。

## 3. 対象範囲 (L0〜L4 を含む全層) と猶予

AC-040 (a) は L0〜L4 を含む設計文書で owner が 0 名・2 名のものを deny とする。凍結中であることは検査を免除する根拠にならない。対象に層の除外は設けない。ただし L0〜L4 の既存文書には `owner:` を付与できない (付与は docs/design の変更で、切り替えの後) ため、既存で owner が無い文書は猶予の一覧で受ける。

| 項目 | 内容 |
| --- | --- |
| 対象 | `docs/design/**/*.md` と `docs/test-design/**/*.md` の全文書 (L0〜L14 のどの層も除外しない) |
| 猶予 (`grandfathered`) | `owner:` が無い導入時点の既存文書の path 一覧 (`dev/docs/governance/design-doc-owner-baseline.json`)。猶予の文書は `down.owner_missing` だけを出さない。L0〜L4 の既存文書もここで受け、切り替えの後に付与が済んだら一覧から外す |
| 比較元 (`previous_grandfathered`) | 一覧の merge-base (`git merge-base HEAD origin/main`) 時点の内容。一覧の file が merge-base に無い (導入 PR) ときは null で、代わりに merge-base の tree にある設計文書の path の集合 (`base_tree_docs`) を比較元にする |

- 猶予は縮小のみ許す。現在の一覧に有って比較元 (`previous_grandfathered`。null のときは `base_tree_docs`) に無い path は `down.baseline_grew` を出して fail する (新規の owner 無し文書を、その path を一覧へ足して通すことを拒否する。導入 PR でも、merge-base の tree に既に有る文書だけが猶予の対象で、その PR が新規に足した文書は owner 必須)。一覧から path を除くことは常に許す。
- 比較元を読めない (git が失敗する、`origin/main` が解決できない、比較元の JSON が壊れている、merge-base の tree を列挙できない) ときは fail-close し、doctor は `violation: previous baseline could not be read` を返す。
- 一覧の文書が `owner:` を持つようになっても、一覧の更新は求めない (2026-12-24、#2280)。merge-base で既に owner があった文書には猶予を使わない (`owned_at_base`) ので、行が残っていても owner を外すと `down.owner_missing` になる。merge-base の本文は、merge-base から変わった一覧の文書だけを読み、読めなければ fail-close する。
- `owner_multiple` と `frontmatter_unreadable` は猶予の文書でも常に fail する (猶予は「無い」だけを許す)。L0〜L4 の文書も同じである。
- 一覧に無い owner 無しの文書は、層によらず `down.owner_missing` で fail する。導入 PR は一覧を同時に作る。

## 4. 関数契約

| 関数 | シグネチャ | 事前条件 | 事後条件 | 不変条件 | oracle |
| --- | --- | --- | --- | --- | --- |
| `countOwners` | `countOwners(text) => { count, unreadable }` | `text` は 1 文書の全文 | §2 の規則で名の数を返す。frontmatter が無ければ count 0、YAML が壊れていれば `unreadable: true` | 本文の `owner` を数えない | 001〜008 |
| `checkDesignDocOwners` | `checkDesignDocOwners({ docs, config }) => { ok, findings }` | `docs` は対象 path の全文、`config` は §3 の設定 (`grandfathered`、`previous_grandfathered`、`base_tree_docs`) | §3 の規則で finding を返す。`findings` は path と code の辞書順。`ok` は finding が空のときだけ true | 入力を書き換えない。全層の文書を数え、比較元との差を検査する | 009〜014、017〜019 |
| doctor `design-doc-owner` | `checkDesignDocOwnerRepo(repoRoot) => { messages, ok }` | repo root | 実 repo の対象 file と猶予の一覧を読み、finding ごとに `design-doc-owner - violation:` を返す。一覧と比較元が読めなければ `violation: baseline could not be read` / `violation: previous baseline could not be read` で fail | 読めないのに pass しない (silent green)。doctor の full group に登録する | 015、016、019 |

finding の code は `down.owner_missing`、`down.owner_multiple`、`down.frontmatter_unreadable`、`down.baseline_grew`。メッセージに path を含める。

## 5. 非スコープ

- RACI の表と RACI lint (#770、AC-003)。
- 凍結中の L0〜L4 への `owner:` の付与 (docs/design の変更で、切り替えの後)。検査の対象から除くことはしない。
- owner の値が実在する人・役割かの検証。
- 既存文書への `owner:` の一括付与 (猶予の一覧を縮める作業として後続で行う)。

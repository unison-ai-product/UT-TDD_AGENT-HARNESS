---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_memory_progress_statement
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-memory-progress-statement-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 2475
owner: PM
---

> 状態: confirmed (2026-12-11、Issue #2475)。PR の review PASS を凍結とし、PASS 無しでは merge しない。

> **L6 contract marker**: `matchProgressStatement(input: { title: string; body: string }) => ProgressStatementMatch | null` は unit-test 粒度の純関数契約である (未実装の目標契約。実装は本書の凍結後の別 PR)。`writeMemory` (`dev/docs/design/harness/L6-function-design/memory.md` §2) への組み込みは §5 が定める。DbC は §6。oracle は `U-MEMPROG-001`〜`008` で、`dev/docs/test-design/harness/L7-unit/L7-memory-progress-statement-test-design.md` が固定する。新しい管理機構は足さない (ADR-001 決定 4)。

# memory の進捗語の拒否 (UTV4-AC-028 (b)) — 関数設計 (issue #2475)

## §1 目的と範囲

UTV4-AC-028 (b) は「progress 語・raw log・secret を含む memory を add する」ことを fail-close と定める。secret は `isSecretLike`、raw log は `src/memory/raw-log-shape.ts` で実装済みである。本書は残る **進捗語** の判定規則だけを定める。
`memory.md` §4.1 は「memory は永続知識だけを保存し、進捗や次の一手を保存する経路にはしない」と述べるが、判定規則は無かった。

進捗の置き場は GitHub の Issue / PR コメントである (`CLAUDE.md` §設計と作業の正本)。memory は、次回以降も効く教訓・参照・利用者の前提を置く場所であり、「今どこまで進んだか」を置く場所ではない。

**既存 entry へは遡及しない。** 本規則は add 時 (新規書き込み) だけに掛かる。既に disk 上にある entry の読み取り・parse・projection は変えない。

## §2 「進捗語 (progress statement)」の定義

進捗語は、書き手が自分または対象の **現在の作業状態を報告する文** である。単語の有無ではなく、次の **機械判定できる形** で定義する。判定は `title` と、`body` の各行 (frontmatter は含まない) に対して行う。

### §2.1 前処理

各行 (title は 1 行として扱う) について、次を順に行ってから規則を当てる。

1. 行頭の引用・箇条書きの記号 (`>`、`-`、`*`、`1.` の連なりとその後の空白) を除く。
2. 行頭と行末の `**` を除き、前後の空白を trim する。

行頭に固定する規則 (R3〜R6) は、前処理後の行頭にだけ当てる。文中の引用は当てない。

### §2.2 規則一覧

| 規則名 (rule) | 当てる位置 | パターン (概念。実装は同値な正規表現) | 例 (拒否) |
|---|---|---|---|
| `state-phrase` | 行の任意の位置 | `完了しました` / `着手します` / `着手しました` / `(対応\|作業\|実装\|調査\|修正)中です` | 「Green に着手しました」「作業中です」 |
| `state-label` | 行頭 (大小無視) | `(status\|状態\|進捗)` の直後に `:` か `：` | 「状態: push 成功」 |
| `wip-marker` | 行頭 | `[WIP]`、または `WIP` の直後に `:` か `：` | 「WIP: oracle 追記中」 |
| `ref-status-head` | 行頭 | 参照 (`PR #N` / `PR N` / `Issue #N` / `#N`、`and` `と` `、` `,` で連ねてよい) の直後 (助詞 `は` `が` と `:` `：` は挟んでよい) に状態語 `merged` / `MERGED` / `merge 済み` / `マージ済み` / `push 済み` / `closed` / `CLOSED` (英字が続く語は除く) | 「PR #609 closed: …」「#1918 merged」 |
| `round-verdict-head` | 行頭 | `r<N>` の直後に空白を挟んで `PASS` / `FLAG` / `FAIL` | 「r1 FLAG: control comment …」 |
| `date-status-head` | 行頭 | `YYYY-MM-DD` (任意で `HH:MM`) の直後に `時点` / `現在` | 「2026-12-10 時点で …」 |

規則名は reason の `rule` に出す (§4)。どれか 1 つでも当たれば進捗語と判定し、最初に当たった規則と行番号 (title は 0、body は 1 始まり) を返す。規則の評価順は表の順であり、行の順は title → body の先頭から末尾である。

### §2.3 判定しないもの (意図的な狭め)

次は単独では進捗語にしない。教訓がこれらを **引用** するのは正当であり、拒否すると正当な feedback が止まる (§3 の実測)。

- PR 番号・Issue 番号・commit hash の出現そのもの (参照は memory に残してよい)。
- 行の途中の `merged` / `closed` / `r1 FLAG` / `Opus r2 PASS` (例: 「#2014 では … Opus r1 FLAG になった」)。
- `WIP 上限`、`作業中 30 分単位` のように、状態語が名詞句の一部である用法。`レビュー待ち`、`in progress` の単独出現。
- 日付そのもの (「PO 指示 2026-09-17」)。`時点` / `現在` が日付に直接続くものだけが `date-status-head` である。
- 参照の連なりを `/` で結んだ行頭 (`#478/#492 closed、計 72 comment`)。折り返された文の途中を誤って行頭と読まないため、`/` は連結子に含めない。

この狭めは「迂回できない」ことより「正当な教訓を止めない」ことを優先する。語を足す改訂は、§3 の再測定で正当な feedback に当たらないことを示して行う。

## §3 測定結果 (2026-12-11、読み取りのみ)

対象は repo の `.ut-tdd/memory/*.md` のうち frontmatter の `kind` が `feedback` / `user` / `reference` のもの (1053 件。`project` 3446 件は対象外)。`harness.db` は読まない。最終規則 (§2.2) を、title と body の各行へ §2.1 の前処理後に当てた。

| kind | 件数 | 当たった件数 | 備考 |
|---|---|---|---|
| feedback | 122 | 1 | 当たった 1 件は title が「PR #609 closed: …」(`ref-status-head`)。title が PR の状態を述べているので規則の意図どおりの検出であり、誤検出か否かは境界例として §7 に残す |
| user | 11 | 0 | |
| reference | 920 | 30 | 先頭 25 件を目視し全て状態報告 (残り 5 件は未確認) (「control へ …着手しました」「PR N merged exact …」「r1 FLAG: …」)。意図どおりの検出 |

規則を決めるまでの経緯 (広い版の誤検出)。語の出現だけで見る広い版 (`PR/Issue/# + 番号` の近くの `merged`、文中の `r\d+ PASS|FLAG`、`WIP`、`レビュー待ち`、`作業中`) は feedback 122 件中 9 件、user 11 件中 1 件に当たり、いずれも「#1240 (r1 FLAG -> #1244 merged -> r2 PASS denied)」のように教訓が事例を引用したもので、正当な memory だった。行頭固定・助詞つきの状態文型に狭めて、feedback の当たりを 9 件から 1 件へ、user を 1 件から 0 件へ減らした。`/` を連結子から外した変更で、折り返し行の誤検出 1 件 (「#478/#492 closed」) も消えた。

確定した誤検出 (正当な feedback / user を拒否した件数): **0 件** (境界の 1 件を除く)。実装 PR は同じ走査を再実行し、feedback / user で当たる件数が §7 の 1 件を超えないことを確認する。

## §4 拒否の理由コードと CLI メッセージ

拒否は `writeMemory` が throw する Error で返す (secret / raw log と同じ経路)。

- reason code: `memory_progress_statement`
- message (日本語。識別子とパスは原語): `memory_progress_statement: 進捗を記述した memory は保存できない (rule: <rule>, line: <n>)。進捗・状況報告は GitHub の Issue / PR コメントに書き、memory には次回以降も効く教訓・参照だけを残す。`
- `ut-tdd memory add` は上記 message を stderr へ出し、非 0 で終了する。副作用 (ファイル作成、通知) は 0 件である。

本文そのものや該当行の全文は message に含めない (本文に secret に近い値が混じる可能性を避ける)。含めるのは `rule` と行番号だけである。

## §5 適用範囲と免除

### §5.1 対象の kind

| kind | 適用 | 理由 |
|---|---|---|
| `feedback` | 適用する | 教訓の置き場。進捗が混じると次回以降のノイズになる |
| `user` | 適用する | 利用者の前提の置き場 |
| `reference` | 適用する | 参照の置き場。実測で 30 件が状態報告であり、AC の主対象である |
| `project` | 適用しない | 本 PR の測定対象外 (§3)。project の状況記述との切り分けは測っていないため、規則を当てない。判断は §7 |

### §5.2 免除する書き手

`writeMemory` の入力に、閉じた列挙の任意項目 `writer` を設ける。値は `"review-receipt"` だけである (型は列挙のみ。自由文字列を許さない)。

| writer | 呼び出し元 (現行) | 免除する理由 |
|---|---|---|
| `review-receipt` | `src/cli/review-live.ts` の `publishLiveReviewReceipt` (kind `feedback`) | 正規の review receipt は `PR #N exact HEAD … verdict=PASS` の形で、状態報告の文型を機械的に含む。判定を当てると review lane が確率的に止まる (#2475 の control 判断、2026-12-10)。receipt は body 形が固定された harness 自身の書き込みである |

- **免除は CLI から指定できない。** `ut-tdd memory add` は `writer` を受け取らず常に省略で呼ぶ。免除は in-process の呼び出し元が列挙値を明示した場合だけ有効である (省略は免除なし = 判定する)。
- 免除するのは **進捗語の判定だけ** である。secret と raw log の判定は writer によらず必ず掛ける。
- handover は `writeMemory` を呼ぶ現行の経路を持たない (`grep writeMemory src` の呼び出し元は `cli.ts` の `memory add` と `review-live.ts` の 2 箇所だけ)。したがって handover 用の免除は作らない。将来 handover が memory へ書く経路を作る場合は、その設計で列挙値を足す (本書の改訂を要する)。
- 人・agent による書き込みは全て `memory add` を通り、免除されない。

### §5.3 判定の位置

`writeMemory` 内の順序は、(1) kind / title / body の妥当性、(2) secret、(3) 既存 entry との同一判定 (`isSameEntry`)、(4) raw log、(5) **進捗語**、(6) 書き込み、とする。(5) は (3) の後である。前に置くと、規則導入前の progress 入り entry の冪等な再 add と、curation ledger の adopt replay が新規則で落ちる。

## §6 DbC

| 項目 | 内容 |
|---|---|
| pre | `title` / `body` は文字列。`kind` は `feedback` / `user` / `reference` のとき判定する |
| post | 当たれば `{ rule, line }` を返し、当たらなければ `null` を返す。入力を変更しない。同じ入力で同じ結果を返す (決定的) |
| invariant | I/O をしない純関数。title → body の順、各行は表の順に評価し、最初の当たりを返す。reject 時に `.ut-tdd/memory` へ書かない |
| 失敗方針 | 判定関数が例外を出した場合は書き込みを拒否する (fail-close)。「判定できない」を「通る」にしない |

## §7 未解決・境界例 (PO 権限を要しない既定を添える)

- feedback の「PR #609 closed: …」は title が PR の状態を述べる。本書は拒否の側に置く (意図どおりの検出)。title を「closed」を含まない教訓の題へ書き換えれば通る。
- `project` kind へ適用するかは未測定のため保留する。測定して正当な project memory に当たらないと示せた時点で、別 Issue で適用範囲を広げる。
- 語の一覧は固定一覧であり、`state-phrase` の語彙は §3 の測定が支える範囲に限る。新しい言い回しの追加は §2.3 の規律 (再測定) に従う。

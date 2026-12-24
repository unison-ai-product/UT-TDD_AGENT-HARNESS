---
layer: L6
artifact_type: design_doc
status: confirmed
owner: PM
sub_doc: function-spec
artifact_role: topic_migration_progress_metrics
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-migration-progress-metrics-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-11
issue: 947
---

> 状態: draft (2026-12-11、Issue #947)。review PASS 後に confirmed へ上げる。

> **L6 contract marker**: `computeMigrationMetrics(snapshot: MetricsSnapshot, options: MetricsOptions) => MetricsReport` は、集計だけを行う純関数の契約である (未実装の目標契約。実装は本書の凍結後の別 PR)。データの取得は §3 の収集 port が担い、純関数は I/O を持たない。入力に人手の値を取らない。oracle は `CANDIDATE-U-MIGMET-001`〜`008` で、`dev/docs/test-design/harness/L7-unit/L7-migration-progress-metrics-test-design.md` が固定する。新しい管理機構・tracked 台帳は足さない (ADR-001 決定 4)。

# v4 移行の進み具合の 3 指標 — 機械算出の関数設計 (issue #947)

## §1 目的と範囲

#947 は、v4 移行の進み具合を 3 指標 (撤去数・やり直し回数・リードタイム) で測る。基準値は 2026-10-09 に 1 回だけ手で測り (issue コメント)、自動計測は工程 ② の凍結後に別途検討する、と決めていた。本書がその検討の結果であり、**repo と GitHub に既にあるデータだけから、人手の入力なしに、同じ式で何度でも同じ値を出す**計測の契約を定める。

人手の入力を取らない理由は 2 つある。手測りは測る人と日で式が揺れ、基準値の注意点 (取得失敗を 0 件扱いにした、ブランチ名の再利用で run が混入した、最初の `#N` で issue を紐付けた) のとおり欠測と誤紐付けが数に混ざった。もう 1 つは、人手の工程を足さない (ハーネスは AI の自走で回る、という方針) ためである。

**この指標は進捗の管理台帳ではない。** 測るだけで、gate にも doctor の fail にもしない。値で merge を止めない (止めるなら別の契約)。

範囲外: 外部監査 (2026-10-13) の「ハーネス使用の有無の比較」「修理と実装の工数比」は、使わない場合の対照データが repo に無いので本書では算出しない (§9)。

## §2 3 指標の定義 (すべて機械判定)

窓は `[since, until]` で、merge 日時 (`mergedAt`) で決める。既定は直近 40 本の merged PR (基準値と同じ件数)。窓の端は日時か、merge commit の SHA で与える。工程の区切り (② の凍結など) を推論しない。呼び出し側が与える。

### §2.1 指標 1: 撤去数 (`removal`)

窓内の merged PR の差分 (merge commit の first parent との `git diff -M --name-status`、rename 検出あり) から、次の 3 種の **単位** を数える。単位は人やコードが従う独立した責務に近い粒度の代理であり、ファイル数や行数は数えない。

| 単位 (`unit`) | 追加 (`added`) の判定 | 撤去 (`removed`) の判定 |
|---|---|---|
| `design_topic` | `docs/design/**` の L6 / L7 topic 文書 (`L6-function-design/*.md`、`docs/test-design/**` の L7 文書) が status A で現れる | 同じ集合が status D で消える |
| `doctor_check` | `src/doctor/` の check 登録に現れる check 名が、差分後にあって前に無い | 前にあって後に無い |
| `cli_command` | `src/cli/` 配下と `src/cli.ts` の command 登録 (`.command("<name>")`) が、差分後にあって前に無い | 前にあって後に無い |

- **移設は撤去に数えない。** (a) status R (rename) は追加にも撤去にも数えない。(b) 同じ窓の中で、同じ名前の check / command が別の path に現れた場合は、撤去と追加の双方から外し `moved` として別に数える。S7 の共用 evidence の移設のように、純減に含めない扱いを機械で再現するための規則である。
- `cli_command` の抽出対象は `src/cli/**` と `src/cli.ts` の両方である (command は `src/cli.ts` にも直接登録される)。どちらか一方だけを見ると撤去を取りこぼす。
- 抽出は文字列の規則 (正規表現) で行い、AST は使わない。抽出が 0 件を返したファイルは `extract_empty` として report に挙げ、撤去数へ入れない。
- 凍結条件 (#947 指標 1) の判定は `meets_freeze_condition = removed_total >= added_total` である。**単位を足し合わせた総数での比較**であり、種別ごとの一致は求めない。窓の追加が 0 件のときは常に真である。
- 責務単位での照合 (PLAN 退役 S1〜S8 の対照表のように、同じ用途を置き換えたかどうか) は意味の判定を含むので、機械では出さない。本指標は代理値であり、凍結の判定資料の 1 つとして使う (§9)。

### §2.2 指標 2: やり直し (`rework`)

merged PR ごとに次を数える。

| 項目 | 定義 |
|---|---|
| `ci_runs` | workflow `harness-check` の run のうち、`headSha` がその PR の commit 集合 (`gh pr view --json commits` の `oid`) に含まれるもの。**ブランチ名では絞らない** (名前の再利用で過去の run が混ざる) |
| `failed_runs` | 上のうち `conclusion` が `failure` または `cancelled` |
| `distinct_heads` | 上の `headSha` の相異なる数 |
| `flag_receipts` | `.ut-tdd/review/receipts/*.json` のうち `pr` が一致し `verdict == "FLAG"` のもの。`reviewRevision` の重複は 1 件に数える |
| `rechain` | PR の timeline (GraphQL `timelineItems`) の `HeadRefForcePushedEvent` と `BaseRefChangedEvent` の合計と、PR の commit のうち親が 2 つで message が `Merge branch 'main'` / `Merge remote-tracking branch` に当たる commit の数 |

- **欠測は 0 ではない。** run の取得、timeline の取得、receipt の読み取りが失敗した項目は `null` にして、その **指標** の `missing[<指標>]` に理由 (`fetch_failed` / `receipt_absent`) を足す。`missing` は指標ごとに持つ (指標 = `ci_runs` / `failed_runs` / `distinct_heads` / `flag_receipts` / `rechain` / `pr_open_to_merge_h` / `issue_to_merge_h`)。run の取得が失敗した PR は `ci_runs` / `failed_runs` / `distinct_heads` の 3 指標で欠測になる。集計は欠測の PR を除いて出し、除いた件数を指標ごとに必ず併記する。基準値が取得失敗を 0 件に丸めた不具合の是正である。
- `flag_receipts` は **下限値**である。GUI レーンのレビューはローカルに receipt を残さない。receipt が 0 件の PR は `receipt_absent` として、FLAG 0 とは区別して数える。
- 集計は項目ごとに中央値・p75・p90・最大・総和を出す (§2.4)。

### §2.3 指標 3: リードタイム (`lead_time`)

| 項目 | 定義 |
|---|---|
| `pr_open_to_merge_h` | `mergedAt - createdAt` (時間) |
| `issue_to_merge_h` | 紐付いた Issue の `createdAt` から PR の `mergedAt` まで (時間) |

- **Issue の紐付けは、先頭の `#N` ではなく GitHub の `closingIssuesReferences` を優先する。** 空のときだけ、PR 本文の `Closes|Fixes|Resolves|Refs #N` の最初の 1 件を使う。どちらも無ければ `issue_unresolved` として `issue_to_merge_h` を `null` にし、件数を併記する。自 PR 番号と、PR である番号 (`/issues/N` が `pull_request` を持つもの) は紐付け先にしない。
- **`closingIssuesReferences` が複数あるときの選択規則 (決定的)。** 自 PR 番号と PR である番号を除いた候補から、`createdAt` が最も早い Issue を採る。`createdAt` が同じなら番号が小さい方を採る。入力の並び順に依存しない。除外後に候補が空なら本文の規則へ進む。
- 各指標は **docs のみの PR (差分の全 path が `docs/` 配下)** とそれ以外に分けて出す (`kind: docs | non_docs`)。全体も併記する。
- 負値や `mergedAt < createdAt` は `invalid_time` として除外し、件数を併記する。

### §2.4 集計規則

- 百分位は nearest-rank (昇順に並べ、`ceil(p/100 * n)` 番目、1 始まり) とする。中央値は n が偶数のとき中央 2 値の平均。n=0 は `null`。
- 平均は出さない (外れ値に引かれるため)。
- 時間は小数 2 桁に丸める。丸めは出力の直前だけで行う。

## §3 データ取得 (収集 port)

純関数 §2 は `MetricsSnapshot` だけを読む。snapshot は収集 port が作る。

| 取得元 | 用途 | 手段 |
|---|---|---|
| merged PR 一覧 (`number` / `createdAt` / `mergedAt` / `mergeCommit` / `files` / `commits`) | 窓、指標 2・3 | `gh pr list --state merged --json ...` |
| harness-check の run | `ci_runs` | `gh run list --workflow harness-check.yml --json databaseId,conclusion,headSha` (head SHA ごとに引き、PR の commit 集合で絞る) |
| `closingIssuesReferences`、timeline | Issue の紐付け、`rechain` | `gh api graphql` |
| 差分の抽出 | 指標 1 | `git diff -M --name-status`、`git show <rev>:<path>` |
| receipt | `flag_receipts` | `.ut-tdd/review/receipts/*.json` の読み取り |

- 収集は **読み取りだけ**で、GitHub への書き込み・push・comment を行わない。
- 取得に失敗した呼び出しは 1 回だけ再試行し、なお失敗なら該当項目を欠測にする (§2.2)。失敗を黙って 0 にしない。
- snapshot は `.ut-tdd/state/migration-metrics-snapshot.json` (untracked、既に `.ut-tdd/state/*` は ignore) に書いてよい。同じ snapshot からの再計算で同じ値が出ることが再現の根拠である (§4 の決定性)。tracked な台帳は作らない。

## §4 型と契約

```ts
type MetricsOptions = { since: string; until: string; baseline?: BaselineRef };
type MetricsReport = {
  schemaVersion: 1;
  window: { since: string; until: string; prCount: number };
  removal: { added: Record<Unit, number>; removed: Record<Unit, number>; moved: number;
             meets_freeze_condition: boolean; extract_empty: string[] };
  rework: Aggregate<ReworkItems>;       // 項目ごとの n / median / p75 / p90 / max / sum
  lead_time: Aggregate<LeadItems>;       // kind: all | docs | non_docs ごと
  missing: Record<MetricKey, { reason: string; count: number }[]>;  // 指標ごと (MetricKey = §2.2 / §2.3 の指標名)
  perPr: PerPrRow[];
};
```

DbC:

- **前提**: `since <= until`。snapshot の PR は窓内。違反は `invalid_window` で拒否し、部分的な値を返さない。
- **決定性**: 同じ snapshot と options からは、bit 単位で同じ JSON を返す (キー順固定、現在時刻を読まない)。
- **欠測の保存**: 欠測を 0 に変換しない。**指標ごとに** `n(指標) + Σ missing[指標].count = 窓内の PR 数 (prCount)` が成り立つ。1 つの PR は 1 つの指標につき、集計に入るか、ちょうど 1 つの理由で欠測になるかのどちらかである (`invalid_time` と `issue_unresolved` も `lead_time` 系指標の欠測理由として数える)。指標をまたいだ合算ではこの式は成り立たない。
- **純粋性**: `computeMigrationMetrics` はファイルシステム・ネットワーク・環境変数に触れない。

## §5 CLI と出力

`ut-tdd metrics migration --since <date|sha> --until <date|sha> [--json] [--baseline]` を足す (読み取り専用)。

- 既定は人が読む表 (Japanese)。`--json` は §4 の `MetricsReport` をそのまま出す。
- exit code は、集計に成功したら 0 (欠測があっても 0。欠測は report に出す)、`invalid_window` と取得の全面失敗 (PR 一覧が取れない) は非 0。
- `--baseline` は §6 の基準値との差を併記する。差は参考値であり (§6)、gate にしない。
- **対話しない。** 確認を求めず、引数にない値を尋ねない。コマンドは tracked ファイルを書かない。
- doctor の check にはしない。値で doctor を fail させない (§1)。

## §6 基準値 (2026-10-09、手測り) の扱い

#947 の基準値 (直近 40 PR: CI run 中央値 2、failed/cancelled 0 (中央値)、FLAG receipt 中央値 0.5、PR→merge 中央値 1.09h、Issue→merge 中央値 48.0h) は、本書の式とは次の点で異なる。

- run はブランチ名で引いた (本書は commit 集合)。取得失敗を 0 に丸めた (本書は欠測)。Issue は本文の最初の `#N` (本書は `closingIssuesReferences` 優先)。`rechain` は未計測 (本書は §2.2)。

したがって `--baseline` の差は **式の差を含む参考値**である。同じ式で基準値の窓 (#865〜#948) を再計算して「新式の基準値」を出し、以後はそれと比べる。旧基準値は歴史的な記録として残し、改訂しない。

## §7 既存の機構との境界

- `dev/docs/governance/candidates/v4-roadmap/README.md` の「移行の進み具合の指標 (#947)」は、「仕組みは作らず手で測る」と述べる。本書の実装 PR が入った後、同節を「`ut-tdd metrics migration` で測る」へ改める (本 PR では変えない)。
- #711 (自動 re-chain) は `rechain` の値を下げる対象であり、本書は値を測るだけで re-chain の挙動を決めない。
- #954 は受入結果の引き継ぎであり、本書とは独立である。
- 外部監査の 3 比較 (§1 範囲外) は別の issue で扱う。

## §8 実装の分割 (参考)

実装 PR は、①純関数 (§2、§4) と unit test、②収集 port と CLI (§3、§5) の順に切る。設計書は実装 PR で書き換えない (design-protection)。

## §9 既知の限界

- 撤去数は代理値である。責務の置き換え (S3/S4/S6/S8) と独立した責務の廃止 (S1/S2/S5/S7) の区別は意味の判定を含むので機械では出ない。Codex lane の対照表 (#947 コメント、PLAN 退役 S1〜S8) のように、凍結の判定ではこの代理値と責務単位の照合を併用する。
- 抽出が正規表現なので、check / command の登録形が変わると `extract_empty` になる。その場合は値を出さず、抽出規則の改訂を促す。
- `flag_receipts` は下限値 (§2.2)。
- GitHub の API 制限・障害時は欠測が増える。欠測の割合が高い report は比較に使わない (閾値は定めない。件数を併記するので読み手が判断する)。

---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_ci_unit_selection
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-test-design.md
parent_doc: dev/docs/design/harness/L5-detailed-design/internal-processing.md
issue: 2072
created: 2026-11-30
updated: 2026-12-10
---

> **L6 contract marker**: 本書は、`dev/docs/design/harness/L6-function-design/ci-job-split.md` (#1981、6 単位への job 分割と集約) の続きとして、UTV4-FR-064 / 受入 UTV4-AC-077 の残りの条件 (影響導出、全回帰との一致、単位の全実行、結果の受け入れ) と、軽量単位の失敗で重い単位を止める規則を定める。足す関数は 2 つで、`deriveUnitSelection` (影響導出、§11) と `admitUnitRun` (単位の結果の受け入れ、§13) である。どちらも純関数であり、入出力は §11・§13 が定める。失敗したジョブだけを再実行した attempt で、再実行しなかった単位の証跡をどの attempt から読むかは、§13 の純関数 `resolveUnitAttempts` が定める (#2524、oracle `CANDIDATE-U-CISPLIT-032`・`033`)。選択は shadow mode (選択案を計算して記録するだけで、実行する単位は常に全単位) であり、実際に単位を省く有効化は後の版である (§14)。Issue #2321 の design lane の詳細契約と oracle `CANDIDATE-U-CISPLIT-025`〜`030` は、対になる `dev/docs/design/harness/L6-function-design/ci-unit-selection-design-lane.md` と `dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-design-lane-test-design.md` に分ける。既存の oracle `CANDIDATE-U-CISPLIT-013`〜`024` は `dev/docs/test-design/harness/L7-unit/L7-ci-unit-selection-test-design.md` が持つ。新しい管理機構は足さない (ADR-001 決定 4)。

# harness-check の単位の選択実行と全単位の受け入れ - 機能設計 (Issue #2072)

本書の節番号は、`ci-job-split.md` の §1〜§8 の続きとして §9 から振る。本文中の「§2」「§3」「§4」「§5」「§6」「§7」は `ci-job-split.md` の節を指し、「§9」以降は本書の節を指す。`ci-job-split.md` は変更しない (設計文書の肥大検査 `doc-split-required` の上限 (400 行、見出し 16) を超えるため、続きを別の文書に分けた)。

## 9. 受入 UTV4-AC-077 (a)〜(j) の置き場 (#2072)

要件 UTV4-FR-064 の受入 UTV4-AC-077 の 10 条件を、本書の節と oracle に 1 対 1 で置く。(f) は #1981 で凍結済みで、変更しない。

| AC-077 | 条件の要旨 | 期待 | 置き場 | oracle |
|---|---|---|---|---|
| (a) | 差分から影響するテストと AT を出す | 影響しないと判断した根拠も出る。グラフは HEAD から計算し直す | §11 | `CANDIDATE-U-CISPLIT-014` |
| (b) | 宣言されていない依存がある | 影響ありとして扱う | §11.3 | `CANDIDATE-U-CISPLIT-015` |
| (c) | 全回帰との一致を示さずに検査を省く | deny する | §12、§13 | `CANDIDATE-U-CISPLIT-016` |
| (d) | stable へ昇格する | 全受入が走る | §11.4 | `CANDIDATE-U-CISPLIT-017`、`024` |
| (e) | 一致が示された後、文書だけの変更で、関係しない単位が回る | 回らない | §11.5 | `CANDIDATE-U-CISPLIT-018` |
| (f) | 単位を選べない変更が、一部の単位だけで merge できる | 全単位を要求する | §5 (既存) | `U-CISPLIT-006` |
| (g) | main への merge 後、またはリリースの前に、一部の単位だけを回す | 全単位が回る。一部だけなら deny する | §10、§13 | `CANDIDATE-U-CISPLIT-019` |
| (h) | 別 HEAD の単位結果で merge 判定をする | deny する。失敗したジョブだけの再実行では、同じ run・同じ HEAD の、証明できた最新の成功 attempt だけを受け入れる (#2524) | §13 | `CANDIDATE-U-CISPLIT-020`、`032`、`033` |
| (i) | 単位に分けた後のテストの件数が、分ける前より少ない | fail-close する | §13 | `CANDIDATE-U-CISPLIT-021` |
| (j) | 一致が示され、単位を選べる PR で、影響ありと導いた単位を回さずに merge しようとする | merge gate が deny する | §13 | `CANDIDATE-U-CISPLIT-022` |

加えて、`CANDIDATE-U-CISPLIT-013` が §10.1 の fail-fast (軽量単位の失敗で重い単位を止める) を、`CANDIDATE-U-CISPLIT-023` が §14 の shadow mode の不変条件を固定する。

Issue #2321 の design lane の要件・oracle 対応は、対になる `ci-unit-selection-design-lane.md` と `L7-ci-unit-selection-design-lane-test-design.md` に置く。

canary.13 の出口と、後の版に残す項目は §14 の表が定める。

既存の仕組みとの分担 (複製しない): 結果の exact HEAD への束縛 (run・attempt・HEAD の不一致は `attempt_binding_mismatch`) と shard の集合の等価性は、`dev/docs/design/harness/L6-function-design/function-spec.md` の Windows shard の決定と `src/lint/windows-ci-shard-admission.ts`、`src/github/windows-ci-shard-partition.ts` が持つ。本書は、この規則を Windows の 3 shard から 6 単位の全体へ広げる (§13)。

## 10. fail-fast の読みと、event ごとの全単位

### 10.1 fail-fast: 軽量単位の失敗で重い単位を止める (要件原文との差の扱い)

要件 FR-064 の本文は「CI は検査ごとに独立した単位へ並列分割し、fail-fast を入れて、省略せずに短くする」である。出自の #729 の AC (PO 指示 2026-09-28「軽いので落ちたら即戻す」) は、「軽量 check の失敗が約 1〜2 分で PR に返る」と「軽量 check 失敗時に重い脚が起動しない (または即 cancel される)」である。一方、`harness-check-windows` の `strategy` は `fail-fast: false` で、これを `dev/docs/design/harness/L6-function-design/function-spec.md` の決定 4 (1 回の run で全 shard の失敗を集める)、`dev/tests/windows-ci-shard-red.test.ts`、`src/lint/github-ci-windows-shard.ts` が固定している。#1981 は「1 回の run で複数の種類の失敗が同時に見える」ことを目的に置いた。

PO の決定 (2026-12-01、#530 に記録) に従い、次の折衷とする。

**契約 (観測できる挙動。方式は縛らない)**

1. `pull_request` で、軽量単位 (`harness-check-pr-discipline`、`harness-check-static`) の 2 つがともに結果を出し (`t_f`)、そのどちらかが `failure` のとき、重い単位 (`harness-check-linux`、`harness-check-windows`、`node-generation-linux`、`node-generation-windows`) を、`t_f` の時点の状態で次のとおり扱う。(i) 既に完了した単位は、その結果 (`success` でも `failure` でも) を変えない。cancel は完了済みの結果を書き換えられない。集約は、軽量単位の `failure` で失敗する。(ii) 実行中の単位は、`success` で終わらない (`cancelled` になる)。(iii) 未起動の単位は起動しない (`needs` で待たせる方式のとき)。軽量単位 2 つの結果が出そろうのを待つので、軽量単位どうしの失敗は両方見え、待ちは遅いほうの軽量単位の所要時間 (#729 の AC の「約 1〜2 分」) を超えない。軽量単位の一方が先に `failure` でも、他方が終わるまで重い単位は止めない。
2. そのとき集約 `harness-check` は失敗する (`cancelled` は §5 で既に失敗である)。集約の summary には「軽量単位の失敗による cancel」と出し、重い単位自身の flaky と読み間違えない。
3. 軽量単位が全部 `success` の run では、全単位が走る。cancel は、失敗が確定した run だけで起きる。`success` になる run で検査を省くことは無い (「省略せずに」)。
4. `pull_request` 以外の event (`push` to `main` など) では、止めない (§10.2、AC-077 (g))。
5. `harness-check-windows` の matrix の中の shard は、互いに打ち切らない。`strategy.fail-fast: false` と `matrix.shard` は変えない。

**既存の決定の改訂**

- function-spec の決定 4 は「shard の失敗は互いを打ち切らない。ただし軽量単位が失敗した run では、重い単位全体を止める (例外)」へ改訂する。shard どうしの規則は変わらない。
- #1981 の「1 回の run で複数の種類の失敗が見える」は、軽量単位が失敗した run に限って狭まる。この狭まりは、#729 の AC (PO 指示) による例外であり、検査の集合 (どの検査があるか、§6) は変わらない。軽量単位が直った次の run で、重い単位の失敗が見える。
- `fail-fast: false` を維持するので、`dev/tests/windows-ci-shard-red.test.ts` の期待と `src/lint/github-ci-windows-shard.ts` の `strategy` の照合は変わらない見込みである (advisor の指摘。Green で実測する)。足すのは、契約 1〜4 を確かめる検査である (`CANDIDATE-U-CISPLIT-013`)。test の期待は test-design (L7) を先に改訂し (本書の pair)、Red で先に書く。

**方式は Green で決める (契約は縛らない)**

advisor (claude-fable-5-2) の推奨は、軽量単位 2 つを待つ gate job (`needs` と `if: always()`) を並走させ、どちらかが `failure` のとき run を cancel する方式である (緑の run が約 1 分も遅れない)。`needs` で重い単位を軽量単位の後ろに直列に置く方式は、宣言的だが毎回の run が約 1 分延びる。gate job の方式は `actions: write` の権限が要り、job 単位でなく run 単位で止まる。権限の追加は権限変更なので、Green の PR で記録して決める。方式の最終確定は実装方式の判断として別に相談する。

**重い単位の `if` は `!cancelled()` を使う (2026-12-07、CI 効率化)**

needs 方式の重い 4 単位の `if` は、`always() && (...)` ではなく `!cancelled() && (...)` とする (`FAIL_FAST_IF` / `FAIL_FAST_IF_CLASSIFY`、残りの条件は変えない)。`always()` の job は、concurrency の `cancel-in-progress` で置き換えられた run でも止まらず、待機中の job は cancel 後に起動さえする。このため置き換えられた run が group を占有し、新しい run を待たせていた (#2178 以降の実測: 32 件 / 23 PR、無駄な runner 時間 591 分)。`!cancelled()` は軽量単位が `failure` でも評価されるので、契約 1〜4 の挙動は変わらない。集約 `harness-check` は `if: always()` を保つ (手動で cancel した run も Red で終わる。必須 check 名と検証の強さは変えない)。`always() &&` を重い単位へ戻す変更は、policy が `forbidden_job_level_lane_skip` で拒否する。

AC-077 の (a)〜(j) に fail-fast の項は無い。要件本文の「fail-fast」の文言を、この契約に合わせて明確にする改訂は、要件側の follow-up とする (本 PR では要件を書き換えない)。

### 10.2 event ごとの全単位

lane の判定 (`doc` / `design` / `full`、§4 と §11.5) は、`pull_request` の event にだけ適用する。それ以外の event (`push` to `main`、`workflow_dispatch`、`schedule`、merge queue) は、diff の範囲に依らず lane を `full` に固定し、全単位を回す。`design` は `purpose = pr` のときだけ使い、変更 path と HEAD graph の条件は §11.5 に従う。

現状 (実測) は、`push` でも `before...sha` の diff で lane を決める (`src/github/change-lane.ts` の `resolveChangeDiffRange`)。このため、文書だけの変更を main へ merge すると、main の run が doc lane になり得る。これは AC-077 の (g) (main への merge 後は全単位) と食い違う。食い違いは、選択実行とは独立の既存挙動であり、本節で固定する。代償は、文書だけの merge でも main では全単位が回ることである。main への push では §10.1 の cancel もしない (merge 後の証跡は、全部の失敗が見えるほうが価値がある)。

リリースの前は、リリース対象の exact HEAD について、全単位を実行した run の結果だけを使う (§13 の `admitUnitRun` が、`purpose = release` で一部だけの run を deny する)。

## 11. 影響導出 `deriveUnitSelection`

### 11.1 入出力

```
deriveUnitSelection(input) => UnitSelection
input = {
  changedFiles: string[],            // 変更 path (正規化済み)
  head_tree: string,                 // 判定対象の HEAD の tree の ID (git の tree object ID)
  graph: ImpactGraph,                // §11.2。呼び出しごとに head_tree から計算する。graph.built_from を持つ
  purpose: "pr" | "main-push" | "release" | "stable-promotion",
  equivalence: EquivalenceEvidence | null,  // §12。null は「一致が示されていない」
  enabled: boolean                   // 選択の有効化 (§14)。workflow は常に false を渡す
}
UnitSelection = {
  graph_status: "ok" | "tree_mismatch",   // §11.2。graph が input.head_tree から作ったものでなければ tree_mismatch
  proposed_units: Unit[],            // 影響ありと導いた単位 (選択案)
  impacted_tests: string[],          // 影響ありと導いたテストファイルの path
  impacted_ats: string[],            // 影響ありと導いた AT の ID (§11.1 の AT の定義)
  not_impacted: { id: string, kind: "test" | "at", basis: string }[],  // 影響しないと判断したテスト・AT と根拠
  excluded: { unit: Unit, basis: string }[],    // 影響しないと判断した単位と、その根拠
  reasons: { unit: Unit, because: string[] }[], // 影響ありの単位の根拠 (どの path から導いたか)
  applied_units: Unit[]              // 実際に回す単位
}
Unit = §2 の 6 単位の job ID
```

- `proposed_units` と `excluded` は、全 6 単位を重複なく分ける。`impacted_tests` と `not_impacted` (kind = test) は、HEAD のテストファイル全体 (`vitest list` の列挙) を重複なく分ける。`impacted_ats` と `not_impacted` (kind = at) は、AT 全体を重複なく分ける。
- AT とは、`docs/test-design/harness/L12-*.md` が宣言する `AT-` で始まる ID である。AT の一覧 (全 AT) は、HEAD のそのファイル群から求める。
- `applied_units` は、`purpose` が `pr` で、`enabled` が `true` で、`equivalence` が有効 (§12) のときだけ `proposed_units` に等しい。それ以外はすべて全 6 単位である。
- `classify` と `harness-check` (集約) は単位ではないので、`applied_units` に入れない (常に実行する、§2)。

### 11.2 グラフ (HEAD から毎回、DB を使わない)

グラフは、tracked file だけから決定的に組む。`harness.db` (CI には無い) を読まない。変更ファイルの path から、影響を受けるテストファイル (import の依存、`docs/design` と `docs/test-design` の pair、テストが読む fixture)、そこから単位 (§2) への対応を引く。

- 呼び出しのたびに HEAD の tree から計算し直す。保存したグラフ・過去の run のグラフを読まない (AC-077 (a) の「グラフは HEAD から計算し直す」)。
- 照合: `graph.built_from` が `head_tree` と一致しないとき (別 HEAD で作った保存グラフ)、`graph_status = tree_mismatch` とし、グラフを使わず `proposed_units` を全 6 単位、`impacted_tests` を全テスト、`impacted_ats` を全 AT にする。CI は、`tree_mismatch` を失敗として記録する。
- 入力 (tree) が同じなら出力は同じ (決定的)。
- 既存の `src/graph/loader.ts` は読めない・parse できない場合に空集合へ倒す (fail-open) が、本関数では逆にする。読めない・解釈できない参照は「宣言されていない依存」として扱う (§11.3)。

### 11.3 宣言されていない依存と、必ず全単位になる変更 (fail-close)

次はすべて、影響ありとして扱い、全 6 単位を `proposed_units` にする。

- グラフにどの単位との対応も無い path (宣言されていない依存、AC-077 (b))。
- 読めない・解釈できない参照を含む path。
- `.github/` の下、選択ロジック自身 (`deriveUnitSelection` と `admitUnitRun` の置き場)、`package.json`、lockfile、`tsconfig`・lint・vitest の設定、`dev/scripts/`、`dev/tests/fixtures/ci/` の変更。
- 変更ファイルが 0 件、または path を解決できない場合。

単調性: 変更ファイルを足しても、`proposed_units` は縮まない。

### 11.4 stable への昇格

`purpose` が `stable-promotion` (と `main-push`、`release`) のときは、`proposed_units` を全 6 単位とし、`impacted_ats` を全 AT にする。差分による省略が、security など重い受入を飛ばす穴にならない (AC-077 (d))。

「全受入が走る」は、AT の一覧と実行の対応で判定する。`admitUnitRun` (§13) は、`expect.expected_ats` (目的ごとの期待 AT、下記) の各 ID が `run.executed_ats` (実行した AT の記録) にあることを求め、1 件でも欠けたら `acceptance_not_run` で deny する。単位を全 6 つ返すだけでは、この判定を通らない。

**改訂 (2026-12-04、#2249)**: 改訂前は、`expected_ats` を目的に依らず「HEAD の全 AT」とし、`executed_ats` の供給元を定めていなかった。そのため集約の `admitRun` (`src/github/ci-unit-selection-run.ts`) は両方を空の配列で渡し、実 CI で `acceptance_not_run` が決して発火しなかった (黙った fail-open)。また、公開版や実機の host を要するリハーサルの AT は harness-check の中で実行できず、`main-push` で全 AT を求める規定は、満たせない規定だった。AC-077 (d) の原文は stable への昇格だけを対象にしており、`main-push` と `release` への拡張は本書の追加である。以下で、AT の一覧、AT と検証の対応、目的ごとの期待、実行の記録、供給前の暫定を定める。advisor (claude-fable-5-2 / design、2026-12-04) の条件付きの合意に基づく。

**AT の一覧**: AT は、HEAD の `docs/test-design/harness/L12-*.md` の AT の表 (見出し行に `AT-ID` か `AT ID` の列を持つ表) の、その列のセルの ID とする (太字・コードスパンの装飾を除いて読む)。本文の全文から `AT-` の文字列を拾う方式は、系列名 (`AT-BR21`) や旧 ID の言及を AT と数えるので使わない (2026-12-04 の main で、全文の拾い方は 143 件、表の列は 120 件)。`deriveUnitSelection` の `impacted_ats` と `not_impacted` (kind = at) も、この一覧を分ける。表が 1 つも読めない、AT が 0 件、同じ ID が 2 行以上にある場合は、一覧を作れないとして `expected_ats` を空にせず、`acceptance_not_run` で deny する (affected は理由を示す 1 件)。一部だけ読めない場合も同じく deny する。すなわち、L12 の文書のいずれかが読めない、または AT の表のいずれかが解釈できない (AT ID 列のセルが空、または AT の ID として読めない行を持つ) ときは、他の文書・表から 1 件以上取れても、部分的な一覧で `expected_ats` を作らない。読めない表の AT が黙って `expected_ats` から消えるのを防ぐためである。

**AT と検証の対応 (型で分類する)**: 各 AT の行の `機械検証` (または `実行コマンド`) の列のコードスパンを、`acceptance-human-step` の参照の型 (`human-free-acceptance.md` §7.3 の (i)〜(iii)) で分類する。

| 分類 | 条件 | 実行の判定に使う test case |
|---|---|---|
| CI 内の AT | 型 (i) の参照 (test ファイルの path、または oracle ID) を 1 つ以上持ち、そのすべてが HEAD で解決する | path の参照はそのファイルの全 case。oracle ID の参照は、test の title (describe を含む完全な名前) にその ID を ID の境界で完全一致して持つ case (ID の直後に英数字か `-` が続く title は、前方一致にすぎないので当たらない)。ファイルの本文に ID が書かれているだけ (fixture の文字列など) では対応にしない |
| 宣言した CI 外の AT | 型 (i) を持たず、型 (ii) の command か型 (iii) の CI job 名だけを持ち、それが解決する | なし (harness-check では実行しない) |
| 対応の無い AT | 上のどちらでもない (参照が無い・散文だけ・型 (i) の参照が解決しない) | なし |

対応の無い AT は、CI 外に落とさない。test の引用を消すか L12 の列を書き換えるだけで期待が黙って縮むのを防ぐためである (`denominator_shrunk` が件数で塞いだ穴の AT 版)。`main-push` では、対応の無い AT を `expected_ats` に入れ、`executed_ats` に入らないので `acceptance_not_run` で deny する。2026-12-04 の main の実測は、120 件のうち CI 内 3 件、宣言した CI 外 0 件、対応の無い 117 件である (117 件の大半は `機械検証` の列が `vitest CLI test` のような散文で、ID が太字のため `acceptance-human-step` の行の検査からも漏れている。#2150、#2149)。このため、L12 の是正が先に要る (下記の切り替えの順序)。

**目的ごとの期待 AT**

| purpose | `expected_ats` | `executed_ats` の供給元 | 照合を呼ぶ側 |
|---|---|---|---|
| `pr` | 空 (AT を照合しない) | - | harness-check の集約 |
| `main-push` | CI 内の AT と、対応の無い AT の全件 (宣言した CI 外の AT を除く) | 同じ run・attempt の、全回帰の vitest JSON 報告 (`harness-check-linux` の報告と `harness-check-windows` の 3 shard の報告。#2240 が集約へ渡す artifact) | harness-check の集約 |
| `release`、`stable-promotion` | AT の表の全 AT | exact HEAD の `main-push` の run の AT の実行記録と、宣言した CI 外の AT のリハーサルの証跡の和 | 公開・昇格の手順 (harness-check ではない。#2259) |

宣言した CI 外の AT は、`main-push` の記録と step summary に ID と参照を全件列挙する。件数の表示であり、照合の代わりではない。AC-077 (d) の「stable への昇格で全受入が走る」は、`release` と `stable-promotion` の期待 (全 AT) が受ける。CI 外の AT を CI 内へ移すには、L12 の `機械検証` の列に test の参照を足す。

**AT の実行の記録 (`AtRunRecord`)**: 集約 job が、新しいテストの実行を足さず、上の報告から作る。

```
AtRunRecord = { head_sha, run_id, run_attempt,
                executed_ats: string[],                            // 実行した CI 内の AT
                outside_ci_ats: { id: string, refs: string[] }[],  // 宣言した CI 外の AT
                unbound_ats: { id: string, basis: string }[],      // 対応の無い AT と理由
                sources: string[] }                                // 読んだ報告の artifact 名
```

- CI 内の AT は、その AT の対応の各参照について、対応する case が 1 件以上、状態 `passed` か `failed` で報告に現れたとき実行したとする。`skipped`・`pending`・`todo` は実行していない (`it.skip`・`skipIf`・`todo` の case を持つファイルが報告に現れるだけでは足りない)。`failed` は実行したとして数え、失敗は §5 の単位の結果が受ける。
- 報告は、Linux の全回帰と Windows の 3 shard の和で読む。Windows だけが担当する case (Linux で skip されるもの) も、Windows の報告で実行と数える。どちらの報告でも実行されていなければ未実行である。
- 報告の `head_sha`・`run_id` は `expect` に一致し、`run_attempt` は §13 の `resolveUnitAttempts` がその単位について証明した attempt に一致しなければならない。一致しない報告は読まない (§13 の `unit_head_mismatch` と同じ束縛)。報告が無い・読めない場合は、`executed_ats` を空として扱い、`expected_ats` の全件が `acceptance_not_run` の affected になる (fail-close)。

**実 workflow の目的 (実測、2026-12-04)**: `harness-check.yml` の trigger は `push` (`main`) と `pull_request` だけで、`purposeOf(eventName)` は `pull_request` を `pr`、それ以外を `main-push` にする。`release` と `stable-promotion` は harness-check では生じない。この 2 つの照合は、公開・昇格の手順が、exact HEAD の harness-check の run の `AtRunRecord` と CI 外の AT の証跡を入力にして呼ぶ。手順への組み込みは本書の範囲外とし、#2259 (#2072 の子、後の版) が行う。それまで、AC-077 (d) の実 CI での成立は `main-push` の CI 内の AT までであり、昇格時の全 AT は純関数の fixture (`CANDIDATE-U-CISPLIT-017`) までである。

**供給前の暫定と切り替え**: 切り替えは、実行時のデータ (artifact の有無) から推論せず、`src/github/ci-unit-selection-run.ts` のコード上の定数 (例: `AT_RECORD_SUPPLIED`) で行う。artifact を落とせば照合が止まる経路を作らないためである。

- 定数が偽の間 (供給前) は、集約の照合は AT を照合しない。step summary に「AT 照合は未供給」と出し、`EvidenceRecord` に `at_check: "not_supplied"` を書いて、照合の `ok` が AT を含まないことを読めるようにする。summary には、上の 3 分類の件数も出す。
- 定数が真の後 (供給後) は、`main-push` で `expected_ats` を常に HEAD から作り、空の配列で照合を飛ばす経路を残さない。`at_check: "not_supplied"` を出す経路が残っていれば赤になる (`CANDIDATE-U-CISPLIT-024`)。
- 順序: (1) 本改訂 (#2249)。(2) L12 の是正 (#2150、#2149。対応の無い AT を 0 件にするか、宣言した CI 外へ書き直す)。(3) Red。(4) Green で定数を真にする。定数を真にする Green は、実 main で対応の無い AT が 0 件であることを条件にし、満たさなければ切り替えずに是正を先にする。暫定の期限は #2179 に束縛する。

**未決事項 (後の Issue で決める)**: `release` と `stable-promotion` が読む `main-push` の `AtRunRecord` の保存先 (artifact は保持期限で消える) と、CI 外の AT の証跡を何に束縛するか (exact HEAD か、公開した版か) は #2259 が決める。失敗した job だけを再実行した attempt (`run_attempt` が 2 以上で、全回帰の単位が再実行されない) で、どの attempt の報告を読むかは、§13 の「失敗したジョブだけの再実行」(#2524) が定める。

### 11.5 文書だけの変更 (一致が示された後)

一致が示され (§12)、選択が有効 (§14) で、`purpose` が `pr` のとき、グラフが「どの単位のテストも読まない」と宣言している文書だけの変更では、関係しない単位は `applied_units` に入らない (AC-077 (e))。

どの文書がどの単位に読まれるかは、グラフが決める。現行の doc lane (`src/shared/change-lane.ts` の `DOC_LANE_PREFIXES` の 4 prefix の `*.md`) は、この「読まれない文書」の最初の集合である。`docs/design/` と `docs/test-design/` は、pair-freeze や doc-split の検査が読むため、読まれる文書であり、既存の doc lane にしない。

Issue #2321 案2 の `design` lane の分類、Windows compensation shard、Windows prerequisites は、専用の対文書 `ci-unit-selection-design-lane.md` と `L7-ci-unit-selection-design-lane-test-design.md` に分ける。

実測 (設計の入力): 2026-11-30 の PR #2050 は `dev/docs/design/harness/L6-function-design/unused-export-lint.md` と `dev/docs/test-design/harness/L7-unit/L7-unused-export-lint-test-design.md` だけを変えて `lane = full` になった。この判定は fail-close どおりで、誤りではない。windows 3/3 で `dev/tests/doc-split-integration.test.ts` の `beforeAll` が 60 秒で時間切れになったのは、選択の誤りではなく、Windows の準備 hook が時間切れになる既存の問題 (#1809、#1956) である。本書は、この flaky を隠すために doc lane の prefix を広げない。なお、全単位が回る限り、この種の flaky は選択案の外では起きない。選択を有効にした後に、選択の外の単位で flaky が落ちた場合の数え方は §12.2 による。

## 12. 全回帰との一致の証跡

「一致」とは、選択案 (`proposed_units`) が、全単位を回した結果と同じ判定を出すことを、実際の run で示したものである。

### 12.1 記録 (shadow mode で run ごとに 1 件)

```
EquivalenceRecord = {
  head_sha, run_id, run_attempt,
  plan_commit: string,                // 期待集合を計算した immutable な tested HEAD commit
  plan_tree: string,                  // plan_commit の tree ID
  expected_digest: string,            // plan_commit / lane / expected file-case 集合の digest
  rule_digest,                       // §12.2
  proposed_units: Unit[],
  results: { unit, result: "success" | "failure" | "cancelled" | "skipped" }[],  // 全 6 単位の実際の結果
  windows_shards: { shard_id, result: "success" | "failure" | "cancelled" | "missing",
                    telemetry: "ok" | "missing" | "ambiguous",
                    failed_tests: string[], report_digest: string | null }[], // §12.2 shadow miss count
  denominators: { unit, test_files: number, test_cases: number }[]               // §13 の (i)
}
```

- 各記録は `head_sha` と `run_id` / `run_attempt` に束縛する (既存の `attempt_binding_mismatch` と同じ規則)。
- 記録は、選択案を計算して書くだけであり、単位を省かない (shadow mode、§14)。

### 12.2 有効性と合格条件

証跡の有効性は、HEAD ではなく **選択ルールの digest** に束縛する。`rule_digest` は、選択関数、グラフの対応表、workflow の job 構成の内容から求める。commit のたびに証跡が失効すると、分母が増えないためである。ルールを変えると digest が変わり、古い記録は無効になる。

`EquivalenceEvidence` は、現行の `rule_digest` に一致する記録の集合である。次をすべて満たすときだけ有効とする。

- **見逃しが 0**: 失敗した (`failure`) 単位が、すべてその run の `proposed_units` に入っていた。選択案の外で単位が落ちた場合は、見逃し (miss) として数える。ただし、同じ `head_sha` の別の記録 (再実行を含む) で同じ単位が `success` なら、失敗は変更の影響ではなく flaky なので数えない。手で除外する入力は持たない。
- **失敗した run を別に数える**: 緑の run は弱い証拠である。合格には、記録の数 (`min_runs`) と、失敗を含む run の数 (`min_failed_runs`) の両方が、閾値以上であることを求める。
- 閾値が未設定のときは無効とする (fail-close)。閾値の値は Issue #2392 が、蓄積した記録の実測に基づいて 2027-01-31 までに決める。

## 13. 単位の結果の受け入れ `admitUnitRun`

```
admitUnitRun(run, expect) => { ok: true } | { ok: false, reason, affected: string[] }
run = { head_sha, run_id, run_attempt, plan_commit, plan_tree, expected_digest, event, purpose,
        selection: UnitSelection,
        equivalence: EquivalenceEvidence | null,
        results: { unit, result, head_sha, run_id, run_attempt }[],
        executed: { unit, env, lane, files: { path, cases }[] }[],   // vitest の JSON 報告から求めた、実際に実行したテスト
        executed_ats: string[] }
expect = { head_sha, run_id, run_attempt, plan_commit, plan_tree, expected_digest,
                                           // 現在の run / attempt / immutable plan と結果を照合する
           expected: { unit, env, lane, files: { path, cases }[] }[],  // 単位・環境・lane ごとの、分割前から決まっている期待
           expected_ats: string[],                                     // 目的ごとの期待 AT (§11.4)
           source_attempts: { unit, attempt }[] | null }               // resolveUnitAttempts が証明した単位ごとの attempt (#2524)。null は全単位が現 attempt
```

集約 job (§5) の step が呼ぶ。`ok: false` のときは、集約 job を失敗させる。集約 `harness-check` は必須 check なので、merge gate (`ut-tdd pr merge`、`dev/docs/design/harness/L6-function-design/merge-gate-check-run-selection.md`) は、この結果を既存の経路で受けて deny する。merge gate に新しい判定を足さない。

拒否の理由 (`reason`) は次のとおりである。判定の順序は上から。

| reason | 条件 | AC-077 |
|---|---|---|
| `unit_head_mismatch` | 次のどれかを満たす。`run.head_sha`・`run.run_id`・`run.run_attempt`・`plan_commit`・`plan_tree`・`expected_digest` が `expect` と違う。いずれかの単位の結果の `head_sha`・`run_id` が `expect` と違う。いずれかの単位の結果の `run_attempt` が、`expect.source_attempts` のその単位の attempt (`source_attempts` が `null` なら `expect.run_attempt`) と違う (別 HEAD・別 run・証明されていない attempt の結果を混ぜた。`source_attempts` が `null` で、全 6 単位がそろって旧 attempt のものである場合を含む)。単位の結果どうしの `head_sha`・`run_id` が違う | (h) |
| `attempt_source_unproven` | `resolveUnitAttempts` (下記) が、ある単位について、受け入れてよい attempt を証明できなかった。または `expect.source_attempts` が、全 6 単位を 1 件ずつ持たない・`1` 以上 `expect.run_attempt` 以下の整数でない attempt を持つ | (h) |
| `partial_units_on_full_required` | `event` が `pull_request` 以外、または `purpose` が `main-push` / `release` / `stable-promotion` で、`applied_units` が全 6 単位でない | (g) |
| `omitted_without_equivalence` | `applied_units` が全 6 単位でないのに、`equivalence` が無効 (§12.2) | (c) |
| `affected_unit_not_run` | `proposed_units` に入っている単位の `result` が `skipped` か欠落している (影響ありと導いたのに回していない)。`failure` と `cancelled` は §5 が受ける | (j) |
| `acceptance_not_run` | `purpose` が `main-push` / `release` / `stable-promotion` で、`expect.expected_ats` (§11.4 の目的ごとの期待) の ID が `run.executed_ats` に 1 件でもない。AT の一覧を作れない場合 (§11.4) も同じ | (d) |
| `denominator_shrunk` | (単位, 環境, lane) の組ごとに、`expected` のテストファイルが `executed` に全部あり、各ファイルの `cases` が `expected` 以上であることを満たさない。`executed` が欠けている・読めない場合、期待の件数の記録 (下記の list mode の artifact) が欠けている・読めない場合も同じ | (i) |

- (f) の「単位を選べない変更は全単位を要求する」は、§5 の判定が既に受けている。`admitUnitRun` は §5 の判定を置き換えない。
- 件数の判定は、組ごとの比較であり、全単位の合計ではない (合計は、Linux と Windows の重複実行で、一方の欠けを隠す)。組は、検査を実際に担当する単位で決める (§3 の配置)。`expected` は、分割前から決まっている規則から作り、分割後の workflow から生成しない (§6.1 の manifest と同じ規律)。
- 担当ごとの期待 (`files` が空の組は、その lane で何も実行しないことが期待である。実行記録が無くてよい)。

| 単位 | 環境 | lane = `full` の期待 | lane = `doc` の期待 |
|---|---|---|---|
| `harness-check-linux` (回帰) | linux | HEAD の全テスト (`test` の script を list mode で数える、下記) | 空 (vitest 全回帰の step を省く、§5.1) |
| `harness-check-static` | linux | 空 (vitest を実行しない) | `test:doc-lane` のファイル (§3 の step 15) |
| `harness-check-windows` | windows | 全テストから `test:windows` の除外 (`--exclude`) を引いた集合 (3 shard の和、`windows-ci-shard-partition` の等価性と同じ) | 空 (source doctor だけ) |
| `harness-check-pr-discipline`、`node-generation-*` | - | 空 (vitest を実行しない) | 空 |

`lane = design` の期待は上表に追加する。Linux は `full` と同じ全テスト、static / PR discipline / Node generation は既存担当検査、Windows は immutable `plan_commit` / `plan_tree` 上の `test:windows` inventory のうち、dependency graph が直接・推移的に導いた `design-read` 全 test path とその list-mode case 数である。Windows typecheck、DB rebuild、toolchain doctor、doc lane source doctor は既存どおり実行し、他の Windows test は `expected` に含めず実行も要求しない。期待 artifact は `plan_commit`、`plan_tree`、lane と expected path-case 集合の digest を持ち、run と exact attempt に束縛する。`design-read` の期待 artifact が無い・読めない・tree/digest と一致しない、または `executed` の file/case 数が期待を下回る場合は、従来どおり `denominator_shrunk` で deny する。動的 / 未解決の read dependency や coverage 不足は空の期待集合に変換せず、`full` lane に倒す。期待集合は workflow の shard 入力からではなく、immutable plan commit の分割前 test inventory と dependency graph から作る。
`lane = design` の期待集合は、対文書 `ci-unit-selection-design-lane.md` の denominator 契約に従う。

  doc lane の正常な run は、`harness-check-static` に `test:doc-lane` の記録があり、回帰の組が空であるので、通る。回帰の組に `test:doc-lane` の実行を要求しない (検査の重複と配置違反になる)。full lane で期待が空でない組の記録が欠けたら `denominator_shrunk` になり、期待が空の組で何かが実行されていても、このゲートの拒否の対象にしない (件数の不足だけを見る)。

**失敗したジョブだけの再実行 (partial rerun) と attempt の解決** (2026-12-10 改訂、#2524)。改訂前は、集約が現 attempt (`GITHUB_RUN_ATTEMPT`) の名前の報告だけを読んだ。このため、失敗したジョブだけを再実行した attempt では、再実行しなかった単位の報告が欠けたとして `denominator_shrunk` になり、全ジョブの再実行 (約 69 分) が要った。

実測 (設計の入力、2026-12-10、run `48491821507` = #2496 の `fd625baa`): attempt 1 で `harness-check-windows (2/3)` だけが失敗し、attempt 2 で失敗したジョブだけを再実行した。(1) 集約 job の `actions/download-artifact@v4` (`run-id` は現 run) は、attempt 2 の中で 15 件の artifact を見つけ、`unit-report-harness-check-linux-attempt-1`、`unit-report-harness-check-windows-{0,1,2}-attempt-1`、`unit-report-harness-check-windows-1-attempt-2` を download した。同じ run の前の attempt の artifact は、API も新しい token 権限も使わずに読める。(2) `--admit` は名前の attempt が現 attempt でない報告を捨てた (`src/github/ci-unit-selection-run.ts` の `readUnitReports`) ため、Linux と Windows の報告が欠けて `denominator_shrunk` になった。(3) jobs API (`/runs/{id}/attempts/2/jobs`) では、再実行しなかったジョブも attempt 2 の行として `success` で現れ、開始時刻は attempt 1 のままである。`needs.<job>.result` は、そのジョブが最後に実行された attempt の結論を引き継ぐが、どの attempt かは示さない。(4) 報告の upload は `if: always()` なので、報告があることは成功を示さない (attempt 1 の失敗した shard の報告も残っていた)。jobs API で attempt ごとの結論を読む方式は、workflow が `permissions: contents: read` だけなので `actions: read` の追加 (権限変更) を要する。本改訂は権限を足さず、次の完了印と `needs` で証明する。

- **完了印**: 6 単位の各ジョブ (Windows は shard ごと) は、ジョブの最後の step で、完了印の artifact `unit-done-<unit>[-<job-index>]-attempt-<N>` を upload する。この step は `if` を持たず (前の step がすべて成功したときだけ走る)、`if-no-files-found: error` とする。中身は `{ head_sha, run_id, run_attempt, unit, job_index, lane, report_digest }` で、`report_digest` は同じジョブが upload した報告のバイト列の sha256 (報告を作らない単位・lane では `null`) である。完了印は、その attempt でそのジョブが全 step を成功で終えたことの証跡になる。
- **`resolveUnitAttempts(artifacts, current)`** (純関数): `current = { head_sha, run_id, run_attempt, lane }`、`artifacts` は download した `unit-report-*`・`unit-done-*`・`unit-expected-*` の名前と中身の一覧である。出力は、枠 (単位と job index の組。6 単位と Windows の 3 shard から成る固定の集合で、artifact の有無からは作らない) ごとの `{ attempt, report }` か、deny (`attempt_source_unproven`、または別 run・別 HEAD の `unit_head_mismatch`) である。規則は次のとおり。
  1. 名前の attempt は、先頭が 0 でない 10 進の整数で、`1` 以上 `current.run_attempt` 以下でなければならない。これらの接頭辞を持つのに解釈できない名前、範囲外の attempt、固定の集合に無い枠の名前は、読み飛ばさず deny する。attempt は数で比べる (`attempt-10` は `attempt-9` より新しい。辞書順・列挙順・最初に見つかった 1 件では選ばない)。
  2. 完了印の中身の `run_id`・`head_sha` が `current` と違えば `unit_head_mismatch`、`run_attempt`・`unit`・`job_index` が名前と違うか、`lane` が `current.lane` と違えば `attempt_source_unproven` で deny する。
  3. 枠ごとに、完了印のある最大の attempt を `s` とする。完了印が 1 件も無い枠は deny する。
  4. 新しい失敗を古い成功で隠さない: その枠の報告か期待の artifact が `s` より新しい attempt に 1 件でもあれば (より新しい attempt でジョブが走り、成功で終わらなかった)、deny する。加えて、§5 の判定 (`needs` の結果が `success`) を外さない。`needs` は各ジョブの最新の結論を持つので、最後の実行が失敗したジョブは、古い attempt の完了印があっても §5 で落ちる。
  5. 読む報告は attempt `s` のものだけである。その sha256 が完了印の `report_digest` と一致しなければ deny する (`report_digest` が `null` の枠に報告があっても deny)。attempt をまたいで報告を足し合わせない。list mode の期待 (`unit-expected-<unit>[-<job-index>]-attempt-<N>`) も、list を実行した同じ枠の attempt `s` のものだけを読む。
  6. `expect.source_attempts` の単位の attempt は、その単位の枠の `s` の最大値とする (Windows は 3 shard の最大)。`run.results` の `run_attempt` も同じ値にする。現 attempt が 1 のときは、全単位の `s` が 1 であり、改訂前と同じ判定になる。
- 全ジョブの再実行 (`gh run rerun <id>`) と新しい HEAD の push は、従来どおり使える。別 run の証跡は、同じ HEAD でも受け入れない (download は現 run だけを対象にし、完了印の `run_id` も照合する)。
- 範囲: 集約の他の 2 つの照合 (`dev/scripts/node-generation-ci-aggregate.mjs` と `dev/scripts/windows-ci-shard-aggregate.mjs`) も現 attempt に束縛しており、上の run の attempt 2 は、まず Node generation の照合が `attempt_binding_mismatch` で落ちた。この 2 つは本書の契約ではない (Node generation と Windows shard の L6 が持つ)。失敗したジョブだけの再実行が通るには、同じ規則をこの 2 つにも入れる必要がある。それまで、control の運用 (`--failed` を使わない) は外さない。

**期待の件数の取得と、実行した件数の数え方** (2026-12-04 改訂、#2250)。改訂前は、期待を「HEAD の全テスト (`vitest list`)」とだけ書き、取得の方式を定めていなかった。集約 job は `npm ci` を持たず、`dev/tests/global-setup.ts` は snapshot runner (`dev/scripts/run-vitest-snapshot.ts`) を通さない vitest を拒否し、runner は `vitest run` しか起動しない。そのため、暫定の実装 (#2240) は各ファイルの下限を 1 件にしており、ファイルの中の件数の減少 (`-t` による絞り込みなど) を検出できず、環境に依って全件が skip になるファイルを誤って deny していた。

- **期待のファイルの集合**: 従来どおり、分割前から決まっている規則 (HEAD の tracked な `dev/tests/**/*.test.ts`、`test:windows` の `--exclude`、`test:doc-lane` のファイル) から作る。
- **期待の各ファイルの `cases`**: snapshot runner に足す list mode の出力 (`vitest list --json`) から求める。list mode が受け取るのは package.json の script 名 1 つ (`test`、`test:windows`、`test:doc-lane`) だけであり、その script のファイルと `--exclude` を使う。workflow の step から渡す引数 (`-t` / `--testNamePattern`、`--shard`、ファイルの絞り込み、`--allowOnly` など) は受け付けず、渡されたら失敗する。これにより、期待は分割後の workflow の引数から生成されない (§6.1 の規律)。
- **list mode を走らせる場所**: 期待が空でない組の実行を担当する job の中で、同じ checkout・同じ collection 関連設定と環境のまま、vitest の実行より前に 1 回走らせる。別の job にしない。`skipIf` / `runIf` の条件は platform だけでなく、tool の有無や環境変数にも依るため、別の job では期待と実行の環境がずれ、期待が多ければ誤 deny、少なければ黙って分母が縮むからである。list mode はテスト登録と collection 時点の skip 判定に必要な config / setup を許容するが、test body・test hook を実行せず、不要な shared fixture の事前 build、provider 起動、ネットワークなど外部状態を変える処理を起こさない。収集は snapshot runner の隔離された HEAD で行い、list mode のために元の tracked tree を変更しない。必要な collection setup を安全に実行できない場合、期待件数を 0 とみなさず list を失敗として扱う。

  Windows は 3 shard のうち job index 0 (`matrix.shard = 1/3`) の shard だけが、`--shard` を付けずに `test:windows` の全体を list する。list artifact は既存の frame / attempt 命名に合わせ、`unit-expected-<unit>[-<job-index>]-attempt-<N>` とする。Windows の list は job index 0 の frame に属するため `unit-expected-harness-check-windows-0-attempt-<N>` となる。list artifact は同じ workflow run から download し、既存の `resolveUnitAttempts` が list 実行 job の frame と attempt を選ぶ。Windows の list artifact の attempt は job index 0 の解決済み attempt に結び、3 shard 全体の最大 attempt には結ばない。実行側は各 shard の解決済み report を足し合わせ、同じ run の期待件数と比較する。list の結果が実際に全 skip なら、期待 artifact にその file を `cases: 0` で残し、報告に skip / todo / pending のみで現れる file として照合する。list artifact が欠落・読取不能・選択 attempt に対応しない場合は取得失敗として fail-close し、0 件の期待に置き換えない。これらは新しい識別子や台帳を設けず、既存 artifact 名と attempt 解決を用いる。

  出力は集約 job が download する。集約 job は `npm ci` を持たないまま、JSON を読むだけで判定する。list の step と artifact の名前は、§6.1 の manifest の対象に加える (実装の PR で追従する)。list の所要時間は実装の PR で実測して記録し、critical path を大きく延ばすなら本書を改訂する。
- **環境に依って全件が skip になるファイル**: `vitest list --json` は、collection の時点で skip になるテスト (`it.skip`、条件が真の `skipIf`、条件が偽の `runIf`、`todo`、`-t` に合わないもの) を出さない (vitest 4.1.12 の `formatCollectedAsJSON` の実測)。したがって、例えば `UT_TDD_FENCE_TRIP` が無い lane の `dev/tests/fixtures/reference-fence-trip.test.ts` や、Linux での `dev/tests/claude-version-path-probe.test.ts` の期待は 0 件になる。除外の一覧を `src/` にも package.json にも持たない。fixture の改名や、platform 専用ファイルを package.json の script の除外として宣言する案は採らない (`skipIf` の条件は platform 以外にもあり、一覧の保守が残るため)。ファイル自体は期待の集合に残し、list artifact に path と `cases: 0` を記録する。全件 skip の fixture は実行 report に同じ path があり、`passed` / `failed` の件数が 0 (skip / todo / pending のみ) であることを確かめる。list artifact の欠落・読取不能・選択 attempt 不一致は取得失敗として fail-close し、0 件に置き換えない。これにより実行 report に file が無い状態も拒否し、file が消えたことを検出する。
- **実行した件数 (`executed` の `cases`)**: vitest の JSON 報告で、`status` が `passed` か `failed` のテストの数とする。`skipped`・`pending`・`todo` は数えない。`-t` で落としたテストも報告には `skipped` で載るため、数えると `-t` による削減を見逃す。報告の内部の値 (`duration` の有無など) で skip の種類を見分けることはしない。Windows の `executed` は 3 shard の報告の和である。
- **実行時の skip の禁止**: 実行時の skip (`ctx.skip()`、テスト関数が受け取る `skip()`) を使うテストは、list には出て報告では `skipped` になるため、正常な run を `denominator_shrunk` にする。そこで、条件付きの skip は collection の時点 (`skipIf` / `runIf`) で書くことを規則とし、実行時の skip を検査で禁止する。HEAD にある実行時の skip (8 か所程度) は、実装の PR で collection の時点の条件へ移す。許容の一覧は持たない。
- **守備範囲**: この判定が検出するのは、分割の側 (workflow の step の引数、shard の割り当て、step の省略) による件数の減少である。`vitest.config.ts` の `include` の変更や、テストファイルへの `it.skip` の追加は、list と実行が同じ設定とソースを読むため検出しない。それは HEAD のソースの変更であり、分割の前でも同じく効くので、差分の review の領分とする。
- **暫定の段階**: list mode の実装が着地するまで、集約の `expected` の各ファイルの `cases` は 0 (ファイルの存在だけを見る) とする。#2240 の下限 1 件は、環境に依って全件が skip になるファイルを誤 deny するので使わない。ファイルの中の件数の減少の検出は、list mode の実装 (#2179 の G2 の続き) で成立する。
- **未決候補**: `expected.cases = 0` で report の `passed` / `failed` が 1 件以上ある場合は、現行の `executed.cases >= expected.cases` 比較では通る。これを collection 条件の不一致として deny する場合は既存の受入条件の変更になるため、本書では新しい deny とせず、採否を別途判断する候補として扱う (L7 `CANDIDATE-U-CISPLIT-021` の追加 fixture)。
- 方式の選択 (advisor `claude-fable-5-2` に design で相談した結論に従う): AST による静的な数え上げは `it.each` やループで作るテストを数えられず、commit した件数の baseline は PR ごとに書き換わって共有ファイルの衝突を生むので採らない。同じ run の報告から期待を作る案は自己参照であり、`-t` による削減と HEAD で宣言された skip を区別できないので採らない。

## 14. shadow mode と、canary.13 の出口の段階分け

PO の決定 (2026-12-01、#530 に記録、案 B) に従い、UTV4-AC-077 の合格を次の 2 段に分ける。

| 段 | 内容 |
|---|---|
| canary.13 の出口 | 影響導出と選択案の記録 (shadow mode、§11・§12.1)。`pull_request` 以外は全単位 (§10.2)。軽量単位の失敗で重い単位を止める (§10.1)。結果の受け入れ (§13)。AC-077 は (a)(b)(c)(d)(f)(g)(h)(i)(j) を、純関数 (`deriveUnitSelection`、`admitUnitRun`) の fixture と、実 workflow の構造の検査で判定して通す |
| 後の版 (選択の有効化) | 選択を有効にして単位を実際に省くこと。AC-077 のうち、(e) の実 workflow での成立 (一致が示された後、文書だけの変更で関係しない単位が実際に回らない)。§12.2 の一致の証跡の有効性の成立 (閾値の決定、蓄積先、実 run で `min_runs` と `min_failed_runs` を満たすこと)。それに依る (c) と (j) の、選択が有効な実 workflow での適用。(d) の `release` と `stable-promotion` の照合を公開・昇格の手順へ組み込むこと (#2259、§11.4) |

(e) と、一致の証跡に依る部分は、canary.13 の出口に含めない。canary.13 の時点では、(e) は fixture (一致が有効、`enabled = true`) の純関数の判定 (`CANDIDATE-U-CISPLIT-018`) までを通す。

shadow mode の内容:

- `deriveUnitSelection` は、選択案と除外の根拠を計算し、`EquivalenceRecord` に書く。`enabled` は workflow から常に `false` で渡され、実行する単位は常に全 6 単位である。
- `enabled = true` を workflow に書く変更は、検査を弱める変更であり、本書の範囲外とする。Issue #2392 で、閾値 (§12.2) を実測に基づいて決め、本書と L7 を改訂し、非著者の review を通してから行う。
- `CANDIDATE-U-CISPLIT-023` が、workflow が `enabled` に `true` を渡さないこと、記録が書かれること、`rule_digest` が束縛されることを固定する。
- 記録の蓄積先 (run をまたいで `min_runs` を数える置き場) は、本書では決めない。後の版の Issue が決める。canary.13 の出口は、記録が run ごとに書かれることまでである。

Issue #2321 の凍結、再計測、shadow、miss admission、有効化条件の詳細は、`ci-unit-selection-design-lane.md` §5 を参照する。従来の AC-077 の出口段階と shadow mode の不変条件は本節に残る。

## 15. 既存の参照の追従 (Green PR で扱う)

§10.2 の変更 (`pull_request` 以外は lane を `full` に固定) で、次を同じ Green PR で追従させる。本書では中身を変えない。

- `src/github/change-lane.ts` の `push` の分岐と、`dev/tests/change-lane.test.ts` の `push` の diff 範囲を解決するケース (lane の判定の対象を `pull_request` に限る)。
- `harness-check-windows` の `classify` step (独立に分類する、§4.3)。`push` では `full` を返すようにする。
- §6 の manifest の組 (`doc` × `push`)。この組は到達しなくなる。manifest から外すか、`full` × `push` と同じ扱いにするかは、Green の前に決める (`U-CISPLIT-001` の 4 組の定義に影響する)。
- `harness-check.yml` の冒頭コメントの lane の記述 (`dev/tests/change-lane.test.ts` が parse する部分は残す)。
- `dev/docs/design/harness/L6-function-design/function-spec.md` の決定 4 (shard の失敗を打ち切らない) を、§10.1 の例外つきへ改訂する。`dev/tests/windows-ci-shard-red.test.ts` と `src/lint/github-ci-windows-shard.ts` は、`strategy.fail-fast: false` を維持するので変わらない見込みである。Green で何を assert しているか実測し、変わるなら test-design (L7) を先に改訂して Red で先に書く。
- §10.1 の方式 (gate job か `needs` か) は Green で決める。gate job を採るときは `actions: write` の権限の追加を記録し、`src/lint/github-ci-policy.ts` の job 形状・権限の照合を同じ PR で追従させる。
- #1981 の目的の記述 (「1 回の run で複数の種類の失敗が見える」) に、§10.1 の例外を併記する。

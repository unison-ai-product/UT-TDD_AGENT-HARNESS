---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_merge_gate_consumer
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-merge-gate-consumer-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-11-04
issue: 1526
---

# merge gate の consumer 対応 - 機能設計 (Issue #1526)

check run の選択規則 (同じ check の古い run の扱い) は `merge-gate-check-run-selection.md` §4、baseline を持つ gate の並行 PR 競合は同 §6 が正本である。本書はそれらを変えず、consumer 向けの追加規則だけを定める。UTV4-FR-032 の受入条件 (candidate が main の上にあり衝突が無いこと、exact HEAD の CI が green であること、exact HEAD に束縛した独立 review receipt があること) のうち、CI enum は §2、残る main ancestry / conflict / receipt の境界は §6 で扱う。L10〜L12 のシステム受入は PR merge admission の外であり、release 適格性の判定に属する。

## §0 Scope (範囲)

UTV4-AC-043 の未設計残差を扱う。`CANDIDATE-U-MGCONS-002` は §2 の CI 状態 enum だけを対象にし、`U-RVMG-011` は CI / 第二観測 / merge 呼出しを判定済み exact HEAD に束縛する。これらを再定義しない。`U-RVMG-003` は verdict の無い request を deny する unit oracle であり、3f89 main の `dev/tests/ac-pr-merge-entry-evidence.test.ts` にある AC-062(a) はその入口で merge 未実行・deny receipt を確認する integration evidence である。どちらも「verdict 欠落」を扱い、verdict があるが exact candidate HEAD に結び付かない／独立 review receipt 自体が無い状態とは別入力であり、§6 で区別する。旧 HEAD の receipt は `UTV4-AC-022(c)` の既存受入残差とも対応するため、新しい oracle は FR-032 の consumer admission 接続だけを確かめる。

## §1 事象

consumer の実運用で、`ut-tdd pr merge` を使えず自作の merge script に流れる事例を観測した。原因のうち、本節は 4 件を扱う。(a) CI の状態が green か否かの 1 ビットで、拒否の理由が区別できない (`PrObservation.checksGreen: boolean`)。(b) ラベル駆動の CI で rollup が空、または `SKIPPED` が混じると常に拒否される。(c) draft と競合 (`CONFLICTING`) を gate が見ず、最後の `gh pr merge` が失敗して初めて分かる。(d) baseline conflict の判定が `origin/main` 固定で、既定ブランチ名が違うと `baseline_conflict_unknown` になり、baseline の対象を持たない repo でも判定が走る。

非目標: GUI lane の review を custody へ封印する経路 (#907)。単一 family 環境の扱い (別に判断する)。branch protection の設定。review verdict、exact HEAD 束縛、第二観測、check-run-selection §4 の check run 選択規則は変えない。

## §2 CI 状態の enum (D-A)

`evaluateChecksGreen(rollup) => boolean` を `evaluateCiState(rollup, requiredChecks?) => CiState` に置き換える。`CiState = "green" | "failed" | "pending" | "not_run" | "skipped"`。`PrObservation.checksGreen` は残し、値を `ciState === "green"` とする (`merge_ready` の条件は変わらない)。内訳の `ciState` は `MergeGateFacts` に足し、deny の理由だけに使う。review dispatch・rollback gate など `checksGreen` の利用側は変えない。

| 状態 | 条件 (対象エントリは check-run-selection §4 post-2 で最新 run だけが残った後のもの) | deny reason |
|---|---|---|
| `not_run` | 対象エントリが 0 件 (空の rollup を含む) | `ci_not_run` |
| `failed` | 対象に `conclusion` が `FAILURE` / `ERROR` / `CANCELLED` / `TIMED_OUT` / `ACTION_REQUIRED` / `STARTUP_FAILURE`、または他の行に無い値のものがある。object でないエントリと、check-run-selection §4 post-3 / post-4 で順序を決められない重複もここに含める (従来の fail-close を保つ) | `ci_failed` |
| `pending` | failed が無く、`conclusion` が空・欠落のものがある | `ci_pending` |
| `skipped` | failed / pending が無く、`SKIPPED` または `NEUTRAL` がある | `ci_skipped` |
| `green` | 対象の全件が `SUCCESS` | (なし) |

判定は `conclusion` だけで行い、`status` は読まない。現行の `evaluateChecksGreen` も `status` を見ず、`conclusion` が `SUCCESS` なら `status` が `IN_PROGRESS` でも欠落でも green にするため、green になる入力の集合を現行と同一に保つ (GitHub は完了前の run の `conclusion` を空で返すので、未完了は pending 行で捕まる)。

上の表の `conclusion` は `CheckRun` のものである。`StatusContext` は `state` で判定し、`SUCCESS` は green、`PENDING` / `EXPECTED` と空・欠落は `pending`、他は `failed` とする。`__typename` がどちらでもないエントリは `failed` とする (check-run-selection §4 post-1 と同じ結論)。

優先順は `failed` > `pending` > `skipped` > `green`。複数に当たるときは最も強い 1 つを返す。`green` 以外はすべて deny で、reason は上表の 1 つを `state:<dispatch state>` に並べて出す。skipped を pass として扱わない。

## §3 必須 check の設定 (D-B)

consumer が任意で置く設定ファイルは `ut-tdd.merge-gate.json` (repo root、tracked) とする。`ut-tdd.project.json` は key が 2 個ちょうどの strict v1 decoder (`src/kernel/project-identity.ts`) が読むため、key を足せない (`team-multi-pc-multi-repo.md` と同じ理由)。形は次の 1 key だけにする。

```json
{ "requiredChecks": ["build", "test"] }
```

- ファイルが無い: §2 を全エントリに適用する。全部の check の成功を求める。本体 repo はこのファイルを持ち、必須は GitHub の ruleset と同じ `harness-check` だけである。補助の検査 (`security`、`code-health` など) の赤は、無関係な PR の merge を止めず、別の Issue で扱う (#3088 A17)。hold は §2 の判定によらず `ut-tdd pr merge` が別に読む。
- ファイルがある: `requiredChecks` の名前ごとに、check 名 (`name`、StatusContext は `context`。`workflowName` は見ない) が一致するエントリが rollup にあるかを確かめる。1 つでも一致するエントリが無い名前があれば `not_run` で deny する (他の名前が green でも同じ。一部の欠落を無視しない)。全名前にエントリがあるときは、一致したエントリだけを §2 の対象にする。どの名前にも一致しないエントリと名前の無いエントリは無視する。最新 run が `SKIPPED` なら `skipped` (deny)。同名の重複には check-run-selection §4 の規則をそのまま使う。
- ファイルがあるが、JSON として読めない・`requiredChecks` が空配列または空でない string の配列でない・他の key がある、のいずれか: `merge_gate_config_invalid` で deny する (fail-close。設定を無視して緩めない)。
- 導入先で条件により飛ばす job、必須でない check の失敗・`SKIPPED`・`NEUTRAL` は、この一覧に載せないことで合流を止めなくなる。check が 1 件も走らない PR と、必須に挙げた check の `SKIPPED` は、CI の結果が無いので `ci_not_run` / `ci_skipped` で deny のままにする。
- 読む場所は、既定ブランチの remote の先端である。PR のブランチからも、実行する checkout の作業ツリーからも、fetch 前の古い `origin/<既定ブランチ>` からも読まない。PR が自分で required を緩められないようにし、手元の checkout が古いことにも左右されないようにするためである。`git show` は remote の先端を取りに行かないので、読む前に必ず fetch する。手順は次の順とする。
  1. 既定ブランチ名を §5 と同じく `gh repo view --json defaultBranchRef` で取り、`git check-ref-format --branch` で検査する。
  2. `git fetch origin +refs/heads/<既定ブランチ>:refs/remotes/origin/<既定ブランチ>` を実行する (§5 の fetch と同じ refspec。同じ実行内で 1 回に兼ねてよい)。
  3. `git ls-tree --name-only origin/<既定ブランチ> -- ut-tdd.merge-gate.json` で有無を確かめる。exit 0 で出力が空なら「ファイルが無い」(設定なし) とする。
  4. 出力に名前があれば `git show origin/<既定ブランチ>:ut-tdd.merge-gate.json` で読む。
- 1〜4 のどれかが失敗した (gh / git が非 0 で終わる、名前が取れない・不正) ときは `merge_gate_config_invalid` で deny する (fail-close)。取得の失敗を「設定なし」として扱わない。「設定なし」になるのは 3 で不存在を確かめたときだけである。reader は注入可能にし、テストは実 repo を読まない。

## §4 draft と競合 (D-C)

`readGhView` の `--json` に `isDraft,mergeable` を足す (呼び出し回数は変えない。第二観測の view も同じ項目を持つ)。`PrObservation` と `MergeGateFacts` に `isDraft: boolean` と `mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN"` を持たせる。欠落・未知の値は応答不正として従来の `gh PR facts invalid` にする。

| 観測 | deny reason |
|---|---|
| `isDraft === true` | `draft` |
| `mergeable === "CONFLICTING"` | `conflicting` |
| `mergeable === "UNKNOWN"` | `mergeable_unknown` (GitHub の計算待ち。再試行すれば通りうる。通さない) |

これらは review の判定とは独立に評価し、他の deny reason と並べて出す。

## §5 baseline conflict の既定ブランチと適用外 (D-D)

- 既定ブランチは `gh repo view --json defaultBranchRef` の `defaultBranchRef.name` から取る (remote は `origin` 固定)。名前は §3 の手順 1 で 1 回だけ取り、ここでもその値を使う。`+refs/heads/<name>:refs/remotes/origin/<name>` を fetch し、merge-base と差分の比較先も `origin/<name>` にする。`gh` の失敗、名前が取れない、`git check-ref-format --branch` に通らない名前は、§3 の `merge_gate_config_invalid` で先に deny する。ここでの fetch・merge-base・diff の失敗は、従来どおり `baseline_conflict_unknown` で deny する。
- gate のうち `baselinePath` のファイルが、checkout か fetch した既定ブランチの先端に存在するものだけを判定する。checkout だけで決めると、baseline を消した PR の checkout で流したときに判定そのものが消え、PR が自分で検査を外せるためである。1 つも無いときは、fetch と merge-base の確認だけを行い、競合の判定は行わず、結果に `baseline: "not_applicable"` を出す。pass (競合なしの確認) とは区別し、「競合なし」と書かない。
- 本体 repo は doc-split と code-size の baseline を両方持ち、既定ブランチは `main` なので、対象 gate・比較先・fetch refspec は現行と同一になり挙動は変わらない (check-run-selection §6 の規則はそのまま)。

### §5.1 合流の方式 (D-F)

導入先には、merge commit を許さず squash か rebase だけを許す repo がある。合流の方式は repo の設定から選び、ハーネスの設定や option は足さない。

- §3 の手順 1 の `gh repo view` で `mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed` も同時に読む。許されているもののうち、merge → squash → rebase の順で最初の 1 つを使う。3 方式とも許す repo (本体を含む) は従来どおり merge である。許可の値が無い応答も merge とし、可否は GitHub が決める。
- どの方式でも `--match-head-commit <承認済み head>` を渡す。review・CI・head の一致・FLAG の拒否は方式によらない。
- 合流の後の tree の照合 (`postMergeTreeSha`) は、方式によらず GitHub の `mergeCommit` の tree と、合流前に作った結果の tree を比べる。
- 応答が失敗したときの照合は `merge-timeout-reconciliation.md` に従う。squash と rebase では承認済み head が合流 commit の親にならないので、GitHub が記録した PR の head (`headRefOid`) が承認済み head と一致することで確かめる。
- ruleset や branch protection の linear history は読まない。その導入先は、repo の設定で merge commit を無効にすれば squash か rebase が選ばれる。

## §6 FR-032 merge admission の残差 (D-E)

merge admission は `origin/<default branch>` の最新観測と PR の現在の head SHA を使う。観測した最新 base が candidate HEAD の先祖でない場合は `candidate_behind_base` とし、§4 の `conflicting` / `mergeable_unknown` と同様に deny して `gh pr merge` を呼ばない。つまり main の先行が別ファイルだけで GitHub が `MERGEABLE` と返す場合も、この候補条件では deny となる。base fetch、base/head SHA、mergeability のいずれかが取得不能・不正なら、競合なしとして通さず typed deny とする。`CANDIDATE-U-MGCONS-015`〜`016` がこれを検証する。

この受入条件の解釈は、現行の運用規律 `operating-rules-review-merge.md` §8 (rebase は `CONFLICTING` のときだけ。base が古いだけで `MERGEABLE` なら不要) および main `strict=false` と緊張する。**本書は現行運用を上書きしない。** `CANDIDATE-U-MGCONS-015` の実装に着手するとき、AC-043/FR-032 の意味を再確認し、mergeable な base 先行時に要求する rebase / CI 再実行 / exact-head review の更新往復のコストを含めて運用判断を確定する。確定するまではこの候補を実装済み gate と扱わない。

独立 review の custody は現在の candidate head SHA に束縛されなければならない。receipt が無い場合と、receipt はあるが別 SHA に束縛される場合を別々に deny し、いずれも merge を呼ばない。これは verdict 自体が無い場合の `U-RVMG-003` を置き換えない。`CANDIDATE-U-MGCONS-017` は receipt 欠落と stale-head receipt をそれぞれ独立 fixture として検証する。Review receipt の schema / custody の正本と既存 `U-RVMG-004` の観測間 mismatch 判定はそれぞれの review-gate 設計に従い、本書では consumer admission との接続だけを定める。

PR の merge 成功は L10〜L12 のシステム受入を成立させない。システム受入の完了は release eligibility の証拠で別に判定する。`CANDIDATE-U-MGCONS-018` は、PR merge だけを与えても L10〜L12 acceptance が閉じず、release eligibility の証拠が揃ったときだけ閉じる境界を検証する。この oracle は merge admission の deny 条件を追加しない。

## §7 oracle 対応

`CANDIDATE-U-MGCONS-001`〜`020` を `dev/docs/test-design/harness/L7-unit/L7-merge-gate-consumer-test-design.md` に置く。fixture は注入した gh / git の reader だけを使い、実ネットワークと実 repo は読まない。015〜017 は unit-level candidate、018 は L10〜L12 acceptance の release-eligibility boundary candidate として扱い、実装済み oracle と誤認しない。

---
title: "L7 merge gate consumer test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/merge-gate-consumer.md
status: confirmed
updated: 2026-11-04
issue: 1526
---

# merge gate の consumer 対応 テスト設計 (issue #1526)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/merge-gate-consumer.md` である。本書は §2 CI 状態の enum、§3 必須 check の設定、§4 draft と競合、§5 既定ブランチと適用外、§6 FR-032 merge admission の残差を検証する oracle を定義する。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。015〜018 は候補であり、既存 oracle の実装済みを表すものではない。

この pair-freeze では候補 ID (`CANDIDATE-U-MGCONS-*`) だけを宣言する。正式化は設計書保護 gate の三段階で、各段の Red PR が引用し、src を含まない昇格 PR で `U-MGCONS-*` へ 1:1 で昇格する。

## 2. fixture

- 注入した `gh` と `git` の reader だけを使う。実ネットワークと実 repo は読まない。
- rollup は `gh pr view --json statusCheckRollup` の形の配列を手で書く。設定ファイルと baseline ファイルは temp directory に置く。
- 1 つの行は規則を 1 本だけ殺すように、入力の書き方を 1 つだけ変える。

## 3. 候補行

| ID | 入力 | 期待 (oracle) |
|---|---|---|
| `CANDIDATE-U-MGCONS-001` | 設定なし。(a) 空の rollup (b) 全件 SUCCESS (c) FAILURE を含む (d) `conclusion` が空のものを含む (e) SKIPPED のみ | (a) `not_run` (b) `green` (c) `failed` (d) `pending` (e) `skipped`。反例: 空の rollup を `green` にする |
| `CANDIDATE-U-MGCONS-002` | 状態が `failed` / `pending` / `not_run` / `skipped` の 4 fixture で merge を試みる | reason はそれぞれ `ci_failed` / `ci_pending` / `ci_not_run` / `ci_skipped` で互いに異なり、`gh pr merge` 呼び出し 0。`green` では reason に ci が現れない |
| `CANDIDATE-U-MGCONS-003` | FAILURE と pending が混在、pending と SKIPPED が混在 | 優先順どおり `failed`、`pending` になる |
| `CANDIDATE-U-MGCONS-004` | 設定ファイルなし。(a) 既存 `U-RVMG-010`・`035`〜`046` の fixture を enum 版の期待値で再実行 (b) 単独の CheckRun の `{conclusion:"SUCCESS"}` (`status` 欠落) (c) 同じく `{conclusion:"SUCCESS",status:"IN_PROGRESS"}` (d) StatusContext の `SUCCESS` / `PENDING` / `ERROR`、object でないエントリ | (a) 緑・deny の結論が現行と同一 (回帰)。本体 repo の挙動が変わらない (b) (c) ともに `green` (現行 `evaluateChecksGreen` が true を返す境界)。(d) 順に `green` / `pending` / `failed`、`failed`。反例: `status` を見て `pending` にする |
| `CANDIDATE-U-MGCONS-005` | `requiredChecks: ["build"]`。`build` が SUCCESS、一覧に無い check が FAILURE / SKIPPED / NEUTRAL / 実行中。負例は一覧にある check が FAILURE / 実行中 | `green`。指定外は無視される。負例は `ci_failed` / `ci_pending` で deny |
| `CANDIDATE-U-MGCONS-006` | `requiredChecks: ["build","test"]`。rollup は `build` の SUCCESS 1 件だけで、`test` に一致するエントリが無い | `not_run` で deny (`ci_not_run`)。反例: 一致したエントリだけで判定し、欠けた `test` を無視して green にする |
| `CANDIDATE-U-MGCONS-007` | `requiredChecks: ["build"]`。`build` の最新 run が SKIPPED | `skipped` で deny (`ci_skipped`)。反例: skipped を pass として扱う |
| `CANDIDATE-U-MGCONS-008` | 設定が (a) 壊れた JSON (b) `requiredChecks` が空配列 (c) string 以外を含む (d) 余分な key を持つ | すべて `merge_gate_config_invalid` で deny。設定を無視して緩めない |
| `CANDIDATE-U-MGCONS-009` | checks 緑・review `merge_ready` で、(a) `isDraft: true` (b) `mergeable: "CONFLICTING"` (c) `mergeable: "UNKNOWN"` (d) `isDraft` / `mergeable` 欠落 | (a) `draft` (b) `conflicting` (c) `mergeable_unknown` で deny、`gh pr merge` 呼び出し 0。(d) は `gh PR facts invalid`。`isDraft: false` かつ `MERGEABLE` では draft 系 reason が出ない |
| `CANDIDATE-U-MGCONS-010` | `gh repo view` が既定ブランチ `trunk` を返す repo | fetch の refspec・merge-base・差分の比較先が `origin/trunk`。`origin/main` を使わない |
| `CANDIDATE-U-MGCONS-011` | (a) `gh repo view` が失敗 (b) 名前が空・不正 | `merge_gate_config_invalid` で deny (名前は §3 で 1 回だけ取る)。競合なしにしない |
| `CANDIDATE-U-MGCONS-012` | (a) baseline ファイルが 2 つとも無い repo (b) 片方だけ有る repo (c) 本体 repo と同じ両方有り・既定ブランチ `main` (d) 既定ブランチは baseline を持ち、checkout (PR のブランチ) は baseline を消している | (a) 判定を行わず `baseline: "not_applicable"` (pass と区別) (b) 有る方の gate だけ判定 (c) 現行と同一の gate・refspec で `U-RVMG-047`〜`049` の結論が変わらない (d) 判定を行い、`not_applicable` にしない |
| `CANDIDATE-U-MGCONS-013` | 注入した git reader で、設定の中身を 4 か所で変える: fetch 後の `origin/<既定ブランチ>` 先端は `["build"]`、fetch 前の古い `origin/<既定ブランチ>` は `["test"]`、PR のブランチは `["lint"]`、作業ツリーは `["docs"]`。rollup は `build` SUCCESS と `test` FAILURE | `green` (remote 先端の `["build"]` だけを使った結果)。reader の呼び出し順が fetch (`+refs/heads/<既定ブランチ>:refs/remotes/origin/<既定ブランチ>`) → ls-tree → `git show origin/<既定ブランチ>:ut-tdd.merge-gate.json` で、PR ブランチと作業ツリーを読む呼び出しが 0。反例: 古い ref を読む (`failed`)、PR ブランチか作業ツリーを読む (`not_run`)、fetch を省く |
| `CANDIDATE-U-MGCONS-014` | rollup は全件 SUCCESS。(a) `gh repo view` が失敗 (b) fetch が非 0 (c) ls-tree が非 0 (d) ls-tree は名前を返し `git show` が非 0 (e) fetch 成功・ls-tree が exit 0 で出力が空 | (a)〜(d) は `merge_gate_config_invalid` で deny、`gh pr merge` 呼び出し 0 (e) は設定なしとして全エントリを判定し `green`。反例: 取得の失敗を設定なしとして通す |
| `CANDIDATE-U-MGCONS-015` | checks green、独立 review receipt は現在の head に束縛。(a) 最新 default-base が candidate HEAD の先祖でない (candidate が最新 base を含まない) (b) candidate が最新 base を祖先に含む | (a) `candidate_behind_base` で deny し `gh pr merge` 0。(b) ancestry 条件は通過し、他の gate 判定へ進む。rebase/更新後の新 head にはその SHA に束縛した新 receipt が必要。なお (a) は main が別変更で先行し GitHub が `MERGEABLE` と返す場合も含む。現行運用規律 §8 / main `strict=false` と衝突しうるため、実装時に再確認して、更新・CI・review の往復コストを含む運用判断が確定するまで実装しない。`CANDIDATE-U-MGCONS-002` の CI enum を再検証しない |
| `CANDIDATE-U-MGCONS-016` | checks green、receipt は現在 head。(a) `mergeable: CONFLICTING` (b) `UNKNOWN` (c) base fetch または ancestry observation が失敗/不正 | すべて deny、`gh pr merge` 0。(a) `conflicting`、(b) `mergeable_unknown`、(c) typed unknown / invalid-facts reason。失敗を「競合なし」として許可しない。既存 `CANDIDATE-U-MGCONS-009` の draft/mergeable 基本判定に、base ancestry を追加する独立ケース |
| `CANDIDATE-U-MGCONS-017` | CI green、candidate HEAD は最新 base 上で conflict 無し。(a) verdict が存在するが独立 review receipt が欠落 (b) receipt があるが別 head SHA に束縛 (c) exact current head に束縛した独立 receipt がある (d) verdict 自体が無い | (a)(b) は receipt/custody deny、merge 0。(c) は他の gate が green なら通過可能。(d) は既存 `U-RVMG-003` (unit) と AC-062(a) (`dev/tests/ac-pr-merge-entry-evidence.test.ts` の入口 evidence) の verdict-missing deny を参照し、本行で重複宣言しない。missing receipt / stale-head receipt と missing verdict は別観測として保持する |
| `CANDIDATE-U-MGCONS-018` | PR merge の成功だけを L10〜L12 acceptance evidence として提示。(対照) system-test evidence と release eligibility record が揃う | merge 成功のみではシステム受入を閉じない。release eligibility の条件が揃った場合のみ L10〜L12 の受入が閉じる。これは merge admission の deny 条件ではなく、release-acceptance boundary の候補 oracle。実装済みと見なさない |
| `CANDIDATE-U-MGCONS-019` | `gh repo view` の許可が (a) 3 方式とも true (b) squash と rebase だけ true (c) rebase だけ true (d) 許可の値が無い | 合流の option は (a) `--merge` (b) `--squash` (c) `--rebase` (d) `--merge`。どれも `--match-head-commit <承認済み head>` を伴い、合流は 1 回。反例: merge に固定する、head の束縛を落とす |
| `CANDIDATE-U-MGCONS-020` | 合流が ETIMEDOUT で失敗した後の照合。(a) squash / rebase で MERGED、`headRefOid` が承認済み head (b) `headRefOid` が別の head か欠落 (c) OPEN (d) 読み取った commit が `mergeCommit` と違う (e) merge 方式で、承認済み head が直接の親でない | (a) `merge_reconciled_after_gh_timeout` で成功 (b) `approved_head_not_merged` (c) `pr_state_OPEN` (d) `merge_commit_oid_mismatch` (e) `approved_head_not_direct_parent` で、(b)〜(e) は `merge_failed`。反例: squash で head を確かめずに成功とする、merge 方式の親の照合まで緩める |

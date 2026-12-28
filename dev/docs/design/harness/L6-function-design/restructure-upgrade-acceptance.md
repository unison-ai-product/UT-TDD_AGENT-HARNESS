---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_restructure_upgrade_acceptance
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-restructure-upgrade-acceptance-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2421
---

> Issue #2421 r7 改訂中。非著者 family の closing review で合意するまで draft とする。

> **L6 contract marker**: 本書は UTV4-AC-083 (UTV4-FR-070) の (c) と (e) の実機受入、すなわち旧構成の consumer を再編後の版へ Pack 経由で更新しても記録と設定が失われないことと、更新した consumer を前の版へ rollback できることを、canary.14 と canary.15 の 2 起点で確かめる受入 script の契約である。対応 oracle は対の L7 の `CANDIDATE-U-RSTUP-001`〜`013`。

# 再編後の版への更新と rollback の受入 — 関数設計 (Issue #2421)

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
| 2026-12-24 | r7 (draft) | 両方の新規導入の出力にあるfileを、版上げが書き換えるものと書き換えないものに分ける。実測 (公開済みのcanary.14 / 15と、移動後のtreeから作った更新先の、空consumerへの導入) では、`.codex/hooks.json`、`.ut-tdd/harness.db`、`.ut-tdd/logs/feedback-lifecycle.jsonl` が更新先の新規導入と一致せず、版上げはこの3件を書き換えない。r6の規則では、`consumer-runtime-update.md` §3.3 のとおりに動く版上げが不合格になる。未宣言だった動作 (汚れたsourceのexit 2など) も宣言する。実装と試験は本書の改訂と別の受入 script の PR (#2421 の修理) が持つ |
| 2026-12-24 | r6 (draft) | P0 が正本の移動表digestを検証せず旧表のみでも通過し得る点を修正し、旧hook入口の検証条件を追加する |
| 2026-12-08 | 初版 (草案) | #2339 は AC-083 の (a)(b)(d)(f) だけを扱い、(c)(e) は「canary.16 の受入で扱う」とだけ書かれていた。12/10 の切り替えの後に実行できる受入 script を、切り替えの前に main へ置くため、契約を先に定める |

## 1. 範囲と所有境界

- 対象: AC-083 (c)「工程 ④ の構成変更の canary で、旧構成の consumer を Pack 経由で更新する」の合格条件「新構成へ移り、導入先の記録と設定が失われない」と、(e)「更新した consumer を前の版へ rollback する」の合格条件「旧構成へ戻れる」。
- 対象外: (a)(b)(d)(f) は #2339、AC-082 の検査器は #2419、本番移動表の生成は #2412。旧 path の不在 (d) は本書では再検査しない。ただし「旧 path」は、本番移動表で動かした移動元を指す (control 決定 2026-12-08、#2196)。
- 既存の仕組みを使う。release-upgrade の job (`.github/workflows/release-upgrade.yml`、L6 `release-harness-development.md` §5) と同じ手順 (起点の asset を pin と照合して取得、使い捨て consumer へ導入、現行の asset で in-place に setup を再実行、`doctor --setup-smoke`、旧 pointer への戻し) を 1 本の script にまとめる。pin は `dev/tests/fixtures/release-upgrade/` の形式を使う。取得の信頼 (ゼロトラスト) は同書 §5.2 のとおりで、本書は変えない。
- release-upgrade の job 自体は変えない。切り替え直前の CI の変更を避けるため (control、#2196 の R5)。この script を CI の job へ組み込むかは、0.3.0 の公開後に別 Issue で決める。

## 2. 入力

| 入力 | 内容 |
|---|---|
| 起点 | `canary14` または `canary15`。それぞれの pin (`canary14-pin.json`、`canary15-pin.json`) と、取得済みの 5 asset の directory |
| 更新先 (再編後の版) | 再編後の source の checkout から `distribution package` で作った 5 asset の directory と、その source の root |
| 作業場所 | 新しい空の directory。既にあれば exit 2 |

## 3. 手順と判定

1. **前提の確認 (P0)**: `repository-placement.md` §4.1 の「凍結した表の一覧」で現行とされる行から、正本の移動表のpath・SHA-256・`base_commit`を取る。この行が唯一の正本pinであり、値をscript側に独立して固定しない。表が現行行のdigestと一致し、`moves[].from`のうち正しい旧hook入口の組に該当しないものがsource treeに存在しないことを確認する。旧表だけのsource、正本名を使った別内容の表、正本表の欠落、`base_commit`不一致は、旧hook入口を除き`from`が全て消えていても不合格とする。旧hook入口の例外は `scripts/git-hooks/commit-msg` と `scripts/git-hooks/pre-push` の2本に限り、各fileのGit blob IDが `deb9c0df70a1d9301226902a8278941042109bff` / `5b380910e6fb2ed76cd32aa3318bafacaa71fb35`、Git modeが`100755`であり、移動先 `dev/scripts/git-hooks/<name>` が追跡済みregular executable fileとして存在する場合だけ認める。旧側の余分なfile、片側欠落、未追跡file、歴史的な旧hook実体、内容やmodeの異なるwrapper、転送先の欠落・未追跡・非実行fileがあれば不合格とする。blob IDを使うのは、旧hook実装本体や別内容を入口として誤認しないためであり、wrapper bytesを変える場合は契約も更新する。失敗時は「再編後の版が無い」として**exit 4**で止め、起点の取得・導入や版上げを始めない。再編前のmainではこのexit 4が期待どおりのRedである。source の追跡file に commit していない変更があるとき、または source の Git の状態を読めないときは、入力の誤りとして **exit 2** で止め、作業場所を作らない (更新先の asset は working tree から作るので、記録する source の SHA と中身が食い違うため)。
2. **起点の導入**: 起点の asset を pin と照合し (不一致は exit 3、取得物の不在は exit 2)、使い捨て consumer に起点の launcher で `setup --solo` を実行する。起点の `status` と `doctor --setup-smoke` が通ることを確かめる。
3. **記録と設定の種まき**: consumer に、(a) 利用者所有の記録 file (`.ut-tdd/` の runtime 以外の記録と、consumer 自身の file) を最低 1 件ずつ、(b) `.claude/settings.json` の利用者の設定 (起点が書いた hook 以外の key) を 1 件置く。(c) 3つのadapter文書のmanaged blockの外と、`.gitignore` の管理区間の外に、利用者の行を置く (`.gitignore` は順序・重複・否定規則を含める)。`ut-tdd.project.json` と `.ut-tdd/state/setup.json` も起点setup後の実bytesを保存し、更新後とrollback後に一致させる。before一覧は全fileのpath・mode・sha256で保持し、`active.json`と`settings.json`のbytesも保存する。期待値は起点assetと更新先assetをそれぞれ別の空consumerへ新規導入した実測出力から作る。file単位の一律manifestは新設しない。3つのadapter文書 (`AGENTS.md`、`CLAUDE.md`、`.claude/CLAUDE.md`) はmanaged block内を空consumerの期待値と照合し、block外は更新前と照合する。`.gitignore` は管理区間の期待値を照合し、区間外の利用者行を順序・重複・否定規則込みで保持する (末尾空白の処理は `ensureRuntimeStateIgnored` の契約どおり)。版上げの setup が既存のfileへ書くものは [consumer-runtime-update.md](consumer-runtime-update.md) §3.3 が定めるので、両方の空consumerの出力にあるfileは次の2つに分ける。(あ) 更新対象の生成物 (`.ut-tdd/assets/skills/` の下と `.github/workflows/harness-check.yml`) は更新先期待値と照合する。(い) それ以外の既存fileは §3.3 が書き換えないと定めるので、更新前と照合する。`.codex/hooks.json`、`ut-tdd.project.json`、`.ut-tdd/state/setup.json` と、導入の時刻を含む記録 (`.ut-tdd/harness.db`、`.ut-tdd/logs/`) は (い) に入る。記録の一覧 (実 consumer の前後と、空 consumer の出力) から除くのは `.git`、`.ut-tdd/runtime`、`.claude/settings.json` の 3 つだけで、この 3 つは (い) にも含めない (`.ut-tdd/runtime` の pointer と起点の bundle は手順 5 (i)(vii) と 7 (i)、`settings.json` は手順 5 (v) と 7 (ii) で別に照合する)。`.ut-tdd/bin` は除かず (い) に入る。(い) のうち起点と更新先の新規導入の出力が違うものは、旧版の内容のまま残ったfileとして証跡に載せる。どちらの場合も、更新前に無ければ更新先期待値と照合する。空consumerの出力には、導入の前からあるfile (README) を含めない。更新先出力にだけあるfileは、更新前に存在しなければ新規出力として照合し、更新前に存在して起点出力に無かった場合はconsumer所有として更新前と照合する。起点出力にだけあるfileもconsumer-ownedとして更新前と照合し、削除しない。期待値に無く起点出力にも無い fileはconsumer所有で更新前と照合する。実測で変わった55件は、adapter block 3件、`.gitignore` 1件、`.github/workflows/harness-check.yml` 1件、`.ut-tdd/assets/skills/` 50件に分類して同じ規則で確認する。分類不能なfileはconsumer所有扱いに倒し、範囲単位の除外はしない。更新前にも期待値にも無いfileが更新後またはrollback後に現れたときは、所有を決められないので不合格とする。
4. **版上げ**: 同じ consumer root で、削除も clone のやり直しもせず、更新先の asset で `setup --solo` を再実行する。
5. **更新の検査 (AC-083 (c))**: (i) `active.json` が指す bundle の `bundle-manifest.json` の `identity.compiled_esm_digest` が、更新先 asset の `<tag>.consumer-runtime.json` の `generation.compiled_esm_digest` (`expectedEsm`) と一致し、かつ起点の digest と異なる。`expectedEsm` は必須で、未指定または空のときは判定が失敗する (`004-active-is-post`)。(ii) `ut-tdd.project.json` と `.ut-tdd/state/setup.json` は更新前とbyte単位で一致する。別consumerの値に置き換わった場合も失敗する。(iii) 起点と更新先の空consumer新規導入出力の両方にあるfileは、手順3の (あ) なら更新後に更新先新規導入のpath・mode・sha256と、(い) なら更新前のpath・mode・sha256と一致する。更新先出力にだけあるfileは更新前に存在せず新規出力になった場合だけ照合し、更新前から存在して起点出力になかった場合はconsumer所有として更新前と照合する。起点出力にだけあるfileも更新前と照合し、消失を拒否する。ただし3つのadapter文書はmanaged blockだけを新規導入結果と照合し、block外の利用者bytesを更新前と照合する。(iv) `.gitignore` のUT-TDD管理区間を更新先新規導入結果と照合し、管理区間外は更新前の利用者行を順序・重複・否定規則込みで保つ。残るfileはconsumer所有としてpath・mode・sha256を更新前と照合する。移動表で動いたconsumer pathがあれば移動先に同じbytesがある。新規導入期待値の作成や所有分類が判定不能なら成功扱いにしない。(v) `settings.json` の差分が起点ごとの許可一覧 (canary.15は差分なし、canary.14はguard登録の移行だけ) の中にあり、利用者のkeyが残る。(vi) `status`がexit 0、`doctor --setup-smoke`が`failed=0`で`checked`が起点以上。(vii) 起点bundleの全fileが前後でbyte同一。
6. **rollback (AC-083 (e))**: `update rollback` の CLI が無い間は、canary.14 / canary.15 の release note の戻す手順と同じ、保存した `active.json` と `settings.json` を戻す手順で行う (`active.json` は read-only のため、消してから戻す)。CLI が入った後は、その CLI を使う経路を追加し、手順の経路と併せて確かめる (CLI の追加は本書の改訂で行う)。
7. **rollback の検査**: (i) `active.json`が起点generationを指す。(ii) `settings.json`、`ut-tdd.project.json`、`.ut-tdd/state/setup.json`が更新前とbyte一致する。別consumer値への置換も失敗する。(iii) 3つのadapter文書はmanaged blockが更新先空consumerの期待値と一致し、block外user bytesは更新前と一致する。`.gitignore`は管理区間が更新先期待値と一致し、管理区間外user行を順序・重複・否定規則込みで保持する。(iv) 起点と更新先の空consumer出力の両方にある他fileは、手順3の (あ) なら更新先期待値を、(い) なら更新前の内容を保つ。更新先出力だけにあり更新前から存在する衝突file (起点出力には無いもの) と起点出力だけにあるfileは更新前とpath・mode・sha256が一致する。更新先出力だけにあり更新前には無いfileは新規出力として期待値を保つ。pointer/settings以外のgenerated filesはmanual rollbackで旧状態へ戻さない。期待値や所有区分を判定できない場合は成功扱いにしない。(v) 起点launcherの`status`がexit 0、`doctor --setup-smoke`が`failed=0`で`checked`が起点と同数。

## 4. 出力と終了符号

- 結果は JSON の証跡 (起点、更新先の source の SHA、各手順の判定と所要時間、pin の値、記録の一覧の前後) として保存する。
- 終了符号は、0 = 全て合格、1 = 判定の失敗 (更新の検査または rollback の検査)、2 = 取得・入力の誤り、3 = pin の不一致、4 = 再編後の版が無い (P0)。2 つの起点の両方が 0 のときだけ受入は合格で、片方でも 0 でなければ不合格とする。
- 作業場所は実行ごとに新しく作り、使い捨てである。HOME は実 HOME を使わず、作業場所の下へ向ける。

## 5. 未決

- 再編後の版で consumer の記録・設定の path を動かす移行があるか (`consumer-runtime-rollback.md` §11 Q1) は、FR-070 の consumer 側の設計で決まる。動かす場合、手順 5 (ii) の移動先の照合と手順 6 の復元を、移行の設計に合わせて本書を改訂する。動かさない場合、手順 5 (ii) は同一 path の照合だけになる。
- script を CI へ組み込むか (0.3.0 の公開後)。

## 6. 手順と oracle の対応

| 手順 | oracle |
|---|---|
| 1 前提の確認 | `CANDIDATE-U-RSTUP-001`、`CANDIDATE-U-RSTUP-007`、`CANDIDATE-U-RSTUP-011`、`CANDIDATE-U-RSTUP-012`、`CANDIDATE-U-RSTUP-013` |
| 2 起点の導入 | `CANDIDATE-U-RSTUP-002`、`CANDIDATE-U-RSTUP-008` |
| 2 更新先の asset の作成 | `CANDIDATE-U-RSTUP-009`、`CANDIDATE-U-RSTUP-010` |
| 3〜5 種まき・版上げ・更新の検査 | `CANDIDATE-U-RSTUP-003`、`CANDIDATE-U-RSTUP-004` |
| 6〜7 rollback と検査 | `CANDIDATE-U-RSTUP-005` |
| 4 の終了符号 (2 起点の両方) | `CANDIDATE-U-RSTUP-006` |

## 7. 関数の契約 (DbC)

- `checkRestructurePrecondition(sourceRoot) => PreconditionResult`: 手順 1 (P0)。`present` (本番の移動表があるか)、`remainingFrom` (tree に残る `moves[].from`)、`ok` を返す。
- `runRestructureUpgradeAcceptance(input) => AcceptanceResult`: 手順 2〜7 を 1 起点について実行し、手順ごとの判定と終了符号を返す。
- `judgeUpgrade({ origin, before, after, expectedFromFreshInstall, expectedEsm }) => Verdict[]` / `judgeRollback({ before, after, expectedFromFreshInstall }) => Verdict[]`: 手順5・7の判定。`expectedFromFreshInstall` は `{ origin, post }` で、起点と更新先のassetをそれぞれ空consumerに新規導入した実測出力 (`records` と、managed block を持つ4 file の本文 `texts`)。実consumerの前後状態は3つのmanaged-block文書、`.gitignore`、新規導入で作られる他file、残りのconsumer所有fileを分けて渡す。分類不能をfail closedし、利用者file/block外bytesの消失・変更、生成物の期待値不一致、設定不一致を注入して否定を検査する (L7 003〜005)。
- `combineOrigins(results) => number`: 2 起点の結果から全体の終了符号を決める (§4)。

| contract point | 条件 |
|---|---|
| pre | `checkRestructurePrecondition` が `ok`。作業場所が新しい空の directory。起点の asset が pin と一致。`expectedEsm` が更新先 asset の `consumer-runtime.json` から読まれている |
| post | 全判定が真のときだけ終了符号 0。判定の失敗は 1、前提の失敗は 4 |
| invariant | 起点の bundle の bytes は版上げの前後で変わらない。実 HOME と実 consumer に書かない。取得物は照合の前に実行しない |

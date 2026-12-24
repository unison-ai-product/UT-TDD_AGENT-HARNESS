---
layer: L6
artifact_type: design_doc
status: draft
sub_doc: function-spec
artifact_role: topic_restructure_upgrade_acceptance
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-restructure-upgrade-acceptance-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2421
---

> Issue #2421 r6 改訂中。非著者 family の closing review で合意するまで draft とする。

> **L6 contract marker**: 本書は UTV4-AC-083 (UTV4-FR-070) の (c) と (e) の実機受入、すなわち旧構成の consumer を再編後の版へ Pack 経由で更新しても記録と設定が失われないことと、更新した consumer を前の版へ rollback できることを、canary.14 と canary.15 の 2 起点で確かめる受入 script の契約である。対応 oracle は対の L7 の `CANDIDATE-U-RSTUP-001`〜`007`。

# 再編後の版への更新と rollback の受入 — 関数設計 (Issue #2421)

## 改訂履歴

| 日付 | 改訂 | 理由 |
|---|---|---|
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

1. **前提の確認 (P0)**: `repository-placement.md` §4.1 の「凍結した表の一覧」で現行とされる行から、正本の移動表のpath・SHA-256・`base_commit`を取る。この行が唯一の正本pinであり、値をscript側に独立して固定しない。たとえばr5行ではpathが `docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r5.json`、digestが `05413445744de8f60689489d5f779db8cad5e917bd7fad3a7f65404dd3e5efc4`、`base_commit`が `dae5cb7461cf4169dd7f9c202620bd5b1af10b48` である。表が現行行のdigestと一致し、`moves[].from`のうち正しい旧hook入口の組に該当しないものがsource treeに存在しないことを確認する。旧表だけのsource、正本名を使った別内容の表、正本表の欠落、`base_commit`不一致は、旧hook入口を除き`from`が全て消えていても不合格とする。旧hook入口の例外は `scripts/git-hooks/commit-msg` と `scripts/git-hooks/pre-push` の2本に限り、各fileのGit blob IDが `deb9c0df70a1d9301226902a8278941042109bff` / `5b380910e6fb2ed76cd32aa3318bafacaa71fb35`、Git modeが`100755`であり、移動先 `dev/scripts/git-hooks/<name>` が追跡済みregular executable fileとして存在する場合だけ認める。旧側の余分なfile、片側欠落、未追跡file、歴史的な旧hook実体、内容やmodeの異なるwrapper、転送先の欠落・未追跡・非実行fileがあれば不合格とする。失敗時は「再編後の版が無い」として**exit 4**で止め、起点の取得・導入や版上げを始めない。再編前のmainではこのexit 4が期待どおりのRedである。
2. **起点の導入**: 起点の asset を pin と照合し (不一致は exit 3、取得物の不在は exit 2)、使い捨て consumer に起点の launcher で `setup --solo` を実行する。起点の `status` と `doctor --setup-smoke` が通ることを確かめる。
3. **記録と設定の種まき**: consumer に、(a) 利用者所有の記録 file (`.ut-tdd/` の runtime 以外の記録と、consumer 自身の file) を最低 1 件ずつ、(b) `.claude/settings.json` の利用者の設定 (起点が書いた hook 以外の key) を 1 件置く。前状態は、利用者所有fileと配布物が管理する生成fileを分けて、相対path・mode・sha256で保存し、`active.json` と `settings.json` のbytesも保存する。所有区分は `consumer-distributed-files.ts` の配布manifestと管理定義に従う。managed blockがあるfileではblock外はconsumer所有であり、そのbytesを別に保存する。ディレクトリ単位の除外はしない。
4. **版上げ**: 同じ consumer root で、削除も clone のやり直しもせず、更新先の asset で `setup --solo` を再実行する。
5. **更新の検査 (AC-083 (c))**: (i) `active.json` が指す bundle の `bundle-manifest.json` の `identity.compiled_esm_digest` が、更新先 asset の `<tag>.consumer-runtime.json` の `generation.compiled_esm_digest` (`expectedEsm`) と一致し、かつ起点の digest と異なる。`expectedEsm` は必須で、未指定または空のときは判定が失敗する (`004-active-is-post`)。(ii) 配布manifestにないpathはconsumer所有として、全fileのpath・mode・sha256を維持する (移動表で動いたconsumer pathがあれば移動先に同じbytesがある)。(iii) 配布manifestにあるfull-file managed pathは更新先assetの内容・mode・sha256と一致する。`block: true` のpathはmanaged blockだけ更新先digestと一致し、managed block外のconsumer所有bytesは更新前と一致する。managed blockが欠落・重複・不正なら失敗する。manifest/path分類が欠落または曖昧な場合は成功扱いにしない。(iv) `settings.json` の差分が、起点ごとに固定した許可の一覧 (canary.15 起点は差分なし、canary.14 起点は guard 登録の移行だけ) の中にあり、利用者の設定の key が残る。(v) `status` が exit 0、`doctor --setup-smoke` が `failed=0` で `checked` が起点以上。(vi) 起点の bundle の全 file が前後で byte 同一。
6. **rollback (AC-083 (e))**: `update rollback` の CLI が無い間は、canary.14 / canary.15 の release note の戻す手順と同じ、保存した `active.json` と `settings.json` を戻す手順で行う (`active.json` は read-only のため、消してから戻す)。CLI が入った後は、その CLI を使う経路を追加し、手順の経路と併せて確かめる (CLI の追加は本書の改訂で行う)。
7. **rollback の検査**: (i) `active.json` が起点の generation を指す。(ii) `settings.json` が更新前と `cmp` で一致する。(iii) 配布manifestにないconsumer所有fileは更新前とpath・mode・sha256が一致する。(iv) full-file managed fileとmanaged blockは更新先assetの内容・mode・digestを維持し、managed block外のconsumer所有bytesは更新前と一致する。手順6で戻すpointer/settings以外のgenerated filesは旧状態へ復元しない仕様のため、更新前との一致は要求しない。manifestが無い/読めない場合やblock境界が不正な場合は成功扱いにしない。(v) 起点の launcher で `status` が exit 0、`doctor --setup-smoke` が `failed=0` で `checked` が起点と同数。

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
| 1 前提の確認 | `CANDIDATE-U-RSTUP-001`、`CANDIDATE-U-RSTUP-007`、`CANDIDATE-U-RSTUP-011`、`CANDIDATE-U-RSTUP-012` |
| 2 起点の導入 | `CANDIDATE-U-RSTUP-002` |
| 3〜5 種まき・版上げ・更新の検査 | `CANDIDATE-U-RSTUP-003`、`CANDIDATE-U-RSTUP-004` |
| 6〜7 rollback と検査 | `CANDIDATE-U-RSTUP-005` |
| 4 の終了符号 (2 起点の両方) | `CANDIDATE-U-RSTUP-006` |

## 7. 関数の契約 (DbC)

- `checkRestructurePrecondition(sourceRoot) => PreconditionResult`: 手順 1 (P0)。`present` (本番の移動表があるか)、`remainingFrom` (tree に残る `moves[].from`)、`ok` を返す。
- `runRestructureUpgradeAcceptance(input) => AcceptanceResult`: 手順 2〜7 を 1 起点について実行し、手順ごとの判定と終了符号を返す。
- `judgeUpgrade({ origin, before, after, originBundleAfter, expectedEsm }) => Verdict[]` / `judgeRollback({ before, after }) => Verdict[]`: 手順 5・7 の判定。実consumerから採った前後状態 (利用者所有file、origin/post配布物の管理file、`settings.json`、`active.json`のidentity、smoke件数、起点bundle一覧、`HEAD`) と更新先の期待digest `expectedEsm` (更新先assetの`consumer-runtime.json`の`generation.compiled_esm_digest`、必須)だけを入力にし、利用者所有fileの消失/変更、生成物の期待値不一致、設定不一致を注入して否定を検査できる (L7 003〜005)。
- `combineOrigins(results) => number`: 2 起点の結果から全体の終了符号を決める (§4)。

| contract point | 条件 |
|---|---|
| pre | `checkRestructurePrecondition` が `ok`。作業場所が新しい空の directory。起点の asset が pin と一致。`expectedEsm` が更新先 asset の `consumer-runtime.json` から読まれている |
| post | 全判定が真のときだけ終了符号 0。判定の失敗は 1、前提の失敗は 4 |
| invariant | 起点の bundle の bytes は版上げの前後で変わらない。実 HOME と実 consumer に書かない。取得物は照合の前に実行しない |

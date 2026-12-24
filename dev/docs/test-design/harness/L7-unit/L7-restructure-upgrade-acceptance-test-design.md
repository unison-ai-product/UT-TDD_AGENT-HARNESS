---
layer: L6
executed_at_layer: L7
artifact_type: test_design
status: draft
pair_artifact: dev/docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md
issue: 2421
---

> Issue #2421 r6 改訂中。非著者 family の closing review で合意するまで draft とする。

# 再編後の版への更新と rollback の受入 テスト設計 (Issue #2421)

対の L6 は `dev/docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md`。oracle ID は未実装の規約どおり `CANDIDATE-` 接頭辞で宣言する。

## 1. oracle

| Test ID | 対象 | 期待 |
|---|---|---|
| CANDIDATE-U-RSTUP-001 | 前提の確認 (P0) | (a) 本番の移動表が無い source では exit 4 で止まり、起点の導入も版上げも実行しない。(b) 正本 r5 表があり `moves[].from` の 1 つが tree に残る source でも exit 4。(c) 正本 r5 表の SHA-256 が `1237aef0b1e19a36bf3e5568ee56810766c5234101ec0527264f7d854b8cdb03` と一致し `from` が全て無い source では P0 を通る。(d) digestが異なる表や旧表のみのsourceは`from`が全て無くてもexit 4。反例: 表が無い、正本digestでない、または`from`が残るのに版上げへ進む |
| CANDIDATE-U-RSTUP-002 | 起点の導入と pin | (a) pin と一致する asset だけを起点にする。(b) 1 asset の 1 byte を変えると exit 3 で、取得物を実行しない。(c) asset が足りないと exit 2。(d) 起点の `status` と `doctor --setup-smoke` が通らなければ版上げへ進まない。反例: pin を照合しない、起点が動かないのに「版上げ成功」と見える |
| CANDIDATE-U-RSTUP-003 | 版上げで記録と設定を失わない (AC-083 (c)) | 種まきした記録の file が、path・mode・sha256 まで同一 (または移動先に同じ bytes)。`settings.json` の差分が起点ごとの許可の一覧の中で、利用者の設定の key が残る。反例: 記録を 1 件消す、利用者の key を消す、許可の一覧に無い hook の変更 **否定の注入 (判定関数 `judgeUpgrade` へ前後の状態を与える test。いずれも判定が失敗し、script は exit 1 になる)**: (n1) 記録の file を 1 件削除する、(n2) 記録の 1 byte を変える、(n3) 記録の mode を変える、(n4) `settings.json` から利用者の key `acceptanceSeed` を消す、(n5) 許可の一覧に無い key (`permissions`) を変える、(n6) canary.15 起点で hook 登録を変える。陽性対照: 記録の追加、canary.14 起点での guard 登録の移行は通る。比較を削除した変異 (記録の hash 比較を消す、settings の比較を消す) は n1〜n6 のどれかで必ず検出される。 |
| CANDIDATE-U-RSTUP-004 | 版上げ後に動く | `active.json` が更新先を指し、`status` が exit 0、`doctor --setup-smoke` が `failed=0` で `checked` が起点以上。起点の bundle の全 file が前後で byte 同一。反例: `active.json` が起点のまま、smoke の 1 件が落ちる **否定の注入 (`judgeUpgrade`)**: (n1) `active.json` の identity が起点のまま、(n2) smoke の `failed` が 1、(n3) smoke の `checked` が起点より少ない、(n4) `status` が非 0、(n5) 起点の bundle の file を 1 byte 変える、または 1 件消す、(n6) consumer の `HEAD` が変わる。(n7) after.esm が起点とも post の期待 digest (`consumer-runtime.json` の `generation.compiled_esm_digest`) とも異なる別 release (例 `sha256:unrelated-release`) のとき `004-active-is-post` が fail する。期待 digest 未指定でも fail する。いずれも exit 1。 |
| CANDIDATE-U-RSTUP-005 | rollback (AC-083 (e)) | 旧 pointer の復元の後、`active.json` が起点を指し、`settings.json` が更新前と `cmp` で一致し、記録の一覧が更新前と一致し、起点の launcher で `status` が exit 0、`doctor --setup-smoke` が `failed=0` で `checked` が起点と同数。反例: `settings.json` が戻らない、記録が戻らない、smoke の件数が減る **否定の注入 (判定関数 `judgeRollback`)**: (n1) 戻した `active.json` が起点の identity と違う、(n2) 戻した `settings.json` が更新前と 1 byte 違う、(n3) 記録の file が 1 件欠ける、または 1 byte 違う、(n4) smoke の `checked` が起点より少ない、(n5) `failed` が 1、(n6) `status` が非 0。いずれも exit 1。比較を削除した変異は n1〜n3 のどれかで検出される。 |
| CANDIDATE-U-RSTUP-006 | 2 起点の両方 | canary.14 と canary.15 の両方が 0 のときだけ全体が合格。片方が 1 でも不合格で、どちらの起点かを証跡に残す。同じ作業場所を 2 起点で使い回さない。反例: 片方だけ実行して合格にする |
| CANDIDATE-U-RSTUP-007 | 再編前の main で Red | 再編前の現 main の source に対する実行は、起点によらず exit 4 で、起点の導入を始めない (再編後の版が無い)。12/10 の切り替えの後に、同じコマンドが exit 0 になる |
| CANDIDATE-U-RSTUP-011 | 旧表のみの source (P0 の負例) | 本番の移動表が旧表 (r1 282 件または r2 323 件) だけで、正本 (T0 で再生成した移動表) と digest が一致しない source では、旧表の `from` が tree から全て消えていても P0 は exit 4 で止まり、起点の導入も版上げも始めない。正本の digest と一致し、かつ `from` が全て無い表を持つ source では P0 が通る (陽性対照。001(c) の通過条件と一致する)。反例: 旧表の `from` が全て無いことだけで P0 が通る、正本で動くべき 45 ファイルが tree に残るのに通る。**否定の注入 (`checkRestructurePrecondition`)**: 339 行の正本の移動で残るべき file を fixture の tree に置き、旧表だけを与える。digest 照合を消す変異は必ず検出される |
| CANDIDATE-U-RSTUP-011 | 旧表のみの source (P0 の負例) | 本番の移動表が旧表 (r1 282 件または r2 323 件) だけで、正本 (T0 で再生成した移動表) と digest が一致しない source では、旧表の `from` が tree から全て消えていても P0 は exit 4 で止まり、起点の導入も版上げも始めない。正本の digest と一致し、かつ `from` が全て無い表を持つ source では P0 が通る (陽性対照。001(c) の通過条件と一致する)。反例: 旧表の `from` が全て無いことだけで P0 が通る、正本で動くべき 45 ファイルが tree に残るのに通る。**否定の注入 (`checkRestructurePrecondition`)**: 339 行の正本の移動で残るべき file を fixture の tree に置き、旧表だけを与える。digest 照合を消す変異は必ず検出される |
| CANDIDATE-U-RSTUP-012 | 旧hook入口の完全性 (P0) | (a) 正しいwrapper blob・mode 100755の旧2本と、追跡済みregular executableな移動先2本だけがある場合に限りpairを認める。(b) 旧側の1本欠落・余分なfile・未追跡file・historical旧実装の実体・wrapper blob不一致・mode不一致を拒否する。(c) 移動先の1本欠落・未追跡・symlink/非regular・mode非100755を拒否する。(d) 正規pairでは論理rootがdev側だけになり、旧側の2pathはplacement findingに出ずPackから配布されない。各負例では旧rootも数え、曖昧性/同名衝突/通常のdistribution拒否を維持する。反例: path名と存在だけでpairと判定し、旧実装本体を誤って入口として許す |
| CANDIDATE-U-RSTUP-008 | pin 入力の検証 | pin の repository / tag / asset 名 / sha256 が定めた形でなければ exit 2 で止まり、work に何も作らない。ダウンロードした bytes は書く前にメモリ上で sha256 を照合し、不一致なら exit 3 で、その asset を disk に書かない。反例: `../` を含む asset 名で work の外へ書く、不一致の bytes が disk に残る |

## 2. 検査の置き場

- 判定の関数 (`judgeUpgrade`、`judgeRollback`) と終了符号は `dev/tests/restructure-upgrade-acceptance.test.ts` で、fixture の source と、前後の状態を直接与える入力で検査する。003〜005 の否定の注入は全てこの test で行い、各件が判定の失敗 (script では exit 1) になることを確かめる。実際の版上げと rollback (007 の切り替え後) は script 自身の実行で確かめ、結果を #2196 に記録する。
- Red の順序: 契約 PR (本書と対の L6) → script と test の PR (001・002・006・011・012の判定はGreen、再編前のmainに対する実行は007のRedとしてexit 4を記録) → 12/10の切り替え後に003〜005の実行。

## 3. 実行の手引き (script の PR で確定)

実行コマンドと所要時間は script の PR の本文に書く。1 起点で release-upgrade の job と同程度 (約 2〜3 分、CI の実測) を見込む。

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
| CANDIDATE-U-RSTUP-001 | 前提の確認 (P0) | (a) `repository-placement.md` §4.1 の現行行に載る正本表が無いsourceではexit 4で止まり、起点の導入も版上げも実行しない。(b) 現行表の`moves[].from`の1つがtreeに残るsourceでもexit 4。(c) 現行行のpath・SHA-256・`base_commit`に一致し、正しい旧hook入口pairを除く`from`が全て無いsourceではP0を通る。(d) digest不一致、旧表のみ、現行行と異なる`base_commit`は旧hook入口を除き`from`が全て無くてもexit 4。test fixtureの正本pinはrepository-placementの現行行から取り、script側に固定した期待値との独立したズレを許さない。反例: 表が無い、正本digest/base_commitでない、または`from`が残るのに版上げへ進む |
| CANDIDATE-U-RSTUP-002 | 起点の導入と pin | (a) pin と一致する asset だけを起点にする。(b) 1 asset の 1 byte を変えると exit 3 で、取得物を実行しない。(c) asset が足りないと exit 2。(d) 起点の `status` と `doctor --setup-smoke` が通らなければ版上げへ進まない。反例: pin を照合しない、起点が動かないのに「版上げ成功」と見える |
| CANDIDATE-U-RSTUP-003 | 版上げで記録と設定を失わない (AC-083 (c)) | `consumer-distributed-files.ts`の配布manifestにないfileはconsumer所有としてpath・mode・sha256を保持。full-file managed entryはpost assetと一致し、`block: true` entryはmanaged blockだけpost digestと一致、block外consumer bytesはbeforeと一致する。manifest/path分類不能やblock不正は失敗し、ディレクトリ単位の除外は禁止。`settings.json`は起点ごとの許可差分のみで利用者keyが残る。反例: user record/user key消失または変更、managed file不一致、block外の利用者記述上書き、管理範囲外のfile消失。**否定の注入 (`judgeUpgrade`)**: (n1) consumer-owned fileを削除、(n2) 1 byte変更、(n3) mode変更、(n4) `acceptanceSeed`削除、(n5) 許可外settings key (`permissions`)変更、(n6) canary.15 hook登録変更、(n7) post asset managed fileを1 byte/mode変更、(n8) managed block外の利用者記述を上書きまたは削除、(n9) block境界不正/manifest分類不能を成功扱いにする。陽性: managed filesの期待更新、block外user bytes保持、記録追加、canary.14 guard登録移行。両起点で利用者保全の負例を実行する。|
| CANDIDATE-U-RSTUP-004 | 版上げ後に動く | `active.json` が更新先を指し、`status` が exit 0、`doctor --setup-smoke` が `failed=0` で `checked` が起点以上。起点の bundle の全 file が前後で byte 同一。反例: `active.json` が起点のまま、smoke の 1 件が落ちる **否定の注入 (`judgeUpgrade`)**: (n1) `active.json` の identity が起点のまま、(n2) smoke の `failed` が 1、(n3) smoke の `checked` が起点より少ない、(n4) `status` が非 0、(n5) 起点の bundle の file を 1 byte 変える、または 1 件消す、(n6) consumer の `HEAD` が変わる。(n7) after.esm が起点とも post の期待 digest (`consumer-runtime.json` の `generation.compiled_esm_digest`) とも異なる別 release (例 `sha256:unrelated-release`) のとき `004-active-is-post` が fail する。期待 digest 未指定でも fail する。いずれも exit 1。 |
| CANDIDATE-U-RSTUP-005 | rollback (AC-083 (e)) | manual rollbackは`active.json`と`settings.json`だけを戻す。配布manifest外fileは更新前とpath・mode・sha256で一致し、managed full file/blockはpost assetのdigestを維持する。block外のconsumer-owned bytesは更新前と一致し、manifest/blockの判定不能は失敗。user file消失/変更、block外利用者記述消失、生成fileの想定外変更は失敗。**否定の注入 (`judgeRollback`)**: (n1) active identity不一致、(n2) settingsが更新前とbyte不一致、(n3) consumer-owned fileが欠落/1 byte変更/mode変更、(n4) post managed fileが期待post bytes/modeでない、(n5) managed block外の利用者記述を上書き/削除、(n6) block不正/manifest分類不能を成功扱いにする、(n7) smoke checked不足、(n8) failed=1、(n9) status非0。user fileとmanaged block外内容の負例を両起点で実行。|
| CANDIDATE-U-RSTUP-006 | 2 起点の両方 | canary.14 と canary.15 の両方が 0 のときだけ全体が合格。片方が 1 でも不合格で、どちらの起点かを証跡に残す。同じ作業場所を 2 起点で使い回さない。反例: 片方だけ実行して合格にする |
| CANDIDATE-U-RSTUP-007 | 再編前の main で Red | 再編前の現 main の source に対する実行は、起点によらず exit 4 で、起点の導入を始めない (再編後の版が無い)。12/10 の切り替えの後に、同じコマンドが exit 0 になる |
| CANDIDATE-U-RSTUP-011 | 旧表のみの source (P0 の負例) | `repository-placement.md` §4.1 の現行行と一致しない旧表だけのsourceでは、その表の`moves[].from`がtreeから全て消えていてもP0はexit 4で止まり、起点の導入も版上げも始めない。現行行の表がdigest・`base_commit`とも一致し、hook入口pairを除く`from`が全て無い陽性sourceはP0を通る (001(c)と同じ)。反例: 旧表の`from`が無いことだけで通る、または正本表の未移動fileがtreeにあるのに通る。**否定の注入 (`checkRestructurePrecondition`)**: 現行表のbytesをfixtureに置き、現行行が指すdigestまたは`base_commit`だけを変えたsourceを各々拒否する。旧表only fixtureでも拒否し、digest照合を外す変異は検出される |
| CANDIDATE-U-RSTUP-011 | 旧表のみの source (P0 の負例) | 本番の移動表が旧表 (r1 282 件または r2 323 件) だけで、正本 (T0 で再生成した移動表) と digest が一致しない source では、旧表の `from` が tree から全て消えていても P0 は exit 4 で止まり、起点の導入も版上げも始めない。正本の digest と一致し、かつ `from` が全て無い表を持つ source では P0 が通る (陽性対照。001(c) の通過条件と一致する)。反例: 旧表の `from` が全て無いことだけで P0 が通る、正本で動くべき 45 ファイルが tree に残るのに通る。**否定の注入 (`checkRestructurePrecondition`)**: 339 行の正本の移動で残るべき file を fixture の tree に置き、旧表だけを与える。digest 照合を消す変異は必ず検出される |
| CANDIDATE-U-RSTUP-012 | P0 の旧hook入口例外 | (a) 旧側に正しいwrapper blob・mode 100755の2本だけがあり、各移動先が追跡済みregular executable fileなら例外を認める。(b) 旧側の片側欠落・余分なfile・未追跡file・過去の旧hook実装本体・wrapper blob不一致・mode不一致を拒否する。(c) 移動先の片側欠落・未追跡・symlink/非regular・mode非100755を拒否する。(d) 有効なpairを `moves[].from` の残存判定から除くが、別の移動元が残ればP0は失敗する。例外は2pathだけに適用し、移動先ディレクトリ内の他fileを禁止しない。反例: path名と存在だけで例外を認め、歴史的な旧hook実装をwrapperとして通す |
| CANDIDATE-U-RSTUP-008 | pin 入力の検証 | pin の repository / tag / asset 名 / sha256 が定めた形でなければ exit 2 で止まり、work に何も作らない。ダウンロードした bytes は書く前にメモリ上で sha256 を照合し、不一致なら exit 3 で、その asset を disk に書かない。反例: `../` を含む asset 名で work の外へ書く、不一致の bytes が disk に残る |

## 2. 検査の置き場

- 判定の関数 (`judgeUpgrade`、`judgeRollback`) と終了符号は `dev/tests/restructure-upgrade-acceptance.test.ts` で、fixture の source と、前後の状態を直接与える入力で検査する。003〜005 の否定の注入は全てこの test で行い、各件が判定の失敗 (script では exit 1) になることを確かめる。実際の版上げと rollback (007 の切り替え後) は script 自身の実行で確かめ、結果を #2196 に記録する。
- Red の順序: 契約 PR (本書と対の L6) → script と test の PR (001・002・006・011・012の判定はGreen、再編前のmainに対する実行は007のRedとしてexit 4を記録) → 切り替え後に003〜005の実行。

## 3. 実行の手引き (script の PR で確定)

実行コマンドと所要時間は script の PR の本文に書く。1 起点で release-upgrade の job と同程度 (約 2〜3 分、CI の実測) を見込む。

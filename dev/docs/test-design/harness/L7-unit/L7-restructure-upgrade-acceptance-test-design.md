---
layer: L6
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md
issue: 2421
---

> Issue #2421 r7 改訂中。非著者 family の closing review で合意するまで draft とする。

# 再編後の版への更新と rollback の受入 テスト設計 (Issue #2421)

対の L6 は `dev/docs/design/harness/L6-function-design/restructure-upgrade-acceptance.md`。oracle ID は未実装の規約どおり `CANDIDATE-` 接頭辞で宣言する。

## 1. oracle

| Test ID | 対象 | 期待 |
|---|---|---|
| CANDIDATE-U-RSTUP-001 | 前提の確認 (P0) | (a) `repository-placement.md` §4.1 の現行行に載る正本表が無いsourceではexit 4で止まり、起点の導入も版上げも実行しない。(b) 現行表の`moves[].from`の1つがtreeに残るsourceでもexit 4。(c) 現行行のpath・SHA-256・`base_commit`に一致し、正しい旧hook入口pairを除く`from`が全て無いsourceではP0を通る。(d) digest不一致、旧表のみ、現行行と異なる`base_commit`は旧hook入口を除き`from`が全て無くてもexit 4。test fixtureの正本pinはrepository-placementの現行行から取り、script側に固定した期待値との独立したズレを許さない。反例: 表が無い、正本digest/base_commitでない、または`from`が残るのに版上げへ進む |
| CANDIDATE-U-RSTUP-002 | 起点の導入と pin | (a) pin と一致する asset だけを起点にする。(b) 1 asset の 1 byte を変えると exit 3 で、取得物を実行しない。(c) asset が足りないと exit 2。(d) 起点の `status` と `doctor --setup-smoke` が通らなければ版上げへ進まない。反例: pin を照合しない、起点が動かないのに「版上げ成功」と見える |
| CANDIDATE-U-RSTUP-003 | 版上げで記録と設定を失わない (AC-083 (c)) | 起点assetと更新先assetを別の空consumerへ新規導入した実測出力で分類する。両出力にある他fileは、更新対象の生成物 (L6 §3 手順3の (あ)。`.ut-tdd/assets/skills/` の下と `.github/workflows/harness-check.yml`) なら更新先期待値と、それ以外 (同 (い)) ならbeforeと一致し、更新先にだけありbeforeにもあるが起点出力に無いfileはconsumer-ownedでbefore保持、beforeに無ければ新規出力として期待値と一致する。起点出力にだけあるfileもbefore保持し削除しない。`AGENTS.md`、`CLAUDE.md`、`.claude/CLAUDE.md`はmanaged blockを期待値と照合し、block外はbeforeを保持する。`.gitignore`はskill-assets管理区間を期待値と照合し、区間外のbefore利用者行の順序・重複・否定規則を保つ。実測の変更55件 (3 adapter + `.gitignore` + `.github/workflows/harness-check.yml` + 50 skill files) を漏れなく分類する。`ut-tdd.project.json` と `.ut-tdd/state/setup.json` はbeforeとbyte一致させ、別consumerからの妥当なJSON値への置換を拒否する。期待値の取得や分類不能はfail。**否定の注入 (`judgeUpgrade`)**: (n1) consumer-owned file削除、(n2) 1 byte変更、(n3) mode変更、(n4) acceptanceSeed削除、(n5) 許可外settings key変更、(n6) canary.15 hook登録変更、(n7) 期待post fileの1 byte/mode変更、(n8) adapter block外user bytes上書き/削除、(n9) `.gitignore`の利用者行 (順序/重複/`!`否定含む)削除/変更、(n10) expected post skill/workflow file欠落、(n11) project/setup stateを別consumer値に置換、(n12) 更新先出力だけにある既存user fileを更新対象と誤認して上書き、(n13) 起点出力だけにあるfileを削除、(n14) 両出力にあり版上げが書き換えないfile (`.codex/hooks.json` など) を更新先期待値へ置換、(n15) beforeにも期待値にも無いfileの出現。陽性: expected post changes、block外user bytes保持、record/settings/project/setup state保持、canary.14 guard登録移行。利用者保全負例を両起点で実行。|
| CANDIDATE-U-RSTUP-004 | 版上げ後に動く | `active.json` が更新先を指し、`status` が exit 0、`doctor --setup-smoke` が `failed=0` で `checked` が起点以上。起点の bundle の全 file が前後で byte 同一。反例: `active.json` が起点のまま、smoke の 1 件が落ちる **否定の注入 (`judgeUpgrade`)**: (n1) `active.json` の identity が起点のまま、(n2) smoke の `failed` が 1、(n3) smoke の `checked` が起点より少ない、(n4) `status` が非 0、(n5) 起点の bundle の file を 1 byte 変える、または 1 件消す、(n6) consumer の `HEAD` が変わる。(n7) after.esm が起点とも post の期待 digest (`consumer-runtime.json` の `generation.compiled_esm_digest`) とも異なる別 release (例 `sha256:unrelated-release`) のとき `004-active-is-post` が fail する。期待 digest 未指定でも fail する。いずれも exit 1。 |
| CANDIDATE-U-RSTUP-005 | rollback (AC-083 (e)) | manual rollbackは`active.json`と`settings.json`だけを戻す。起点/更新先の両方の空consumer出力にある他fileは、L6 §3 手順3の (あ) ならpost期待値に、(い) ならbeforeに一致。更新先だけにありbeforeにもあるが起点出力に無い衝突fileと、起点出力だけにあるfileはbeforeと一致し、更新先だけにありbeforeに無いfileは新規出力として期待値一致。3 adapter文書のmanaged blockと`.gitignore`管理区間はpost fresh-install期待値に一致、adapter block外と`.gitignore`区間外のuser bytes/linesはbefore保持。`ut-tdd.project.json`と`.ut-tdd/state/setup.json`もbeforeとbyte一致させ、別consumerからの妥当値置換を拒否。期待値/分類不能はfail。**否定の注入 (`judgeRollback`)**: (n1) active identity不一致、(n2) settings byte不一致、(n3) consumer-owned file欠落/byte/mode変更、(n4) expected post output不一致、(n5) adapter block外user記述上書き/削除、(n6) `.gitignore`利用者行 (順序/重複/否定含む)削除/変更、(n7) project/setup stateを別consumer値に置換、(n8) smoke checked不足、(n9) failed=1、(n10) status非0、(n11) 更新先だけにある既存user fileを上書き、(n12) 起点だけにあるfileを削除、(n13) beforeにも期待値にも無いfileの出現、(n14) (い) のfile (`.codex/hooks.json`、`.ut-tdd/harness.db` など) が更新先期待値へ置き換わる。user fileとmanaged block外内容の負例を両起点で実行。|
| CANDIDATE-U-RSTUP-006 | 2 起点の両方 | canary.14 と canary.15 の両方が 0 のときだけ全体が合格。片方が 1 でも不合格で、どちらの起点かを証跡に残す。同じ作業場所を 2 起点で使い回さない。反例: 片方だけ実行して合格にする |
| CANDIDATE-U-RSTUP-007 | 再編前の main で Red | 再編前の現 main の source に対する実行は、起点によらず exit 4 で、起点の導入を始めない (再編後の版が無い)。切り替え後に、同じコマンドが exit 0 になる |
| CANDIDATE-U-RSTUP-011 | 旧表のみの source (P0 の負例) | `repository-placement.md` §4.1 の現行行と一致しない旧表だけのsourceでは、その表の`moves[].from`がtreeから全て消えていてもP0はexit 4で止まり、起点の導入も版上げも始めない。現行行の表がdigest・`base_commit`とも一致し、正しいhook入口pairを除く`from`が全て無い陽性sourceはP0を通る (001(c)と同じ)。反例: 旧表の`from`が無いことだけで通る、または正本表の未移動fileがtreeにあるのに通る。**否定の注入 (`checkRestructurePrecondition`)**: 現行表のbytesをfixtureに置き、現行行が指すdigestまたは`base_commit`だけを変えたsourceを各々拒否する。旧表only fixtureでも拒否し、digest照合を外す変異は検出される |
| CANDIDATE-U-RSTUP-012 | P0 の旧hook入口例外 | (a) 旧側に正しいwrapper blob・mode 100755の2本だけがあり、各移動先が追跡済みregular executable fileなら例外を認める。(b) 旧側の片側欠落・余分なfile・未追跡file・過去の旧hook実装本体・wrapper blob不一致・mode不一致を拒否する。(c) 移動先の片側欠落・未追跡・symlink/非regular・mode非100755を拒否する。(d) 有効なpairを `moves[].from` の残存判定から除くが、別の移動元が残ればP0は失敗する。例外は2pathだけに適用し、移動先ディレクトリ内の他fileを禁止しない。反例: path名と存在だけで例外を認め、歴史的な旧hook実装をwrapperとして通す |
| CANDIDATE-U-RSTUP-013 | source の Git の状態 | source の追跡file に commit していない変更 (working tree だけの変更と、stage 済みで working tree を戻したもの) がある、または source が Git の checkout でないときは exit 2 で止まり、作業場所を作らない。反例: 記録する SHA と違う中身から更新先を作る |
| CANDIDATE-U-RSTUP-009 | Pack の同期 | `sync-pack` は source の root を cwd にして 1 回だけ実行し、その後に Pack の `package.json` の version を tag に揃える。反例: 別の checkout の中身を同期する、version の不一致で asset を作れない |
| CANDIDATE-U-RSTUP-010 | 入力の不足と証跡 | source に helper や pin が無ければ、作業場所を作らず exit 2。更新先の asset の作成に失敗したときは、両起点とも版上げへ進まず、失敗を証跡に残す。証跡には移動表の path・digest・`base_commit` と、起点の pin、記録の一覧を残す |
| CANDIDATE-U-RSTUP-008 | pin 入力の検証 | pin の repository / tag / asset 名 / sha256 が定めた形でなければ exit 2 で止まり、work に何も作らない。ダウンロードした bytes は書く前にメモリ上で sha256 を照合し、不一致なら exit 3 で、その asset を disk に書かない。反例: `../` を含む asset 名で work の外へ書く、不一致の bytes が disk に残る |

## 2. 検査の置き場

- 判定の関数 (`judgeUpgrade`、`judgeRollback`) と終了符号は `dev/tests/restructure-upgrade-acceptance.test.ts` で、fixture の source と、前後の状態を直接与える入力で検査する。003〜005 の否定の注入は全てこの test で行い、各件が判定の失敗 (script では exit 1) になることを確かめる。実際の版上げと rollback (007 の切り替え後) は script 自身の実行で確かめ、結果を #2196 に記録する。
- Red の順序: 契約 PR (本書と対の L6) → 受入 script と test の PR (#2421 の修理。001・002・006・008〜013の判定はGreen、再編前のmainに対する実行は007のRedとしてexit 4を記録) → 切り替え後に003〜005の実行。

## 3. 実行の手引き (script の PR で確定)

実行コマンドと所要時間は script の PR の本文に書く。1 起点で release-upgrade の job と同程度 (約 2〜3 分、CI の実測) を見込む。

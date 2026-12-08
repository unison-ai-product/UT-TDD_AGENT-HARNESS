---
title: "L7 release harness による開発と CI の in-place 版上げ テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: docs/design/harness/L6-function-design/release-harness-development.md
status: confirmed
updated: 2026-12-08
issue: 2066
---

# release harness による開発と CI の in-place 版上げ テスト設計 (issue #2066)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/release-harness-development.md` の §4 (契約 A: 判定は release harness だけ) と §5 (契約 B: CI の in-place 版上げ) である。oracle ID は `CANDIDATE-U-RELDEV-001`〜`006` と `CANDIDATE-U-CIUPG-001`〜`009` を、未実装の oracle の規約どおり `CANDIDATE-` 接頭辞で本書に一意に宣言する (Red の test が citation する昇格の時点で formal ID `U-RELDEV-*` / `U-CIUPG-*` にする)。共有の `L7-unit-test-design.md` と `function-spec.md` には触れない (登録は本書の凍結後に別 PR)。L12 の `AT-CANARY-UPGRADE-*` は別 worker が改訂中のため、参照するだけで改訂しない。

## 2. 出口との対応

| 出口 | 判定する oracle | 判定の手段 (Red の置き場) |
|---|---|---|
| UTV4-AC-084 (UTV4-FR-071) | `CANDIDATE-U-RELDEV-001`〜`006` | `tests/release-harness-development-red.test.ts` (静的は repo の設定の検査、動的は使い捨て consumer の実起動) |
| canary.12 追加出口 (CI で起点の版から現行への in-place 版上げが成功する。起点は当初 canary.10、PO 決定 2026-12-07 で canary.14。L6 `release-harness-development.md` §5.4) | `CANDIDATE-U-CIUPG-001`〜`008` | 構造と pin は `tests/release-upgrade-ci-red.test.ts`、実際の版上げは CI job `release-upgrade` 自身 (workflow が無い間は job が存在せず Red) |

**段階分け (PO 決定、#530)**: canary.12 の出口の AC-084 は動的検査に絞る。`CANDIDATE-U-RELDEV-002`〜`006` の該当分 (使い捨ての consumer) が全て通ったときに、canary.12 の AC-084 は合格とする。`CANDIDATE-U-RELDEV-001` のこの repo への適用 (この repo の hook の launcher 経由への切り替えと静的検査) は #961 の完了後の版に回す。`CANDIDATE-U-RELDEV-001` の検査の関数は使い捨ての consumer に対して canary.12 で書いてよい。追加出口は、`CANDIDATE-U-CIUPG-001`〜`008` が通り、`release-upgrade` job が Linux と Windows で成功した run があるときだけ合格とする。

## 3. fixture

- **使い捨て consumer**: 一時 directory に git repo を作り、**審査対象の source (PR head) から `distribution package` で作った実際の 5 asset** を既存の導入経路 (`setup --solo --consumer-runtime-release`) で入れる。hook の設定は `setup` が実際に生成したものを使う。判定と `generation_id` を返すだけの偽の Release は使わない (製品の launcher が開発中のコードを読む回帰を検出できないため)。実 repo の `src/` と実ネットワークは使わない (`U-RELDEV-*`)。
- **sentinel**: 使い捨て consumer の `src/cli.ts` と `.claude/hooks/agent-guard.ts`、`.claude/hooks/work-guard.ts` に、読み込まれたら marker file (`.sentinel-marker`) を追記して throw するファイルを置く。
- **CI の起点**: canary.14 の公開 asset 5 つ (版上げの起点の下限。PO 決定 2026-12-07、L6 `release-harness-development.md` §5.4。当初は canary.10)。pin は `tests/fixtures/release-upgrade/canary14-pin.json` (tag、tag の commit SHA、5 asset の sha256、consumer anchor)。
- **現行**: PR head (push の場合は main の HEAD) の source から `distribution package` で作る 5 asset。手段は L6 `release-harness-development.md` §8 未決 2 の実測で確定した (一時 directory の Pack の形の tree に `sync-pack` し、C1 / C2 / tag を作って `package`)。前提 A・B (L6 `release-harness-development.md` §8 未決 2) は L6 `release-harness-development.md` §5.3 (step を限った HOME / USERPROFILE の付け替えと合成 denylist) で解いた。
- 「byte 同一」は、`.ut-tdd/runtime/` 配下の旧 bundle の全 file の相対 path・mode・sha256 の一覧の完全一致で判定する。

## 4. oracle (契約 A: AC-084)

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `CANDIDATE-U-RELDEV-001` | 全 hook command の静的な解決先 | 入力: `.claude/settings.json`、`.codex/hooks.json` の全 hook command と、`.claude/CLAUDE.md` の Hooks 一覧。期待: 全 command の解決先が `.ut-tdd/bin/ut-tdd.mjs` で、`src/` と `.claude/hooks/*.ts` の path を直接にも引数としても含まない。Hooks 一覧は `settings.json` と一致 (`U-RDRIFT-007`)。反例: 1 つでも `src/cli.ts` を呼ぶ、代表の command だけを調べて通る、`settings.json` だけを更新して Hooks 一覧が古い |
| `CANDIDATE-U-RELDEV-002` | 動的: hook・gate・guard は開発中のコードを読まない | 入力: PR head から作った実 bundle を導入し `setup` が生成した hook 設定を持つ使い捨て consumer に sentinel を置き、(a) 許可される hook、(b) 拒否される hook (guard)、(c) gate (doctor の範囲指定) を実起動する。期待: 3 つとも判定が期待どおり (許可と拒否の別、合否)。`.sentinel-marker` が 0 件。反例: marker が 1 件でもある、throw だけを見て marker を見ない検査 (fail-open が握りつぶす) |
| `CANDIDATE-U-RELDEV-003` | 陰性対照 | 入力: sentinel を直接 load (`node <sentinel>`) する。期待: marker が書かれ、throw する。これが成り立たないとき `CANDIDATE-U-RELDEV-002` は無効 (検査ごと Red)。反例: sentinel が何もしない、marker の path が `CANDIDATE-U-RELDEV-002` と違う |
| `CANDIDATE-U-RELDEV-004` | generation の一致 | 入力: `CANDIDATE-U-RELDEV-002` の各判定の evidence。期待: 記録された `generation_id` が `active.json` の active generation と一致する。版 B へ切り替えた後の判定は、版 B の `generation_id` を記録する。反例: 欠落、旧 generation のまま、一致の代わりに「記録されている」だけを見る |
| `CANDIDATE-U-RELDEV-005` | launcher・active pointer の欠落は fail-close (Claude) | 入力: `setup` が生成した Claude の登録 (bootstrap と `onFailure: "block"`) で、(a) `.ut-tdd/bin/ut-tdd.mjs` を消す、(b) `active.json` を消す。保護対象の操作 (guard が拒否する Edit) を起動する。期待: (a) は生成された登録が exit 2 で block。(b) は launcher が既存の `consumer_runtime_*` の符号で非 0 になる。入力は pointer の削除に加えて、有効な JSON だが必須 field を欠く `active.json` (launcher は `consumer_runtime_resolution_denied` / 78) と、壊れた JSON を含める。(a)(b) とも、実測した bootstrap の終了符号と、対象 file の bytes が変わらない (保護対象の操作が実行されない)。開発中のコード (sentinel) へ fall back しない (marker 0 件)。新しい符号は出ない。反例: exit 1 や起動失敗だけで「block」とみなす、操作が実行される、`src/` へ fall back する。**(b) の現状**: 現行の bootstrap は launcher の符号を透過し (exit 78)、Claude の hook で block にならない可能性がある。したがって (b) は、拒否の方式が決まる (L6 `release-harness-development.md` §8 の未決 5) までは Red (`it.fails`) のままとし、(a) だけを先に Green にしてよい。Codex は、実行時に fail-close するのが guard の confirmed deny だけで、launcher 欠落時の方式は未測定のため、本 oracle では fail-close を判定しない (L6 `release-harness-development.md` §8 の未決 4) |
| `CANDIDATE-U-RELDEV-006` | 置き場所の移行で解決先が変わらない | 入力: 開発中のコードの置き場を `src/` から registry の別 path へ変えた構成 (fixture)。期待: hook の解決先は launcher のままで、`CANDIDATE-U-RELDEV-001`・`002` の結果が同じ。解決先の設定が `src/` の path に依存しない。反例: 移行で設定の書き換えが要る、移行後に開発中のコードが読まれる |

## 5. oracle (契約 B: CI の in-place 版上げ)

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `CANDIDATE-U-CIUPG-001` | pin の完全性と digest 不一致の fail-close | 入力: `canary14-pin.json` と取得した 5 asset。(a) 正しい asset、(b) 1 asset の 1 byte を変える、(c) 取得の失敗 (HTTP 5xx) を注入する、(d) 取得先に前回の file が残る (汚染された) directory を指定する、(e) tag だけを指定して pin の digest を与えない、(f) 取得する asset に、実行されると marker file を書く内容を持たせる (digest は (a) では pin と一致、(b) では不一致)。期待: (a) は通る。(b) は取得物の digest 不一致で fail-close し、再試行せず、終了符号は (c) と異なる。(c) だけが再試行され、上限で取得失敗として落ちる。(d) は新しい空 directory を作って取得するため残った file の影響を受けず、取得先を指定された場合は空でなければ fail-close する。(e) は pin との照合が行われない取得として fail-close する (照合の有無は静的な文字列では判定せず、実行して確かめる。002 から移した判定)。(f) は「取得時に実行しない」の実行ベースの判定で、観測は job が消せない実行記録で行う。実行されると asset は job の workspace と新しい取得 directory の外にある test 側所有の記録 file へ追記する (または execute / delete の event を保持する monitor を使う)。marker file を最後に存在するかだけで見ない (実行して marker を作り、後で消して digest 不一致で終了する実装を見逃すため)。観測条件は 2 つ: 記録に、照合の成功より前の実行が無いこと、(b) の digest 不一致では実行が 1 件も無いこと (照合の成功より後の導入のための実行は許し、記録の順序で区別する)。陰性対照として、実行して marker を作り、後で marker を消してから digest 不一致で終了する実装を用意し、これも必ず失敗させる (照合の前に取得物を node 等で実行する実装は、パイプを使わず終了符号も (b) と同じでも、実行記録により検出される。002 (4) のパイプ禁止だけでは検出できない L6 §5.1(1)/§5.2 の実行禁止を担う)。pin は tag、tag の commit SHA、5 asset の sha256、consumer anchor を持つ。fixture の各 asset は、Release API の値に加えて独立の根拠を最低 2 つ (公開 Issue のコメントの sha256、release note の表。`.consumer-runtime.json` と `.consumer.sha256` は receipt の attestation digest も) 値と参照先つきで持ち、全て一致することを検査する。根拠が 1 asset でも足りなければ pin を確定せず fail-close (注記の自己申告では通らない)。反例: digest 不一致を再試行する、asset 内の値だけで検証する、(b) と (c) が同じ終了符号、汚染された directory の file を取得物として使う、tag だけで取得して成功する、照合の前に取得物を実行して marker file を作る、実行後に marker file を消して実行の痕跡を隠す |
| `CANDIDATE-U-CIUPG-002` | 取得のゼロトラスト (構造として決まる項目) | 入力: `release-upgrade.yml`。期待 (静的に決まる 6 項目): (1) 全ての GitHub Action が commit SHA で固定されている。(2) `permissions` が `contents: read` だけである。(3) 追加の secret を使わない (`secrets.GITHUB_TOKEN` は許す。ドット形式・添字形式・全体の参照のいずれも検査する)。(4) 取得物を shell へパイプしない。(5) `latest` や範囲指定が無い。(6) pin の fixture (`canary14-pin.json`) を参照する step が存在する。補助として、既存の `zero-trust-download-lint` (#1741) を通る (lint 本体は #1741 の Green 後に有効)。**取得物の pin との照合、取得先が新しい空 directory であること、tag だけで取得しないことは、シェルの意味の判定であり、文字列の検査では反例が尽きないため、本 oracle では判定しない。`CANDIDATE-U-CIUPG-001` の (d)(e) と `CANDIDATE-U-CIUPG-008` の実行ベースの判定が担う** (#2205、control 判断 2026-12-02、記録は #1078)。反例: tag で固定した Action、shell へのパイプ、`latest`、`contents: write`、追加 secret の添字形式での参照、pin の fixture を参照する step が無い |
| `CANDIDATE-U-CIUPG-003` | 起点が canary.14 であることの確認 | 入力: 版上げの前に、起点の launcher で導入した consumer。期待: `status` が canary.14 の `release_id` を示し、`doctor --setup-smoke` が exit 0。この確認が通らなければ版上げの step へ進まない。反例: 起点の確認が無く、導入に失敗しても版上げが「成功」と見える |
| `CANDIDATE-U-CIUPG-004` | in-place である | 入力: 起点の導入後、同じ consumer root で、削除も clone のやり直しもなく、現行の asset で setup を再実行する。期待: exit 0、`active.json` が現行の generation を指し、consumer root の path と git の `HEAD` は版上げの前後で同一。反例: root を作り直す、新しい clone へ導入する、`active.json` が起点のまま |
| `CANDIDATE-U-CIUPG-005` | 起点の bundle の保持 | 入力: 版上げの前後で起点 (canary.14) の bundle の全 file。期待: 相対 path・mode・sha256 の一覧が完全一致 (tree 全体の hash の一致)。反例: 1 file が変わる、消える |
| `CANDIDATE-U-CIUPG-006` | 現行の asset は PR head から作り、版上げ後に動く | 入力: PR head から `distribution package` で作った 5 asset。期待: (a) Pack の C1 commit の `Source-Commit` trailer が PR head の SHA と一致する。(b) 5 asset の `source_revision` (`consumer-runtime.json` の `release.source_revision`) がその C1 の SHA と一致する。asset の `source_revision` を PR head の SHA と直接比べない (C1 の SHA であり、PR head の SHA は C1 の trailer にある)。版上げ後に `status` が現行を示し、`doctor --setup-smoke` が exit 0 で `failed=0` (`checked` の件数は固定しない)。反例: 公開 Release を現行として使う、C1 の `Source-Commit` が PR head と違う、asset の `source_revision` が C1 の SHA と違う (別の commit から作った asset) |
| `CANDIDATE-U-CIUPG-007` | workflow の構造 | 入力: `.github/workflows/release-upgrade.yml`。期待: `harness-check.yml` とは別の workflow。`release-upgrade` job が `ubuntu-latest` と `windows-latest` の両方で走る。trigger は pull_request、main への push、`workflow_dispatch`。path filter が無い。`release-upgrade` job の `if` は、無いか、`needs.release-upgrade-scope.outputs.run == 'true'` (前段 job `release-upgrade-scope` を `needs` に持つ) だけである (L6 §5.3、#2321)。CI 検証専用で、asset を外へ出す step (upload・publish・release の作成・`git push`) が無い (L6 `release-harness-development.md` §5.3)。反例: `harness-check.yml` に混ぜる、Linux だけ、path filter あり、それ以外の条件で job を skip する、`upload-artifact` や `gh release upload` の step がある |
| `CANDIDATE-U-CIUPG-008` | job が実際に落ちること (陰性) | 入力: (a) pin の digest を 1 byte 変えた pin、(b) 版上げ後に起点の bundle の file を書き換えるよう細工した現行、(c) 正しい pin を固定したまま、取得される asset だけを改ざんして (marker file を書く内容を含める) 実際の job の取得経路へ注入する。期待: (a) は `CANDIDATE-U-CIUPG-001` の fail-close で job が失敗する (取得物が pin と照合されていることの実行ベースの証拠であり、tag だけで取得して照合を省く実装は (a) でも job が成功するため検出される)。(b) は `CANDIDATE-U-CIUPG-005` で job が失敗する。(c) は pin が正しいため pin 側の完全性検査では落ちず、job が取得した asset を pin の digest と照合して初めて digest 不一致で失敗する。観測条件は 2 つ: job が digest 不一致の理由で失敗する (終了符号は `CANDIDATE-U-CIUPG-001` (b) と同じ)、改ざんした asset が実行された記録 (001 (f) の test 側所有の実行記録。job が消せない) が無い。独立の根拠から pin だけを検査し、tag だけで取得して asset の照合を省く、または照合の前に実行する job は (c) で検出される。反例: どちらも成功する (job が何も判定していない)、(c) で job が成功する、(c) で失敗しても理由が digest 不一致でない、改ざんした asset が実行される (実行後に marker を消しても記録に残る) |
| `CANDIDATE-U-CIUPG-009` | PR の文書だけの変更での省略の判定 (fail-close) | 入力: `releaseUpgradeScope({ eventName, changedFiles })` (`src/shared/change-lane.ts`)。(a) pull_request で `docs/design/harness/L6-function-design/x.md` と `docs/test-design/harness/y.md` だけ、(b) pull_request で `docs/plans/z.md` と `docs/archive/w.md` だけ、(c) `docs/governance/vmodel-document-catalog.md` を含む、(d) `docs/reference/`・`docs/templates/`・`docs/skills/` の path か root の `README.md` を含む、(e) skip の tree の `*.md` 以外 (例 `docs/test-design/x.json`)、(f) `src/` を含む、(g) 変更 0 件、(h) event が `push` か `workflow_dispatch` で (a) と同じ変更。期待: (a)(b) は `run = false`。(c)〜(h) は全て `run = true`。加えて、`RELEASE_UPGRADE_SKIP_PREFIXES` の各 prefix の `*.md` は `buildCleanDistributionPlan` の `excludedPaths` に入り、`selectPackBuildInputs` の選ぶ path に入らない。workflow の前段 job は、diff を解けないとき `run = true` を出す。反例: Pack の成果物 (`docs/reference/` など) や build input だけの PR で版上げを省く、変更 0 件や diff の失敗で省く、main push で省く |

## 6. Red の順序

契約 PR (本書と対の L6) → Red (`tests/release-harness-development-red.test.ts` の `CANDIDATE-U-RELDEV-001`〜`006`、`tests/release-upgrade-ci-red.test.ts` の `CANDIDATE-U-CIUPG-001`・`002`・`007`、いずれも `it.fails`。`CANDIDATE-U-CIUPG-003`〜`006`・`008` は workflow が無い間は job の不在が Red) → 昇格 (本書の正式宣言と Red の test-label citation を formal ID に揃える) → Green (slice A: hook の切り替え、slice B: workflow と pin の fixture) → Refactor。canary.12 の Green は、使い捨ての consumer に対する動的検査 (`CANDIDATE-U-RELDEV-002`〜`006`) と slice B である。この repo の hook の切り替えと `CANDIDATE-U-RELDEV-001` のこの repo への適用は、#961 の完了後の版に回す (L6 §4.0)。

## 7. 未実測・未決 (L6 `release-harness-development.md` §8 と同じ)

- 現行の 5 asset を CI で作る手段は L6 `release-harness-development.md` §8 未決 2 のとおり確定した (一時 directory に公開 Pack を clone → `sync-pack` → C1 → `c2-manifest` → C2 と tag → `package`)。ローカル (Windows) の所要時間は約 276 秒 (約 4.6 分)。CI runner の所要時間は `release-upgrade.yml` の既存 run で実測済み (2026-12-08、L6 `release-harness-development.md` §8 未決 2 のとおり。asset 作成 step は Linux 約 17 秒、Windows 約 24 秒、job 全体は Linux 約 42 秒、Windows 約 75 秒)。
- 解決 (L6 `release-harness-development.md` §8 未決 2 の前提 A・B と同じ): (A) 私有の denylist が CI に無い問題は、control 決定 (2026-12-04) により、workflow は test と同じ合成 denylist helper を `$RUNNER_TEMP` 配下の HOME に置く方式で解決した (L6 §5.3)。(B) `package` が repo の home 配下を拒否する問題は、HOME と USERPROFILE を `$RUNNER_TEMP` 配下へ向けることで回避し、CI の実測で Linux / Windows とも成功を確認した (2026-12-08、既存 run。L6 §8 未決 2)。
- (解決、#2169) `CANDIDATE-U-CIUPG-006` の oracle は、C1 の `Source-Commit` trailer が PR head の SHA と一致し、かつ asset の `source_revision` がその C1 の SHA と一致する、という対応に改めた (§5)。根拠は実測 (#2131): `distribution package` の `source_revision` は C2 の `release/manifest.yaml` の `artifactSourceCommit` (= C1) で、`ut-c14-out-7b940008` の `consumer-runtime.json` は `source_revision` = `83ec08a3…` (Pack の C1)、source の `7b940008` とは異なる。
- pin の値は L6 §5.2 の候補を、Release API と build 側の記録 (公開 Issue のコメントの sha256、release note の表、receipt の attestation digest、あれば producer の再実行) の全てと突き合わせて確定する (`CANDIDATE-U-CIUPG-001` の入力)。公開から 14 日の条件は使わない (PO 決定)。

## 8. 改訂履歴

- 2026-12-02 (#2205): `CANDIDATE-U-CIUPG-002` を構造として決まる 6 項目に絞った。取得物の pin 照合、新しい空 directory への取得、tag だけの取得の拒否は、`CANDIDATE-U-CIUPG-001` の (d)(e) と `CANDIDATE-U-CIUPG-008` の実行ベースの判定へ移した。契機は #2172 (slice B の Red) の review で、シェルの意味を正規表現で検査する方式が r2・r3 で続けて指摘されたこと。対の L6 §5 の要求 (新しい空 directory、pin との照合) は変えず、検査の割り当てだけを変える。`CANDIDATE-U-CIUPG-001`・`008` が実行ベースで本当に fail-close するかは、slice B の Green の責務である。
- 2026-12-03 (#2205、r1 FLAG の是正): 旧 002 の「取得時に実行しない」(L6 §5.1(1)/§5.2 の実行禁止) が 001/008 へ移っていなかったため、002 (4) のパイプ禁止だけでは「取得して node で実行してから digest を検査する」実装を検出できなかった。`CANDIDATE-U-CIUPG-001` (f) に marker file による実行前観測を足し、`CANDIDATE-U-CIUPG-008` (c) に、正しい pin を固定して取得物だけを改ざんし実際の job の取得経路へ注入する陰性を足した (pin の改ざんだけの (a) では、job が取得物の検証へ配線されていないことを検出できないため)。対の L6 は変えない。
- 2026-12-03 (#2205、r2 FLAG の是正): marker file の有無を完了時に見るだけでは、実行して marker を作り、後で消して digest 不一致で終了する実装を検出できなかった。`CANDIDATE-U-CIUPG-001` (f) の観測を、job が消せない test 側所有の実行記録 (job の workspace と取得 directory の外へ追記、または execute / delete の event を保持する monitor) に改め、照合の成功より前の実行が無いこと、不一致では実行が無いことを、記録の順序で判定する。照合の成功後の導入のための実行は許す。陰性対照として「実行して marker を消す実装」を足し、`CANDIDATE-U-CIUPG-008` (c) も同じ記録を使う。対の L6 は変えない。
- 2026-12-04 (#2131): L6 `release-harness-development.md` §8 未決 2 の実測結果 (手段、ローカルの所要時間、前提 A・B、006 への含意) を §3 と §7 に反映した。oracle の本文は変えていない。
- 2026-12-04 (#2169): `CANDIDATE-U-CIUPG-006` の oracle を、「asset の source revision = PR head の SHA」から「C1 の `Source-Commit` trailer = PR head の SHA、かつ asset の `source_revision` = その C1 の SHA」に改めた。asset の `source_revision` は Pack の C1 の SHA であり (`src/cli/distribution.ts` の `artifactSourceCommit`、実データ `ut-c14-out-7b940008` で確認)、旧 oracle は満たせなかった。§7 の該当項を解決済みにした。対の L6 は §3 の記述に合わせ、§8 未決 2 の含意の文言だけを改訂した。
- 2026-12-04 (#2066 slice B の Green): `CANDIDATE-U-CIUPG-007` に、asset を外へ出す step が無いことを加えた (L6 `release-harness-development.md` §5.3、CI 検証専用)。`release-upgrade.yml` の追加に合わせて `CANDIDATE-U-CIUPG-002`・`007` を `it` に昇格した。
- 2026-12-08 (#2321): L6 §5.3 に PR の文書だけの変更での版上げの省略を加えたのに合わせ、`CANDIDATE-U-CIUPG-007` の構造検査に許す `if` の形を足し、`CANDIDATE-U-CIUPG-009` (省略の判定の fail-close) を加えた。path filter の禁止は変えない。

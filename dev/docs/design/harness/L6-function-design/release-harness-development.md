---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_release_harness_development
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-release-harness-development-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2066
---

> **L6 contract marker**: 本書は (1) このリポジトリの開発で、hook・gate・guard の判定を `.ut-tdd/` の下のリリース harness だけで行う契約 (UTV4-FR-071 / UTV4-AC-084) と、(2) CI で版上げの起点の下限 (canary.14。当初は canary.10 で、PO 決定 2026-12-07 で上げた。§5.4) から現行へ in-place に版上げできることを確かめる job の契約を定める (未実装の目標契約)。対応 oracle は対の L7 の `CANDIDATE-U-RELDEV-001`〜`006` と `CANDIDATE-U-CIUPG-001`〜`009` (`009` は §5.3 の PR の文書だけの変更での省略、#2321)。共有の `function-spec.md` と L7 unit-test index への登録は、本書の凍結後に別 PR で行う。L12 の `AT-CANARY-UPGRADE-*` は別 worker が改訂中のため、本書は参照するだけで改訂しない。

# release harness による開発と CI の in-place 版上げ — 関数設計 (issue #2066)

## 1. 目的

canary.12 の出口は、v4-roadmap README の canary 表 (正本) のとおり「AC-084 は判定に release harness だけが使われる。加えて CI で canary.10 から現行への in-place の版上げが成功する」である。起点は、PO 決定 2026-12-07 で canary.14 に上げた (§5.4)。

- **FR-071** (`ut-tdd-concept-v4-requirements.md`): このリポジトリの開発では、インストール済みのリリース harness (`.ut-tdd/` の下) が規律 (hook・gate・guard) を判定する。開発中のコードは、自分自身の規律の判定に使わない。
- **AC-084** (`ut-tdd-concept-v4-acceptance.md`): このリポジトリで hook・gate・guard を動かす。判定に使うのは `.ut-tdd/` の下のリリース harness だけ。開発中のコードは判定に使われない。判定方法は hook の解決先テスト。
- 方式の出所は `repository-placement.md` §7 (内部デプロイ)。`.claude/settings.json` などの hook を、`node ${CLAUDE_PROJECT_DIR}/src/cli.ts` の直接起動から、インストールした launcher 経由へ切り替える。

## 2. 用語

- **release harness**: Pack の公開 Release から導入した consumer runtime。実体は `.ut-tdd/runtime/` の active generation の bundle で、入口は launcher `.ut-tdd/bin/ut-tdd.mjs` である (#930 の契約、`consumer-runtime-update.md`)。
- **開発中のコード**: `src/`、`.claude/hooks/*.ts`、工程 ④ 以降は `product/` (置き場所の registry が列挙するもの)。release harness の bundle の外にあるコードをすべて指す。
- **判定**: hook の許可と拒否 (PreToolUse の guard を含む)、doctor / gate の合否、guard の拒否。

## 3. 現状 (実測、origin/main `f2b15f2f`)

- `.claude/settings.json` の hook は `src/cli.ts` と `.claude/hooks/agent-guard.ts` / `work-guard.ts` を直接起動している。AC-084 は現状で成り立たない (新規)。
- `.claude/CLAUDE.md` の「Hooks」節は `.claude/settings.json` と機械照合される (`U-RDRIFT-007`)。切り替えは両方を同時に更新する。
- このリポジトリの `.ut-tdd/` には状態の置き場 (`state/`、`memory/` など) があるが、release harness の runtime (`runtime/`、`bin/`) は無い。導入は工程 ③ (#961) の自己導入と同じ経路を使う。
- CI に版上げの job は無い。`harness-check.yml` の job は classify / static / linux / windows / node-generation / 集約で、公開 Release を取得する job は無い。
- 版上げの経路 (#930) は canary.10 で出荷済み。L12 の `AT-CANARY-UPGRADE-001`〜`006` は、公開前の運用受入 (手動、隔離 fixture は PR #2026) であり、CI の job ではない。

### 3.1 契約上の関数シグネチャ

本書が新設する関数を次に挙げる (名前は契約上のもの。すべて新設で、実装は Green で足す)。

- `assertHooksResolveToLauncher(hookConfigs, launcherPath) => ResolutionFinding[]`: §4.1 の静的検査。全 hook command の解決先を調べ、launcher 以外の解決先を finding として返す。
- `probeHooksWithSentinel(consumerRoot, probes) => SentinelProbeResult`: §4.2 の動的検査。sentinel を置いた使い捨て consumer で hook・gate・guard を実起動し、判定、marker の件数、`generation_id` を返す。
- `verifyReleasePin(pin, assetDir) => PinVerdict`: §5.2 の検査。pin と取得物の sha256 を照合し、digest の不一致と取得の失敗を別の結果として返す。
- `runInPlaceUpgrade(consumerRoot, originAssets, currentAssets) => UpgradeResult`: §5.1 の版上げ。同じ consumer root で、起点の導入、現行の asset での setup の再実行、検査を行う。

- pre: `probeHooksWithSentinel` の対象は、PR head から `distribution package` で作った実 asset を導入し、`setup` が生成した hook 設定を持つ使い捨て consumer である。`verifyReleasePin` の pin は、Release API と build 側の記録の突き合わせ済みの値である (§5.2)。
- post: 判定が release harness だけから返ったとき、sentinel の marker は 0 件で、evidence の `generation_id` が `active.json` と一致する。版上げに成功したとき、起点の bundle は byte 同一のまま残り、`active.json` が現行の generation を指す。
- invariant: 開発中のコードは判定の経路に入らない。digest の不一致は再試行しない (取得の失敗だけを再試行する)。新しい符号は足さず、既存の `consumer_runtime_*` の符号を使う。

## 4. 契約 A: 判定は release harness だけが行う (FR-071 / AC-084)

### 4.0 段階分け (PO 決定、#530 に記録)

- **canary.12 の出口**: AC-084 の動的検査 (§4.2、使い捨ての consumer、`CANDIDATE-U-RELDEV-002`〜`006` の該当分) と、CI の in-place 版上げ (§5、`CANDIDATE-U-CIUPG-001`〜`008`)。
- **#961 の完了後の版に回す**: この repo の `.claude/settings.json`、`.codex/hooks.json`、`.claude/CLAUDE.md` の hook 一覧を launcher 経由へ切り替えること (§4.3 の切り替え)、およびその静的検査 (§4.1、`CANDIDATE-U-RELDEV-001` のこの repo への適用)。`CANDIDATE-U-RELDEV-001` の検査の関数は canary.12 で使い捨ての consumer に対して書いてよいが、この repo への適用は後続の版とする。

### 4.1 静的な解決先

- Claude の hook (`.claude/settings.json`) と Codex の hook (`.codex/hooks.json`) の **全ての command** は、launcher `.ut-tdd/bin/ut-tdd.mjs` を解決先にする。開発中のコード (§2) の path を、直接にも `node` の引数としても含まない。
- `.claude/CLAUDE.md` の Hooks 一覧は、同じ解決先で書き、`settings.json` と同時に更新する。片側だけの更新は `U-RDRIFT-007` で fail-close する (既存)。
- 静的検査は全 command を網羅する。代表だけを調べない。

### 4.2 動的な解決先 (sentinel)

静的検査だけでは、launcher が内部で開発中のコードを再解決していても検知できない。したがって、実際に起動して確かめる。

- 場所は**使い捨ての consumer** とする。導入する Release は、**審査対象の source (PR head) から `distribution package` で作った実際の 5 asset** とし、hook の設定も `setup` が実際に生成したものを使う。判定と `generation_id` を返すだけの偽の Release では、製品の launcher が開発中のコードを読む回帰を検出できないため、使ってはならない。現行の asset の作り方は §5.1 の手順 3 と同じで、§8 の未決 2 の実測に従う。このリポジトリの `src/` には sentinel を置かない。
- 使い捨て consumer に、開発中のコードに相当する path (`src/cli.ts`、`.claude/hooks/*.ts`) の sentinel を置く。sentinel は、読み込まれたら (1) marker file を書き、(2) throw する。throw だけにしないのは、fail-open な hook が例外を握りつぶすためである。
- hook (許可と拒否の各 1 本以上)、gate (doctor の範囲指定 1 本以上)、guard を実起動する。期待は、判定が期待どおりに返り、marker が 0 件のままであること。
- **陰性対照**: sentinel を直接 load すると必ず marker が書かれること。sentinel が死んでいる検査の空振りを防ぐ。
- **generation の一致**: 判定の evidence に記録される `generation_id` が、`active.json` の active generation と一致する。「記録されている」ではなく一致で判定する。
- **fail-close (Claude)**: 起動の失敗や exit 1 だけでは hook の拒否にならない (fail-open の可能性がある)。したがって、`setup` が生成する登録 (canary.10 の bootstrap と `onFailure: "block"`、`U-RTUPD-012`) で判定する。(a) launcher が無いとき、生成された登録 (bootstrap) は exit 2 で block する (`U-RTUPD-012`)。(b) active pointer が無い・必須 field を欠く・壊れているとき、launcher は既存の `consumer_runtime_*` の符号 (例: `consumer_runtime_resolution_denied`、exit 78) で非 0 になる。現行の bootstrap (`src/lint/project-hook.ts`) は launcher の終了符号をそのまま透過する (`process.exit(result.status ?? 1)`) ため、(b) の exit は 78 になり、Claude の hook では block (exit 2) にならず fail-open の可能性がある。この (b) は契約の目標 (保護対象の操作が実行されないこと) を示すが、現行の bootstrap では満たさない既知の隙間であり、拒否の方式 (bootstrap の符号の写像など) は §8 の未決 5 とする。いずれの場合も開発中のコードへ fall back せず、**保護対象の操作 (Edit の対象 file の変更) が実行されない**ことまで確かめる。新しい符号は足さない。
- **Codex**: Codex の hook は、実行時に fail-close するのは guard が confirmed deny を返したときだけで、起動失敗・timeout・exit 1 は fail-open の可能性がある (`AGENTS.md`、`L7-codex-hook-failure-test-design.md`)。launcher 欠落時の Codex の拒否の方式は未測定で、本書では fail-close を主張しない (§8 の未決 4)。

### 4.3 順序と範囲

- 新しい gate を足す PR は、その gate 自身では守られない。内部デプロイの後から効く (`repository-placement.md` §7、コンパイラの bootstrap と同じ扱い)。
- 置き場所の移行 (`src/` から `product/engine/` へ) は、L4 の `repository-placement.md` §8 が定める順序で行う。移行の前後で hook の解決先は launcher のまま変わらない。解決先が `src/` の path に依存しないことを、静的検査で確かめる (`CANDIDATE-U-RELDEV-006`)。
- 前提: (a) 自己導入 (#961、工程 ③) で release harness が導入されていること、(b) canary.11 の guard hook の安定化 (#1909 / #1057) が済んでいること。(b) は hook の起動が全判定の入口であるため。
- 切り替え (Green) は、`.claude/settings.json`、`.codex/hooks.json`、`.claude/CLAUDE.md` の hook 一覧を 1 つの変更で行う。

## 5. 契約 B: CI の in-place 版上げ (canary.12 の追加出口)

**5.4 起点の下限 (PO 決定 2026-12-07)**

- 版上げの起点として支える最も古い版を canary.14 とする。PO の判断 (2026-12-07): 「いま外で使われているのはカナリア14が最古だからそれ以前の互換性の検証っていらないんじゃないか？」。control (Fable) が、canary.14 より前の版を起点にする版上げの検証は範囲外、として採択した。
- よって CI の起点を canary.10 から canary.14 に上げ、pin の fixture を `canary14-pin.json` に替えた。job の手順 (§5.1) と取得の信頼 (§5.2) は変えない。
- **範囲に残すもの**: 今 canary.14 で動いているが、より古い版から上げてきたために古い版の状態を残している導入先 (例: canary.7 → 11 → 14 と上げ、古い agent-guard の登録や timeout 5 の記録 hook が残るもの。Pack #24 / #2317、Pack #12 / #2266・#2293)。これは「現場にある canary.14」であり、版上げの移行の表 (`src/setup/consumer-claude-guard-migration.ts` など) と、それを守る test は残す。

### 5.1 job の構成

別 workflow `.github/workflows/release-upgrade.yml` に job `release-upgrade` を置く (`harness-check.yml` には混ぜない。公開 Release の取得に依存する job が、Pack 側の障害で全 PR を止めないようにするため)。

1. **起点の取得**: 起点 (canary.14、§5.4) の 5 asset (`.tar.gz`、`.tar.gz.sha256`、`.ut-tdd.mjs`、`.consumer-runtime.json`、`.consumer.sha256`) を、Pack の公開 Release から取得する。取得先は新しい空の directory とし、取得時に実行しない。
2. **起点の導入**: 使い捨て consumer に、起点の launcher で `setup --solo --consumer-runtime-release <dir> --expected-consumer-digest <anchor>` を実行し、`status` で起点 (canary.14) が動くことを確かめる (空振りの防止)。
3. **現行の 5 asset を作る**: PR head (push の場合は main の HEAD) の source から `distribution package` で作る。現行の asset の identity は、source revision と結び付く。
4. **in-place の版上げ**: 同じ consumer root で、削除も clone のやり直しもせず、現行の asset で setup を再実行する (#930 の経路)。
5. **検査**: 終了符号 0、`active.json` が現行の generation を指す、`status` が現行で動く、`doctor --setup-smoke` が exit 0 で `failed=0` (`checked` の件数は固定しない)、起点の bundle の全 file が前後で byte 同一 (tree 全体の hash の比較)。

### 5.2 取得物の信頼 (ゼロトラストダウンロード原則、`operating-rules-general.md`)

- **pin は repo の fixture に固定する**: `dev/tests/fixtures/release-upgrade/canary14-pin.json` に、tag、tag が指す commit SHA、5 asset それぞれの sha256、consumer anchor を固定する。値は Release の API の digest と、公開 note の記載と、独立の再計算の 3 つで一致を確かめて書く。asset 内の値だけを信頼の根にしない。
- 確定した canary.14 の pin (2026-12-07。Release API の digest、release note の表、公開 Issue #2220 のコメント 7400518315、新しい空の directory へ取得した 5 asset の独立の再計算 (取得物は実行していない)、`.tar.gz.sha256` と `.consumer.sha256` の sidecar の行がすべて一致):
  - tag commit SHA: `a303742f81408bd52cea82081df2bc6af46f34f9` (C2)
  - consumer anchor (`.consumer.sha256` asset 自身の digest): `sha256:13303317072cd59efddada051cbdeb16aae19d0a89237eb2d475aed3726796b9`
  - `.consumer-runtime.json`: `sha256:8690d7ee9e27996b3210af45500a0bcde42ddb26d14fb1941e1e43ddecbf85ab`
  - `.tar.gz`: `sha256:6354b9477f31b67bacdb5e0505941191c14b8154dfbf6ac8a8166ab293edf82b`
  - `.tar.gz.sha256`: `sha256:f61ab8407947ad7f0ad8d0d0ac3c0b397870a8582d88734d886b2e8e3d630e72`
  - `.ut-tdd.mjs`: `sha256:3a695ee91f2a57ba3b59aa4e333a21feaeb9d5bd49ff2ac5c65334c2e6e32a3e`
- 以前の canary.10 の pin (tag commit `0add3fd28a32c4994a2ad2877bfc5e3e64922e39`、consumer anchor `sha256:c9976347bbe36376ea819dc514705efacdc7760a0734106dc0a6181c9153c09f`) は、§5.4 の変更で fixture から外した。値は git の履歴に残る。
- tag は動かせるため、信頼の根拠は sha256 だけにする。tag は取得の指定にだけ使い、取得後に pin と照合する。
- digest の不一致は fail-close で、終了符号を取得失敗と分ける。**再試行してよいのは取得の失敗 (ネットワーク、HTTP 5xx) だけ**で、digest の不一致は再試行しない。
- Pack は公開 repo のため、取得に token は要らない前提とする。workflow の `permissions` は `contents: read` だけにし、追加の secret を使わない。GitHub Action は commit SHA で固定する。取得したものをその場で実行する形 (パイプで shell に渡すなど) は使わない。
- **pin の sha256 は、Release API の実測だけで決めない**。API の値は asset と同じ配布の経路の値で、差し替えられた asset と一緒に変わりうる。公開時の build 側の記録と突き合わせる (**根拠の必須**: 5 asset のそれぞれに、Release API の値と独立の根拠が最低 2 つ要る。2 つは (a) の公開 Issue のコメントの sha256 と (b) の release note の表を原則とし、`.consumer-runtime.json` と `.consumer.sha256` は (c) を加える。根拠が足りない asset が 1 つでもあれば、pin を確定せず fail-close とし、fixture を書かずに PO へ報告する。「根拠なし」の注記だけで採用してはならない): (a) 公開時に `pack-release-runbook.md` §6 に従って公開 Issue のコメントへ残した 5 つの sha256、(b) release note の sha256 の表、(c) `.consumer-runtime.json` が持つ receipt の attestation digest と `.consumer.sha256` の関係、(d) 可能なら、Pack の C1 / C2 の commit から producer を再実行した値 (runbook §6 の再現性の確認)。pin は、Release API と、build 側の記録 (a)〜(d) のうち存在するものが全て一致した値だけを採る。fixture の各 asset には、根拠ごとの値と参照先 (Issue コメントの URL、release note の位置など) を持たせ、`CANDIDATE-U-CIUPG-001` が値と参照先の一致を検査する (注記の自己申告では通らない)。
- 公開から 14 日以上という条件は、本設計では使わない (PO 決定、#530)。起点の版 (canary.14) からの CI の版上げは例外承認なしで進める。完全性は pin の digest と tag の commit SHA で確かめる。

### 5.3 置き場と trigger

- 別 workflow、Linux (`ubuntu-latest`) と Windows (`windows-latest`) の両方 (in-place の置き換えは file lock・path・`.mjs` launcher まわりが Windows で壊れやすく、実 consumer が Windows であるため)。
- trigger は pull_request、main への push、`workflow_dispatch`。入力を全て固定しているので日次は不要。path filter は付けない (required check にしたとき pending のまま固まるため)。
- **PR の文書だけの変更では版上げを省く (#2321、2026-12-08)**。org の同時実行枠 (20) が飽和し、文書だけの PR も Windows の runner を 1 つ占めて待ちを伸ばしているため、pull_request に限り、変更 path が全て「Pack の組み立てに入らない文書」のとき `release-upgrade` の中身 (asset の取得・組み立て・版上げ) を実行しない。job 自体は起動して成功 (SUCCESS) で終える。
  - 省ける path (allowlist、SSoT は `src/shared/change-lane.ts` の `RELEASE_UPGRADE_SKIP_PREFIXES`): `docs/design/harness/`・`docs/test-design/`・`docs/plans/`・`docs/handover/`・`docs/archive/` の `*.md` だけ。これは `src/setup/distribution.ts` の `CLEAN_DENY_PREFIXES` (Pack へ出荷しない path) のうち文書の tree であり、`buildCleanDistributionPlan` が成果物から除外し、`src/setup/pack-build-inputs.ts` の build input にも入らない。`docs/reference/`・`dev/docs/process/`・`docs/skills/`・`docs/templates/`・`docs/governance/`、root の `README.md`・`CHANGELOG.md` は Pack の成果物または build input なので含めない。allowlist の各 prefix が出荷集合と build input の外にあることを `CANDIDATE-U-CIUPG-009` が検査し、どちらかが変わって重なったら Red になる。
  - 判定は同じ workflow の前段 job `release-upgrade-scope` (`ubuntu-latest`、依存の install なし) が PR の base と head の git diff から行い、出力 `run` を `true` / `false` にする。変更 0 件、diff を解けない、allowlist 外の path が 1 件でもある、pull_request 以外の event (main push・`workflow_dispatch`) は全て `true` (fail-close)。
  - `release-upgrade` job は `needs: release-upgrade-scope` を持ち、**job 単位の `if` を持たない** (2026-12-09 改訂、#2321 / #2435 の是正)。常に起動し、step を単位に省く。先頭の step は `if: needs.release-upgrade-scope.outputs.run != 'true'` で `release-upgrade: 版上げを省く (scope=docs-only, 判定 job=release-upgrade-scope)` を log と step summary に出し、残りの全 step は `if: needs.release-upgrade-scope.outputs.run == 'true'` とする。省いたときも job の結論は SUCCESS で、判定 (`release-upgrade-scope`) は log に残る。path filter (`paths` / `paths-ignore`) は引き続き使わない。
  - **job 単位の skip を使わない理由**: job の `if` による skip は結論が `SKIPPED` になるが、merge gate (`merge-gate-consumer.md` §2) は `SKIPPED` を `skipped` として fail-close で拒否する (`ci_skipped`)。#2435 の job 単位の `if` は文書だけの PR の `checksGreen` を false にし、`ut-tdd pr merge` が `state:verdict` で DENY する不具合を生んだ。gate は fail-close のまま変えず、workflow 側を SUCCESS で終える形にする。前段 job が失敗した場合は `release-upgrade` も `needs` により起動せず、run は失敗として見える。
  - **欠落 script の fail-safe**: 前段 job の step は、checkout した head に `dev/scripts/release-upgrade-scope.mjs` が無い (#2435 より古い branch) とき、script を実行せず `run=true` を出力する (失敗させず、版上げを省かない)。
  - canary.12 の出口の証跡 (main push の run) と `workflow_dispatch` には影響しない。`harness-check.yml` と集約 gate は変えない (`ci-unit-selection-design-lane.md` §5 の凍結の対象外)。
- canary.12 の出口の証跡は、release 対象 commit に対する main push の run とする。

**現行の asset の組み立て (CI 検証専用、2026-12-04)**

- **CI 検証専用で、asset は公開しない**。job が作る現行の 5 asset と、組み立てに使う Pack の clone・C1・C2・tag は runner の一時 directory にだけ置き、job の終了で捨てる。workflow に upload・publish・release の作成・`git push` の step を置かない。これを `CANDIDATE-U-CIUPG-007` の構造検査に含める。
- 手順は §8 の未決 2 の実測 (#2131) のとおり: 公開 Pack の clone → `distribution sync-pack --prune-local` → C1 (trailer `Source-Commit: <source の HEAD>`) → `distribution c2-manifest` → C2 と tag → `distribution package`。§5.1 の手順 3 は `package` を Pack の形の checkout の上で動かすため、PR head の source から Pack の形の tree を作る `sync-pack` を省けない。tag は使い捨ての `v0.2.0-canary.99` とし、公開しない。
- **私有 denylist と home の扱い**: `sync-pack` と `package` を動かす step に限り、環境変数で `HOME` と `USERPROFILE` を `$RUNNER_TEMP` 配下の directory に向け、そこに合成の privacy denylist (`.ut-tdd/privacy-denylist.txt`、最低 1 語) を置く。置くのは test と同じ helper (`dev/tests/support/privacy-denylist-home.ts` の `writeSyntheticPrivacyDenylist`) で、合成語はその中で連結して作るため、Pack の走査対象に自分で当たらない。workflow には denylist の path も語も書かない (`U-PRIVSCAN-016`)。これで、私有の denylist が CI に無いこと (§8 の未決 2 の前提 A) と、Linux の runner で repo が home 配下にあると `package` が拒否すること (前提 B、`src/cli/distribution.ts` の `pathWithin(homeDirectory, repoRoot)`) を、製品の guard を変えずに解く。免除のスイッチは作らず、secret も使わない (control 決定、#2066 のコメント。advisor `claude-fable-5-2` と合意)。
- 現行の identity は、C1 の `Source-Commit` が source の HEAD と一致し、asset の `release.source_revision` が C1 と一致することで確かめる (`CANDIDATE-U-CIUPG-006`。asset の `source_revision` は C1 の SHA であり、PR head の SHA ではない)。
- 最初の run で `HOME`・`USERPROFILE`・workspace・`RUNNER_TEMP` の位置と各段の所要時間を job summary に記録し、§8 の未決 2 の CI での所要時間の証跡にする。

## 6. 方式の決定 (advisor 相談、2026-11-30)

advisor `claude-fable-5-2` / decision `design` に、AC-084 の判定方法、CI job の構成、置き場を相談した。採択した点は次のとおり。

- **AC-084 の判定は静的と動的の二段** (案 B)。静的は全 command を網羅、動的は hook・gate・guard の代表を実起動する。sentinel は throw と marker の併用。陰性対照と generation の一致を必須にする。
- **CI の版上げは、PR head から作る現行 asset へ、canary.10 を起点にして上げる** (案 X)。現行を公開 Release にすると PR を検証しないため採らない。L12 の隔離 fixture (PR #2026) は canary.7 起点で出口の文言「canary.10 から」を満たさないため、fixture の形式と手順だけを再利用し、起点を canary.10 にする。
- **別 workflow、Linux と Windows、PR と main push** で走らせる。
- (2026-12-07 の追記) 起点は §5.4 の PO 決定で canary.14 に上げた。上の「起点を canary.10 にする」は当時の決定の記録である。

## 7. 実装の分割

契約 (本書と対の L7) → Red (`dev/tests/release-harness-development-red.test.ts`、`dev/tests/release-upgrade-ci-red.test.ts`、workflow の構造検査は `it.fails`) → 昇格 → Green の順。Green は、slice A (hook の切り替え) と slice B (workflow、pin の fixture) で PR を分けてよい。slice A の切り替えは §4.3 の前提 (a)(b) が満たされた後に行う。

## 8. 未決事項

1. (解決、PO 決定) 公開から 14 日未満の版の扱い: 上の §5.2 のとおり、例外承認なしで進める。
2. **現行の 5 asset を CI で作る手段** (実測済み 2026-12-04、#2131。手段は確定、CI での所要時間と 2 つの前提は未解決): `distribution package` は cwd を Pack の checkout として動き、tag の commit (C2) が `release/` だけを変える形を要求する。PR head の source から作る手段は、`docs/reference/pack-release-runbook.md` §3〜§5 と同じ列を一時 directory の上で自動化することに決まる。

   | 手順 | コマンド | 実測 (秒) |
   | --- | --- | --- |
   | source の依存 | `npm ci --ignore-scripts` | 71 |
   | Pack の取得 | 公開 Pack の `git clone` (C2 の `--previous` に Pack main の `release/manifest.yaml` が要るため省けない) | 15 |
   | Pack の形へ反映 | `distribution sync-pack --repo-dir <Pack> --tag <tag> --prune-local` | 48 |
   | C1 | `git add` と commit (trailer `Source-Commit: <PR head の SHA>`、`dev/scripts/ut-tdd` と `dev/scripts/git-hooks/pre-push` に `update-index --chmod=+x`) | 6 |
   | C2 | `distribution c2-manifest --c1 <C1> --tag <tag> --previous <Pack main>` と commit、tag | 23 |
   | 5 asset | `distribution package --tag <tag> --out <dir>` (内部で tag source の `npm ci` とビルドを含む) | 113 |
   | 合計 | | 約 276 (約 4.6 分) |

   - 測定条件: Windows 11 のローカル (12 論理 core、npm cache 温、ネットワーク有り)、source は origin/main `7b940008`、tag は使い捨ての `v0.2.0-canary.99`。5 asset は全て生成され (`.tar.gz` 約 14 MB、`.consumer-runtime.json` 約 22 MB、`.ut-tdd.mjs` 約 15 MB)、終了符号 0。**CI runner での実測** (2026-12-08、`release-upgrade.yml` の既存の成功 run 12 件の集計、新規 trigger なし、中央値 (最小–最大)、秒): 現行の 5 asset を作る step (clone + `sync-pack` + C1/C2 + `package`) は Linux 17 (12–20)、Windows 24 (17–26)。job 全体は Linux 42 (29–50)、Windows 75 (61–80) で、起点の取得・導入、版上げ、検査を含む。ローカル (約 276 秒) より大幅に短く、運用上の値は CI の数値とする。job は timeout 60 分に対して十分短く、trigger の見直しを PO 判断に上げる必要は見当たらない (許容値は本書で未定義のため、判断は control に委ねる)。
   - **前提 A (解決、§5.3。control 決定 2026-12-04): 私有の denylist が CI に無い。** 当初の記録: `sync-pack` / `package` は `~/.ut-tdd/privacy-denylist.txt` が無いと書き出しの前に止まる (実測: HOME を空にして実行し `privacy-denylist-unavailable` / `absent`、`ok:false`)。denylist は repo・環境変数・引数に置かない契約 (`privacy-scan.md` §4) で、§5.2 は追加の secret を使わない。CI の runner に denylist を渡す経路は契約に無い。選択肢は、(i) 空でない最小の denylist を runner 上で生成する (検査の意味が変わる)、(ii) denylist の検査を CI の組み立てだけ免除する mode を足す、(iii) secret で渡す (§5.2 の改訂)。いずれも privacy / secret の高影響境界に触れるため、本書では選ばない。
   - **前提 B (解決、§5.3。CI 実測 2026-12-08、既存 run): `package` は repo が home 配下だと拒否する** (`consumer runtime producer workdir is user-home scoped`、`src/cli/distribution.ts` の `pathWithin(homeDirectory, repoRoot)`)。CI の実測では、GitHub-hosted の Linux runner の workspace は `/home/runner/work/...` で home の下にあり、Windows runner の workspace は `D:/a/...` で home の外にある。`release-upgrade.yml` の asset 作成 step は HOME と USERPROFILE を `$RUNNER_TEMP` 配下へ向けるため、Pack の checkout (`$RUNNER_TEMP/ciupg/pack`) は home の外になり、Linux / Windows とも `package` が成功した (回避を CI で確認)。製品の guard は変えていない。
   - **`CANDIDATE-U-CIUPG-006` への含意** (解決、#2169): 作られた asset の `source_revision` は Pack の C1 の SHA であり、PR head の SHA ではない。PR head の SHA は C1 の `Source-Commit` trailer にある。006 の oracle は、C1 の trailer が PR head の SHA と一致し、かつ asset の `source_revision` がその C1 の SHA と一致する、という対応で判定する (L7 §5 を改訂済み)。
   - 後始末: 測定で作った Pack の clone と tag、出力 directory は一時物で、repo には何も残していない。
3. (解決、PO 決定) この repo の hook の切り替えと静的検査の適用は、#961 の完了後の版に回す (§4.0)。
5. active pointer の欠落・破損 (launcher は存在) のときの拒否の方式: 現行の bootstrap は launcher の符号 (78) を透過し、Claude で block にならない可能性がある (§4.2)。実測して、bootstrap の符号の写像を変える設計判断が要る。決まるまで `CANDIDATE-U-RELDEV-005` の (b) は Red のままとする。
4. Codex の launcher 欠落時の拒否の方式: 未測定。Red の段階で実測し、fail-close できる方式を決めるまで、Codex では fail-close を契約にしない。

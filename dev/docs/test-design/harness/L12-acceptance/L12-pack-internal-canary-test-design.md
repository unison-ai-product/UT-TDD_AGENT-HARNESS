---
artifact_type: test_design
layer: L12
executed_at_layer: L12
status: draft
plan_id: PLAN-L7-531-pack-internal-canary-smoke
github_issue_id: 418
---

# Pack-only internal canary 境界テスト設計

## 1. 位置付けと責務境界

本書は `PLAN-L7-531-pack-internal-canary-smoke` と
`PLAN-REVERSE-531-pack-internal-canary-smoke-backfill` 専用の pair artifact である。
Issue #418 のうち、Bun の到達面、Memory/notification 実装、Pack の remote
publication、`PLAN-L7-628` の producer / installer semantics を所有しない、clean Pack
fixture の境界検証を定義する。consumer隔離と source非依存の契約は `PLAN-L6-101` を正本として
再利用し、canary の release asset 集合・schema・installer 契約は confirmed `PLAN-L7-628`
§3/§4/§6 を正本として再利用する。既存の `CANDIDATE-PACKISO-*` / `U-PACKISO-*` /
`CANDIDATE-U-PACKRT-*` (`PLAN-L7-628` 所有) を再採番・再所有しない。

§3 の Candidate 001..004 は Codex worker の先行作業を採用し、005..010 は `PLAN-L7-531` §3 の
受入契約 (2026-09-28 改訂、`PLAN-L7-628` 接合) に合わせて追補・改訂した。旧版の 005..007 は
`v0.2.0-canary.1` の exact 2 asset 契約を前提にしていたが、`PLAN-L7-628` により
`v0.2.0-canary.2` 以降の exact 5 asset + anchor 契約へ置換されたため、005・006 の Red fixture/Green
oracle を差し替え、008..010 を新設した。009 の publish 記録照合 (`PLAN-L7-531` §3.4) と 010 の
guard hook 観測 (同 §3.5) は、`PLAN-L7-628` §5.7 / §6.2 手順 7 が本 PLAN に明示的に割り当てた。
producer (`src/cli/distribution.ts`) と installer (`src/setup/consumer-runtime-release.ts`、
`setup --consumer-runtime-release`、external anchor check) は PR-1 / PR-2 (#726) として main に着地済み。
第2層 runner は確定済み installer 契約を呼ぶだけで、その semantics を再実装しない。

既存の `dev/tests/distribution-acceptance.test.ts` は clean artifact の materialize、Node/npm
install、setup、doctor、typecheck を検証している。本書の専用テストはその実装を置き換えず、
次の未接続の受入証跡だけを追加する。

- clean artifact の明示 inventory(product/parts/skills と authoring template を含む)
- source repository、source worktree、local Pack checkout の path 非混入
- source 外の temporary consumer root だけを実行の対象とすること
- source/worktree/local Pack checkoutを参照しない再起動相当の wrapper smoke
- `PLAN-L7-628` の 5 asset Release からの Release-assets-only install (anchor 照合込み) の
  clean fixture E2E

## 2. 非スコープ

- Bun executable/install/download/invocation のゼロ証明 (`PLAN-L7-522` / `PLAN-L7-527` の trace oracle)
- Bun-free sealed consumer runtime の実行接続 (`PLAN-L7-516` の正規 setup 経路を利用)
- Memory root、provider wake、通知 custody(#424/#528)
- Pack repositoryへのcommit、tag、Release、channel pointer、GitHub API mutation(#414/#466)。
  canary 公開そのものは受入ではなく公開の外向き操作 (runbook の所管、L6 `human-free-acceptance.md` §7.2) であり、本書のテストは代替しない
- `PLAN-L7-628` の producer / installer 内部 semantics (asset schema、自己 digest 照合、
  identity 導出、冪等性、anchor digest の生成規則と信頼根の置き場所) の再定義・再実装
  (`CANDIDATE-U-PACKRT-*` が所有)。例外は
  `PLAN-L7-628` が明示的に割り当てた publish 記録の様式 (`PLAN-L7-531` §3.4) と guard / setup smoke
  の E2E 観測 (同 §3.5) だけである
- `PLAN-L7-628` PR-2 (installer、#726) の実装そのもの。本書は installer の実装を代替しない
- Product A/B の異version、upgrade、rollback、stable昇格(#364後続)

上記は前提の契約としてのみ参照し、今回のテストがGreenであることをそれらの完了証跡へ
読み替えない。第2層の実受入 run は canary.2 の公開後だけに行う (公開の判断は runbook の所管)。

## 3. Candidate oracle

| Candidate | 層 | Red fixture | Green oracle |
| --- | --- | --- | --- |
| `CANDIDATE-ST-PACKCANARY-001` | 第 1 層 | clean distribution planへ source-only path、absolute path、source/worktree/local Pack checkout pathを混入 | artifact pathが相対かつ明示inventory内だけで、source-only の path は出荷集合へ到達しない |
| `CANDIDATE-ST-PACKCANARY-002` | 第 1 層 | design/state/promptまたは skills の一つをmaterialized entryから欠落・重複させる | authoring inventoryが欠落・重複をfail-closeし、skills baselineと3つのauthoring artifact (`L7-pack-authoring-template-scope-test-design.md` の必須 artifact 表と同じ集合。PLAN の雛形は `plan-mechanism-retirement.md` §6 で退役) を各1回検査する。PLAN の雛形 (`docs/templates/plan/**`) が materialized entry に現れたら、欠落・重複と同じく fail-close する |
| `CANDIDATE-ST-PACKCANARY-003` | 第 1 層 | Pack rootをmaterializeして別Product rootへ正式setupし、Pack root/source/worktreeを撤去して別cwdから起動 | 正式setup経路が生成したsealed consumer runtimeだけで起動し、外部参照時はtyped deny。現行setupがfallbackを残す場合はRed |
| `CANDIDATE-ST-PACKCANARY-004` | 第 1 層 | 実Packを別Product rootへsetupし、setup元Pack rootを生成wrapper/configから利用不能にする | generated wrapper/config、command output、runtime stateにsetup元の絶対path参照が0 |
| `CANDIDATE-ST-PACKCANARY-005` | 第 2 層 (runner 照合は PR-2 CI で offline 固定) | 取得した 5 asset のいずれか 1 件を 1 byte 変異 / size 変更。(a) `<tag>.tar.gz` / `<tag>.tar.gz.sha256`、(b) `<tag>.ut-tdd.mjs` / `<tag>.consumer-runtime.json`、(c) `<tag>.consumer.sha256`。(d) release-dir は真正のまま、publish 記録 (`PLAN-L7-531` §3.4) の 6 値 (5 asset の sha256 と anchor) のいずれか 1 値について producer 値か独立再計算値を欠落させる、または 2 値を不一致にする | (a) installer は tar.gz を照合しないため、runner が publish 記録 (`PLAN-L7-531` §3.4) の sha256 との不一致で installer 起動前に deny。(b) runner 照合で deny。runner 照合を外した対照では `PLAN-L7-628` §6.2 手順 1 が deny。(c) 手順 0 の `consumer_runtime_anchor_mismatch`。(d) runner が installer 起動前に deny。いずれも consumer root write 0。runner が照合を installer に丸投げする mutation は (a) で、producer 値だけを読み独立再計算値の有無・一致を検査しない mutation は (d) で Red |
| `CANDIDATE-ST-PACKCANARY-006` | 第 1 層 (runner の tag 解決ロジック) / 第 2 層 (実 Release 再観測) | legacy 3 asset 形式の `v0.1.4`、3 asset (`.manifest.json` 付き) の `v0.2.0-canary.1`、`latest` / prefix / semver range による tag 解決、`PLAN-L7-628` §3 の 5 asset のいずれかの欠落・余剰・別名 | runner が exact 5 asset かつ tag exact match 以外を installer 起動前に typed deny する。tag 解決を prefix / latest にする mutation、集合検査を部分集合一致にする mutation が Red。installer 側の集合検査 (`CANDIDATE-U-PACKRT-008`) は再所有しない |
| `CANDIDATE-ST-PACKCANARY-007` | 第 1 層 | 実 producer 出力 (fixture tag) を実 installer で install し、source・Pack checkout・producer 一時 root・`<release-dir>` を削除、別 process・別 cwd・環境変数 clear で wrapper を再起動し、`bun` を PATH 上に置く | `doctor --setup-smoke`、設計文書の雛形の配置と frontmatter の確認 (`issue:` を持つ設計文書の雛形を consumer に置き、`issue:` が正の整数で `plan:` が無いことを確かめる。`plan-mechanism-retirement.md` §6 の canary の行)、db rebuild、doctor、review smoke が同一 sealed generation で再現し、Bun invocation trace 0。`plan draft` / `plan lint` を呼ぶ手順が残っていれば Red。compiled ESM が `--help` 以外の subcommand で source path・未 bundle module を実行時解決する退行は Red (`CANDIDATE-U-PACKRT-005` は `--help` までしか起動しない) |
| `CANDIDATE-ST-PACKCANARY-008` | 第 2 層 | 実際にダウンロードした `v0.2.0-canary.2` の 5 asset に対し `--expected-consumer-digest` を未指定・形式違反 (`sha256:` 桁数不足等)・publish 記録と異なる値にして installer コマンドを実行する | 公開 bundle の `PLAN-L7-628` §6.2 手順 0 が `consumer_runtime_anchor_mismatch` として deny し、consumer root へ 1 byte も書かれない。殺す mutation は「公開 bundle が anchor 照合を欠く / 未指定で install を通す」であり、`CANDIDATE-U-PACKRT-007(d)` (source build 対象) を代替しない |
| `CANDIDATE-ST-PACKCANARY-009` | PR-2 CI (offline) | (a) runner の installer 呼び出しを `--consumer-runtime-input` (source-CLI helper `dev/tests/support/pack-consumer-runtime.ts` と同じ経路) に差し替える、(b) runner が anchor を publish 記録ではなく `<release-dir>` の `.consumer.sha256` から再計算する、(c) 受入記録の tag が fixture tag など exact `v0.2.0-canary.2` 以外 | runner を offline で呼ぶ。(b) の対照の fixture は、`.ut-tdd.mjs` を実行意味を変えない形 (末尾へのコメント 1 行追記等) で改変し `.consumer.sha256` を整合的に書き換えた偽造 release-dir と、5 asset の sha256 entry (producer 値・独立再計算値とも) を偽造 release-dir に合わせ `consumer_anchor_digest` (2 値とも) だけを真正 fixture の anchor に固定した記録である。asset 照合・exact 5 件・tag exact・2 値一致の guard はすべて通り、結果を分けるのは anchor の出所だけになる。正しい runner は spawn 引数の `--expected-consumer-digest` に記録の anchor を渡し、手順 0 の `consumer_runtime_anchor_mismatch` で deny・consumer root write 0。anchor を偽造 release-dir から再計算する mutant は手順 0〜2 を通過して deny されず、観測点 (spawn 引数の anchor 値と deny 有無) の結果が反転する ((b) が Red)。runner が anchor と `.consumer.sha256` entry の相互照合を持つ場合は、005(b) と同じく相互照合を外した対照で実行する。spawn 引数に `--consumer-runtime-release` があり `--consumer-runtime-input` が無いことを assert ((a) が Red)。tag が exact でなければ受入記録を生成しない ((c) が Red) |
| `CANDIDATE-ST-PACKCANARY-010` | 第 1 層 / 第 2 層 | 撤去・別 shell 後の fixture で、生成 `.claude/settings.json` / `.codex/hooks.json` の PreToolUse work-guard command を登録文字列のまま合成 payload で実行する。変異: (a) 正常系も block する (canary.1 実測の全編集 block と同型)、(b) command が撤去済み path・存在しない launcher を指し hook 失敗が非 block で素通りする、(c) 禁止系を通す | 正常系 payload は通過、禁止系 payload は各 runtime の block 規約どおり block。(a)(b)(c) はいずれも Red。hook の schema・内容 (`PLAN-L7-668` 等) は再所有しない |
| `CANDIDATE-ST-PACKCANARY-015` | 第 2 層 (agent 確認経路 E2E、`PLAN-L7-531` §3.6) | control が選んだ公開済み exact tag と一致しない tag (prefix / `latest` / fake tag)、5 asset の 1 byte 変異・欠落・余剰、publish 記録の asset / consumer anchor digest 2 値の不一致 | runner が引数の `--tag` を当該公開 Release の canonical publish comment / record、canonical Release URL、tag 由来の exact 5 asset、独立記録 digest / consumer anchor に束縛し、installer 起動前に拒否する。consumer root write 0。v0.2.0-canary.7 / #946 の既存結果はその版の履歴証跡として維持し、現行 tag の決め打ち根拠にはしない |
| `CANDIDATE-ST-PACKCANARY-016` | 第 2 層 | subject を closed stub・手書き文書・source helper 出力で作る、または baseline と subject を同一 commit にする | subject は `ut-tdd vmodel template` 配送のテンプレートから実エージェント (Claude または Codex) が書き、baseline (functional / screen 等) は subject より前の別 commit。provider・model・実 invocation の記録を欠く場合は証跡として受け付けない |
| `CANDIDATE-ST-PACKCANARY-017` | 第 2 層 | 正しく書いた L1 business-requirements subject の commit に対して `G1` を実行する (Red 対照: subject を空にする) | `G1` が `applicable:true` かつ `passed:true` で、`could not run` を含まない。空 subject は `passed:false` |
| `CANDIDATE-ST-PACKCANARY-018` | 第 2 層 | positive の子 commit として、consumer の必須 core 文書 `docs/design/L1-requirements/functional-requirements.md` を除いた別 revision を作り `G1` を実行する | `G1` が `applicable:true` / `passed:false` で、messages に `missing_core_doc:DOC-L1-REQUIREMENTS` を含み、business-requirements を含まない。positive subject は変異させない。consumer の G1 は business-requirements を読まず、`vmodel-document-catalog.md` §1 の core 行だけを読む (`consumer-trace-gates.md` §、U-RCDEV-027) |
| `CANDIDATE-ST-PACKCANARY-019` | 第 2 層 | 実 subject (path + content digest + revision) への非著者 canonical review。Red: 同族 verdict、closed-stub receipt、別 revision / 別 digest を指す receipt、手書き confirmed 証跡、Remote-WSL 接続、sshd の非 loopback listen、受入専用鍵対以外の鍵・host credential の持込、host 側 VS Code Server / Claude 拡張、または対象プロセス外からの entrypoint 値申告 | receipt が request の exact revision (commit / blob oid) と content digest に一致し、author と reviewer の provider が異なる。同族 verdict は `same_family_reviewer` で拒否される。review の custody・authority・隔離条件は `PLAN-L7-531` §3.6.9 で凍結済み: author=codex / reviewer=claude、PO 作成済みの専用 consumer repository `unison-ai-product/ut-tdd-consumer-canary` の既存 PR (head = positive の subject commit、実行中の repository 新規作成・stub・source repository の PR 代用なし、PR 番号は実行前に記録)、custody 正本は consumer の canonical project root `.ut-tdd/review/{requests,receipts,verdicts}`、経路は `review live-dispatch` → `review live-consume` → `claude --role blind-reviewer`、subject は blob oid と SHA-256 の再計算で request と join (receipt の文書 digest 欄を仮定しない)、PR コメントは専用 repository のみで merge しない、Windows / Linux の両 evidence。Linux evidence では専用 distro の sshd 有効設定と socket が `127.0.0.1` のみであること、Remote-SSH 接続、受入専用に新規作成した鍵対の公開鍵のみの配置、distro 内 VS Code Server と Claude 拡張の稼働、該当拡張プロセスの環境から実測した `CLAUDE_CODE_ENTRYPOINT=claude-vscode` を確認する。Red に「source repository / Pack repository の PR を対象にする」「実行中に repository を作る」「verdict / receipt が consumer root 以外にある」を加える。network / 認証の例外は AT-DIST-003 の実 provider 段階に限り (PO 決定: PR #812 comment 5929420300)、AT-DIST-002 には適用しない。Remote-SSH 接続への変更は PO 決定 #418 comment 6036338735 (2026-10-07)、初回隔離条件は #418 comment 6032687564 (2026-10-07) を維持 |
| `CANDIDATE-ST-PACKCANARY-020` | 第 1 層 | `dev/scripts/pack-canary-acceptance.mjs` の `node:child_process` 呼び出しを検査し、Green となる直接呼び出しから `windowsHide: true` を 1 件除く。named import、namespace import/property call、dynamic `import()`、`createRequire` で解決する呼び出しを対象に含める。実 runner の現行4形は (1) `input.run ?? ((binary, args, options) => spawnSync(binary, args, options))` の options passthrough、(2) `run = input.run ?? ((binary, args, options) => spawnSync(binary, args, { cwd: options.cwd, encoding: "utf8", windowsHide: true, env: options.env ?? process.env, timeout: options.timeout ?? 300_000 }))` の literal call、(3) `const run = deps.spawnSync ?? spawnSync` による関数束縛の fallback capture と `run(...)`、(4) `run = spawnSync` の default argument と `run(...)`。 | owner 側 offline test は child-process function を解決した各 invocation を一意に判定する。直接の imported/resolved function call は API の options 引数が object literal で、spread / computed property をソース順に適用した最終 `windowsHide` 値が literal `true` の場合だけ Green とする (`{ ...options, windowsHide: true }` / `{ ["windowsHide"]: true }` は Green、`{ windowsHide: true, ...options }`、最終 `windowsHide` 値を不明にする後続 spread / 動的 computed key、または `windowsHide` property の非 literal 値は Red)。`env` / `timeout` など無関係な option 値はこの判定対象にしない。関数束縛自体を local alias に代入する、default argument に置く、または imported child-process binding を dependency fallback / port へ渡して呼び出しを間接化する形は Red。options 変数の passthrough も Red。namespace / dynamic import / `createRequire` を通る呼び出しを静的に解決できない場合も Red とし、検査から黙って除外しない。これは imported child-process function binding の escape / forwarding を対象とし、一般の injected runner test port 自体は禁止しない。現行形の判定は (1) Red、(2) literal 最終値が `true` の直接 call なので Green、(3) Red、(4) Red と固定する。|

| 受入行 | 前提の fixture | 判定・証跡 |
| --- | --- | --- |
| `AT-DIST-002` | 公開済み exact `v0.2.0-canary.2` の5 asset、#418 publish記録、外部anchor、sourceを含まないWindows/Linuxのclean consumer | runnerがasset bytesとanchorを照合し、別process/cwd/envでPLAN・DB・doctor・review・hookを再現。Bun invocationとsource path参照は0。Linux/Windows実runとpublish記録への束縛が揃うまで未達とする |
| `AT-DIST-003` | control が選んだ公開済み exact tag (`--tag`; target `v0.2.0-canary.11` は canonical publication record が出た後に使用)、その canonical publish comment / record、canonical Release URL と exact 5 assets、記録内の独立 SHA-256 / consumer anchor、source を含まない clean consumer、実エージェントが書いた L1 subject | §3.6 の collector contract と 015〜019 を同一 tag で通す: install / verify / evidence の tag が一致し、G1 positive/negative と実 subject の非著者 review receipt が exact revision に束縛される。AT-DIST-002 と別行で互いに代替しない。実 run・非著者 receipt が揃うまで未達。Linux は §3.6.9 の専用 WSL2 条件を用い、実 provider review の段階だけ provider / 専用 consumer repository 通信と明示済み distro setup 通信を許す。Remote-SSH は distro 内 sshd の `127.0.0.1` のみへ接続し、受入専用鍵対の公開鍵のみを distro に配置する。VS Code Server と Claude 拡張は distro 側で動き、該当 Claude 拡張プロセスの実環境から `CLAUDE_CODE_ENTRYPOINT=claude-vscode` を測定する。AT-DIST-002 へは波及しない |

v0.2.0-canary.7 / #946 は過去の AT-DIST-003 証跡として保持する。現在選定した公開 tag で AT-DIST-003 (015〜019) は全件再検査する。AT-835-008 も当該 control 指定 tag で再実行し、canary.7 の既存 PASS を新しい tag へ自動再利用しない。既存 AT の再利用候補は、
Pack producer/operator の canonical C1 を使った
`git diff --name-status --no-renames <C6-C1> <C7-C1> -- src/runtime/ src/cli.ts docs/templates/adapter/.claude/settings.json src/setup/templates.ts`
が両 commit の存在・到達性確認後に exit 0 / 空出力の場合だけ再利用できる。差分があれば自動再利用を拒否し、
影響する AT のみを再検査する。C6/C7 の canonical C1 をそれぞれの公開記録へ束縛し、実受入証拠が存在しなければ空 diff でも再利用 / PASS を作らない。canary.7 以前の履歴は保持する。

Candidate は pair-freeze 時点の設計候補である。PR-1 の第 1 層では、同番号の
`U-ST-PACKCANARY-001..004`、`U-ST-PACKCANARY-006` (unit)、
`U-ST-PACKCANARY-007`、`U-ST-PACKCANARY-010` へ 1:1 に昇格する。
所有テストは `dev/tests/pack-internal-canary-boundary.test.ts` であり、001 / 002 / 006 は
独立した負系、003 / 004 / 007 / 010 は source と setup 元の削除後に実 Pack 導入から
review receipt / merge gate / 登録済み hook まで通す一つの破壊的 E2E で観測する。
005・006 (実 Release 受入)・008・009・010 (第 2 層) は PR-2 まで Candidate のまま保持し、
第 1 層 Green を公開 asset の受入証拠へ読み替えない。
`CANDIDATE-ST-PACKCANARY-020` は PR-1 第 1 層の runner callsite oracle
`U-ST-PACKCANARY-020` として昇格し、所有テストは `dev/tests/pack-canary-acceptance.test.ts` とする。

### PR-1 第 1 層へ昇格した oracle

| Oracle ID | Red fixture と独立観測点 | 所有テスト |
| --- | --- | --- |
| `U-ST-PACKCANARY-001` | source-only / absolute path の混入でも出荷inventoryに到達しない | `dev/tests/pack-internal-canary-boundary.test.ts` |
| `U-ST-PACKCANARY-002` | skills / authoring template の欠落と重複を別々に拒否する | `dev/tests/pack-internal-canary-boundary.test.ts` |
| `U-ST-PACKCANARY-003` | sourceとsetup元撤去後、別cwdからsealed wrapperで起動する | `dev/tests/pack-internal-canary-boundary.test.ts` |
| `U-ST-PACKCANARY-004` | wrapper / config / runtime stateにsetup元絶対path参照が0。`active.json` にJSONエスケープされたWindows絶対pathを混入する単独変異も検出 | `dev/tests/pack-internal-canary-boundary.test.ts` |
| `U-ST-PACKCANARY-006` | unit境界とPR-2 runnerの双方でexact tag以外、5 assetの欠落・余剰・別名を拒否し、runner側は`setup` spawn 0を観測する | `dev/tests/pack-internal-canary-boundary.test.ts`、`dev/tests/pack-canary-acceptance.test.ts` |
| `U-ST-PACKCANARY-007` | 別process/cwd/envでPLAN・DB・doctor・reviewを再現しBun trace 0 | `dev/tests/pack-internal-canary-boundary.test.ts` |
| `U-ST-PACKCANARY-010` | 登録済みhookの正常系 exit 0・禁止系 block exit 2・launcher欠落の非block失敗 exit 1 を区別する。生成登録を欠落pathへ変える変異は正常系の exact exit 0 でRed | `dev/tests/pack-internal-canary-boundary.test.ts` |
| `U-ST-PACKCANARY-020` | Pack acceptance runner の `child_process` invocation 解決と options 順序を検査する。現行4形のうち passthrough / alias fallback / default argument は Red、literal `windowsHide: true` の直接呼出しは Green。named / namespace / dynamic import / `createRequire` の解決も owner test で固定する | `dev/tests/pack-canary-acceptance.test.ts` |

### PR-2 公開 Release 接合 oracle

PR-2 は既存 `U-ST-PACKCANARY-003/007/010` の full offline closure を再実装しない。公開 Release 固有の
差分 (Issue #418 コメントの publish record 写し、Release の exact 5 byte、外部 anchor の渡し方) を
`dev/tests/pack-canary-acceptance.test.ts` で検証し、実受入は `dev/scripts/pack-canary-acceptance.mjs` を
使う。publish record の canonical source は source repo の #418 コメントであり、JSON 写しとコメントの
一致は runner が自己証明できない。実受入 evidence にはコメント URL と record JSON SHA-256 を残し、
Codex 著を受け取る Claude 族の non-author reviewer がコメント本文との一致と、公開 Release からの
digest 再計算を独立に確認する。

| Oracle | Red / 独立観測点 | Green |
| --- | --- | --- |
| `U-ST-PACKCANARY-005` | 実 producer fixture の 5 asset を1 byte変異、またはpublish記録のproducer値・独立値を欠落/不一致にして `setup` spawn 0とconsumer root write 0を観測 | runnerが全assetのsha256と記録の2値一致をinstallerより先に検証する |
| `U-ST-PACKCANARY-008` | 改変bundle側の5 asset digestを整合させ、publish記録のanchorだけ真正値に固定してinstallerのtyped denyとwrite 0を観測 | `--expected-consumer-digest`に記録のanchorを渡し、`consumer_runtime_anchor_mismatch`で拒否する |
| `U-ST-PACKCANARY-009` | source helper経路への差替え、release-dirからのanchor再計算、fixture tagの受入記録混入をそれぞれ観測する | `--consumer-runtime-release`のみ、記録anchorのみ、公開受入tagはcanary.2のみを許す |
| `U-ST-PACKCANARY-011` | PR-2 runnerの登録済みhookを正常系・禁止系payloadで単独実行 | Codex/Claudeのallowとblockを区別する。PR-1の`U-ST-PACKCANARY-010`のE2E所有は変更しない |
| `U-ST-PACKCANARY-012` | consumer stateへ撤去済みsource pathを混入 | runnerのpath監査が拒否する |
| `U-ST-PACKCANARY-013` | closed review stubから外向きGitHub操作を試みる | 実review/mergeと混同せず外向き操作0を観測する |
| `U-ST-PACKCANARY-014` | 再起動証跡のconsumer rootまたは撤去済みrelease rootを変異 | 証跡のroot束縛不一致を拒否する |

### AT-DIST-003 collector の offline implementation oracles (Candidate 未昇格)

AT-DIST-003 は公開後の canary を受け入れる経路であり、control 指定の `--tag` とその tag に対応する公開記録で対象版を選ぶ。control comments #1078/7307015031 と correction /7307021331 が定める target は `v0.2.0-canary.11` だが、canonical publication record が利用可能になるまで受入は実行可能扱いにしない。canary.11 の公開前後に行う hosted prerelease orchestration、workflow dispatch、provider secret の配置・利用はこの collector 契約の対象外とし、後続の #961 で設計する。AT-DIST-002 の isolated standard lane は引き続き exact `v0.2.0-canary.2` と #418 record を使う。

`v0.2.0-canary.7` / Issue #946 の公開記録と受入例は、その版について採取された有効な履歴証跡として保持する。これは現在の tag を canary.7 に固定する根拠ではない。2026-10-07 の canary.5 / canary.6 契約と #888 を含む失敗履歴も履歴として残し、現行 collector 契約は下表の `U-ST-PACKCANARY-015` とする。

次の `U-ST-PACKCANARY-015..019` は、第 2 層 collector の validator / wiring を offline fixture で検査する実装 oracle である。
同番号の `CANDIDATE-ST-PACKCANARY-015..019` が要求する実 provider、公開 Release からの実 bytes、canonical custody、
専用 consumer PR に対する受入を昇格・代替しない。mock adapter と structural join は AT-DIST-003 実 run の証跡ではない。

| Oracle ID | 所有 test (`dev/tests/pack-canary-acceptance.test.ts`) | この oracle が保証する範囲 (実 provider / AT-DIST-003 acceptance は対象外) |
| --- | --- | --- |
| `U-ST-PACKCANARY-015` | 既存 owner test を改訂し、exact selected tag の正例、caller JSON だけで作った未公開 fake tag、tag / Release URL / manifest asset の取り違え、asset または consumer-anchor digest mismatch、install → verify → evidence の tag 変異を個別に観測する。標準 lane の canary.2 は既存の別 test で維持する | AT-DIST-003 collector は明示 `--tag` を受入 target とし、同じ値を publish-record validation、Release URL、tag 由来の exact 5 asset 名、installer invocation、install evidence、verify evidence に通す。canonical record の全 asset pair (`producer_sha256` / `independent_sha256`) と実 asset bytes の再計算値、consumer anchor pair と installer へ渡す anchor を全件照合し、欠落・余剰・別名・1 byte 変異・不一致は installer 起動前かつ consumer-root write 0 で拒否する。fake tag の記録 JSON が `--tag` と内部整合しても、それだけでは公開 provenance にならない。正例は control が識別した canonical public comment の record copy を使い、comment URL と copy の SHA-256 を evidence に記録する。owner test は canonical input tuple を argv から独立に与え、caller が作った synthetic JSON / comment URL で自分自身を正規と認める変異を拒否する。offline oracle は comment の GitHub 上の存在・本文をネットワークなしに証明しない。受入を published と呼ぶ前に、非著者 reviewer が canonical comment (tag、URL、5 asset、manifest、digest pair、anchor) と record copy の SHA-256 / 内容を照合する。既存 v0.2.0-canary.7 / #946 test data は historical regression case として残す。standard AT-DIST-002 の canary.2 / #418 lane は不変 |
| `U-ST-PACKCANARY-016` | `U-ST-PACKCANARY-016: rejects missing or non-agent authoring provenance`; `U-ST-PACKCANARY-016: rejects prefixed github.com repository identity`; `U-ST-PACKCANARY-016: routes authoring through registered se role and rejects worker`; `U-ST-PACKCANARY-016..018: mock adapter exercises consumer CLI wiring (not provider evidence)` | provenance / canonical repository identity validator の fail-close、production delegation routing の se 正系・worker 否定系、mock での normal consumer CLI 呼出し順。Codex provider 実 invocation は証明しない |
| `U-ST-PACKCANARY-017` | `U-ST-PACKCANARY-017: rejects a non-applicable, failed, or could-not-run G1 positive`; `U-ST-PACKCANARY-016..018: mock adapter exercises consumer CLI wiring (not provider evidence)` | positive G1 evidence shape の拒否条件と mock の CLI wiring。実 subject の G1 pass は証明しない |
| `U-ST-PACKCANARY-018` | `U-ST-PACKCANARY-018: rejects same-revision or unnamed-slot G1 negative`; `U-ST-PACKCANARY-016..018: mock adapter exercises consumer CLI wiring (not provider evidence)` | negative G1 evidence shape の拒否条件と mock の CLI wiring。実 subject の別 child revision に対する G1 fail は証明しない |
| `U-ST-PACKCANARY-019` | `U-ST-PACKCANARY-019: rejects same-family, wrong-head, or noncanonical review receipts`; `U-ST-PACKCANARY-015..019: offline structural join accepts a complete fixture (not an AT-DIST-003 run)` | canonical join validator の offline positive / negative shape。live review、実 provider、既存専用 consumer PR、canonical custody の受入を証明しない |

#### Collector の引数と証跡

AT-DIST-003 install は既存引数を使い、対象 release tag を明示する。

```text
node dev/scripts/pack-canary-acceptance.mjs --phase install --tag <published-tag> --record <record-copy.json> --comment-url <canonical-publish-comment-url> --release-dir <exact-release-dir> --consumer-root <empty-temp-dir> --evidence <evidence.json>
```

`--tag` は `vMAJOR.MINOR.PATCH-canary.N` 形式の公開 canary tag を指定し、文字列として exact match する。prefix、`latest`、semver range、暗黙 default、fixture tag から解決しない。collector は tag を expected publish-record tag とし、canonical Release URL、tag から作る exact 5 asset 名 (`.tar.gz`, `.tar.gz.sha256`, `.ut-tdd.mjs`, `.consumer-runtime.json` manifest, `.consumer.sha256`)、publish record の全 asset SHA-256 pair、実 asset bytes の独立再計算値、consumer-anchor pair を照合する。`--expected-consumer-digest` には record の producer / independent が一致した anchor を渡す。どれかの照合が失敗した場合は setup を spawn せず、consumer root を空のままにする。

clean-restart verify は同じ `--tag` を明示して `--evidence` を読む。evidence の `tag`、`release_url`、`source_publish_comment_url`、`publish_record_sha256`、`asset_sha256`、`consumer_anchor_digest` を install の記録から保ち、別 tag を指定した verify は証跡を受け入れない。現行 CLI の `--evidence` JSON が install / verify の証跡先であり、独立した report phase は追加しない。owner test は install の captured spawn argv と evidence を確認し、verify に同じ tag を渡す正例、異なる tag を渡す負例を置く。

collector は installer を起動する前に、canonical Pack repository の公開 Release を `--tag` の exact tag で確認する。Release が未公開、tag / URL が不一致、または asset の集合が不一致なら拒否する。同じ Release に属する5 asset の ID を使って canonical GitHub endpoint から bytes を独立取得し、それぞれの SHA-256 を再計算する。asset の bytes または SHA-256 を取得できない場合は `publish-release-asset-digest-unavailable` で拒否する。

公開 Release の本文にある `publish-record: <source issue の canonical comment URL>` の1行を、期待する公開記録の出所とする。その URL と `--comment-url` が完全に一致しない場合は `publish-record-source-mismatch` で拒否する。指定が欠落・不正・複数の場合は `publish-record-source-unavailable` で拒否する。canary.7 の Release 本文は導入前の形式であるため、exact `v0.2.0-canary.7` の既存公開記録だけは [#946 の固定 comment](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/946#issuecomment-6077458038) に束縛する。引き続き既存の表形式記録と JSON 写しを照合でき、当時の証跡は有効である。

collector は一致を確認した source repository の publish comment を読み、URL、対象 issue、comment ID、tag、Release URL、C1/C2、5 asset の digest pair、consumer-anchor pair を照合する。comment の公開記録と `--record` の JSON は同じ記録項目で比較する。次に、各 asset について、公開 Release から独立に取得した SHA-256、手元のファイルを再計算した SHA-256、publish 記録で一致した digest pair がすべて等しいことを確認する。1件でも異なれば `publish-release-asset-digest-mismatch` で拒否する。consumer anchor は公開 asset と照合済みの `.consumer.sha256` の SHA-256 とも一致させる。すべての照合を通過してから setup を起動する。

owner test では canonical Release、個々の公開 asset、source comment の読み取りだけを注入する。期待する tag、公開記録、asset の集合と外部 SHA-256 は、呼び出し元の `--record` と独立した fixture が返す。fake tag と、それに自己整合する Release URL、asset 名、digest pair を持つ synthetic JSON / assets を渡した場合、公開記録と tag が一致しないため `publish-record-tag-not-exact` で拒否する。comment が解決できない場合は `publish-record-source-unavailable`、取得した記録と JSON 写しに差がある場合は `publish-record-copy-mismatch` で拒否する。

二つの負例を分ける。第一に、公開 Release の本文が指す comment と記録は正規のまま、同名のローカル asset の bytes を改変すると、独立取得した外部 SHA-256 と不一致のため `publish-release-asset-digest-mismatch` で拒否する。第二に、公開 asset と digest が真正でも、`--comment-url` が別 issue の comment を指す引数は、本文の URL と不一致のため `publish-record-source-mismatch` で拒否する。公開 asset を独立取得できない場合は `publish-release-asset-digest-unavailable` で拒否する。いずれも installer spawn と consumer-root write は 0。offline owner test と、実 Release から取得した bytes を使う正式受入の結果はそれぞれの実行で記録する。

`U-ST-PACKCANARY-010` を含む full closure (別process/cwd/env、PLAN/DB/doctor/review、hook、Bun/source path trace) は
既存 `dev/tests/pack-internal-canary-boundary.test.ts` の real-producer offline fixture が所有し、公開 asset 接合の
ために重複実装しない。実際の canary.2 run は AT-DIST-002 の public Release から取得した bytes でこの閉包を1回実行し、結果を
`#418` へ記録する。これは AT-DIST-003 の対象 tag / 証跡ではない。公開は runbook の所管であり、実受入は公開後にだけ行う。

## 4. 実行手順

1. 第 1 層では一時 clean root に tagged release commit を作り、実 producer
   (`distribution package --tag <fixture tag>`、AT-DIST-001 と同じ機構) が出力した exact 5 asset の
   release-dir を用意する (実 GitHub 取得はしない。名前だけ模した手書き asset は使わない)。
   第 2 層の AT-DIST-002 では公開済み `v0.2.0-canary.2` の exact 5 asset を取得し、
   `PLAN-L7-531` §3.4 の #418 publish 記録と asset 集合・SHA-256 を照合する。AT-DIST-003 では
   control 指定の `--tag <published-tag>` と、その tag の canonical publish comment / record を使い、
   tag、canonical Release URL、exact 5 asset / manifest、SHA-256 / consumer anchor を installer より前に照合する。
   Record copy の SHA-256 と canonical comment URL は evidence に残す。いずれも source
   repositoryをfixtureの参照先に残さない。
2. `PLAN-L7-628` §6.2 の installer コマンド (`node <release-dir>/<tag>.ut-tdd.mjs setup --solo
   --consumer-runtime-release <release-dir> --expected-consumer-digest sha256:<anchor>`) を空の
   consumer root で実行する。anchor は第 1 層が fixture 自身から計算した値 (受入の信頼根ではない)、
   第 2 層が publish 記録の値である。
3. Pack rootをsetup元として別Product rootへ実行し、テスト専用のsetup元Pack checkoutと
   `<release-dir>`を削除する。最終受入では隔離環境からsource repository/worktreeを参照不能にする。
   開発用repository、実利用worktreeやユーザーデータを削除して試験してはならない。正式setupが生成した
   sealed bundle/pointerだけを使って、別cwdからproject-local wrapperを再実行する。
   テストはbundle/pointerを手書き注入しないため、現行setupが生成できなければRedになる。
4. consumer root外のread/open/stat/write/processを観測し、失敗時もpartial successへ丸めない。
5. 別cwdの wrapper から `doctor --setup-smoke`・設計文書の雛形の配置と frontmatter の確認 (`CANDIDATE-ST-PACKCANARY-007`)・db rebuild・doctor・review
   smoke と guard hook の正常系/禁止系 (`CANDIDATE-ST-PACKCANARY-010`) を実行する。第 2 層では
   公開 bundle の手順 0 (anchor 照合) が機能することを確認し、`dev/tests/support/pack-consumer-
   runtime.ts` の実行結果と第 1 層の結果を acceptance evidence に混ぜない (`CANDIDATE-ST-
   PACKCANARY-009`)。
6. Linux、Windows、aggregateで同じ Candidate/Oracle を実行し、exact release identity、
   PLAN revision、Reverse、CI、non-author closing receiptへ束縛する。

## 5. 完了条件

- #418の非Bun境界 Candidate が、同じテスト設計・実装 revisionでRed→Greenになる。
- `PLAN-L6-101` の consumer隔離責務、`PLAN-L7-628` の producer 出力 (asset 集合・schema・
  anchor 発行)、`PLAN-L7-516` のconsumer-local runtime境界と1:1 traceする。
- source/worktree/local Pack checkoutへのruntime fallbackがないことを、単なる文字列検査
  ではなく実materialize・setup・setup元撤去・別cwd起動で確認する。
- 第 2 層の受入 run が publish 記録の anchor で `PLAN-L7-628` §6.2 の installer コマンドをそのまま
  実行し、asset 集合・sha256 の記録照合と anchor 照合の deny 経路を実 Release で観測する。
- source-CLI helper (`--consumer-runtime-input`) と第 1 層の Green が acceptance evidence として
  引用されないことを `CANDIDATE-ST-PACKCANARY-009` の offline test で機械検査する。
- Linux/Windows/aggregate CI、L12受入証跡、成果物を書いていない族 (cross-family) の canonical non-author closing receipt、
  Reverse R1〜R4が同一exact revisionへ束縛される。
- 専用 consumer repository `unison-ai-product/ut-tdd-consumer-canary` は一時的な検証用であり、恒久の資産ではない
  (PO 2026-10-01、PR #812)。AT-DIST-003 の受入と独立照合が終わったら、受入の証跡 (PR コメント・receipt の
  参照先など) を `C:/dev/_archive` へ退避した上で repository を削除する。merge はしない検証用である。
  AT-DIST-002 の network none の境界は変えず、通信と認証の例外は AT-DIST-003 の実 provider 段階に限る。

## 6. 現在の実測範囲(未完了の受入を区別する)

Codex 先行 branch の `8e4dc229` で `npm`/setupを起動しないmaterialized-authoring subcaseを追加した。
`node dev/scripts/run-vitest-snapshot.ts dev/tests/pack-internal-canary-boundary.test.ts -t "materialized authoring bytes" --reporter=dot`
は1 passed / 4 skipped、Vitest開始2026-09-08 18:38:08 JST、34.47秒。rootがrunnerのfence/cleanupを
含むexit 0を確認した。6 authoring artifactを既存smokeで読み、product/parts/skillsの2ファイルが非空であること、
state templateのJSON破損を既存parserが拒否することを観測した。smoke実装の所有はPLAN-L7-528へ維持する。

このfixtureはHEADのpath一覧と作業treeのbytesからmaterializeする。公開済みrelease artifact、
manifest/asset digestや正規publication receiptの検証ではない。product/parts/skillsについてinventory validatorが
missing/duplicateを検出するとは主張せず、物理存在・非空だけの実測とする。
既存C003/C004のsetup元削除後起動・絶対path残存のRedは未修正。
C004の現実装は生成3ファイルだけを検査し、command output/runtime state全体の保証ではない。
本節の追加で§4の全手順、L12受入、Issue #418完了へ昇格しない。

pair-freeze PR (`PLAN-L7-531` PR-0) は本書と PLAN のみを含み、
`dev/tests/pack-internal-canary-boundary.test.ts` は PR-1 で Red→Green とともに取り込む。
005..010 は 2026-09-28 時点で実装・実測ともに 0 である (005..007 は 2026-09-10 版からの
Candidate 差し替え、008..010 は新設)。

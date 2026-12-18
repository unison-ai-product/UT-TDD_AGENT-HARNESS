---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: docs/design/harness/L6-function-design/provider-invocation-input-validation.md
related_function: src/runtime/adapter.ts
related_cli: src/cli.ts
---

# L7 test design: provider invocation input validation (Issue #1261 M1 / L1 / L2)

> **状態**: Issue #1284で本書の11件を正式oracle IDへ昇格した。本文は未実装の目標契約に対するtest designであり、ID昇格はsource実装、Green結果、非著者closing review PASSを意味しない。frontmatterのconfirmedは文書revisionの固定を示す。

## 1. 対象と根拠

pair L6: `docs/design/harness/L6-function-design/provider-invocation-input-validation.md`。

対象関数・経路:

- `src/schema/team.ts`: `modelOverrideSchema` / `reasoningEffortSchema` (受理集合の正本)
- `src/team/delegation-routing.ts`: `resolveDelegationRouting` (reviewer / worker分岐前の入口検証)
- `src/runtime/adapter.ts`: `buildAdapterPlan`、`buildProviderInvocation`、`isProviderCommandSpawnable`
- `src/team/run.ts`、`src/cli/delegation.ts`、`src/cli.ts`: team run / delegation / CLI実行境界

正式oracleを引用する既存testは `tests/delegation-routing.test.ts` と `tests/runtime-adapter.test.ts` の2本である。以下は独立した正式oracleの境界を示すもので、既存testのassertionを置き換えない。

## 2. Unit test harness制約

- `buildProviderInvocation` は `opts.platform` を明示してWindows分岐を選ぶ純unit testとする。実OSや実provider executableに依存しない。
- provider command解決に必要なfileは既存の一時fixtureと注入可能なlookup / envを使い、存在する`.cmd`または`.bat`を解決する。fixture自身もresolved path中の`%`を検証できる配置にする。
- spawn / provider / shellを実起動せず、戻り値・throw・spyされたspawn/probe call数・argv/env/stdin境界を検証する。
- 各正式oracleは1つの契約反例を独立して検出する。過度にまとめたparameterized assertionで複数境界の破損を隠さない。
- 受理の期待値を検証対象schemaのsafeParse結果だけから生成しない。通常モデル・alias・effortを明示したpositive fixtureと、percent・引用符・空白・空文字・不正effortを含むnegative fixtureを持ち、既存schemaとの整合も検査する。検証用fixtureはproductionのschema複製や別の受理正本にはしない。role/floorの別契約による拒否と構文拒否を区別する。

## 3. Formal oracle matrix

| Oracle ID | 関数 / surface | 反証可能な主張 |
|---|---|---|
| U-CMDINPUT-001 | `resolveDelegationRouting` | 許可済みreviewer / worker roleそれぞれで不正modelを与え、`ok: false` / `provider_model_invalid`。model検証を片側だけ外すmutationを検出する。 |
| U-CMDINPUT-002 | `resolveDelegationRouting` | 不正effortを各roleへ単独投入し、`provider_effort_invalid`。省略値は正常。effort検証を外すmutationを検出する。 |
| U-CMDINPUT-003 | delegation + team plan | 通常モデル・alias・省略modelの構文受理を固定し、percent・引用符・空白・空文字・`[1m]`は構文拒否。role/floor条件を満たすfixtureを用い、正常入力まで一律拒否するmutationを殺す。 |
| U-CMDINPUT-004 | delegation + team plan | low/medium/middle/high/xhigh/maxを受理し、Codex middle→medium、Claude middle→mediumを維持。Claude xhigh→xhigh、max→maxはそのまま渡し、下げない (issue #733 で xhigh→high から改訂)。Codexのmaxは`provider_effort_invalid` (delegation / `buildAdapterPlan`の両入口。Claude専用、Codex実機受理は未測定)。未知値/空文字は拒否。既存正規化を削除するmutationと、Claudeのxhigh/maxを下げるmutationを殺す。 |
| U-CMDINPUT-005 | `buildAdapterPlan` | 無効modelだけを投入し`available: false`、`provider_model_invalid`、`args: []`、envなし。effortは正常に保ち、adapter側model検証だけを外すmutationを殺す。 |
| U-CMDINPUT-006 | `buildAdapterPlan` | model正常で無効effortだけを投入し、005同様のshapeと`provider_effort_invalid`。双方不正時のmodel優先も固定。adapter側effort検証だけを外すmutationを殺す。 |
| U-CMDINPUT-007 | `buildProviderInvocation`, `platform: "win32"` | `.cmd`と`.bat`の実在fixture pathにpercentを置き、正常argsでも指定Error。resolved commandの検査だけを外すmutationを殺す。元tokenはmessageに含まれない。 |
| U-CMDINPUT-008 | `buildProviderInvocation`, `platform: "win32"` | commandは正常、先頭/中間/末尾argumentを1位置ずつpercentに変異させ、全件が指定Error。args検査だけを外すmutationを殺す。 |
| U-CMDINPUT-009 | `buildProviderInvocation` | 正常cmd/batのspace/quote/空tokenとwrapper argv/flagsを固定。percent付きでも非Windows/native直接実行はargs不変。全platform一律拒否とquote変化を検出する。 |
| U-CMDINPUT-010 | `isProviderCommandSpawnable` | percent付きcmd/batでbuilder拒否時、falseかつrunProbe spy 0回。builderをcatch外へ戻すmutationを殺し、正常probeはstub status0でtrue。 |
| U-CMDINPUT-011 | `buildAdapterPlan` + builder | model/effortは正常、taskだけpercentを含む。stdinが入力と一致し、taskはargvに現れず正常cmd invocationを返す。prompt検査の誤拡張/argv混入を検出する。 |

### 3.1 Candidate boundary oracles: Codex blind-reviewer MCP suppression (#2583)

設定は `UT_TDD_CODEX_REVIEW_DISABLE_MCP`。先頭が ASCII 英数字で残りが ASCII 英数字・ハイフン・アンダースコアのみの単一名を正例とし、末尾改行も不正値とする。不正値・未指定では照会0回。Windows の cmd/bat shim でも既存の引数検査と引用を経て1回だけ照会し、禁止 token の場合は従来の起動拒否を維持する。2秒は照会の直接の子への終了要求時点とし、復帰までの上限にはしない。

以下はL6 §3.3の追加候補であり、正式oracleではない。実装・Green結果を示さない。すべて一時fixtureとstubbed child processで検査し、実Codex設定やMCP serverには接続しない。secret sentinelをstdout/stderr、戻り値、throwされたError、logger/audit spyの全出力へ配置し、いずれにも残らないことを確認する。

| Candidate ID | Surface | 反証可能な主張 |
|---|---|---|
| CANDIDATE-U-CMDINPUT-MCP-001 | Codex `blind-reviewer` 実 invocation | ローカル設定で明示され、JSON nameと一致し`enabled: true`の既存名を1件与えると、解決済み executableへの `mcp get <name> --json` は1回のみ。argvにはその同名に限り `-c` と `mcp_servers.<name>.enabled=false` を追加し、shellは使わない。生 stdout/stderr/JSON/secret sentinelは戻り値・例外・ログに出ない。 |
| CANDIDATE-U-CMDINPUT-MCP-002 | 名称入力検証 | 空/未指定、曖昧な複数名、JSON name不一致、未登録、disabled、JSON不正、CLI非ゼロ終了の各ケースでoverrideを付けず従来argvを維持する。nameに先頭ハイフン、`.`、空白、`=`, 引用符、改行、制御文字等が含まれるケースはCLI引数や `-c` 設定keyへ流さず従来argvにする。`NUL` 等spawn不能値もthrow時に元値を露出しない。 |
| CANDIDATE-U-CMDINPUT-MCP-003 | プロセス境界 / 情報非開示 | probeのstdout/stderrに設定secretとMCP応答secret、失敗stderr/Errorにも同secretを置く。すべてを捨て、固定分類と終了状態だけを診断に許す。secret substringはreturned result、Error message/cause、logger、audit captureに0件。probeは実起動直前に1回で、追加の`mcp list`や重複probeは0回。 |
| CANDIDATE-U-CMDINPUT-MCP-004 | dry-run / plan-only / spawnable probe | Codex blind-reviewerのdry-run、plan-only、`isProviderCommandSpawnable`を実行し、MCP 照会が0回で、argv/stdin/結果が従来どおり。有効な実行パスでの起動可能性検査では既存の `--version` が1回だけ呼ばれる。 |
| CANDIDATE-U-CMDINPUT-MCP-005 | 適用範囲 | Claude `blind-reviewer` と通常Codex role（worker含む）はprobe 0回、追加overrideなし。設定値によらずClaude/Codexのstdin、既存sandbox、通常argvを変更しない。通常Codexの実起動は従来どおりCodex executableを1回起動することも確認する。 |
| CANDIDATE-U-CMDINPUT-MCP-006 | 照会の時間切れ | stub で照会の timeout 指定が 2000 ms、起動が1回であることを検査する。時間切れの復帰を遅らせ、有効に見える途中出力を含めても、復帰前はレビュー起動0回、復帰後は再照会0回、追加 override なしの通常レビュー1回とする。実時間2秒以内の復帰を条件にしない。 |
| CANDIDATE-U-CMDINPUT-MCP-007 | Windows shim の起動境界 | 空白入りの cmd と bat の両方で照会とレビューを捕捉し、両方の引用・最終 token 検査・shell=false を確認する。禁止 token のある解決先では両起動0回、レビュー専用引数に禁止 token があれば照会失敗後もレビュー起動0回。時間切れ時は直接の子 cmd.exe だけが終了要求先で、孫が残る模擬ケースでも孫の kill・個別待機を追加しない。 |

上記candidateはすべて未実装時の目標で、Red/Greenを主張しない。名称の検査はallowlistではなく、設定由来の単一名・安全なCodex config-key文字集合への制約であり、PC固有名をfixture以外の製品契約に固定しない。候補のいずれかを正式oracleへ昇格する場合は、L6/L7 pairと正式IDを同一改訂で同期する。

§3 の正式 ID 11件を本契約の正式oracle範囲とする。正常系は`it`、未実装の負系は`it.fails`で登録する。正式oracleを落とす・他のoracleへ統合して反証軸を失う変更は契約改訂で扱う。test名やIDだけを証拠とみなさない。

## 4. Red→Green→Refactor工程境界

1. **契約確認**: L6と本書のpair、既存schema集合、既存error boundaryを照合する。
2. **Red**: 契約merge後、sourceを変えず、未実装の負系を`it.fails`で登録する。使い捨てのcommitted HEADで一時的に`it`へ戻し、import/setup不備ではなく対象assertionで落ちることをcanonical runnerで確認する。正常系を`it.fails`へ偽装しない。
3. **昇格 (Issue #1284)**: exactなRed証拠とpair整合をレビューし、11件を正式 `U-CMDINPUT-001`〜`U-CMDINPUT-011` へ昇格してL6/L7の記載とtest labelを同期する。これはoracle IDの昇格であり、source実装やGreen結果を意味しない。src/scriptsは変えない。
4. **Green**: L6の最小実装で全既存assertionを維持して通す。CLI・builderの両層を片方だけに縮退させない。
5. **Refactor**: Green後に限り、重複せず既存schemaを再利用する形で整理する。外部挙動・検証境界・prompt stdinは変えない。

## 5. 非目標 / 検証しないこと

- model / effort schemaの受理集合やaliasをこのtest designが定義・拡張すること。
- 実provider、実`cmd.exe`、資格情報、networkを使った起動test。
- session / audit writeが拒否時に必ず0であるという保証。
- provider選択、taskの意味、role別policy、L2、agent-guard、floorの変更。
- prompt本文をargv/tokenへ移すこと、またはprompt中の`%`を拒否すること。
- 新しいPLAN、共有function-spec / L7 unit designへのoracle索引追加。
- L1について: 実git・networkを使う起動test、`--` end-of-optionsの付与、`gitLsRemoteInvocation`側の検査 (L6 §7.2で採らない)。
- L2について: 実`gh`・network・90秒の実時間待ちを使うtest、provider実行・probe・`git`へのtimeout付与 (L6 §8.1で対象外)、timeout値の環境変数・設定による上書き (L6 §8.2で作らない)。

## 6. L1: git ls-remote の remote 引数 (Issue #1261 L1)

> **状態**: L6 §7のpair-freezeのためのtest design。`U-CMDINPUT-012`〜`016`は正式oracleへ昇格済み (Issue #1280)。012〜014は`it.fails`のRed、015・016は回帰fenceの通常`it`であり、昇格はsource実装やGreen結果を意味しない。工程は§4と同じ (Red → 昇格 → Green → Refactor)。

対象: `src/setup/update-check.ts` の `checkForUpdate`。既存test配置の候補は `tests/update-check.test.ts` の `describe("checkForUpdate")` である。`UpdateCheckDeps` を注入し、`listRemoteTags` / `readText` / `writeText` をspyする純unitとし、実gitやnetworkを使わない。期待する`detail`はL6 §7.3のliteralを明示して書き、production定数から生成しない。

| oracle ID | 関数 / surface | 反証可能な主張 |
|---|---|---|
| U-CMDINPUT-012 | `checkForUpdate` (override) | `remoteOverride`が`--upload-pack=touch pwned`のとき、`checked: false`、`source: "none"`、`detail`が厳密に`remote rejected: starts with "-"`、`listRemoteTags` 0回、`writeText` 0回。`detail`に`upload-pack`を含まない。検査を削除するmutationを殺す。 |
| U-CMDINPUT-013 | `checkForUpdate` (package.json) | override無しでpackage.jsonの`repository.url`が`git+-oProxyCommand=x`のとき (`git+`除去後に`-`始まり)、012と同じshape・`listRemoteTags` 0回。検査をoverride経路だけに置くmutationを殺す。 |
| U-CMDINPUT-014 | `checkForUpdate` (cache順序) | `remoteOverride`が`-x`で、remote keyが`-x`かつTTL内のcacheを`readText`が返しても、`source: "cache"`にならず012と同じ拒否結果。加えて`readText`の呼び出し引数を記録し、`harnessRoot`直下の`package.json`の読取りは許容しつつ、cache path (`cacheRoot?.() ?? harnessRoot`配下の`UPDATE_CHECK_CACHE_PATH`) への`readText`が0回であることをassertする (cache path宛の呼び出し数と、package.json宛の呼び出し数を区別して数える)。検査をcache参照の後へ置くmutation (`readCache(deps)`の直後、cache採用分岐の前に拒否を置く実装) は、cache pathを1回読むため落ちる。 |
| U-CMDINPUT-015 | `checkForUpdate` (正常系) | `https://example.invalid/a-b.git`と、`.git`を持つharness rootでの`origin`は従来どおり`listRemoteTags`を各1回、そのremote値で呼ぶ。`includes("-")`等の過剰拒否mutationを殺す。正常系なので`it`で登録する。 |
| U-CMDINPUT-016 | `checkForUpdate` (再正規化禁止) | 注入した`remoteOverride`が先頭空白の` -x`を返すとき、解決済みremoteは再trimされず、`startsWith("-")`に該当しないため拒否されない (`detail`が`remote rejected`でない)。その値 ` -x` がそのまま (trimされずに) `listRemoteTags`へ1回渡されることをassertする。解決済みremoteを`remote.trim().startsWith("-")`のようにtrimしてから判定するmutationは、` -x`を`-x`として拒否し`listRemoteTags` 0回となるため落ちる (L6 §7.2の再正規化禁止)。正常系の固定なので`it`で登録する。 |

012〜014は未実装の負系として`it.fails`で登録し、015・016は`it`で登録する。`gitLsRemoteInvocation`のargv不変は既存の`U-UPDCHK-021`〜`024`が回帰fenceであり、本節で置き換えない。

## 7. L2: gh起動のtimeoutとprompt抑止 (Issue #1261 L2)

> **状態**: #1322 で L6 §8 に対応する 11 件を正式 oracle ID に昇格する。Red の登録は #1811、Green の実装は #1812 で main に合流済み。現行の 11 件は通常テストとして実行する。

対象: L6 §8.1の対象表の`gh`起動点と、新設の`src/github/gh-command.ts` (`GH_COMMAND_TIMEOUT_MS`、`ghCommandEnv`)。

- 実`gh`・networkを使わない。注入できる実行子 (`createGhPrMergePorts`の`execFileSync`、`scanPostMergeBackstop`の`execFileSync`、delegationの`spawnSync`、probeの`runProbe`) はspyを注入する。注入点の無いproduction用実行子 (`nodeGh`、`createGhAttestationVerifier`の既定runner、`validateLiveReviewSubject`の既定run) は、既存の前例 (`tests/claude-memory-wake.test.ts`) と同じく`vi.mock("node:child_process")`で`spawnSync` / `execFileSync`を差し替え、渡されたoptionsを記録する。
- timeoutは実時間で待たない。mockの`spawnSync`が`{ error: <code ETIMEDOUT のError>, status: null, signal: "SIGTERM", stdout: <妥当に見える出力> }`を返す形、mockの`execFileSync`が`code: "ETIMEDOUT"`と`stdout` (妥当に見えるJSON) を持つErrorを投げる形で模擬する。
- 期待値の`90000`と`"1"`はtestにliteralで書き、production定数から生成しない (定数の値を変えるmutationを検出するため)。
- 各 oracle は1つの入力クラスだけを壊し、他は正常に保つ。timeoutの有無を見る oracle はenvを検査せず、envを見る oracle はtimeoutを検査しない。起動点ごとに別の`it`にし、1つの起動点だけの付け忘れが他の起動点の成功に隠れないようにする。
- `cli.ts`は読込み時にcommandをparseするためimportできない。`cli.ts`内の起動点とexportされていない実行子は、`U-CMDINPUT-020` の静的fenceで扱う。
- 受入の分母を固定の件数で持たない。018 / 019 / 025が振る舞いで検査する起動点と、020の静的fenceが性質で検査する起動点は、`src/`のASTから導出する。振る舞い側 (注入実行子・共用runner・別値のtimeout) の起動点だけは、020の免除行が担当oracleを名指しする (L6 §8.5a)。
- timeoutは「終了要求を送る」ことだけを検査し、「90秒以内に戻る」ことは検査しない (L6 §8.2)。

| Oracle ID | 関数 / surface | 反証可能な主張 (落とすmutation) |
|---|---|---|
| U-CMDINPUT-017 | `ghCommandEnv` | `GH_PROMPT_DISABLED`の無いenv、`""`のenv、`"0"`のenvのそれぞれで、戻り値の`GH_PROMPT_DISABLED`が`"1"`になる。sentinel key (`PATH`と、test用のダミー`GH_TOKEN`) が同じ値で残る。引数のobjectは呼出し前後で同じ内容で、戻り値は別objectである。呼出し後の`process.env.GH_PROMPT_DISABLED`は呼出し前と同じである。落とすmutation: 既存値を上書きしない (`??=`相当)、`{ GH_PROMPT_DISABLED: "1" }`だけを返して他のkeyを落とす、引数や`process.env`を書き換える。 |
| U-CMDINPUT-018 | 各`gh`起動点のtimeout (behavioral) | `nodeGh`、`createGhAttestationVerifier`の既定runner、`validateLiveReviewSubject`の既定run (`gh pr view`の呼出し。`git`側は026で扱う)、`createGhPrMergePorts().getPullRequest`、`createGhPrMergePorts().mergePullRequest`の5起動点それぞれで、spawn optionsの`timeout`が`90000`である。envは検査しない。落とすmutation: どれか1起動点だけ`timeout`を付け忘れる、値を変える。 |
| U-CMDINPUT-019 | 各`gh`起動点のprompt抑止 (behavioral) | 018と同じ5起動点それぞれで、spawn optionsの`env.GH_PROMPT_DISABLED`が`"1"`で、test前に`process.env`へ置いたsentinel keyが`env`に残っている。timeoutは検査しない。落とすmutation: どれか1起動点だけ`env`を付け忘れる、`process.env`をそのまま渡す、`ghCommandEnv`を通さず`{ GH_PROMPT_DISABLED: "1" }`だけを渡して他のkeyを落とす。 |
| U-CMDINPUT-020 | 静的fence (`src/`の`gh`起動の性質) | `src/`の`.ts`をASTで走査し、見つけた全ての`gh`起動 (`spawnSync` / `execFileSync` / `spawn` / 注入実行子の`run` / `runGh`、`createGhAttestationVerifier`の既定binary。`src/cli/distribution.ts`の`gh --version`は除外) が、options objectに`timeout: GH_COMMAND_TIMEOUT_MS`と`env: ghCommandEnv(process.env)`を持つことを確かめる。testは起動点の一覧を持たない。免除は、(a) options objectをcall siteから解決できない起動 (018 / 019が検査する注入実行子・共用runner)、(b) 解決できて`env: ghCommandEnv(process.env)`を持つが`timeout`だけ別値の起動 (025が検査する`post-merge-backstop`の10秒) の2種類だけで、`path:関数名`・件数・担当oracle・固有の理由を持つ免除行で許す (L6 §8.5a)。(b)でも`env`条件は免除しない。落とすmutation: 起動点を足したときに一覧を直す手間を理由にtestから起動を落とす (一覧の複写に戻す)、静的に解決できる起動からtimeoutかenvを外す。 |
| CANDIDATE-U-CMDINPUT-029 | 新しい`gh`起動のtimeout欠落 | 合成sourceに`execFileSync("gh", args, { encoding: "utf8", env: ghCommandEnv(process.env) })` (`timeout`なし) を置いてfenceへ渡すと、`gh-launch-without-timeout:<site>`で失敗する。同じsourceに`timeout: GH_COMMAND_TIMEOUT_MS`を足すと通る。落とすmutation: 既知の起動点だけを検査して、新しい起動を無条件に通す。 |
| CANDIDATE-U-CMDINPUT-030 | 新しい`gh`起動のenv欠落 | 合成sourceの`gh`起動が`timeout: GH_COMMAND_TIMEOUT_MS`を持ち、`env`を持たない、`env: process.env`を直接渡す、`env: { GH_PROMPT_DISABLED: "1" }`だけを渡す、のそれぞれで`gh-launch-without-ghcommandenv:<site>`で失敗する。timeoutの有無はこのcaseの変数にしない。落とすmutation: `env`の存在だけを見て`ghCommandEnv`を通すことを見ない。 |
| CANDIDATE-U-CMDINPUT-031 | 解決できないoptionsの扱い | 免除に無い`run("gh", args, opts)` (`opts`をcall siteから解決できない) はfenceで失敗する。免除済みの関数に`gh`起動を1本足すと、件数超過で失敗する。免除行に対応する起動が無い (stale) と失敗する。解決できたoptionsが`timeout: GH_COMMAND_TIMEOUT_MS`と`env: ghCommandEnv(process.env)`を両方満たす起動を免除行に載せると失敗する。正常例として、合成source `execFileSync("gh", args, { timeout: POST_MERGE_COMMAND_TIMEOUT_MS, env: ghCommandEnv(process.env) })` を025担当の免除行 (件数1) に載せると通り、同じ起動から`env`を外すと免除行があっても`gh-launch-without-ghcommandenv:<site>`で失敗する (defaultFetchMergedPrPageの形)。落とすmutation: 解決できないoptionsをskipしてPASSにする、免除を`path:関数名`だけで丸ごと許可する、stale免除を黙認する。 |
| CANDIDATE-U-CMDINPUT-032 | 走査の空緑と検出力 | executor種別 (`execFileSync`・`spawnSync`・`spawn`・`run`・`runGh`・attestationの既定runner) ごとの合成fixtureで、走査が起動を1件ずつ検出する。起動を1件も含まない入力ではfenceが失敗する。`gh --version`は検出しない。落とすmutation: 走査が壊れて0件を返しても「全件が満たす」で緑になる、executorの名前の1つを見落とす。 |
| U-CMDINPUT-021 | timeoutの握りつぶし (`spawnSync`系) | mockの`spawnSync`がtimeoutを模擬し、`stdout`に妥当な出力を持たせる。`createGhAttestationVerifier().verify`は、`stdout`が検証成功のJSONでも`{ ok: false, reason: "audit_unavailable" }`を返す。`validateLiveReviewSubject`は、`git cat-file`を正常 (`status: 0`) にし、`gh pr view`だけがtimeoutで`stdout`に期待のhead SHAを持つとき、`{ ok: false, reason: "pull_request_head_unavailable" }`を返す。落とすmutation: `error`を見ずに`stdout`を使う、`status ?? 0`のように`null`を成功へ丸める。 |
| U-CMDINPUT-022 | timeoutの握りつぶし (`execFileSync`系の読み取り) | mockまたは注入の`execFileSync`が`ETIMEDOUT`のErrorを投げ、そのErrorの`stdout`に妥当なJSONを持たせる。`nodeGh`は`ok: false`を返す。merge gateは`gh pr view`のtimeoutで`ok: false`となり、`gh pr merge`の呼出しは0回である。落とすmutation: catchでErrorの`stdout`を成功として読む、`getPullRequest`の失敗後もmergeへ進む。 |
| U-CMDINPUT-023 | 変更系のtimeout (`gh pr merge`) | 事前の`gh pr view`は正常 (OPEN、head一致、checks green)。`gh pr merge`は成功に見える部分出力を持つ`ETIMEDOUT`のErrorを投げ、その後の同じPRの照合はOPENを返す。結果は`ok: false`、`decision: "merge_failed"`、`reason`が`gh_merge_failed:`で始まり、マージの試行と失敗後の照合は各1回である。落とすmutation: 部分出力やOPENを成功と扱う、照合を省略する、マージを再試行する。照合による成功の条件は[マージ結果照合のL7](L7-merge-timeout-reconciliation-test-design.md)が定める。 |
| U-CMDINPUT-024 | providerの起動は対象外 | `executeAdapterPlanForCli`へspyの`spawnSync`を注入し、渡されたoptionsが`timeout` keyを持たず、`env`が`adapterExecutionEnv`の結果と一致する (`GH_PROMPT_DISABLED`を足していない)。`isProviderCommandSpawnable`の`runProbe`が受けるoptionsも`timeout` keyを持たない。team run (`cli.ts`の`spawn(invocation.command, ...)`) は020と同じ静的走査で、そのoptions objectに`timeout`が無いことを確かめる。落とすmutation: provider実行やprobeにも一律にtimeoutやprompt抑止を付ける。正常系の固定なので`it`で登録する。 |
| U-CMDINPUT-025 | 既存の別値の維持 (`post-merge-backstop`) | `scanPostMergeBackstop`へspyの`execFileSync`を注入し、`gh api`の呼出しのoptionsで`timeout`が`10000`、`env.GH_PROMPT_DISABLED`が`"1"`である。落とすmutation: timeoutを`GH_COMMAND_TIMEOUT_MS`へ揃えて既存値を変える、この起動点だけprompt抑止を付け忘れる。 |
| U-CMDINPUT-026 | `validateLiveReviewSubject`の共用runnerの`git` | mockの`spawnSync`で、`git cat-file`の呼出しが受けたoptionsに`timeout` keyが無く、`env`も足されていない (`GH_PROMPT_DISABLED`を含まない) ことだけを確かめる。同じ検証の中の`gh pr view`側のoptionsは 018 / 019 で検査する。落とすmutation: commandを見ずにtimeoutとenvを無条件で足し、`git`にも掛ける。 |
| U-CMDINPUT-028 | 変更系のretry禁止 (`publishLiveReviewReceipt`の`gh pr comment`) | `registerLiveReviewCommands`の`live-consume`を、`publishReceipt`だけoverrideせずに既存のconsume fixture (`tests/review-live-cli.test.ts`のpublishReceipt検査と同じ前提) で動かす。mockの`execFileSync`が`gh pr comment`で`ETIMEDOUT`のErrorを投げるとき、`gh pr comment`の呼出しは厳密に1回で、結果は`derived_verdict_publish_failed`、`process.exitCode`は1である。落とすmutation: commentをcatchして再実行する、timeoutを成功として扱う。 |

番号 `027` は S5 で `NodeGhCommandPort.run` が退役したため欠番。以下の表は #1811 で Red を登録した時点の区分と根拠を記録する。

| 番号 | Red 時の登録 | Red 時の根拠 |
|---|---|---|
| 017 | `it.fails` | `src/github/gh-command.ts`が存在しない。test fileの読込み全体を落とさないよう、`it`の本体で`await import("../src/github/gh-command.ts")`する。Red証拠はこの読込み失敗であり、§4 step 2の「対象assertionで落ちる」の例外として扱う。 |
| 018 (5件) | `it.fails` | `setup/index.ts:1176-1179`、`gh-attestation-verifier.ts:35`、`review-live.ts:120-124`、`review-merge-gate.ts:511-515` / `:547-549`のoptionsに`timeout`が無い。 |
| 019 (5件) | `it.fails` | 5起動点のどのoptionsにも`env`が無い。 |
| 020 | `it.fails` | `cli.ts:611-615`、`:3972`、`:3978`、`review-custody-runner.ts:289`、`review-live.ts:261-264`、`review-merge-github.ts`の`readGhMergeCommitTree` (`gh pr view --json mergeCommit`) の6起動点に`timeout: GH_COMMAND_TIMEOUT_MS`と`env: ghCommandEnv(`の記述が無い。 |
| 021 | `it` | `gh-attestation-verifier.ts:36-38`が`error`を`status: null`へ写し、`:141-142`で`audit_unavailable`を返す。`review-live.ts:125`は`status`をそのまま返し、`:136`の`status !== 0`で`pull_request_head_unavailable`になる。 |
| 022 | `it` | `setup/index.ts:1182-1184`のcatchが`ok: false`を返す。`review-merge-gate.ts:342-353`は`getPullRequest`の例外で`ok: false`を返し、mergeへ進まない。 |
| 023 | `it` | `review-merge-gate.ts:436-446`が`merge_failed` / `gh_merge_failed:`を返し、`:547`の呼出しは1回だけである。 |
| 024 | `it` | `delegation.ts:212-221`、`adapter.ts:341-347`、`cli.ts:3439-3448`のoptionsに`timeout`が無い。 |
| 025 | `it.fails` | `post-merge-backstop.ts:138`の`timeout: POST_MERGE_COMMAND_TIMEOUT_MS`は既に成り立つが、`:136-141`に`env`が無いため、`env`のassertionで落ちる。 |
| 026 | `it` | `review-live.ts:120-124`の`git`呼出しのoptionsに`timeout`も`env`も無い。 |
| 028 | `it` | `review-live.ts:261`は`gh pr comment`を1回だけ呼び、`live-review-projection.ts:226-230`のcatchが`derived_verdict_publish_failed`を返し、`review-live.ts:412`でexit 1になる。 |

Red 登録時の `it` は既存の拒否経路・対象外の境界を固定した。`it.fails` の Red の条件は対象 assertion での失敗とし、017 は読み込み失敗を例外として扱った。#1812 の Green で全件を通常テストにした。`update-check`の`LS_REMOTE_TIMEOUT_MS` (5000) は既存の`U-UPDCHK-*`で扱う。

#2089 で改訂した U-CMDINPUT-023 は、マージ試行の失敗後に同じ PR を一度照合し、OPEN の場合に拒否することを検査する。この照合が無い実装では、照合回数の assertion が失敗する。上表は #1811 時点の登録根拠を示す。

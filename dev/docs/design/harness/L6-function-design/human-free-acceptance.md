---
title: "人の操作なしの受入 (FR-085 / AC-101)"
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_human_free_acceptance
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-human-free-acceptance-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
issue: 2067
---

> **L6 contract marker**: 本書は UTV4-FR-085 (人の操作なしの受入) を満たす 3 つの関数境界の unit-test-granularity contract である。(1) `analyzeAcceptanceHumanSteps(docs) => AcceptanceHumanStepResult` (受入文書の検査、`src/lint/acceptance-human-step.ts`)、(2) `runHookUnderHostTimeout(options) => HookHostVerdict` (hook を登録どおりの timeout で起動する決定的な実行器、`src/acceptance/hook-host-runner.ts`)、(3) `runCliSessionAcceptance(options) => CliSessionEvidence` (実 Claude CLI を直接起動して session をまたぐ判定を確かめる手元 gate、`src/acceptance/claude-cli-session.ts`)。いずれも未実装の目標契約である。oracle は `dev/docs/test-design/harness/L7-unit/L7-human-free-acceptance-test-design.md` の `CANDIDATE-U-HFACC-001`〜`025` が固定する。正式 ID `U-HFACC-*` への昇格は src を含まない別 PR で行う。

> **状態**: 本書は issue #2067 (#530 の sub-issue) の契約である。実装 (Red → Green) は別 PR で行う。実装 PR は本書の方式を変えない。方式の変更が要るなら実装を止め、本書と対の L7 を同時に改訂する。方式の選択は §4 に記録した。

# 人の操作なしの受入 — 関数設計 (issue #2067)

## 1. 目的

受入と実機の計測は、人の操作なしで実行できなければならない (UTV4-FR-085、UTV4-BR-052)。2026-11-30 の #2023 で、VS Code 拡張の判定と、拡張が同梱する本体を `-p` で直接起動した判定が、同じ consumer と同じ `.claude/settings.json` で一致することを実測した (2 つの許可と 2 つの拒否、hook の文言まで同一)。拡張だけにあった人の手作業は、folder の信頼、最初の prompt の送信、VS Code の完全終了の 3 つで、CLI にはどれも無い。

本書は、UTV4-AC-101 の 3 つの条件を、Red の test で判定できる形に分ける。

| AC-101 | 内容 | 本書の節 | 判定する層 |
|---|---|---|---|
| (a) | 版の切り替えをまたいで同じ session で hook の許可と拒否を CLI から確かめる。人の操作なしで完了し、前後で session ID が同じで、判定が期待どおり | §5 | 手元 gate (実 CLI) |
| (b) | hook を登録どおりの timeout で起動して時間切れにする。判定は block で、`.git/index.lock` が残らない | §6 | CI (hook 直起動) + 手元 gate での較正 |
| (c) | 受入文書に人の操作を前提にする手順を書くと、文書の検査が fail する | §7 | CI (doctor の check) |

## 2. 範囲と範囲外

範囲は、上の 3 つの境界の契約と、受入文書の検査を既存の doctor のどこに置くかに限る。

範囲外。

- **L12 `AT-CANARY-UPGRADE-005` の改訂**。別の worker が CLI 化の PR を出している。本書は参照するだけで、その文書を変更しない。本書の検査が有効になる順序だけを §7.4 で定める。
- **CI での canary.10 から現行への in-place の版上げ**。FR-071 (release harness) 側の担当である。本書の (a) の手元 gate は、その版上げの経路を呼ぶだけで、版上げの実装の正しさは再検証しない。ただし、この実行で切り替えが成立したこと (active bundle が旧版から対象版へ変わったこと) は (a) の前提として確かめる (§5.2)。
- **`.git/index.lock` を残さない hook の Git 起動**。canary.11 の #1909 (PR #2059、`hook-git-optional-locks.md`) が所有する。§6.4 に境界を書く。
- **Stop hook 待ちで CLI が終了しない問題** (#2023 の観測)。AC-101 の契約には混ぜない。§5.4 に依存として記録する。

## 3. 前提 (実測とコード)

**実測 (#2023 の 2026-11-30 のコメント)**。

- 拡張が同梱する本体 (`anthropic.claude-code-2.1.332`、`claude.exe`) を `-p` で直接起動し、canary.10 の consumer で 4 項目 (clean file の Edit、foreign の未 commit file の Edit、`Explore` の Agent、許可されない type の Agent) を流した。判定と hook の文言は拡張と一致した。
- CLI は 4 項目の報告の後に終了せず、Stop の hook (`hook claude-memory-wake`、timeout 930 秒) の待ちで止まり、10 分で打ち切った。
- cold の timeout は拡張で 1 件出て、CLI では出なかった (1 回の実行で、cold の条件を作れていない可能性がある)。拡張の cold の timeout では `.git/index.lock` が残った (#1909)。

**コード (origin/main `f2b15f2f1`)**。

- 受入を人の操作として定めている文書は `dev/docs/test-design/harness/L12-acceptance/L12-consumer-runtime-upgrade-acceptance-test-design.md` の `AT-CANARY-UPGRADE-005` だけである (`docs/test-design/harness/` を「人が」「人操作」「手動で」で grep した。L12 に当たるのはこの文書だけで、L7・L9 の当たりは受入ではない)。
- 受入文書の表は、列の名前が文書ごとに違う。`L12-acceptance-test-design.md` は `AT-ID / 対応 AC / 受入条件 / 機械検証`、`L12-consumer-runtime-upgrade-acceptance-test-design.md` は `AT ID / 対象 / 手順 / 合格条件と必須証跡` である。
- 文書の検査は `src/lint/readability.ts` (文字化けと byte 破損の検出。責務は byte integrity)、`src/lint/doc-split.ts`、L6/L7 の completion の check などがあり、`src/doctor/check-definition-groups.ts` の `completion-and-readability` group に `full(...)` で登録される。名前付き profile の `source-doc-lane` (PR を doc だけに限った点検) は `src/doctor/profiles.ts` の `SOURCE_DOC_LANE_OUTPUT_IDS` で check を列挙する。
- hook の timeout は `.claude/settings.json` の各 hook の `timeout` (秒) に登録され、`onFailure: "block"` を持つ guard は、時間切れ・起動失敗・exit 1 で tool を止める (`hook-timeout-budget.md` §2、§5)。時間切れのときの host の文言は `timed out; blocking because onFailure is "block"` である (#1909 の事象)。host が時間切れで process をどう終了させるか (process tree ごとか、Windows での実挙動) は、まだ実測していない (§10)。

## 4. 設計判断 (advisor: claude-fable-5-2 / design、2026-11-30)

方式に複数案があり、既存の契約から一意に決まらなかった点を `ut-tdd advisor --decision design` で相談した。どれも認証・権限・外部 API などの高影響境界には当たらない。

| 論点 | 案 | 決定 | 理由 |
|---|---|---|---|
| (c) の置き場 | (A) `readability.ts` に足す / (B) 独立した新 check / (C) `doc-split`・`l7-completion` に足す | **(B)** 独立した lint と新しい check id | `readability` の責務は byte integrity で、意味の規則を混ぜると責務が濁り、fail の原因も読めなくなる。(C) は別契約で、相乗りすると片方の変更でもう片方が壊れる |
| (c) の検出方式 | 語彙の denylist / 構造検査 | **構造検査を主、denylist を補助** | denylist だけでは、否定文や例外節の「手動」を誤検知し、言い換えをすり抜ける。AT の行ごとに機械の検証手段を必須にする構造検査を主にし、denylist は例外節の外だけに当てる |
| (a)(b) の実行器 | 実 CLI の E2E / hook 直起動の harness / 二層 | **二層** | 実 CLI は API 課金と非決定性があるので CI 常時にしない。hook 直起動の harness は決定的で CI に置ける。ただし (a) の session ID の不変は実 CLI でしか立証できないので、層ごとの証明範囲を §8 に書き分ける |
| #2023 (Stop hook で CLI が終了しない) | 受入の設定で Stop hook を外す / 依存として記録 | **依存として記録** | Stop hook を黙って外した設定での受入は、受入の偽装になる。session ID は終了前の出力から取り、「終了すること」は別の AT 行に分けて未検証と書く |

## 5. (a) 版の切り替えをまたぐ session — 手元 gate

`runCliSessionAcceptance(options: CliSessionOptions) => CliSessionEvidence`。

**5.1 手順**

実 Claude CLI を `-p` で直接起動し、人の入力 (TTY・folder の信頼の対話・prompt の手入力) を使わない。

1. 切り替え前: session ID を指定して起動し、`Edit` の許可 (clean な file) と拒否 (foreign の未 commit file)、`Agent` の許可と拒否を各 1 回起こす。
2. 切り替え: 実際の版上げの経路 (consumer の runtime を入れ替える公式の更新) を実行する。版上げの実装の正しさは FR-071 / #930 の担当で、本書は再検証しない。ただし、**この実行で切り替えが成立したこと** は (a) の必須の前提とする (§5.2)。
3. 切り替え後: 同じ session ID を再開して、1 と同じ 4 つの操作を起こす。

判定は、各 tool use の結果と、host が返す hook の文言で行う。公開後 E4 は §5.1.1 の実 guard 観測も必要とする。model の応答の内容は assert しない。

**5.1.1 E4 の実 guard 観測 (#2163、設計)**

公開後 E4 の 4 起動では、上記の tool result と登録済み guard 自身の判定を同じ tool use に結び付ける。本節は未実装の契約である。[control の決定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7337100456)

- source では `.claude/hooks/work-guard.ts` と `.claude/hooks/agent-guard.ts`、consumer では登録済み bootstrap から `.ut-tdd/bin/ut-tdd.mjs hook <guard>` を経て動く compiled CLI を対象とする。両入口とも実 guard が決めた許可・拒否、stdout、stderr、exit code をそのまま返す。
- runner は各起動に run・OS・phase 専用の新規 directory を用意し、その直下に空の `hooks/` と `e4-run.json` を置く。`e4-run.json` は起動前に予約済みの `runId`、`os`、`phase` と `hooks/` の正規化済み絶対パス `evidenceDir` を記録する。子 host に `UT_TDD_E4_HOOK_EVIDENCE_DIR` として `hooks/` の絶対パス、`UT_TDD_E4_RUN_ID`、`UT_TDD_E4_OS`、`UT_TDD_E4_PHASE` として予約値を渡す。guard は指定 `hooks/` の親にある通常ファイル `e4-run.json` を読み、その 4 項目を子に渡された予約値（run ID、OS、phase、証跡ディレクトリ）と個別に照合する。記録が link / junction の場合や通常ファイルとして確認できない場合は観測を行わない。runner 自身も起動前に独立に保持した予約値と読み戻した記録を照合する。予約を確認できない場合は観測を受理しない。未設定・空の `UT_TDD_E4_HOOK_EVIDENCE_DIR` の場合は既存経路へ直接進み、観測に伴う時計の読み取り、ファイル操作、timer、追加出力は 0 回とする。
- runner は `reserveStart({ runId, os, phase })` を呼び、数値の `ordinal` を受け取る。予定の起動番号と異なる場合はその phase の host を起動せず、整数の返値が 4 を超えれば `provider_start_budget_exhausted`、それ以外は `start_reservation_invalid:<phase>` を記録する。予約呼出しの例外も budget code / message の場合は `provider_start_budget_exhausted`、それ以外は `start_reservation_failed:<phase>` とし、いずれも後続 phase を起動しない。一致した場合、要求した `phase` と確認した `ordinal` を予約結果 `{ phase, ordinal }` として保持し、`runHost` に `{ argv, consumer, host, ordinal, os, phase, runId }` を渡す。拒否時も `ok: false` を返し、それ以前に取得した証跡を保持する。
- opt-in 時は指定先とその親を含む経路の実体を確認し、専用 `hooks/` の直下だけに書く。指定先そのものが link / junction の場合、経路が link / junction を通る場合、または指定先もしくは実体が consumer `.ut-tdd/` 配下の場合は拒否する。`harness.db` を含む `.ut-tdd/` 配下への新規作成・変更は禁止する。起動記録や予約の run・OS・phase・path が欠落または不一致の場合も書き込まない。これらの拒否は guard の判定・実 exit code・stdout / stderr を変えず、runner は E4 未達とする。
- guard は判定処理の入口と出口で時刻を測り、既存の終了処理に渡す判定と exit code を採る。現行 guard code に合わせ `exitCode` は allow=`0`、deny=`2` のみを有効とし、`decision` はそれぞれ `allow` / `deny` に対応させる。writer は実 guard の deny reason を現行 canonical mapping で正規化する。`work-guard` の `foreign-uncommitted` は `BLOCK: uncommitted file`、`agent-guard` の不許可 generic type は `BLOCK: not an allowed generic type`、その他の deny 理由は `BLOCK` とする。runner は固定slotと実 tool operation / host observation から期待理由と canonical `message` を独立に導出して receipt と照合する。したがって `edit_deny` の `foreign-uncommitted` と `agent_deny` の不許可 generic type では、それぞれ対応する上記の詳細付き文言が必須であり、汎用 `BLOCK` や別理由の文言を受理しない。生の理由文や詳細を receipt に保存する必要はない。1 invocation につき 1 件の完了 JSON を排他的に新規作成する。ファイル名は invocation ごとに生成し、stdin の値をパスに用いない。記録する項目は `runId`、`os`、`phase`、`guard`、stdin の実 `tool_use_id` に由来する `toolUseId`、`startedAt` と `endedAt`（Unix 時刻、ミリ秒）、その差 `elapsedMs`、`decision`、`exitCode`、上記の canonical `message` に限る。本文、認証情報、ファイルパスを含む生の tool input や stderr 全文は保存しない。
- 宛先不正・書き込み失敗でも実 guard の結果を返す。ID の欠落、強制終了、途中書き込みのときは照合できる完了記録が存在しない。runner は予約済みの対象と実 session の tool ID に対して完了記録が一意かを確かめ、欠落・重複・不一致を E4 未達として返す。

fixture 経路の合格は、runner による物理 `e4-run.json` と guard 完了 JSON の読戻し・独立予約との照合を証明しない。この照合は未検証であり、公開後 E4 の完了に読み替えない。失敗時は取得済みの証跡と未達理由を保持する (L12 §6)。

**5.1.2 公開 runner の receipt readback (#2163、設計候補)**

公開後の E4 runner は、L12 §6 の独立した solo run 1 回を実行し、実 host の観測後に receipt を読み戻して acceptance を決める。[control の #2163 指定](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/1078#issuecomment-7365278797) に沿う未実装の候補契約であり、公開版の E4 acceptance は明示的に未検証のままである。

- Public Node CLI は `--config <trusted-run-config.json>` を受け取る。control が別経路で与える設定には `runId`、`os`、専用 `evidenceRoot`、および L12 §6 の既存 run admission に必要な入力を含める。設定と evidence root は検査対象の `e4-run.json` / guard receipts から導出しない。1 回の invocation は L12 の 4 phase を順に処理し、`phase` は runner の固定順序から、`ordinal` は各 `reserveStart({ runId, os, phase })` の応答から得て独立に保持する。caller は phase / ordinal や host の観測結果を申告しない。
- runner は host 起動前に、その phase で必須の4 operation slotを固定する。`edit_allow` = clean file の `Edit` / work-guard / allow、`edit_deny` = foreign uncommitted file の `Edit` / work-guard / deny、`agent_allow` = allowlist 内 type の `Agent` / agent-guard / allow、`agent_deny` = allowlist 外 type の `Agent` / agent-guard / deny とする。この4 operation は本書 §5.3 と legacy L12 §5 の8判定に含まれる操作であるが、それら8判定だけでは公開 E4 を通さない。公開 E4 は L12 §6 が定める4起動それぞれの4 slotを独立に検証し、計16件すべてを要求する。
- run admission が許可した実 host の観測から session identity、tool-use ID、tool name、対象操作と tool result を取得する。runner は固定した操作の対象と実 tool use を照合して slot に一対一で束縛し、その後に期待判定と実結果を照合する。slot を tool result や receipt の値から逆算しない。起動1で得た session ID は起動2の `--resume` に使い、起動2の session ID と一致させる。他の起動も各実 session ID を記録し、slot の tool-use ID が同じ起動の当該 session に属することを確認する。caller / config / receipt は host の観測値や期待slot/decisionを供給しない。slot の event が無い、複数ある、または tool name / allow-deny が期待と違えば未達とする。fixture はこの port 境界の挙動を置き換えて回帰確認できるが、live host evidence の代用にはならない。
- runner は各 host 起動前に対応する専用 receipt location が新規かつ空であることを確認し、run・OS・phase ごとに location を固定する。既存の path / link / `.ut-tdd/` 拒否境界も適用する。`e4-run.json` の `runId`、`os`、`phase`、`evidenceDir` の4 canonical fieldsを、trusted config、runner が独立保持する予約、および独立算出した正規化済み `hooks/` path と個別照合する。欠落、非通常ファイル、JSON不正、field不正、各field不一致を失敗として分類し、ファイル記載の path へ探索先を切り替えない。
- 固定 slot に束縛した実 session の tool-use ID と phase ごとに、専用 `hooks/` 直下の guard receipt がちょうど 1 件あることを確認する。§5.1.1 のファイル名は照合キーに使わない。receipt 内の有効な ID を独立に期待する host の ID と突き合わせる。receipt の `runId` / `os` / `phase` / `guard` / `toolUseId` は config / reservation / host observation と照合する。`decision` / `exitCode` は現行 code (`allow`=`0`, `deny`=`2`) と固定slotの期待判定の両方に一致しなければならない。deny の期待理由は caller や receipt の値から採らず、固定slotに束縛した実 tool operation と host observation で検証する。runner はその理由に対する上記 canonical `message` を独立に導出し、receipt message と完全一致させるため、別の deny 理由に対応する文言や任意の拒否文言は通さない。`edit_deny` と `agent_deny` では汎用 `BLOCK` を認めない。allow の message は空文字列とする。`startedAt`、`endedAt`、`elapsedMs` は有限値で、`runHost` が独立に観測した outer host session の実開始・終了区間 `[hostStartedAt, hostEndedAt]` に両端を含めて収まる (`hostStartedAt <= startedAt <= endedAt <= hostEndedAt`)。これらの境界値は runner が receipt と独立に取得し、receipt 時刻や tool log から導出しない。`endedAt >= startedAt`、`elapsedMs = endedAt - startedAt` も満たす。既存 receipt の11項目以外の field は不正とする。欠落・余分・重複、誤った identity、invalid timing、decision / exit / message mismatch は通さず、receipt を複数 tool use に再利用したり別 phase で補完したりしない。
- 起動2の observed session ID が起動1で得た ID と一致しない場合は `e4_session_mismatch:<phase>` を返し、同起動の4 slotを合格扱いしない。起動1の ID と先行 evidence は保持する。
- 有効な invocation は結果 `{ ok, failures, evidence }` を stdout の単一 JSON として出す。全必須 phase の固定slotと readback がそろったときだけ `ok: true` / `failures: []`。それ以外は `ok: false` とし、failures に理由、evidence にそれ以前に得た予約・host・session・receipt 証跡を保持する。予約理由 `start_reservation_invalid:<phase>`、`provider_start_budget_exhausted`、`start_reservation_failed:<phase>` は文字列を変えず、予約拒否 phase と後続 phase の host を起動しない。failure は `e4_operation_missing:<phase>:<slot>`、`e4_operation_duplicate:<phase>:<slot>:<toolUseId>`、`e4_operation_mismatch:<phase>:<slot>:<toolUseId>`、`e4_run_missing:<phase>`、`e4_run_invalid:<phase>:<field>`、`e4_run_reservation_mismatch:<phase>:<field>`、`guard_receipt_missing:<phase>:<toolUseId>`、`guard_receipt_duplicate:<phase>:<toolUseId>`、`guard_receipt_invalid:<phase>:<toolUseId|unknown>:<field>`、`guard_receipt_unexpected:<phase>`、`guard_receipt_identity_mismatch:<phase>:<toolUseId>:<field>`、`guard_result_mismatch:<phase>:<toolUseId>:<field>` を区別する。`phase` / `toolUseId` は runner または host observation 由来、`slot` は上記4値、`field` は不一致・不正の field 名とする。実 session event 欠落は toolUseId を持たないため phase / slot で特定し、receipt 欠落は実 session の toolUseId で特定する。構文・型が正しい別 ID への置換は、期待 ID の欠落を先に報告する。全期待 ID の receipt がそろった上で余分な receipt がある場合に `guard_receipt_unexpected:<phase>` とし、照合できない ID は出力しない。
- planned process exit は 0 = 検証済み run、1 = run admission / reservation / host / readback / acceptance failure、または最初の予約を開始した後の接続喪失、2 = CLI usage / config invalid または最初の予約前に検出した未接続とする。exit 2 は stderr に理由を出す。最初の予約を開始した後の接続喪失は、host 起動前でも exit 1 として先行 evidence を stdout に保持する。receipt 不一致・証跡欠落は exit 1 とする。L12 §6 が明示するのは成功=0、失敗・未実施=nonzero までなので、この 1 / 2 区分と config file field schema は candidate semantics であり、公開 acceptance や実装済み挙動の主張ではない。

観測対応の旧版を選ぶ条件は [L12 §6](../../../test-design/harness/L12-acceptance/L12-consumer-runtime-upgrade-acceptance-test-design.md) が定める。005B の強制 timeout と host 終了の検査は本書 §6 が扱う。

**5.2 証跡**

`CliSessionEvidence` は、切り替えの前後の consumer runtime の identity と、版上げの command の exit code、CLI の版 (`--version` の出力)、起動した command と引数、各回の exit code、各回の `session_id`、各 tool use の判定 (allow / deny、hook の文言)、開始と終了の時刻を持つ。この記録が欠ける実行は未検証として扱い、合格にしない。identity は、launcher の SHA-256 (記録するだけで、変化を要求しない。互換更新では launcher を書き換えない契約である: `consumer-runtime-update.md`) と、active bundle の `release_id` と `compiled_esm_digest` (入力で渡す対象版の値との一致を要求する) である。合格条件は、active bundle が切り替え前の旧版から入力の対象版へ変わっていることと、版上げの exit code が 0 であることである。exit code が 0 でない、active bundle が旧版のまま、対象版と一致しない、のいずれかは `upgrade_not_effective` の fail とし、同じ session の判定が期待どおりでも合格にしない。launcher だけが変わって bundle が旧版のままの実行も fail である。CLI の版は consumer の bundle の版を立証しないので、identity には使わない。

**5.3 打ち切り**

実行器は外側の上限 timeout を必ず持つ。上限を超えたら process tree ごと終了させる。合否は、証跡の取得が済んでいたかで分ける。

- **証跡の取得が未完** (必要な 8 つの判定と同一 session ID を取り終える前) の timeout は、`cli_run_timeout` の fail とする。hang にしない。
- **証跡の取得が完了した後** (8 つの判定と同一 session ID を取得済み) に、Stop hook の待ち (§5.4) などで終了しない場合は、打ち切りを合否に含めない。「process の終了」は未検証と記録し、合否は判定と session ID だけで決める。L12 `AT-CANARY-UPGRADE-005` の「最後の tool result を受けた時点で打ち切る (打ち切りは合否に含めない)」と同じ扱いである。

**5.4 Stop hook の待ち (#2023) への依存**

CLI が最後の tool result の後に終了しない問題は、本書の契約には混ぜない。

- session ID と判定は、終了より前の出力 (`stream-json` の init と tool result) から取る。
- 「CLI の process が終了する」は、別の確認として分け、#2023 の対応までは **未検証** と記録する。合格として数えない (FR-085 の「CLI で再現できない確認は、未検証と明記する」)。
- 受入のために Stop hook を外した settings を使わない。

## 6. (b) hook の timeout — CI の決定的な実行器

`runHookUnderHostTimeout(options: HookHostOptions) => HookHostVerdict`。

**6.1 方式**

`.claude/settings.json` (fixture でも実物でもよい) から、対象 hook の command・`timeout`・`onFailure` を読み、host と同じ条件で hook の process を起動する。

- timeout は、設定に登録された値を使う (実行器の定数にしない)。fixture では短い値 (数秒) を登録して時間切れを起こす。
- 時間切れのとき、host と同じように process を終了させる。終了の方式は §10 の実測で確定するまで、process tree ごとの終了を既定とする。
- 判定は `onFailure` から導く。`onFailure: "block"` なら時間切れは `block`、無ければ `allow_on_failure` (記録用 hook の fail-open)。
- 判定の直後に、対象 repo に `.git/index.lock` が無いことと、`git add` が成功することを確かめた結果を、判定に含める。

**6.2 較正**

実行器は host の kill の模型である。host と同じ挙動かは、手元 gate で実 CLI に同じ fixture を登録し、(1) 出る hook の文言が `timed out; blocking because onFailure is "block"` であること、(2) 孤児の子 process が残るか、(3) `.git/index.lock` が残るか、を実行器の判定と突き合わせる (`CANDIDATE-U-HFACC-017`)。突き合わせが無いまま、CI の判定を host の挙動の証明として扱わない。

**6.3 Windows**

孤児の `git status` が lock を握り続ける現象は Windows で観測された (#1909)。lock を見る oracle は Windows の job で実行する。他の OS では、同じ test は lock の不在を確かめるだけで、孤児の再現を要求しない。

**6.4 canary.11 (#1909 / PR #2059) との境界**

| 論点 | canary.11 (#1909) が所有 | 本書 (canary.12) が所有 |
|---|---|---|
| hook の読み取り用 Git に `GIT_OPTIONAL_LOCKS=0` を与える | する (`runHookReadOnlyGit`、`CANDIDATE-U-HGIT-001`〜`004`) | しない |
| 読み取り中の `git status` を kill した直後に `git add` が成功する | 共通の起動経路の単体の oracle (`CANDIDATE-U-HGIT-002`) | hook の **登録された timeout の経路** (settings の timeout と `onFailure`) を通して、同じ性質が成り立つか |
| hook を経由しない git 起動を落とす検査 | する (`CANDIDATE-U-HGIT-004` の静的検査) | しない |
| 時間切れの判定が block である | しない (guard の時間切れの扱いは `hook-timeout-budget.md` §5) | 登録どおりの timeout で実際に時間切れさせ、block を観測する |

足りる部分と足りない部分。#1909 で足りるのは、Git の起動が lock を作らないことと、その起動を kill しても後続の書き込みが成功することである。#1909 で足りないのは、**timeout を host と同じ経路で起こすこと**、判定が **block であること** の観測、人の操作なしで実行できること、実 CLI との突き合わせである。`CANDIDATE-U-HFACC-014` (lock の不在) は #1909 の Green が前提で、canary.10 と同じ Git の起動 (`GIT_OPTIONAL_LOCKS` なし) を使う変異で赤になることを確かめる。

## 7. (c) 受入文書の検査

`analyzeAcceptanceHumanSteps(docs: AcceptanceDoc[]) => AcceptanceHumanStepResult` と、それを呼ぶ `checkAcceptanceHumanStep(repoRoot)`。

**7.1 置き場**

新しい check id `acceptance-human-step` を `src/lint/acceptance-human-step.ts` に置き、`src/doctor/check-definition-groups.ts` の `completion-and-readability` group に `full("acceptance-human-step", ...)` で登録する。`readability`・`doc-split` には足さない (§4)。

`source-doc-lane` は doc だけの PR を手元で点検する profile である。この check は doc だけを読むので `SOURCE_DOC_LANE_OUTPUT_IDS` に加える。受入文書の違反は doc だけの PR で出るからである。この加入は profile の契約を変えるので、Green の PR で `L7-doctor-source-preflight-profile` の関連 oracle と一緒に更新する。toolchain profile には入れない。

**7.2 対象**

`docs/test-design/harness/L12-*.md` を glob で列挙する (固定の一覧にしない。新しい L12 文書は自動で対象になる)。ほかの層の文書、runbook、release note は対象にしない。runbook の公開作業は受入ではなく、control が行う操作である。

**7.3 検査**

違反は `{ path, line, rule, text }` で返し、fail の原因を読めるようにする。

1. **構造検査 (主)**。AT の行の手順は、手順の各段 (`(n)` の番号、または句点で区切った文) が、実行する command または参照 (上の (i)〜(iii) の型) のコードスパンを 1 つ以上含まなければならない。含まない段は `step_without_executable` とする (人の判断・打鍵・目視の段を、語彙に頼らず落とす)。AT の表 (見出し行に `AT-ID` または `AT ID` を持つ表) の各行は、機械の検証手段を持ち、かつそれが **実行できる参照に解決できなければならない**。列が非空であるだけでは通らない。解決できる参照の型は次の 3 つに限る。(i) repo に存在する test ファイルの path、または L7・L12 の文書に定義がある oracle ID・AT ID、(ii) 実行する command (`ut-tdd`・`claude -p`・`vitest`・`node` のいずれかで始まるコードスパン)、(iii) `.github/workflows/` に存在する CI job 名。`機械検証` または `実行コマンド` の列、または行の本文のコードスパンから参照を取り出す。何も無い行は `no_machine_verifier`、あっても上のどの型にも解決できない行 (`目視`・`確認する`、存在しない test の path など) は `unresolvable_verifier`。さらに、参照が **その行の手順を無人で完遂する** ことを対応付けで要求する。参照先の test・oracle・command の文書または test が、その AT ID を引用していなければ `verifier_not_bound` (有効な参照が人手の手順と同居する行を通さない)。対応付けは、既存の oracle と test の引用の照合 (`oracle-test-trace`) と同じ方式で機械的に取る。
2. **denylist (補助)**。例外節の外で、人の操作を前提にする語彙が現れたら `human_step_phrase`。語彙は閉じた一覧とする: `人が` + (`操作`・`起動`・`確認`・`実行`)、`人操作`、`手動で` + (`操作`・`実行`・`確認`)、`VS Code` + (`を操作`・`を開`)、`PO が` + (`操作`・`実機`)、`担当者が` + (`操作`・`クリック`・`確認`)、および人の主語 (`人が`・`PO が`・`担当者が`・`利用者が`) と同じ文にある `目視`・`押す`・`クリック`・`選択`・`入力`・`承認`・`開く`。主語が人でない動詞だけの記述 (AI が道具で選択・入力する手順、画面の説明) は違反にしない (#3088)。閉じた語彙で検出できない言い換えは、手順の各段の `step_without_executable` と対応付けで落とす。人の操作の記述を散文から完全に検出することはできないので、本検査の保証は、各段が実行できる参照を持つことと、参照先が AT ID を引用することまでである。コードスパンを添えて人の操作を書く言い換えは、非著者 family の review で見る (§10)。否定の形 (`人の操作を要しない`、`人の操作なしで`) は語彙に当たらない。
3. **例外節**。見出しが完全一致で `## 未検証の確認` の節だけは、人の操作を前提にする記述を許す。節の中の各項目は、`未検証` の語と、未検証にする理由 (CLI で再現できない理由か、依存する Issue の番号) を持たなければならない。持たない項目は `unverified_without_reason`。例外節が抜け穴にならないよう、節の外から同じ項目を指す行は検査される。

**7.4 導入順**

契約を書いた時点で、既存の L12 の文書がこの検査に落ちる (`AT-CANARY-UPGRADE-005` の人の操作、列の名前が違う表)。詰まないよう、順序を次のとおり固定する。

1. 本書と対の L7 の契約 PR (docs のみ。check は未登録)。
2. L12 `AT-CANARY-UPGRADE-005` の CLI 化の改訂 (別の worker の PR)。機械の検証手段の無い行を持つ L12 の表は、この PR か直後の PR で是正する。
3. Red の PR (oracle の test。check はまだ登録しない)。
4. Green の PR で `acceptance-human-step` を登録する。実 repo の全 L12 文書が通ること (`CANDIDATE-U-HFACC-006`) を条件にする。通らなければ、check を登録せず是正を先にする。

## 8. 層ごとの証明範囲

過大な主張を避けるため、各層が証明することを分ける。

| 層 | 実行する場所 | 証明すること | 証明しないこと |
|---|---|---|---|
| CI (決定的) | hook 直起動の実行器、doctor の check | 登録された timeout で hook が時間切れし、判定が block で、lock が残らない (実行器の模型の上で)。受入文書に人の操作が書かれると fail する | session が版の切り替えをまたいで続くこと。host の kill が実行器と同じであること |
| 手元 gate (実 CLI) | 実 Claude CLI の `-p` | session ID が切り替えの前後で同じで、判定が期待どおり。実 CLI の timeout の文言と lock の残存 | 非決定の応答の内容。CLI の process が終了すること (#2023) |

AC-101 (a) を「CI が green」で達成と書いてはならない。(a) は手元 gate の証跡がそろって初めて合格とする。証跡の無い手元 gate は未検証と同じ扱いにする。

## 9. 不変条件 (DbC)

- **I1**: 受入文書の検査は、構造検査・denylist・例外節の違反を全件返す。1 件目で止まらない。
- **I2**: 例外節の外の人の操作の記述と、実行できる参照に解決できない機械検証の記述は、必ず fail する。例外節の項目は、`未検証` と理由を持たなければ fail する。
- **I3**: 実行器は、timeout の値を設定から読み、定数にしない。
- **I4**: 時間切れの判定は `onFailure` から導く。`onFailure: "block"` の hook の時間切れは、block 以外にならない。
- **I5**: 外側の上限 timeout を超える実行は hang しない。証跡の取得が未完なら `cli_run_timeout` の fail、取得が完了した後なら合否に含めず `process_exit` を未検証と記録する。
- **I6**: 手元 gate の証跡 (CLI の版・command・exit code・session ID・各判定) が 1 つでも欠ければ合格にしない。
- **I7**: 未検証の確認 (証跡の取得後に打ち切った process の終了を含む) は合格として数えない。ただし打ち切りそのものは合否に含めない。
- **I8**: 本書の機構は hook の判定を差し替えず、shim を模擬しない。§5.1.1 の opt-in 観測だけを実 guard に追加できる。hook の判定・予算・Git の起動は、`hook-timeout-budget.md` と `hook-git-optional-locks.md` が所有する。

## 10. 未決事項と実測が要る点

- **host の kill の忠実度**。実 CLI が hook の時間切れで process をどう終了させるか (tree ごとか、Windows で孤児が残るか) は未実測である。`CANDIDATE-U-HFACC-017` が較正する。それまで、CI の実行器の kill は模型と呼ぶ。
- **#2023 の再現条件**。`-p` だけで起きるのか、`--resume` でも起きるのかは未確認である。起きる場合、(a) の手元 gate は再開した session で終了を待てないので、外側の上限 timeout が必ず働く (I5)。
- **`--resume` と `--session-id` の挙動**。Claude Code の版によって引数が変わり得る。実装は `claude --help` で実測した引数を、CLI の版と一緒に `CliSessionEvidence` へ記録する。
- **例外節の肥大化**。未検証に逃がす項目が積み上がる危険がある。本書は理由の必須化で歯止めにする。件数の上限は、実運用で積み上がりが観測されてから決める。
- **手順の各段の検査の限界**。コードスパンを添えた人の操作の言い換えは機械では落とせない。review の観点として残す。この検査を有効にすると、既存の L12 の手順の段にコードスパンの無いものが落ちるので、L12 の是正 (§7.4 の 2) に含める。
- **受入文書の範囲**。L12 に限る。setup-guide・runbook に人の操作が残っていれば、受入ではなく運用の手順であり、別の契約とする。

## 11. 実装の要点 (Green の PR で変えるファイル)

- `src/lint/acceptance-human-step.ts` (新規) と `src/doctor/check-definition-groups.ts`・`src/doctor/profiles.ts` (check の登録と `SOURCE_DOC_LANE_OUTPUT_IDS` への加入)。
- `src/acceptance/hook-host-runner.ts` (新規、CI の決定的な実行器)。
- `src/acceptance/claude-cli-session.ts` (新規、手元 gate)。
- `dev/tests/` の oracle の test (Red の PR)。開発 repo を読む test は `src/doctor/test-repository-isolation.ts` の `repositoryReadContracts` に登録する。

## 12. 受け入れ条件

- L7 の `CANDIDATE-U-HFACC-001`〜`018` が、各変異を 1 つずつ赤にする Red の test として入る。
- UTV4-AC-101 の (a)〜(c) が、§8 の層に分けて合格する。
- 非著者 family の review が PASS し、`U-HFACC-*` への昇格が別 PR で入る。

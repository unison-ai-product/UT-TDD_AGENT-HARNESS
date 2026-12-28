---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_codex_gui_lane_model_currency
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-codex-gui-lane-model-currency-test-design.md
related_l0: dev/docs/governance/ut-tdd-agent-harness-concept_v3.1.md
next_pair_freeze: L7
created: 2026-12-22
issue: 2939
owner: PM
---

> **L6 contract marker**: `buildCodexLaneNotice(input) => string | undefined`、`evaluateCodexSpawn(input, latest) => GuardDecision` は unit-test-granularity contract である (未実装の目標契約。関数名は実装で変えてよい)。oracle は `dev/docs/test-design/harness/L7-unit/L7-codex-gui-lane-model-currency-test-design.md` の `CANDIDATE-U-CXGUI-001`〜`019` が固定する。

# Codex GUI lane のモデルを最新世代に保つ - 機能設計 (Issue #2939)

## 1. 目的と範囲

runtime 間のやりとりの基本経路は GUI lane である (PO ルール 2026-10-08、`dev/docs/governance/operating-rules-delegation-routing.md`)。`ut-tdd codex --execute` は補助で、#907 が閉じるまでの closing review と局所の穴埋めに使う。

本書は、基本経路である Codex の GUI lane で、root のモデル、subagent のモデル、effort を PO 指示 (2026-12-22: 例外なく常に最新の世代、effort の基準は middle) に保つ契約を定める。系列の表、最新世代の求め方、補助の CLI 委譲は `codex-model-series-resolution.md` (以下「解決の設計」) が持つ。

## 2. 実測 (2026-12-22、この PC)

### 2.1 GUI lane の現在の使われ方

rollout (`~/.codex/sessions`) の `turn_context` と `spawn_agent` の引数から集計した。

| 対象 | 結果 |
|---|---|
| この repo の root lane の最新の turn | `gpt-6.3-astra` / `medium` |
| もう 1 本の root lane の最新の turn | `gpt-6.3-astra` / `low` |
| もう 1 本の root lane の 12-03 からの全 turn | `gpt-6.2-sol` / `low` が 1591、`gpt-6.3-astra` / `low` が 91、`gpt-6.2-astra` / `low` が 2。Astra への切り替えは最近である |
| 12 月に始まり、直近 3 日に動いた subagent の turn | すべて `gpt-6-luna`。`medium` が 293、`high` が 75 |
| 12-20 以降の `spawn_agent` 28 件 | すべて `model: gpt-6-luna`、`fork_turns: none`。effort は `high` が 14、指定なしが 14 |
| 新しい thread の既定 (`~/.codex/config.toml`) | `gpt-6.3-astra` / `medium` |
| 運用ルールの文書 | 指揮は Terra 6.1、Astra 6 は常用しない、Sol 6.1 は `low`、Luna は `high`。実際の使われ方とも、新しい PO 指示とも合わない |

### 2.2 hook の実入力

GUI に同梱の engine 0.179.0 を `codex exec` で動かし、一時 directory の hook で stdin を採った。GUI の画面からの起動では採っていない。

| 確認したこと | 結果 |
|---|---|
| `spawn_agent` の `tool_name` | `collaborationspawn_agent` |
| 現行の matcher `spawn_agent\|spawn_agents_on_csv` | **一致しない。** この engine では既存の agent-guard が発火しない |
| matcher に `collaborationspawn_agent` を加えた一覧 | 発火する |
| `tool_input` | `task_name`、`fork_turns`、`model`、`reasoning_effort`、暗号化された `message`。`subagent_type` は無い |
| PreToolUse の終了コード 2 | 起動は拒否され、stderr の文が呼び出し元のモデルに返る |
| SessionStart、UserPromptSubmit の入力 | root の `model` と `transcript_path` がある。effort は無い |
| 一覧に無い ID (`gpt-9-luna`、`gpt-5.5`) での `spawn_agent` | engine が `Unknown model` で拒否し、subagent は起動しない。別のモデルへの置き換えは起きない |
| `spawn_agents_on_csv` | GUI の 0.179.0 と npm の 0.166.0 の実行ファイルに、この名前は無い |
| transcript の最後の `turn_context` | その時点の `effort` がある (SessionStart でも読めた) |
| SessionStart、UserPromptSubmit の stdout | モデルの文脈に入り、モデルが引用できた |

matcher だけを直すと、既存の判定 (G5) は Claude の系列しか知らないので、Luna の起動をすべて拒否する。matcher と判定は同じ PR で直す。

## 3. 決める主体と、harness にできること

| 対象 | 決める主体 | harness の動作 |
|---|---|---|
| 動いている root lane のモデルと effort | GUI の選択欄を操作する人 | 検出して知らせる。**切り替えられない** |
| 新しい thread の既定 | `~/.codex/config.toml` (利用者の全体設定) | 読んで知らせる。書き換えない |
| subagent のモデル | `spawn_agent` の引数を書く lane | 最新の ID を知らせ、古い世代と指定なしを拒否する |
| hook の信頼 | Codex で承認する人 | 承認できない。承認までの間、変更した hook は動かない |

どのモデルを指揮に使うかは、harness は判定しない。選ばれた系列の中で、最新かどうかだけを見る。

## 4. root lane への知らせと記録の用意

### 4.1 時点

既存の SessionStart (`session start`) に加え、UserPromptSubmit でも出す。GUI の lane は、11 月に始めた thread が今も動いているように長く続くので、SessionStart だけでは世代の交代に気づけない。UserPromptSubmit の Codex への配線は `lane-addressed-notification-ledger.md` (#1970) も予定しており、1 つの入口を共用する。

知らせの前に、4 系列の最新の記録が無いか 1 時間より古ければ、一覧を 1 回取得して 4 系列分をまとめて保存する。これにより、最初の subagent を起動する前に、比較に使う記録がある状態になる。取得は SessionStart では 30 秒、UserPromptSubmit では 15 秒で打ち切る。取得に失敗したら、次の取得は 5 分後以降の prompt まで待つ。同梱の `codex` が見つからないときは取得を始めていないので、待たずに次の prompt で探し直す。

対象は、transcript の `session_meta` が GUI (`originator: codex_vscode`) で、subagent ではない thread だけとする。補助の CLI 実行には出さない。

hook の配線の範囲は次のとおりとする。

| 対象 | SessionStart | UserPromptSubmit |
|---|---|---|
| この repo の `.codex/hooks.json` | 知らせる | 知らせる |
| 配布先の `.codex/hooks.json` (`docs/templates/adapter/` と setup の生成物) | 知らせる | **まだ配線しない。** #3073 で配線する |

配布先に UserPromptSubmit を今は配線しない理由は、毎回の入力で動く hook の所要時間である。#1072 の決定 (2026-11-25) は、毎回の入力で動く hook を #1938 の Green の後に足すとし、`U-CGENI-010` は配布物の `UserPromptSubmit` の定義を 0 件に固定している。#1938 はまだ終わっていない。この知らせは受信箱の通知 (#1970) とは別の機能だが、入力のたびに待たせる点は同じである。

2026-12-23 にこの PC で測ると、`hook user-prompt-submit` は対象外の thread で何も出さないときでも 1 回 8.8〜10.5 秒かかった (ほかの重い処理と並行中。同じ時の `node -e 0` は 0.65〜0.89 秒)。

その間に残る影響は、配布先で動き続ける root lane が、自分のモデルが古くなったことを次の SessionStart まで知らされないことである。既知の最新より古い subagent の起動は、配布先でも §5 の検査が拒否する。この影響を残すのは配線までの間だけで、配布先を恒久の対象外とはしない。

この repo の UserPromptSubmit は、CLI 全体を読み込まない専用の入口から動かす。入口は、対象の thread かどうかを先に確かめ、対象のときだけ知らせの処理を読み込む。標準入力が空のとき、JSON として読めないとき、処理が例外を出したときも、終了コード 0 で終わり、入力を止めない。対象外で何も出さないときに増える時間は、同じ条件で測った `node` の起動だけの時間の 2 倍以内を目標とする。

配布先への配線 (#3073) は、次をすべて満たしてから行う。

1. #1938 が Green である。
2. 配布先の起動経路 (封をした wrapper を含む) の hook 全体について、許容する所要時間を設計で決めている。60 秒は打ち切りの上限であり、許容する値ではない。
3. 対象外の thread、前回と同じ内容、一覧の更新、取得の失敗、高負荷の 5 つの場合を測り、2 の値に収まっている。取得の失敗でも入力が続けられることを実機で確かめている。
4. #1970 と入口を共用するときは、両方を合わせた所要時間で 2 と 3 を満たしている。
5. `U-CGENI-010`、`CANDIDATE-U-HOOKBUDGET-003`、`U-CXHOOK-002f` を、同じ設計の改訂で新しい配線に合わせている。

### 4.2 内容

- 4 系列の最新の ID と、「subagent には `model` にこの ID、`reasoning_effort` に `medium`、`fork_turns` に `none` を渡す」という 1 文。
- root の model が同じ系列の最新より古いとき、現在の ID と最新の ID、GUI の選択欄で切り替えるという案内。
- 直近の turn の effort が `medium` でないとき、その値と基準。引き上げとして `high` を使うことはあるので、誤りとは書かない。
- SessionStart では、`config.toml` の既定が古い世代、または `medium` 以外のときも、同じ形で知らせる。
- 知らせがあるときは、次の返答の冒頭で PO に 1 回伝えるよう求める。

同じ session で前回と同じ内容なら出さない。model、effort、最新の ID のどれかが変われば出し直す。effort は直近の turn の値なので、切り替えた直後は 1 turn 遅れる。transcript は大きいもので 1 GB を超えるので、末尾の 4 MB だけを読み、`turn_context` が無ければ effort には触れない。

### 4.3 失敗したとき

最新の ID を求められないときは、「最新を確かめられない」と理由を出す。古い ID を最新として出さない。

- 使える記録が無い系列 (§5.2 の 4 つの理由) では、ID を出さない。
- 一覧を更新できず、7 日以内の記録で続ける系列 (`unverified`) では、理由に加えて、いま分かっている ID と、一覧を最後に確かめた時刻を出す。ID には「最新かは未確認」と添える。更新できなかった一覧のほうに新しい ID があると、その ID は記録の ID と違うことがある。時刻は一覧を確かめた時刻であり、その ID を確かめた時刻とは書かない。
- 確かめられたかどうかが変わったときも、§4.2 の「内容が変わった」として出し直す。同梱の `codex` が見つからない状態と、見つかるが取得できない状態の間で変わったときも同じとする。

知らせと取得の失敗で、session や prompt は止めない。subagent の起動を通すかどうかは §5 だけが決める。このとき知らせには、subagent の起動が拒否されうることと、直し方 (§5.2) も書く。

## 5. subagent の起動の検査

### 5.1 対象

`.codex/hooks.json`、配布用テンプレート、`codex-hook-adapter` の必須 matcher を `collaborationspawn_agent|spawn_agent|spawn_agents_on_csv` に揃える。`AGENT_TOOL_NAMES` にも `collaborationspawn_agent` を足す。

`collaborationspawn_agent` と `spawn_agent` は、Claude の型と系列の規則 (G3〜G6) ではなく、次の規則で判定する。`agent-guard-delegation-boundary.md` §8.8 の「同じ判定を共有する」を、この 2 つの名前についてだけ置き換える。`spawn_agents_on_csv` は現在の engine に無く、実入力も採れないので、判定を変えない。既存の判定は `model` の無いものと Codex の ID を拒否するので、旧世代が通ることはない。

### 5.2 判定

最新が分からないことを理由に許可する経路は置かない。上から順に当てはめる。

| 条件 | 結果 |
|---|---|
| `model` が無い | 拒否。root のモデルを引き継ぎ、worker が Luna でなくなるため |
| `model` が世代付き ID の形でない、または系列の表に無い | 拒否 |
| その系列の既知の最新が得られない (下記) | 拒否 |
| 既知の最新より版が古い | 拒否 |
| 既知の最新と同じ | 許可。既知の最新が `unverified` なら、記録の経過時間を stderr に出す |
| 既知の最新より新しい | 一覧を取得し直す。`refreshed` なら、その最新と一致するときだけ許可する。`unverified` なら警告して許可する。版は後退せず、実在しない ID は engine が拒否する (§2.2) |

既知の最新が得られないのは、解決の設計 §4.3 が止める場合である。GUI でも同じ理由で止め、迂回しない。

| 理由 | 拒否の文に入れる直し方 |
|---|---|
| `codex_model_list_unavailable`: 記録が無く、取得もできない | 通信と Codex のログインを確かめて、起動し直す。検査が取得をもう一度試みる |
| `codex_model_record_expired`: 取得できず、記録が 7 日より古い | 同上 |
| `codex_model_series_not_listed`: 提供側が系列を外した | 起動し直しても直らない。役割の割当の変更が要るので、control lane に知らせる |
| `codex_model_latest_unavailable`: 既知の最新の提供が終わっている | 一覧を取得し直せれば直る。続くときは control lane に知らせる |

- 一覧を取得しようとして、同梱の `codex` が見つからなかったとき (§5.3) は、理由が上のどれでも、直し方を次の内容に替える。拡張機能が見つからないこと、探した場所 (`~/.vscode/extensions`、`~/.vscode-server/extensions`)、lane が動いている側 (Remote では接続先) の VS Code に Codex の拡張機能を入れて起動し直すこと。通信とログインは案内しない。知らせ (§4.3) の直し方も同じ文にする。場所は `~` で書き、home の絶対 path は出さない。
- このときも理由の符号は変えない。起動を通すかどうかの判定は、`codex` が見つからない場合と取得に失敗した場合とで同じであり、違うのは直し方だけだからである。
- 版の拒否の文には、その系列の最新の ID (`model` が無いときは Luna の最新) と `fork_turns: "none"` を入れる。lane はそのまま直して起動し直せる。
- 検査の中の例外と、内部の時間切れは、終了コード 2 で拒否する。hook の制限 (60 秒) で打ち切られたときに Codex が起動を止めるかは確かめられていないので、それより前に必ず結果を返す。
- effort は判定しない。指定なしの Luna は、実測で `medium` で動いている。
- 既存の迂回 (`UT_TDD_ALLOW_RAW_AGENT=1`) は、理由を残して人が使う手段として、ここでも同じ意味で残す。
- `message` は暗号化されているので、依頼の内容は検査できない。

### 5.3 既知の最新の出どころ

解決の設計 §4 の関数を GUI の経路で使う。取得元は、VS Code の拡張機能のうち最も新しい版に同梱された `codex` とする。拡張機能は次の 2 か所を探す (Issue #3209)。

| 場所 | 使われるとき |
|---|---|
| `~/.vscode/extensions` | この PC の VS Code |
| `~/.vscode-server/extensions` | VS Code Remote の接続先 |

両方にあるときは、場所によらず最も新しい版を選ぶ。版が同じなら `~/.vscode/extensions` のほうを使う。その OS 用の `codex` が無い版は候補にしない。

検査は次の順で既知の最新を決める。

1. GUI の記録が 1 時間以内なら、取得せずに使う。ふだんはここで決まる。
2. 記録が古いか無いときは、15 秒で一覧を取得する。取得できれば、その結果を使う。
3. 取得できず、GUI の記録が 7 日以内なら、それと比べて続ける。
4. GUI の記録が無いか期限切れのときだけ、7 日以内の CLI の経路の記録を `unverified` として使う。更新できた一覧は両方の engine で同じだったためである。GUI の記録としては保存しない。

- 取得は 1 回の検査で 1 回だけとし、§5.2 の取得し直しでも、この検査で済ませた結果を使い回す。
- 並行した起動が同時に取得しても、保存は解決の設計 §4.4 に従うので壊れない。
- 指定された ID は、記録には保存しない。

## 6. 運用ルールの文書

- モデルは系列名 (Astra / Sol / Terra / Luna) だけで書き、世代付き ID を書かない。対象は解決の設計 §8 の検査と同じとする。
- effort は「全モデルで middle、浅ければ high、その次は上位モデル」に改める。
- 「Codex のモデルを確かめる・変えるときは GUI lane の選択欄が基本で、CLI の `--model` は補助である」と明記する。
- 指揮の系列の割当は、§8 の判断が出るまで変えない。

## 7. 単体契約 (unit contract)

| 対象 | 事前条件 (pre) | 事後条件 (post) | 不変条件 (invariant) |
|---|---|---|---|
| `buildCodexLaneNotice` | root の model、effort、既定の設定、系列ごとの最新、前回の内容 | §4.2 の文、または前回と同じなら undefined | 純粋関数。切り替えたとは書かない |
| `evaluateCodexSpawn` | `tool_input` と、既知の最新または得られない理由 | §5.2 の結果と文 | 純粋関数。得られないときは必ず拒否する。別の系列を勧めない。同梱の `codex` が見つからないことは、直し方だけを変え、結果を変えない |

oracle の `CANDIDATE-U-CXGUI-001`〜`019` の正本は L7 とする。

## 8. 未決の点

- **GUI lane の指揮の系列 (PO の判断)**: 文書は Terra を指揮、Astra を「常用しない」とするが、実測では 2 本とも Astra で動いている。役割の表を実際に合わせるかは PO が決める。本書はどちらにも変えない。
- GUI の画面から起動した thread での hook の発火と `tool_name` は、hook を変えて承認した後に 1 回確かめる。
- この repo の UserPromptSubmit は、§4.1 の専用の入口で待ちを減らす。配布先で同じ入口を使えるかは、起動経路が違うので #3073 で測って決める。
- 記録の期限の 7 日は、設計上の値で実測の根拠は無い。止まりすぎるなら見直す。

`ut-tdd advisor --decision design --current-model claude-opus-5-6 --execute` → `claude-fable-5-2` (2026-12-22、exit 0) に §5 の案を相談した。骨格は妥当とされ、記録の期限、CLI の記録を使う順序、指定された ID を保存しないこと、取得の使い回しを採った。「実在しない ID が別のモデルに置き換わらないか」は、起動して確かめた (§2.2)。

`ut-tdd advisor --decision implementation --provider codex --execute` → `gpt-6.2-sol` (2026-12-23、exit 0) に、配布先の UserPromptSubmit の扱いを相談した。範囲を書くだけで終える案と、すぐに配線する案はどちらも退けられ、先に範囲を限り、所要時間の条件を満たしてから配線する段階導入を採った (§4.1)。この repo 自身の配線にも同じ所要時間の問題があるという指摘は、§8 に残した。

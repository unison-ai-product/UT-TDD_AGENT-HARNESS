---
title: "L7 Codex GUI lane model currency test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/codex-gui-lane-model-currency.md
status: confirmed
updated: 2026-12-28
issue: 2939
owner: PM
---

# Codex GUI lane のモデルを最新世代に保つ テスト設計 (Issue #2939)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/codex-gui-lane-model-currency.md` である。本書は候補の oracle `CANDIDATE-U-CXGUI-001`〜`019` を記録する。正式 ID への昇格は、引用する test が main に入った後の docs PR で行う。

## 2. fixture

- hook の入力は、L6 §2.2 で採った形 (`tool_name: collaborationspawn_agent`、暗号化された `message` を含む) を固定 fixture にする。値は作り直し、実 session の ID や path は入れない。
- 最新の ID は astra `gpt-6.3-astra`、sol `gpt-6.2-sol`、terra `gpt-6.1-terra`、luna `gpt-6-luna` とし、port で渡す。実 Codex、実 `~/.codex` は使わない。
- 拡張機能の directory は一時の home の中に作り、`codex` の置き場所は test を動かす OS に合わせる。

## 3. oracle

| ID | 対象 | 入力・期待・テストレベル |
|---|---|---|
| `CANDIDATE-U-CXGUI-001` | matcher | 入力: 現物と配布用テンプレートの `.codex/hooks.json`。期待: agent-guard の matcher が `collaborationspawn_agent`、`spawn_agent`、`spawn_agents_on_csv` に完全一致する。旧 matcher に戻した写しは adapter の検査が失敗する。反例: 実際の `tool_name` に一致しない matcher を合格にする検査。レベル: unit。 |
| `CANDIDATE-U-CXGUI-002` | 最新の Luna | 入力: 実形の fixture で `gpt-6-luna`、effort は指定なし、`medium`、`high`。期待: すべて終了コード 0。反例: Claude の系列の規則で拒否する実装。レベル: integration (hook の command を実行)。 |
| `CANDIDATE-U-CXGUI-003` | 古い世代 | 入力: `gpt-5.6-luna`、`gpt-6.1-sol`。期待: 終了コード 2 で、stderr に同じ系列の最新の ID と `fork_turns` の案内が出る。反例: 別の系列を勧める実装、警告だけで通す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-004` | 指定なしと未知 | 入力: `model` 無し、空白、`gpt-reserve`、`luna`、`sonnet`。期待: すべて終了コード 2。指定なしの文には Luna の最新が入る。反例: 指定なしを通して root のモデルを引き継がせる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-005` | 最新より新しい ID | 入力: 記録が `gpt-6-luna` のときに `gpt-6.2-luna`。取得し直しの結果は (a) 最新が 6.2 の一覧、(b) 最新が 6 で 6.2 は非表示の一覧、(c) 取得できない。期待: (a) は許可、(b) は拒否、(c) は警告して許可。取得は 1 回だけ。反例: 新しい世代を止める実装、確かめられるのに非表示の ID を通す実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-006` | 取得できないが比べられる | 入力: 一覧の取得は時間切れ。GUI の記録は 3 日前の `gpt-6-luna`。`gpt-6-luna` と `gpt-5.6-luna` を渡す。期待: 前者は許可され stderr に経過時間が出る。後者は終了コード 2。反例: 取得の失敗だけで全部を止める実装、全部を通す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-007` | Claude 側の回帰 | 入力: `Agent` と `Task` の既存の fixture、`spawn_agents_on_csv`。期待: 判定は変わらない。反例: Codex の規則を Claude の道具に当てる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-008` | root の知らせ | 入力: root が (a) `gpt-6.2-astra` / `medium`、(b) `gpt-6.3-astra` / `low`、(c) `gpt-6.3-astra` / `medium`。期待: (a) は旧世代と選択欄の案内、(b) は基準外の effort、(c) は 4 系列の最新の ID だけ。どの文も、切り替えたとは書かない。反例: 系列の選び方を誤りとして出す実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-009` | 繰り返しと変化 | 入力: 同じ session で UserPromptSubmit を 3 回。3 回目の前に Astra の最新が `gpt-6.4-astra` に変わる。期待: 1 回目に出て、2 回目は出ず、3 回目に旧世代の知らせが出る。対象はこの repo の配線とする。配布先の UserPromptSubmit は #3073 で扱い、それまでは `U-CGENI-010` の 0 件に従う。反例: 毎回出す実装、SessionStart でしか比べない実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-010` | 対象の thread | 入力: `session_meta` が GUI の root、GUI の subagent、`codex_exec`。期待: 知らせは GUI の root だけに出る。反例: review の実行に知らせを混ぜる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-011` | 失敗と大きな transcript | 入力: (a) 記録が無く、最新を求められない、(b) 一覧を更新できず、記録は 3 日前、(c) (b) で、記録の Astra は `gpt-6.3-astra`、更新できなかった一覧にだけ新しい `gpt-6.4-astra` がある、(d) transcript が無い、(e) 末尾 4 MB に `turn_context` が無い 10 MB の transcript、(f) 空の標準入力、JSON として読めない標準入力、処理の中の例外。期待: hook は終了コード 0。(a) は「確かめられない」と出て ID は出ない。(b) と (c) は理由、直し方、「最新かは未確認」を添えた ID、一覧を最後に確かめた時刻が出る。(b) は、ID が同じでも、確かめられた状態から変わったときと、確かめ直せたときに出し直す。(c) は、Astra の ID が `gpt-6.4-astra` で、記録の `gpt-6.3-astra` は今わかる ID として出ない。添える時刻は、記録を最後に `refreshed` で解決した 3 日前の時刻 (記録の `resolvedAt`) と一致し、`gpt-6.4-astra` を確かめた時刻とは書かない。(d) と (e) は effort に触れない。(f) は何も標準出力に出さない。反例: 記録の古い ID に固定し、未確認の表示と時刻だけを合わせる実装、 全文を読む実装、古い ID や未確認の ID を最新として出す実装、記録の時刻を別の ID の確認時刻として出す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-012` | 既定の設定と取得元 | 入力: 古い世代と `low` を既定に持つ `config.toml` で SessionStart。拡張機能の directory に 2 つの版を置く。期待: 既定についての知らせが出て、`config.toml` の bytes は変わらない。新しいほうの同梱 `codex` で一覧を取る。保存済みの結果が 1 時間以内なら取得は 0 回。反例: 利用者の設定を書き換える実装、npm の CLI の一覧を GUI に使う実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-013` | 比べるものが無い | 入力: GUI と CLI の記録がどちらも無く、一覧の取得が (a) 時間切れ、(b) 非 0 終了、(c) 同梱の古い一覧だけを返す。それぞれに `gpt-5.6-luna` と `gpt-6-luna` を渡す。期待: すべて終了コード 2、理由は `codex_model_list_unavailable` で、直し方が出る。取得できるようになった後の `gpt-6-luna` は通る。反例: 最新が不明なら通す実装 (r2 の指摘)。レベル: integration。 |
| `CANDIDATE-U-CXGUI-014` | 系列の削除、提供終了、期限切れ | 入力: (a) 最新の一覧から luna が消え、記録には `gpt-6-luna` がある。その検査の後、取得できない状態でもう一度渡す。(b) 取得できず、記録の提供終了日が過ぎている。(c) 取得できず、記録が 7 日より古い。それぞれに `gpt-6-luna` と `gpt-5.6-luna` を渡す。期待: すべて終了コード 2 で、順に `codex_model_series_not_listed`、`codex_model_latest_unavailable`、`codex_model_record_expired` と、その直し方が出る。反例: 解決の失敗を「不明」として通す実装、古い記録へ戻る実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-015` | 記録の用意 | 入力: 記録が無い状態で SessionStart を実行し、その後の取得を失敗させて `gpt-6-luna` を起動する。別に、SessionStart の取得も失敗させ、次の prompt の取得は成功させる。期待: 1 回の取得で 4 系列の記録ができ、起動は取得なしで通る。後者は prompt の後に記録ができる。取得の失敗で session と prompt は止まらず、知らせに直し方が出る。次の prompt で記録ができる後者の復旧は、この repo の配線だけが対象である。配布先では、#3073 の配線までは、次の SessionStart か subagent の起動の検査が取得し直す。反例: 系列ごとに取得する実装、最初の起動まで記録を作らない実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-016` | CLI の記録、記録の汚染、検査の例外 | 入力: (a) GUI の記録が無く、取得は失敗、CLI の記録は 1 日前の `gpt-6-luna`。(b) GUI と CLI の記録が違う。(c) 取得できない状態で `gpt-9-luna` を渡した後に `gpt-6-luna` を渡す。(d) 記録の読み取りで例外を起こす。(e) 検査が内部の制限時間までに終わらない。期待: (a) は CLI の記録と比べ、`gpt-5.6-luna` は拒否。(b) は GUI を使う。(c) は記録が変わらず、後の `gpt-6-luna` が通る。(d) は比べるものが無ければ拒否。(e) は 60 秒より前に終了コード 2 を返し、subagent は起動しない。反例: 指定された ID を最新として保存する実装、例外で通す実装、内部の時間切れを終了コード 0 で通す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-017` | 拡張機能を探す場所 | 入力: 拡張機能が (a) `~/.vscode/extensions` だけ、(b) `~/.vscode-server/extensions` だけ、(c) 両方にあり Remote が新しい、(d) 両方にありローカルが新しい、(e) 両方にあり同じ版、(f) どちらにも無い、(g) Remote のほうが新しいが、その OS 用の `codex` が無い。期待: (a) と (d) と (e) と (g) はローカル、(b) と (c) は Remote の `codex` を選び、(f) は選ばない。版は数として比べ、`26.10` を `26.9` より新しいとする。反例: 片方の場所を常に優先する実装、directory 名を文字列として比べる実装。レベル: unit。 |
| `CANDIDATE-U-CXGUI-018` | Remote だけの環境と、見つからないときの拒否 | 入力: 記録が無い状態で、(a) `~/.vscode-server/extensions` だけに拡張機能があり、一覧を取得できる、(b) どちらにも拡張機能が無い、(c) (a) の配置で取得が非 0 終了する。(b) は、記録が 7 日より古い場合と、記録の提供終了日が過ぎている場合も渡す。それぞれに `gpt-6-luna` と `sonnet` を渡す。期待: (a) は `gpt-6-luna` が終了コード 0、`sonnet` が 2。(b) はすべて 2 で、理由の符号は変わらず、拡張機能が見つからないこと、探した 2 か所、入れて起動し直すことが出る。ログインの案内と home の絶対 path は出ない。(c) はすべて 2 で、通信とログインの案内が出て、拡張機能が見つからないとは出ない。反例: 見つからないときに通す実装、(b) と (c) に同じ直し方を出す実装。レベル: integration。 |
| `CANDIDATE-U-CXGUI-019` | 見つからないときの知らせ | 入力: 同じ session で、(a) どちらにも拡張機能が無い状態の SessionStart、(b) 同じ状態の UserPromptSubmit、(c) 拡張機能を入れた直後 (5 分以内) の UserPromptSubmit。別に、3 日前の記録がある状態で (d) 取得に失敗し、(e) 次に拡張機能が無くなる。期待: (a) は `CANDIDATE-U-CXGUI-018` の (b) と同じ直し方が出る。(b) は出ない。(c) は一覧を取得し、最新の ID が出る。(d) は通信とログインの案内が出る。(e) は、ID が同じでも、拡張機能が見つからないという直し方で出し直す。反例: 拡張機能を入れた後も 5 分間は探し直さない実装、直し方が変わっても出し直さない実装。レベル: unit。 |

## 4. 実機の確認 (CI 外)

hook を変えて Codex で承認した後、GUI の新しい turn で最新の Luna を 1 体、古い ID を 1 回起動し、前者が通り後者が拒否されること、知らせが lane の返答に出ることを確かめる。結果は Issue #2939 に記録する。

VS Code Remote の接続先 (Linux) では、記録が無い clone で同じ 2 つを渡し、前者が通り後者が拒否されることを確かめる。結果は Issue #3209 に記録する。

---
title: "L7 consumer generated instructions test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-generated-instructions.md
status: confirmed
updated: 2026-11-27
issue: 1524
---

# consumer 生成指示文の呼び出し表記 テスト設計 (issue #1524)

`CANDIDATE-` は未昇格の oracle である。001〜007 は候補 ID のまま保持し、§3.5 の 008〜010 は正式 ID (`U-CGENI-008`〜`010`) で宣言する。`CANDIDATE-U-CGENI-011` (Pack#46) は対の code / test PR が引用するまで候補のまま保持する。

## 1. 共通 fixture

§2 の fixture は、`consumer-generated-instructions.md` の契約に対し、生成器の出力をメモリ上または一時 dir で検査する。実リポジトリの working tree を対象にしない。

- F1: `package.json` が無い consumer の setup 出力。
- F2: `package.json` に `typecheck`、`lint`、`test` の 3 script がある consumer の setup 出力。
- F3: `package.json` はあるが `typecheck` / `lint` / `test` の script がどれも無い consumer の setup 出力。
- F4: `package.json` に `typecheck` script だけがあり、`test` script が無い consumer の setup 出力。
- F5: `package.json` に `test` script だけがあり、`typecheck` script が無い consumer の setup 出力。

生成ファイル集合は、setup が出す全 artifact (managed block 3 種、`.claude/commands/*`、生成 workflow、hook 設定の説明文を含む生成 text) とする。

## 2. oracle

| ID | 対象 | 入力・期待・反例 |
| --- | --- | --- |
| `CANDIDATE-U-CGENI-001` | bare の `ut-tdd <args>` の不在 | 入力: F1〜F5 の生成ファイル集合全体。期待: 正規表現 `/(^|[\s`(])ut-tdd[\s`]/m` (`.ut-tdd/` と `ut-tdd.mjs` は一致しない) が 0 件で、CLI 呼び出しはすべて `node .ut-tdd/bin/ut-tdd.mjs ` で始まる。反例: managed block だけを直し `.claude/commands/*` または hook 説明文に bare が残る実装は赤になる。 |
| `CANDIDATE-U-CGENI-002` | 接頭辞が定数 1 個から作られる | 入力: 生成器の source と定数を差し替えた生成。期待: `CONSUMER_CLI_PREFIX` を別値に差し替えると、全生成ファイルの呼び出しが差し替え後の値になり、`node .ut-tdd/bin/ut-tdd.mjs` のリテラルは定数定義の 1 か所だけに現れる。反例: 一部の文面が接頭辞を直書きしていると、差し替え後にその文面だけ旧値が残り赤になる。 |
| `CANDIDATE-U-CGENI-003` | npm script の案内が条件付き | 入力: F1 / F2 / F3。期待: F1 と F3 では `npm run typecheck` / `npm run lint` が、条件文 (「package.json に ... script があれば」) の外に現れない。F2 では定義済み script への案内が出る。反例: test コマンドが F1 で `npm run typecheck` を無条件に要求する実装は赤になる。 |
| `CANDIDATE-U-CGENI-004` | 生成 workflow の npm 段の条件 | 入力: F1〜F5 の生成 workflow の typecheck 段と test 段。各段の `run` 本文を、`npm` を呼び出し記録用の stub に差し替えた一時 dir で実行し、呼ばれた script 名の集合を比べる。期待: F1 と F3 では空集合、F2 では `typecheck` と `test`、F4 では `typecheck` だけ、F5 では `test` だけ。未定義の script は実行されず、定義済みの script は実行される。反例: script ごとの確認を消して `package.json` の存在確認だけを残す実装は、F3〜F5 で未定義の script を実行して赤になる。無条件の npm 段は F1 で赤になる。 |
| `CANDIDATE-U-CGENI-005` | setup doctor の表記の一致 | 入力: F1〜F5。期待: managed block・`.claude/commands/*`・生成 workflow が書く consumer setup doctor の表記は `doctor --profile consumer-setup-smoke` の 1 種類で、`doctor --setup-smoke` は生成ファイル集合に 0 件。反例: workflow だけが `--setup-smoke` のままの実装は赤になる。 |
| `CANDIDATE-U-CGENI-006` | 別名の受理と CI 方針 lint の役割 | 入力: (a) `doctor --setup-smoke` と `doctor --profile consumer-setup-smoke` の解決。(b) profile 形の生成 workflow を role `setup_builtin`・profile `source` として `analyzeGithubCiPolicy` に渡した結果。(c) role `pack_template`・profile `pack` の workflow のうち、`node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke` の段を欠くものと、doctor を `--setup-smoke` 無しで呼ぶもの。期待: (a) 2 つの表記が同じ profile に解決される。(b) `ok: true` で violations が 0 件。(c) 前者は `missing_step` (`setup smoke doctor`)、後者は `forbidden_full_doctor` を返す (現行の Pack 方針が変わらない)。反例: 本 Issue を理由に `PACK_REQUIRED_STEPS` や `forbidden_full_doctor` を緩める実装は (c) で赤になる。生成 workflow に Pack の段を適用し始める実装は (b) で赤になる。 |
| `CANDIDATE-U-CGENI-007` | template と setup 生成の parity | 入力: `docs/templates/adapter/` の `AGENTS.md` / `CLAUDE.md` と、setup が生成する同名 artifact の managed block。期待: 本文が一致し、template 側にも bare の `ut-tdd <args>` が無い。反例: `src/setup/templates.ts` だけを直して `docs/templates/adapter/` が旧表記のままの実装は赤になる。 |
| `U-CGENI-008` | Claude lane 通知の案内の存在と置き場所 (§3.5、#1072) | 入力: F1〜F5 の生成ファイル集合。期待: `AGENTS.md` の managed block に `node .ut-tdd/bin/ut-tdd.mjs memory add --notify-claude` を含む箇条書きがちょうど 1 項目あり、「Claude lane に宛てた」memory に付けることと、宛てない memory には付けないことを書く。`CLAUDE.md` と `.claude/CLAUDE.md` の managed block には `--notify-claude` が 0 件。反例: CLAUDE.md 側にも置く実装、`AGENTS.md` に無い実装は赤になる。 |
| `U-CGENI-009` | 案内文の表記と template の parity (§3.5、§3.1) | 入力: `CONSUMER_CLI_PREFIX` を別値に差し替えた生成と、`docs/templates/adapter/AGENTS.md`。期待: 案内文の呼び出しは差し替え後の接頭辞で始まり、bare の `ut-tdd memory add` が 0 件。template 側の本文は setup 生成の managed block と一致する。反例: 案内文だけ接頭辞を直書きする実装、template を更新し忘れる実装は赤になる。 |
| `U-CGENI-010` | 範囲外を足さない (§3.5) | 入力: F1〜F5 の生成ファイル集合と hook 設定。期待: `UserPromptSubmit` の hook 定義が 0 件、`notify claude` と `inbox watch` の案内が 0 件で、`claude-memory-wake` の timeout は変更前の値のまま。反例: 本 Issue を理由に受け取る側の hook (#1970) や wake window の延長を足す実装は赤になる。 |
| `CANDIDATE-U-CGENI-011` | 途中経過を `--notify-claude` で送らない案内 (§3.5、Pack#46) | 入力: F1〜F5 の生成ファイル集合と `docs/templates/adapter/AGENTS.md`。期待: `AGENTS.md` の managed block の Claude lane 通知の箇条書きは引き続きちょうど 1 項目で、(a) `--notify-claude` を返事・review 依頼・引き継ぎに使うこと、(b) 途中経過は `--notify-claude` で送らず Issue / PR のコメントに書くこと、(c) 送るなら `--notice-kind status` を付けることを書く。`CLAUDE.md` と `.claude/CLAUDE.md` の managed block には `--notice-kind` が 0 件。template と生成物の当該項目は同じ本文 (parity)。反例: 途中経過の案内が無い実装、別の箇条書きに分ける実装、CLAUDE.md 側にも置く実装は赤になる。`U-CGENI-008` / `009` / `010` は変わらず成り立つ (新しい hook・CLI・`notify claude` の案内は足さない)。 |

---
title: "L7 consumer worktree runtime test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/consumer-worktree-runtime.md
status: confirmed
updated: 2026-11-27
issue: 1525
---

# consumer worktree の runtime 入口 テスト設計 (issue #1525)

## 1. 位置付け

対になる設計文書は `dev/docs/design/harness/L6-function-design/consumer-worktree-runtime.md` (未実装の目標契約) の §3 入口、§4 案内、§5 不変条件である。共有の `dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md` には索引行を足さない。本書が詳細の正本であり、`U-CWTRT-001`〜`010` を正式 oracle として宣言し、新規 install transaction rollback の追加契約を `U-CWTRT-011` として記録する (2026-11-16 に候補 ID から正式 ID へ昇格、Issue #1592)。2026-11-10 (Issue #1602) に、runtime 欠落時の launcher の三分割 (設計 §4) の oracle として `U-CWTRT-012`〜`015` を候補として足し、同日 (#1602) に正式 ID へ昇格した。

## 2. fixture

- 一時ディレクトリに git repo を作り、`git worktree add` で linked worktree を作る。実 repo・実 `.git`・実ネットワークは使わない。
- main の runtime は、テスト用に生成した小さな Release directory と anchor digest から既存の導入経路で入れる。キャッシュは一時 repo の `git-common-dir` 配下に置く。
- launcher の行 (007 / 008) は、生成された launcher と guard の argv を子プロセスで実行し、stderr と exit code を観測する。
- rollback 候補 (011) は、#1525 の worktree runtime 導入実装を前提に、一時 repo の main + linked worktree と実 verified Release を用い、production の setup capture/restore transaction を通す。ネットワークを使わず、Linux / Windows の両方で実行できる構成にする。対象はこの一時 repo 内だけとする。

## 3. 候補の oracle

| ID | 対象 | 入力・期待・反例 |
|---|---|---|
| `U-CWTRT-001` | 同じ版の導入 | 入力: main に版 A が有効、キャッシュに版 A の Release、linked worktree。期待: `setup --worktree <path>` が成功し、worktree の identity の `release_id` / `artifact_set_digest` / `compiled_esm_digest` が main と一致し、launcher 経由の guard が exit 0 で動く。反例: digest を照合せず最新または別の版を入れる実装。main の bundle をコピーして identity が worktree と合わない実装。 |
| `U-CWTRT-002` | キャッシュの再利用と明示の Release 入力 | 入力 (a): キャッシュに版 A の検証済み Release がある。期待: ネットワーク関数を呼ばず (呼ぶと失敗する stub を渡す)、検証を通して導入する。入力 (b): キャッシュが無く、Release 入力の引数も無い。期待: `worktree_entry_cache_missing` で何も書かない。入力 (c): キャッシュが無く、`--consumer-runtime-release` に版 A の正当な Release directory、`--expected-consumer-digest` にその anchor を併記する。期待: 成功し、worktree の identity が main と一致し、main の active pointer・キャッシュ (作られないまま)・他の worktree の bytes が不変。入力 (d): (c) の anchor を不正な値にする、または版 B の正当な Release とその anchor を渡す。期待: 検証失敗または `worktree_entry_pin_mismatch` で拒否し、worktree・main・キャッシュ・他の worktree に書き込みを残さない。反例: キャッシュ無しのとき黙って取得する実装、検証せずキャッシュを信用する実装、キャッシュが無ければ引数に関係なく常に `worktree_entry_cache_missing` を返す実装、明示の Release 入力で anchor や版を照合しない実装。 |
| `U-CWTRT-003` | 改ざんの拒否 | 入力: キャッシュの asset を 1 byte 変える、または別の版の asset と差し替える。期待: 検証失敗または `worktree_entry_pin_mismatch` で、worktree に runtime・launcher を残さない (巻き戻す)。反例: 検証を通ったあとに pin 照合を省く実装、失敗後に半端な bundle が残る実装。 |
| `U-CWTRT-004` | main 未導入の拒否 | 入力: main に active pointer が無い。期待: `worktree_entry_main_not_activated` で書き込みなし、メッセージが main での setup を案内する。反例: キャッシュの版を勝手に採用して worktree だけ導入する実装。 |
| `U-CWTRT-005` | pin を変えない | 入力: 版 A の main、キャッシュに版 A と版 B。期待: 導入後も main の active pointer・キャッシュ・他の worktree の bytes が不変、worktree に版 B が入る経路が無い (版 B を指す引数・環境変数を渡しても版 A のまま、または拒否)。版 A を指す正当な明示の Release 入力は拒否せず導入する (002 の (c))。worktree に既に別の版があれば `consumer_runtime_update_unsupported`。反例: 引数で版を選べる実装、worktree 導入が main の pointer を書き換える実装。 |
| `U-CWTRT-006` | main worktree の扱い | 入力: `--worktree` に main worktree の path、および git 管理外の path。期待: 何も書かず `worktree_entry_not_linked` で exit 非 0 (no-op の成功にしない)。反例: main を成功扱いで終える実装、git 管理外へ runtime を書く実装。 |
| `U-CWTRT-007` | launcher の案内 (runtime 欠落) | 入力: launcher はあるが active pointer が無い。期待: stderr に符号と、実行すべきコマンド (`setup --worktree <絶対パス>`) を含む文が出て、exit 2。他の deny 符号 (`consumer_runtime_digest_mismatch` など) は従来どおり符号のみ・exit 78。反例: 案内を出しつつ exit 0 にする実装、全 deny 符号へ案内を広げる実装、`MODULE_NOT_FOUND` のスタックを出す実装。 |
| `U-CWTRT-008` | guard の起動断片 (launcher 欠落) | 入力: launcher 自体が無い worktree で、生成された consumer の agent-guard / work-guard の argv を実行する。期待: stderr に案内文 1 つ、exit 2、`MODULE_NOT_FOUND` を含まない。launcher があるときは従来の launcher を起動する。記録 / session hook の argv は従来のまま。反例: 記録 hook まで起動断片に置き換える実装、launcher の有無を見ずに常に案内を出す実装。 |
| `U-CWTRT-009` | 案内の経路 | 入力: 007 / 008 の出力。期待: block 理由は guard と同じ stderr + exit 2 の経路 (`.claude/hooks/agent-guard.ts` の block と同じ)。案内文が 1 つのコマンドを名指しする。反例: stdout だけに出す実装。 |
| `U-CWTRT-010` | キャッシュの key | 入力 (a): main の `release_id` が `rel-sha256:<hex 64 桁>` の正当な版 A。期待: キャッシュの置き場が `<git-common-dir>/ut-tdd/runtime-cache/<hex 64 桁>/` で、ディレクトリ名に `:` を含まず、Windows と Linux の両方で作成と読み込みが成功する (001 と同じ導入が通る)。入力 (b): main の identity の `release_id` を schema に合わない値 (prefix 違い、桁数違い、大文字 hex、`..` や区切り文字を含む値) にする。期待: `worktree_entry_main_not_activated` で、キャッシュ配下にディレクトリを作らず何も書かない。入力 (c): 版 A の key のディレクトリに版 B の正当な Release を置く。期待: 検証失敗または `worktree_entry_pin_mismatch` で拒否し、何も残さない。反例: `release_id` をそのままディレクトリ名にする実装 (Windows で作れない)、`:` を別の文字に置換して衝突の余地を残す実装、schema に合わない `release_id` から path を組み立てる実装、ディレクトリ名が key と一致すれば中身を照合しない実装。 |
| `U-CWTRT-011` | runtime 公開後・launcher 公開前の transaction rollback | 入力: 一時 repo に main と linked worktree を作り、検証済み Release を使って production の capture/install/restore 経路から新規 install する。internal optional `ConsumerWorktreeSetupFault` の `afterRuntimePublishBeforeLauncher` callback 到達時に、runtime が実在し launcher がまだ未公開であることを前提 assert し、その callback から識別可能な例外を同期 throw する。期待: callback は1回到達し、setup はその失敗を返し、production rollback 後の linked worktree の runtime・launcher・その親 directory、および main の runtime / cache / 別 linked worktree の対象領域の存在・path構造・bytes・mode がすべて事前 snapshot と一致する。transaction が作った一時ファイルも残らない。初期状態が不在の場合と、runtime以外に既存ファイルがある場合を検証する。対照として fault seam 無しの同じ導入は成功して runtime と launcher が揃い、既に同じ版が導入済みの経路では seam が呼ばれないことを確かめる。反例: hook が到達しない (誤った境界に置かれた、または無視された)、launcher が hook より前に公開される、例外を成功扱いする、または rollback を省略・迂回して runtime / launcher / 親 directory / 一時ファイルのいずれかを残す実装。 |
| `U-CWTRT-012` | 欠落 × 記録 / session hook は fail-open (Issue #1602) | 入力: launcher はあるが active pointer が無い worktree で、生成された launcher を argv `session start` / `session summary` / `hook post-tool-use` / `hook claude-memory-wake` / `hook subagent-stop` の 5 通りで子プロセス実行する。期待: 各々 exit 0、stdout は空、stderr は `consumer_runtime_absent` の符号と案内を含む 1 行だけ。テストレベル: unit (生成 launcher の子プロセス実行)。反例: 記録 hook も exit 2 にする実装 (Stop / SubagentStop の続行の繰り返しと setup 誘導を生む)、stdout に出す実装、複数行の stderr を出す実装。 |
| `U-CWTRT-013` | 欠落 × guard は block のまま (Issue #1602) | 入力: 同じ状態で argv `hook agent-guard` / `hook work-guard`。期待: 各々 exit 2、stderr に符号と案内文 (`setup --worktree <絶対パス>`) を含む。`U-CWTRT-007` / `009` と同じ観測であり、既存ケースの実装を共有してよい。テストレベル: unit。反例: 三分割の導入で guard まで exit 0 に寄せる実装。 |
| `U-CWTRT-014` | 欠落 × 集合外は fail-close (Issue #1602) | 入力: 同じ状態で argv `status` と、未知の hook 名 (`hook unknown-hook`)、および argv 無し。期待: 各々 exit 0 でなく非 0 (案内文と exit 2)。他の deny 符号 (`consumer_runtime_digest_mismatch` など) は従来どおり exit 78 で、三分割の対象にならない。テストレベル: unit。反例: 欠落なら一律 exit 0 にする実装 (runtime が無いのに `status` が成功に見える偽の緑)、集合を前方一致や部分一致で広げる実装。 |
| `U-CWTRT-015` | (b) の集合の単一定義源 (Issue #1602) | 入力: `src/lint/project-hook.ts` の hook 定義と `renderConsumerNodeWrapper()` の出力 (静的)。期待: (b) の集合が、`onFailure: "block"` を持たない hook の `wrapperArgs` の先頭 2 語 (launcher の後ろ) と過不足なく一致する。launcher の生成物が、その集合を生成時に埋め込んだもの以外に手書きの hook 名の一覧を持たない (hook 定義に無い名前の文字列リテラルの一覧が無い)。定義側に hook を足すと launcher の集合も変わる (定義を 1 つ増やした入力で生成し直して確かめる)。テストレベル: unit (静的照合)。反例: launcher に独自の一覧をべた書きして lint の定義と乖離する実装。 |
| `U-CWTRT-016` | linked worktree の solo 入口: main に runtime が無い (Issue #2018) | 入力: 一時 repo に main と linked worktree を作り、main には何も入れない。cwd を linked worktree にして `setup --solo --consumer-runtime-release <正当な Release directory> --expected-consumer-digest <正当な anchor>` を流す。期待: `worktree_entry_options_invalid` で exit 1、メッセージに `setup --worktree <worktree の絶対パス>` を含む。worktree の `.ut-tdd/` (active pointer・bundle・launcher)・main・共有キャッシュ・他の worktree の存在・path 構造・bytes が実行前の snapshot と一致する。対照: 同じ状態から `setup --worktree` を流すと `worktree_entry_main_not_activated` (004) になる。反例: 入口で拒否せず worktree に独立した runtime を作る実装 (2026-11-27 の実測 A)、Release 検証や identity bootstrap の後で拒否して書き込みを残す実装。 |
| `U-CWTRT-017` | linked worktree の solo 入口: main に同じ版がある (Issue #2018) | 入力: main に版 A が有効、linked worktree、cwd は linked worktree。版 A の正当な Release directory と anchor で `setup --solo --consumer-runtime-release ...` を流す。期待: `worktree_entry_options_invalid` で exit 1 (同じ版でも拒否。通す側の例外を作らない)、書き込みは 016 と同じく snapshot と一致する。対照: 同じ入力を `setup --worktree <path> --consumer-runtime-release ... --expected-consumer-digest ...` に変えると 002 の (c) どおり成功する。反例: 版が一致すれば solo 入口でも通す実装 (入口が 2 つになり照合が二重になる)、拒否の代わりに main の bundle をコピーして成功させる実装。 |
| `U-CWTRT-018` | linked worktree の solo 入口: main に違う版がある (Issue #2018) | 入力: main に版 A が有効、linked worktree、cwd は linked worktree。版 B の正当な Release directory と anchor で `setup --solo --consumer-runtime-release ...` を流す。期待: `worktree_entry_options_invalid` で exit 1 (`consumer_runtime_update_unsupported` でも `worktree_entry_pin_mismatch` でもない。入口の拒否であり版の照合まで進まない)、worktree に runtime・launcher が残らず、main の active pointer と bundle の bytes が版 A のまま不変。判定は git-dir ≠ git-common-dir の事実 1 つで入口で 1 回だけ行い、下層へ明示の引数で渡す (下層の呼び出しに判定済みの値が渡り、下層が git を再度呼ばないことを spy で確かめる)。main root の cwd での版 B の導入の結果は本 oracle では変えない (main root の挙動は main の #930 L6 `dev/docs/design/harness/L6-function-design/consumer-runtime-update.md` と L7 `dev/docs/test-design/harness/L7-unit/L7-consumer-runtime-update-test-design.md` の `CANDIDATE-U-RTUPD-001` / `005` が持つ。いまは `consumer_runtime_update_unsupported`)。反例: worktree に版 B が入る実装 (実測 C)、install 後の `worktree_entry_pin_mismatch` の rollback に頼って落とす実装、下層が独自に git を再判定する実装。 |

## 4. 段の扱い

- `U-CWTRT-001`〜`010` は既存の正式 oracle である。ここでは変更しない。登録＋Red の `it.fails` を維持し、実装 PR で実装完了したケースを `it` に戻す。
- `U-CWTRT-011` (Issue #1592) は 2026-11-16 に正式 oracle へ昇格した (src を含まない昇格 PR で接頭辞 `CANDIDATE-` を外し、テストの引用も同時に改めた)。同期 fault を注入する rollback の期待は Red (`it.fails`) として登録済みで、前提確認と成功対照は `it.fails` の外で実施する。Green の実装 PR で `it` に戻す。実装は新規 install のみ hook を 1 回通し、`already-installed` は hook を呼ばない。
- `U-CWTRT-012`〜`015` (Issue #1602) は 2026-11-10 に正式 oracle へ昇格した (src を含まない昇格 PR で接頭辞 `CANDIDATE-` を外し、テストの引用も同時に改めた)。まだ成り立たない期待 (012・015) は Red (`it.fails`) として登録し、Green の実装 PR で `it` に戻す。現行の実装で既に成り立つ期待 (013・014) は `it` で登録する (成り立つ期待に `it.fails` を付けると失敗するため)。設計書保護の三段階に従う。`U-CWTRT-013` は既存の `U-CWTRT-007` と観測が重なるため、実装時は共有の fixture を使い、重複する assert を増やさない。
- `U-CWTRT-016`〜`018` (Issue #2018、設計 §3.1) は 2026-11-27 に正式 oracle へ昇格した (src を含まない昇格 PR で正式 ID を付け、テスト題名も同時に改めた)。Red (`it.fails`) は維持し、Green の実装 PR で `it` に戻す。
- **改訂する既存の凍結 oracle**: `U-CWTRT-005` (pin を変えない)。既存の期待は 1 つも弱めない。追加するのは「cwd が linked worktree のときの `setup --solo --consumer-runtime-release` は worktree へ入れる経路に含まれず、入口で拒否される (`U-CWTRT-016`〜`018`)」の 1 文で、005 の「worktree に版 B が入る経路が無い」の範囲を solo 入口へ広げるものである。`U-CWTRT-002` (c) の「版 A を指す正当な明示の Release 入力」は `--worktree` の経路についての期待であり、変えない。005 の「worktree に既に別の版があれば `consumer_runtime_update_unsupported`」は、追従手段 (設計 §3.2 未決) が決まるまで維持する。`U-CWTRT-001`〜`004`・`006`〜`015` は変えない。
- 受け入れには、実際の Claude Code で runtime の無い worktree の Edit が案内つきで止まることを 1 回確かめた記録を含める (自動テストの oracle ではない)。

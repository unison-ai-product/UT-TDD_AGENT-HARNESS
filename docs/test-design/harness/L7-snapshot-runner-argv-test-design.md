---
title: "L7 snapshot runner argv test design"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
updated: 2026-12-22
pair_artifact: docs/design/harness/L6-function-design/snapshot-runner-argv.md
issue: 1469
---

# snapshot runner の argv 境界 テスト設計 (issue #1469)

## 1. 位置付け

対になる設計文書は `docs/design/harness/L6-function-design/snapshot-runner-argv.md` である (未実装の目標契約)。本書の正式 oracle `U-SNAPARG-001` / `U-SNAPARG-002` は、Red PR #1479 で候補 Red として登録・確認した契約を、Red 証拠の引用後に正式 ID へ昇格したものである。対応する test name と挙動は `tests/snapshot-runner-argv-candidates.test.ts` に置く。src/scripts を含む実装と `it.fails` の解除は後続の Green 段階で行う。

## 2. fixture と実行境界

runner の起動境界を子プロセス fixture と spawn preload の注入で観測する。本物の clone、install、DB rebuild、Vitest は起動しない。help と unknown の候補では clone/install/DB rebuild/Vitest の入口が呼ばれないことを記録済み spawn から判定する。許可 option の互換テストでは clone/install/DB rebuild/Vitest の各子プロセスを fixture 内で stub し、Vitest entrypoint に到達したときの argv を比較する。fixture setup・preload・子プロセス起動の失敗は候補 Red とみなさない。

## 3. 正式 oracle

| ID | 軸 / 入力 | 期待 | 落とす退行 |
|---|---|---|---|
| `U-SNAPARG-001` | `--help` と `-h` を個別に起動 | どちらも usage を表示して exit `0`。clone、install、DB rebuild、Vitest の spawn は 0 件 | alias の片方の欠落、help の non-zero、help 後に重い stage を開始 |
| `U-SNAPARG-002` | `-z` と `--not-a-vitest-option` をそれぞれ単独で起動 | exit は非 `0`。未知 option の診断・当該 token・clone/install/DB rebuild/Vitest の spawn 0 件、許可 option の一覧、独立 token としての `--` の説明を3つの独立した assertion 群で確認する | 未知 option の透過、diagnostic 欠落、一覧の欠落、separator の案内欠落、clone/install/DB rebuild/Vitest のいずれかを起動してから未知 option で失敗 |
| `U-SNAPARG-003` | `--minWorkers=1` と `--minWorkers 1` を `parseSnapshotRunnerArgs` に渡す | どちらも `kind: "unknown-option"` で `token` は `--minWorkers`。Vitest 4 で削除された option を受理しない (Red: 実装が受理している間は `it.fails`) | 削除済み option の受理、Vitest 側での `Unknown option` 失敗 |
| `U-SNAPARG-004` | runner が報告する許可 option の一覧の各 option を、固定版 Vitest の実際の CLI 定義 (stub なし) で解析する | 全 option が `checkUnknownOptions` を通る。値取り option は値つき、`--browser` は bare で検査する。Vitest 4.1.12 では `--minWorkers` が残る間に赤くなる | 固定版の Vitest が拒否する option を許可集合に残す退行 |
| `U-SNAPARG-006` | 実行 snapshot に config が root のみ、dev のみ、両方同一 bytes、両方不一致、両方欠落の各 fixture を作り、`buildSnapshotVitestArgs` を呼ぶ | 片側ならその絶対 path、同一なら root の絶対 path を選び、`run`, `--config`, path を user argv より前に 1 組だけ置く。不一致・欠落は clone 後、Vitest 前に throw し、cleanup を維持して Vitest argv を作らない | config の消失、相対 path、dev のみを見落とす、同一 config の不要拒否、不一致や欠落の fail-open |
| `U-SNAPARG-007` | 利用者 argv の separator 前に `--config <v>`, `--config=<v>`, `-c <v>`, `-c=<v>` を直接、および `-t` の直後の値位置で個別投入して clone 呼出し境界を観測する。`--config=a --config=b` の重複も別ケースにする。U-SNAPARG-007/008 で挙げる config token 群と `-t --no-c` を separator 後にも投入して固定 parser を観測する。固定 Vitest CLI には重複 `--config` を直接渡す | separator 前の明示上書きは値位置を含め clone より前に拒否し、重複を通さない。固定 parser は重複 `--config` を `Expected a single value` で拒否し、`-c <v>` / `-c=<v>` だけでは injected config を変えない。separator 後は各形を同順で保ち、固定 parser の config は runner 選択値のまま | 利用者による config すり替え、重複値の後勝ち、`-c` と `--config` のparser差の誤解、separator passthrough の破壊 |
| `U-SNAPARG-008` | 固定 Vitest 4.1.12 parser と runner argv 境界で `-t --config=<v>`, `-t --config <v>`, `-t -c=<v>`, `-t -c <v>`, `-t -c`, `-t -c --reporter=dot`, `-t -c x`, `-t --no-config`, `-t -no-config`, `-t --no-c`, `-t=-c` を個別に観測する | 値位置でも明示上書きの4形は runner が clone 前に拒否する。bare `-c` の後続値が無い / 次が dash-start の2形は拒否せず config を維持し `-t=true`。生 parser の `-t -c x` は config を維持し `testNamePattern=true`, `args=[]` で `x` は値・位置引数のどちらにも残らないが、runner は明示 `-c x` として拒否する。`--no-config` / `-no-config` の `options.config` は文字列 `"false"` となるので拒否する。`--no-c` は config 固定のため拒否しない。`-t=-c` は単一 token で保持する | 値位置での上書き漏れ、値なし `-c` の過剰拒否、no-config 型の誤記や拒否漏れ、`-t=-c` の分割 |

`U-SNAPARG-006` と `U-SNAPARG-008` は `tests/snapshot-vitest-config-execution.test.ts` に結び付け、config path 選択、user argv 注入順、固定 parser の `config` 値を独立に assert する。`U-SNAPARG-007` は同ファイルで config option の argv を検査し、separator 前の拒否と clone 未起動は `tests/snapshot-runner-argv-candidates.test.ts` の spawn fixture で assert する。snapshot config の欠落・不一致後に Vitest を起動しないことと cleanup は config execution fixture で確認する。

## 4. 既存互換テスト (candidate ではなく通常 `it`)

以下は新しい候補 ID を作らず、現行利用を保つ通常の互換テストとして固定する。どのケースも fake Vitest 境界に到達した argv が入力 token と一致し、本物の外部 stage は起動しない。

| 軸 | 入力例 | 期待 |
|---|---|---|
| `-t` の alias・値空白形式 | `-t` + `name pattern` | `run` の後ろに同じ 2 token を渡す |
| 値取り option の equals 形式 | `-t=name pattern`, `--testNamePattern=name pattern`, `--reporter=dot`, `--maxWorkers=2`, `--shard=1/2` | 各 token を分割・再解釈せず順序どおり渡す |
| 値取り option の空白形式 | `--testNamePattern`, `--reporter`, `--maxWorkers`, `--shard` の後に値 | option と値を別 token のまま順序どおり渡す |
| caller 追加分 | `--exclude` / `--pool` の空白・equals 形式 | どちらの書式も受理し、値を保って渡す。`--exclude` は複数指定も順序保持する |
| 値なし option | `--browser` | bare token をそのまま渡す |
| positional test path | `tests/one.test.ts` | path を加工せず渡す |
| separator escape hatch | `--`, `--not-a-vitest-option`, `opaque positional value` | separator と tail 全体をそのまま順序保持して渡す |
| watch batch-only 互換 | `--watch`, `-w`, `--watch=<value>` を separator 前後でそれぞれ指定 | 現行 batch-only 診断で非 `0`。clone と Vitest の spawn は 0 件。allowlist 判定の透過より batch-only の拒否を優先する |

`--minWorkers` は §4 の互換対象から外した (Vitest 4 で削除、`U-SNAPARG-003` が拒否を固定する)。`tests/snapshot-runner-argv-candidates.test.ts` の `--minWorkers` の受理ケースと許可 token 一覧は、実装 PR (Green) で削除する。§2 の stub は Vitest を差し替えるため option の受理可否を検出できず、受理可否の検査は `U-SNAPARG-004` が実際の CLI 定義で担う。

## 5. 境界と重複の回避

既存 oracle `U-TESTHYGIENE-045` / `U-TESTHYGIENE-046` は watch 拒否と watch script 不在を所有する。本書の `U-SNAPARG-001` / `U-SNAPARG-002` は help と unknown-option の新契約を所有し、watch を新しい oracle として重ねない。通常互換テストは現在の `assertBatchVitestArgs` の観測を固定する。separator は allowlist 判定だけを省略し、watch を通す迂回路にはしない (control #6513968105)。

## 6. Windows shard のレポート出力先 (Issue #1063)

| ID | 軸 / 入力 | 期待 | 落とす退行 |
|---|---|---|---|
| `CANDIDATE-U-SNAPARG-005` | `--outputFile` を最初の `--` より前に置く。空白を含む同じパスを使い、値を別 token にする形式と equals 形式を試す。後ろに置いた両形式も比較する | 前では runner の許可集合で受理し、入力 token を同じ順で渡す。固定版 Vitest の実際の CLI 定義では `outputFile` が同じパスになる。後ろでは separator と tail を保持し、`outputFile` が設定されない | 許可集合からの欠落、値の分割・変更、separator を除去するか後ろの token を option に移す退行 |

runner の透過と Vitest の option 解釈は、それぞれの引数パーサーで観測する。CLI 本体の実行やファイル出力はこの oracle の対象外とする。

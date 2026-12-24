---
layer: L7
executed_at_layer: L7
artifact: test-design
status: draft
plan_id: PLAN-L7-628-pack-consumer-runtime-release-install
github_issue_id: 418
---

# Pack Release から consumer runtime を有効化する producer / installer の test design

`PLAN-L7-628` と `PLAN-REVERSE-628` 専用の pair artifact である。Release asset 集合 (§3)、
`consumer-runtime.json` schema v1 (§4)、producer (§5)、installer (§6) を Red oracle として固定する。
consumer-local runtime の原子性・hostile path・history chain は `PLAN-L7-516` の
`CANDIDATE-U-PACKNODE-*` が所有し、本書は再採番・再所有しない。clean fixture の E2E と guard の実動確認は
`PLAN-L7-531` の `CANDIDATE-ST-PACKCANARY-*` が所有する。

各 mutation は他の入力が整合した状態で 1 軸だけを変える。deny の期待結果には、consumer root 外 write 0、
`active.json` 不変 (不在なら不在のまま)、launch 0 を常に含める。

| Oracle | 変異軸 / Given・When | 期待結果 |
| --- | --- | --- |
| `CANDIDATE-U-PACKRT-001` | producer を tag の source revision で実行する。作業ツリーに未 commit 変更と untracked ファイル (allow prefix 配下を含む) を置いた状態でも実行する | 出力は exact 5 asset (`<tag>.tar.gz` / `.tar.gz.sha256` / `.ut-tdd.mjs` / `.consumer-runtime.json` / `.consumer.sha256`)。未 commit 変更・untracked の内容はどの asset にも入らない。同じ revision を 2 回実行して `consumer-runtime.json` と `.consumer.sha256` の bytes が一致する |
| `CANDIDATE-U-PACKRT-002` | `consumer-runtime.json` の各 field を 1 つずつ欠落・型違い・unknown field 追加・`schema_version` 変更する | installer と producer の自己検証が同じ検証関数で deny する。typed error を返し、install を開始しない |
| `CANDIDATE-U-PACKRT-003` | producer を絶対パスにユーザー名・空白・日本語を含む作業ディレクトリで実行する。別に、receipt の `node.path` / `npm.cli_path` が user home 配下を指す toolchain で実行する | 前者: 5 asset (`consumer-runtime.json` の receipt を含む) のどこにも作業ディレクトリ・user home 配下 path・ユーザー名・環境変数値が現れない (bytes 走査)。receipt は `PLAN-L6-93` の封印 bytes と一致し (無加工)、`node.path` / `npm.cli_path` の toolchain path だけが許容される。旧 `manifest.json` を出力しない。後者: fail-close し、asset を 1 件も出力しない |
| `CANDIDATE-U-PACKRT-004` | producer を reviewed 以外の Node 版で実行する、途中で Node generation の生成を失敗させる、出力先への移動を失敗させる | fail-close し、出力先に部分 asset を 1 件も残さない |
| `CANDIDATE-U-PACKRT-005` | Release asset だけを置いた `<release-dir>` と空の consumer root (git init のみ、source repo・Pack checkout なし) で `node <release-dir>/<tag>.ut-tdd.mjs setup --solo --consumer-runtime-release <release-dir> --expected-consumer-digest <anchor>` を実行する | `.ut-tdd/runtime/activation/active.json` が生成され、`node .ut-tdd/bin/ut-tdd.mjs --help` が exit 0。`consumer_runtime_absent` にならない。`<release-dir>` を削除した後も launcher が起動する |
| `CANDIDATE-U-PACKRT-006` | `<tag>.ut-tdd.mjs` / `<tag>.consumer-runtime.json` の bytes を 1 byte 変える、`.consumer.sha256` の行を欠落・余剰・順序入替・別ファイル名にする | sha256 検証で deny。install を開始しない |
| `CANDIDATE-U-PACKRT-007` | (a) installer として実行するモジュールを改変し、`.consumer.sha256` も改変後の値に書き換えて整合させる (実行中のモジュールが `generation.compiled_esm_digest` と異なる)。(b) receipt の `compiled_cli.sha256` と `generation.compiled_esm_digest`、`release.source_revision` と attestation の `artifactSourceCommit` を各 1 軸で食い違わせる。(c) coherent multi-asset forgery: 改変 installer に合わせて `generation.compiled_esm_digest`・receipt (`compiled_cli.sha256`・`receipt_digest`・`generation_id`)・PF-5 control manifest 複製と attestation・`.consumer.sha256` を全て整合的に再計算する。(d) `--expected-consumer-digest` を未指定・形式違反・別 release の値にする | (a)(b) は自己 digest 照合 / PF-5 束縛検査で deny。(c) は、真正 release の anchor を `--expected-consumer-digest` に渡すと手順 0 で `consumer_runtime_anchor_mismatch` により deny され、consumer root への write 0。対照として anchor 照合だけを外した mutation では (c) が通過することを示し、anchor が唯一の偽造検出点であることを固定する。(d) は全て手順 0 で deny し write 0 |
| `CANDIDATE-U-PACKRT-008` | `<release-dir>` に asset を 1 件余分に置く、1 件欠く、tag の異なる asset を混ぜる | 宣言された asset 集合との exact 一致を要求して deny。tag の prefix / latest 解決をしない |
| `CANDIDATE-U-PACKRT-009` | 同じ release で installer を 2 回実行する。2 回目の前に `active.json` を 1 byte 変える、bundle を 1 file 消す。別に、install 済みの consumer root を別の path へ複製して複製先で再実行する。別に、consumer root を junction / symlink 経由の cwd から実行する | 初回 install 後の `consumer-receipt.json` を、installer の導出関数を使わず test 側で独立に組んだ期待値 (`consumerRoot` = fixture root の `realpathSync.native`、`runtimeRoot` = その `/.ut-tdd/runtime`、`productId` = `release.product_id`) と field 単位で照合する。`runtime_root` の式・canonical 化・`product_id` の出所を 1 つずつ変える mutation を kill する。junction 経由の cwd でも同じ canonical 値になり launcher が起動する。1 回目の後の再実行は保存済み receipt との照合を経て新 write 0 で成功 (committed)。改変後の再実行は既存 `PLAN-L7-516` の reconcile 規則どおり indeterminate / deny とし、黙って上書きしない。複製先での再実行は typed deny `consumer_runtime_receipt_mismatch` で、保存済み receipt を組み直さない (再導出値で receipt を作ると照合が恒真になる mutation を含める) |
| `CANDIDATE-U-PACKRT-010` | install 済み consumer の main root と linked worktree で、別 tag の Release を `--consumer-runtime-release` に渡す | main root では検証済みの別 Release への更新を受け入れ、active pointer を新 generation へ切り替え、旧 bundle を保持する (#930)。`consumer_runtime_update_unsupported` は、版の異なる runtime を持つ linked worktree の拒否に限る。自動取得と rollback は #481 |
| `CANDIDATE-U-PACKRT-011` | 一時 git repo で artifact commit C1 と、`release/manifest.yaml` だけを追加した release commit C2 を作り、C2 に tag を打って producer を実行する。変異: (a) tag を C1 に打つ (manifest 不在)、(b) manifest の `artifactSourceCommit` を C2 の祖先でない commit (C1 から分岐した別 branch の commit) にする、(b2) C2 を merge commit にし、`artifactSourceCommit` を second parent 側だけにある commit にする (first-parent 祖先でない)、(c) C1..C2 に `release/` 外の file 変更 (`src/` 配下 1 file) を混ぜる、(d) manifest を schema 違反にする | 正常系は exact 5 asset を出力し、`release.source_revision` = `generation.subject_revision` = attestation の `artifactSourceCommit` = C1、`release.tag` = 指定 tag。(a)〜(d) はいずれも出力前に typed error で fail-close し、出力先に asset を 1 件も残さない |
| `CANDIDATE-U-PACKRT-012` | 一時 git repo で artifact commit C0、C0 に `release/` 配下だけの変更 (どの artifact の `sourcePath` にも当たらない file) を加えた commit C1、`release/manifest.yaml` だけを追加した release commit C2 を first-parent 一直線に作る。C2 の manifest に、`artifactSourceCommit` が異なる 2 つの release R_canary (= C1) / R_stable (= C0) を置き、`channels: { canary: R_canary, stable: R_stable }` とする (release id は `artifactSourceCommit` から導出されるので両者は別 id になる。両者とも §5.1 の first-parent 祖先・`release/` 限定差分を満たす)。C2 に打つ tag を (a) `v0.2.0-canary.2`、(b) `v0.2.0`、(c) `v0.0.0-canary-fixture` (dot なし)、(d) `v0.0.0-accept` にして producer (`resolveConsumerRuntimeReleaseSourceBinding` と admission input 生成) を実行する。変異: channel を定数 `"canary"` / `"stable"` にする、規則を反転する (`-canary.` があれば stable)、部分文字列を `-canary` (dot なし) や `startsWith` の判定に変える、source binding と admission input の片方だけ規則を変える。別に、同じ C2 tag (a) を v1 manifest (`schemaVersion` v1) で実行する | (a) は channel=`canary` で、`release.source_revision` = `generation.subject_revision` = C1 (R_canary の `artifactSourceCommit`)、admission input の `aggregate_input.channel`・`channelMappings[].channel`・`channelMappings[].releaseId` と attestation の channel がいずれも `canary` / R_canary。(b)(c)(d) は channel=`stable` で、source revision = C0 (R_stable の `artifactSourceCommit`)、`channelMappings[].releaseId` = R_stable。source binding と admission input の channel はどの tag でも一致する。v1 manifest では `consumer_runtime_release_manifest_invalid` (`v1_read_only`) で fail-close し、出力先に asset を 1 件も残さない (v2 のみ受理する parse を飛ばして v1 を受理する変異は Red になる)。定数 `"stable"` は (a)、定数 `"canary"` は (b)〜(d)、反転は (a)〜(d) の全て、dot なし判定は (c)、`startsWith` 判定は (a) で source revision か channel / releaseId の値が反転して Red になる。片側だけの規則変更は両者の channel 一致の検査で Red になる |
| `CANDIDATE-U-PACKRT-013` | Windows の一時 Git repo で production `distribution package` を実行し、生成した `<tag>.tar.gz` を tar parser で実際に readback する。`.gitattributes` に `*.ps1 text eol=crlf` を置き、`core.autocrlf=true` の状態で `dev/scripts/line-endings.ps1` の checkout bytes (CRLF) と `git cat-file blob` で取得した C1 blob bytes (LF) が異なることを確認する。ほかに index mode 100755 の `dev/scripts/executable.sh`、追跡 team template、source `package.json` を含める。期待 tuple は C1 Git tree / clean-plan の path、`git ls-tree` mode、`git cat-file blob` bytesから独立に組み、team projection の raw-byte copy と package transform の contract result も個別 assertion で固定する。既存 `resolveReleaseArtifacts` → `materializeReleaseArtifacts` output は cross-check とし、唯一の expected source にしない。v2 manifest の mode 120000 は parse / publication admission で拒否する負系とする | tar header から得た全 entry の `(正規相対 path, 公開可能 mode, bytes)` tuple が独立期待集合と exact 一致する。Windows filesystem の extracted mode metadata ではなく tar header mode を読んで 100644 / 100755 を区別し、PS1 bytes は checkout copy でなく Git blob bytes、100755 の executable bit は保存される。team entry は元 Git blob と同一 bytes、`package.json` は既存 transform contract の期待 bytesと一致する。control manifest は通常 allowlist 外で集合に入らない。旧 checkout-copy mutation は PS1 bytes が CRLF になり blob-LF oracle で Red。汎用 materializer の 120000 受理を public tar 正系保証へ拡張しない |
| `CANDIDATE-U-PACKRT-014` | `validateConsumerRuntimeRelease` に、`control_manifest_base64` が約 6,000,000 文字の正当な base64 (control manifest の JSON 末尾へ空白を足し、YAML として同じ値に parse されるもの) を渡す。他の field は整合させる (Issue #1565) | `RangeError` を投げず、通常の検証結果として release document を受理する。BASE64 regex を入力全体へ適用して stack を使い切る変異は Red になる |
| `CANDIDATE-U-PACKRT-015` | 同じ約 6,000,000 文字の入力の末尾 4 文字だけを base64 外の文字 (`@@@@`) にする | `RangeError` でなく `ConsumerRuntimeReleaseValidationError` (`control_manifest_base64_base64_invalid`) で fail-close し、受理しない。検証を緩めて大入力を無条件に通す変異は Red になる |
| `CANDIDATE-U-PACKRT-016` | 小さな正当 base64 に対し、長さが 4 の倍数でない・過剰な `=`・base64url 文字 (`-`)・canonical でない末尾 (`AB` へ置換) を 1 軸ずつ与える | いずれも `ConsumerRuntimeReleaseValidationError` で deny し、正当な値は受理する。canonical round-trip (`Buffer.from(text, "base64").toString("base64") === text`) と厳格な形式要件は維持する |
| `CANDIDATE-U-PACKRT-017` | `control_manifest_base64` が約 3,000,000 文字の正当な base64 を渡す (現行で通る境界) | 受理する。修正後も境界サイズの挙動が変わらない |

## 実装時の昇格と証跡

各候補は同番号の `U-PACKRT-*` 実テストへ昇格し、Red→Green、PLAN revision、exact HEAD、worker model、
Linux / Windows / aggregate CI、非著者 review receipt を束ねる。fixture は一時ディレクトリだけを使い、
開発 repository・OneDrive・共有 `harness.db`・実ユーザーデータを操作対象にしない。
PR-1 は 001..004 と 011、PR-2 は 005..010 を所有する。012 (tag → channel 規則、`PLAN-L7-628` rev 10 / #743) は PR-2 merge 後の単独 PR が所有する。013 (C1 Git object tar readback) は #807 の実装 PR が所有し、producer の一般的な全 entry 自己検証 guard は本 oracle に含めない。014..017 (base64 検証の大入力、Issue #1565) は Red PR が宣言し、修正の Green PR が `it.fails` を `it` に戻す。

## 実装PR-1で昇格済みの oracle 宣言

以下は PR-1 の実装テストが実際に引用する、候補から昇格した正規 oracle である。候補表の
`CANDIDATE-*` は設計段階の識別子として残し、実装テストの citation はこの表の `U-*` と
1 対 1 で対応させる。PR-2 の 005..010 は、Red実測とinstaller実装に対応して下表へ追加する。

| Oracle | 所有テスト | 検証境界 |
| --- | --- | --- |
| `U-PACKRT-001` | `dev/tests/pack-consumer-runtime-release.test.ts` | exact asset 集合と同一 revision の決定論的 bytes |
| `U-PACKRT-002` | `dev/tests/pack-consumer-runtime-release.test.ts` | consumer runtime schema の型・欠落・unknown field 拒否 |
| `U-PACKRT-003` | `dev/tests/pack-consumer-runtime-release.test.ts` | asset / sealed receipt の producer identity 漏洩拒否 |
| `U-PACKRT-004` | `dev/tests/pack-consumer-runtime-release.test.ts` | reviewed toolchain・generation・staged move の fail-close |
| `U-PACKRT-011` | `dev/tests/pack-consumer-runtime-release.test.ts`, `dev/tests/distribution-acceptance.test.ts` | release commit / tag / manifest の first-parent 束縛 |
| `U-PACKRT-005` | `dev/tests/pack-consumer-runtime-release.test.ts` | Releaseのみから導入し、Releaseディレクトリ削除後もlauncher起動 |
| `U-PACKRT-006` | `dev/tests/pack-consumer-runtime-release.test.ts` | ESM・runtime bytes改変とexact checksum行の拒否 |
| `U-PACKRT-007` | `dev/tests/pack-consumer-runtime-release.test.ts` | 実行module自己digest・PF5束縛・外部anchor・coherent forgery拒否 |
| `U-PACKRT-008` | `dev/tests/pack-consumer-runtime-release.test.ts` | exact 5 asset集合とtag混在の拒否 |
| `U-PACKRT-009` | `dev/tests/pack-consumer-runtime-release.test.ts` | canonical保存receipt照合、再導入write 0、pointer改変・payload欠落・複製先拒否 |
| `U-PACKRT-010` | `dev/tests/consumer-runtime-update-red.test.ts` | linked worktree に main と異なる版があるとき `consumer_runtime_update_unsupported` で拒否し、worktree・main pointer・共有 cache を変更しない。test 005 は同じ formal label で `U-RTUPD-005` と本 ID の両方を引用する |
| `U-PACKRT-013` | `dev/tests/pack-consumer-runtime-release.test.ts` | C1 Git tree から独立導出した path/mode/blob bytes と実tar readback全entryの exact 一致 |
| `U-PACKRT-014` | `dev/tests/pack-consumer-runtime-release-base64-red.test.ts` | 約 6,000,000 文字の正当な base64 を RangeError なしで受理 (Red: `it.fails`) |
| `U-PACKRT-015` | `dev/tests/pack-consumer-runtime-release-base64-red.test.ts` | 約 6,000,000 文字の不正 base64 を通常の validation error で fail-close (Red: `it.fails`) |
| `U-PACKRT-016` | `dev/tests/pack-consumer-runtime-release-base64-red.test.ts` | canonical round-trip と厳格な形式要件の維持 |
| `U-PACKRT-017` | `dev/tests/pack-consumer-runtime-release-base64-red.test.ts` | 3,000,000 文字の境界の維持 |

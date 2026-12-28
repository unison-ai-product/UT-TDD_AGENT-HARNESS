---
title: "source checkout の自己導入 hook 登録テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/source-checkout-hook-registration.md
status: confirmed
issue: 961
owner: PM
---

# source checkout の自己導入 hook 登録テスト設計 (Issue #961)

上位契約は `dev/docs/design/harness/L6-function-design/source-checkout-hook-registration.md`。#3182 の設定 preflight / 書込対象判定と既存 setup tests に接続する。二重状態 cleanup や旧版 rollback の新機能はこの slice の acceptance に含めない。Red file の5ケースと既存 #3182 integration fixture を使う和集合ケースに `U-SHOOK-001`〜`U-SHOOK-006` を正式IDとして割り当てる。新しい baseline は追加しない。

## 1. oracle

| ID | 刺激 | Oracle |
| --- | --- | --- |
| U-SHOOK-001 | source marker が有効で Claude / Codex の source 形式 hook が全責務そろった本体設定で setup を実行する。 | wrapper は追加されず `doctor --setup-smoke` が成功する。追加対象が無い場合 `.claude/settings.json` と `.codex/hooks.json` の bytes は (BOM 除去が発生する場合を除き) 不変。Claude Stop の summary / memory wake、Codex source-only UserPromptSubmit を含む各別責務は維持される。 |
| U-SHOOK-002 | source marker 有効の設定から source hook responsibility を複数外し、うち1つは正しい既存 wrapper のみ存在 (Claude の `node -e <bootstrap> .ut-tdd/bin/ut-tdd.mjs hook agent-guard` guard を含む)、他は source / wrapper とも不在の fixture で setup を行う。Claude は `REQUIRED[].sourceArgs`、Codex は `CODEX_REQUIRED[].sourceArgs` と照合し、wrapper の識別は Claude の `isWrapperForm` / `guardBootstrapHookArgs` と同じ規則で行う。 | source 形式がある責務には wrapper を足さない。既存 wrapper は重複追加せず保持し、どちらの形式も無い責務だけ wrapper を足す。別 responsibility の missing hook も補われ、setup 後の本体 `doctor --setup-smoke` は成功する。setup を連続 2 回実行しても entry 数と bytes は (BOM 除去が発生する場合を除き) 変わらない。 |
| U-SHOOK-003 | source marker 有効で設定 file が無い場合、または既存 file の `hooks` が無い / 空の場合に setup を行う。 | 必要責務に wrapper を追加し、setup-smoke が成功する。source hook が無い状態で wrapper を出さずに成功扱いにしない。setup を連続 2 回実行しても entry 数と bytes は (BOM 除去が発生する場合を除き) 変わらない。 |
| U-SHOOK-004 | 有効な通常 consumer に source 形式だけの hook 設定を与えて setup-smoke を実行する。別に wrapper 形式の標準 consumer fixture と、wrapper が一部だけある通常 consumer fixture を使う。 | source-only hook は通常 consumer の期待形式を満たさず従来どおり失敗する。標準 wrapper fixture は成功する。wrapper が一部だけある通常導入先には従来どおり何も足さず、既存 `consumer-hook-merge.test.ts` の契約を保つ。 |
| U-SHOOK-005 | source marker 有効の既存設定に利用者 hook を加え、対話 overwrite 確認へ `y` と答えるケースと不足 responsibility を merge するケースを行う。 | source hook と利用者 hook を wholesale overwrite で消さない。不足分だけが追加され、既存の unrelated fields / entries は残る。全責務が source / wrapper で満たされ追加が無い場合は両 file の bytes が (BOM 除去が発生する場合を除き) 不変。 |
| U-SHOOK-006 | 既存 `consumer-runtime-settings-preflight.test.ts` の fixture で、初回導入 `installThroughSetup`、`update`、同版 replay `replayInstalledConsumerRuntime` をそれぞれ通す。移行だけ要る状態、生成設定だけ要る状態、両方要る状態を使い、`assertWritable` の呼出しを記録する。 | 3 経路すべてで、公開前 preflight の書込意図は旧 hook 移行が実際に書く file と `consumerSettingsWritePaths` の結果の和集合である。必要な file は preflight と正常結果の `written` に現れ、不要な file はどちらにも現れない。固定 list へ戻さず、#3182 の既存 runtime fixtures を共用する。 |
| U-SHOOK-007a (#3205) | 初回 runtime install。source marker 付き root を使い、4件の任意 file のうち1件は事前に利用者 bytes を置く。`.gitignore` は managed block の前後に fixture 所有の行を持つ。 | managed block は `.ut-tdd/*`、既存の `overrides/` と `memory/`、および `audit/`・`evidence/`・`handover/`・`review/` の4親だけを再包含する期待 block と完全一致する。block 外の前後の行を保ち、広域の `.ut-tdd/**` 再包含を許さない。既存2例外と4記録親の通常 file は見え、4記録親の通常 record は `git status` に出る。audit JSONL / escalation state、handover CURRENT / `.bak`、review requests / receipts / verdicts、`bin` / `runtime` / `assets`、`harness.db`、`harness.db-journal`、`harness.db-wal`、`harness.db-shm` は ignore のまま。既存任意 file の bytes は同じで他3件は作られない。 |
| U-SHOOK-007b (#3205) | 007a とは別 fixture。source marker のある1つの consumer root で初回 install を1回行い、4任意 file のうち3件を除いて残る1件に利用者 bytes を置き、同版 replay を1回だけ行う。 | 3件は作られず利用者 file は保持。管理 block、4記録親の可視性、既存2例外、run-use path の ignore は replay 後も 007a と同じ。 |
| U-SHOOK-008a (#3205) | 別 fixture の source marker root で runtime update を1回行い、4記録親に通常 record を作って `runUsePaths` を ignore 照合する。 | 4親だけが再包含され、record は `git status` に出る。007a と同じ exact managed block / ignore matrix を満たし、block 外の前後の `.gitignore` 行と4つの不在任意 file を保つ。 |
| U-SHOOK-008b (#3205) | 008a とは別 fixture。1つの root で runtime update を1回行い、rollback 前に任意 file 1つへ利用者 bytes を置き、旧 runtime への rollback を1回行う。 | bytes を保持し他3件は不在。管理 block、記録可視性、既存2例外、run-use ignore は update 後と同じ。 |
| U-SHOOK-009 (#3205 control) | source marker のない通常 consumer で初回 install と同版 replay を行う。初回後に任意 file 1件を利用者 bytes へ変更し、別の1件を削除する。 | 4任意 file は初回に生成され、replay 後も4件すべて存在する。利用者 bytes を保ち、削除済み file は再生成する。source-specific `.gitignore` block は追加しない。 |

`dev/tests/source-checkout-hook-registration-red.test.ts` では現状の `mergeHarnessHooks` の source-aware 判定不足を直接狙う U-SHOOK-001/002/005 を `it.fails` とし、従来の consumer 挙動が正しい U-SHOOK-003/004 は通常の `it` とする。U-SHOOK-006 は `dev/tests/consumer-runtime-settings-preflight.test.ts` に置き、#3182 の既存 runtime fixture で3経路の和集合と実際の書込意図を確かめる。

U-SHOOK-007a/007b/008a/008b/009 は新しい `dev/tests/source-checkout-self-install-red.test.ts` に分ける。source 初回、同版 replay、runtime update、旧版 setup による戻しを別 `it.fails` にして、各 test の failure がどの経路の契約かを特定できるようにする。通常 consumer の control は成功する `it` とする。全 process 回数や性能値は固定しない。

## 2. 戻し方と受入範囲

本体への初回 self-install acceptance は source-aware 修理を含む版から行う。この修理を含まない旧版へ戻すと、その版の `setup-smoke` は source 形式を認めない。標準 rollback は元の版の asset で `setup --solo` を実行し、その後で旧版 setup が再追加し得る wrapper を含む tracked 設定を戻す。設定を戻す前に現差分を照合し、利用者変更を退避・保全する。旧版の source hook 対応は保証しない。無条件の `git restore` は acceptance にしない。

Self-install で Pack 経由に確かめるのは launcher、runtime 版上げ、pointer の範囲まで。本体 hook は source adapter を実行するため、Pack runtime 経由の hook execution evidence には含めない。

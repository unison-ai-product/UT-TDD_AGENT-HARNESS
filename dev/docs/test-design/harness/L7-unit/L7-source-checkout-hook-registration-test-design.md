---
title: "source checkout の自己導入 hook 登録テスト設計"
layer: L7
executed_at_layer: L7
artifact_type: test_design
pair_artifact: dev/docs/design/harness/L6-function-design/source-checkout-hook-registration.md
status: draft
issue: 961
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
| U-SHOOK-007 (#3205) | `consumer-runtime-settings-preflight.test.ts` の既存 runtime fixture を使い、source marker がある同じ root で update → 旧版への戻しを行う。両段の前に source が初回導入で持つ標準 managed `.gitignore` を用意し、各段の後に audit / evidence / handover / review へ通常記録と既存 run-use path を作る。4つの consumer 任意 file は root に存在しない状態から始める。update 後、4 path のうち1つへ利用者 bytes を置いてから戻す。 | 各段で source-specific managed block が4記録ディレクトリだけを再包含し、通常記録4件は `git status` に出る。`.ut-tdd/audit/*.jsonl`、`escalation_state.json`、handover CURRENT / `.bak`、review requests / receipts / verdicts、および `bin` / `runtime` / `assets` / `harness.db` / journal / WAL の run-use path は ignore のまま。管理 block 外の `.gitignore` bytes は維持する。4つの任意 file は update で再作成されず、戻し後もそのうち3つは不在、利用者 bytes を置いた1つは完全一致する。source 印のない consumer の出力は既存 `U-SHOOK-003` / `004` と `U-CICONS-019` のまま。 |

`dev/tests/source-checkout-hook-registration-red.test.ts` では現状の `mergeHarnessHooks` の source-aware 判定不足を直接狙う U-SHOOK-001/002/005 を `it.fails` とし、従来の consumer 挙動が正しい U-SHOOK-003/004 は通常の `it` とする。U-SHOOK-006 は `dev/tests/consumer-runtime-settings-preflight.test.ts` に置き、#3182 の既存 runtime fixture で3経路の和集合と実際の書込意図を確かめる。

U-SHOOK-007 も同じ `dev/tests/consumer-runtime-settings-preflight.test.ts` の既存 runtime fixture と installer を使う。source marker を付けた fixture の update と旧版への戻しを一つの `it.fails` で連続させる。source の記録可視性と任意 file 4件の非再生成を同じ root で観測する。全 consumer fixture を source に変えず、一般 consumer の対照は既存テストを使う。Git の ignore 判定は fixture 内 `git status` / `git check-ignore` で見る。全 process 回数や性能値は固定しない。

## 2. 戻し方と受入範囲

本体への初回 self-install acceptance は source-aware 修理を含む版から行う。この修理を含まない旧版へ戻すと、その版の `setup-smoke` は source 形式を認めない。標準 rollback は元の版の asset で `setup --solo` を実行し、その後で旧版 setup が再追加し得る wrapper を含む tracked 設定を戻す。設定を戻す前に現差分を照合し、利用者変更を退避・保全する。旧版の source hook 対応は保証しない。無条件の `git restore` は acceptance にしない。

Self-install で Pack 経由に確かめるのは launcher、runtime 版上げ、pointer の範囲まで。本体 hook は source adapter を実行するため、Pack runtime 経由の hook execution evidence には含めない。

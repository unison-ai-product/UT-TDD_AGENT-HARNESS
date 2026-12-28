---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_snapshot_runner_teardown_fence
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-snapshot-runner-teardown-fence-test-design.md
created: 2026-12-28
updated: 2026-12-28
issue: 3015
owner: PM
---

# snapshot runner の global setup teardown fence — 関数設計 (#3015)

## 1. 目的

`dev/tests/global-setup.ts` の `setup()` は、Vitest の global setup として
workspace fingerprint を保存し、shared fixture を作り、同期 teardown callback を返す。
teardown callback 内の `assertGitWorkspaceUnchanged()` が `test workspace fence
violation` を投げても、Vitest は close 時に例外を記録するだけで child process の終了コードを
0 のままにすることがある。snapshot runner の `dev/scripts/run-vitest-snapshot.ts` の
`run()` は Vitest child の status を見るため、この状態では runner も成功を返す。

目的は teardown callback の失敗を Vitest child process の非 0 status に反映し、snapshot
runner が既存の子 process 境界で失敗を検出できるようにすることである。

## 2. 責務と契約

### 2.1 `setup(project?: TestProject) => Promise<() => void>` が返す teardown callback

- pre: `setup()` は workspace fingerprint を保存し、`sharedFixtureRoot` を作ってから
  teardown callback を返す。
- post: callback は `sharedFixtureRoot` を消してから `fenceRoot` と `headRoot` の fingerprint
  を確認する。cleanup / assertion が例外を投げたら未設定または `0` の `process.exitCode` を
  `1` にし、既存の非 `0` は保って同じ例外を再 throw する。
- invariant: 既存の失敗メッセージ、検知対象、cleanup の順序を変えず、failure を握りつぶさない。
- oracle: 対の L7 の `U-TESTHYGIENE-064` / `U-TESTHYGIENE-065`。

### 2.2 snapshot を実行する処理

`dev/scripts/run-vitest-snapshot.ts` の `run()` は `spawnSync()` の `status` と `error` を
検査する。Vitest child の teardown failure が status `1` に反映されれば、既存の `run()` が
子 process failure として扱う。runner の cleanup と error aggregation の契約は変更しない。

## 3. 判定契約

- probe が成功し、`fenceRoot` と `headRoot` に差分がなければ Vitest child status は `0`。
- teardown が `test workspace fence violation` を検出した場合、probe が成功していても
  Vitest child status は `1`。child output に fence assertion の正確な診断が残る。
- global setup が作った `sharedFixtureRoot` は成功・失敗のどちらでも teardown 時に除去する。
- 実装方式は `setup()` の teardown callback 内で `process.exitCode` を設定して例外を再 throw
  することに限定する。`run()` や global setup の他責務へ failure flag を新設しない。

## 4. 成功時の既存実測例

Windows run `52243129510` の 2/3 では、全試験成功・reference 照合成功に加えて
`Timeout terminating forks worker` が単独で 1 回出た。`error during close` と
`test workspace fence violation` はなく、この実行は成功した。これは警告として記録する。
teardown 例外、worker の異常、未完了の試験、reference 照合失敗を隠す根拠にはしない。

この警告を含むログ文字列で成功・失敗を分岐しない。終了 status と既存の完了・reference
照合結果で判定し、出力文字列を調べる判定器は追加しない。

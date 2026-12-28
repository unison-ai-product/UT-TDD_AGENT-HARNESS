---
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
created: 2026-12-28
updated: 2026-12-28
issue: 3015
owner: PM
pair_artifact: dev/docs/design/harness/L6-function-design/snapshot-runner-teardown-fence.md
---

# snapshot runner の global setup teardown fence — テスト設計 (#3015)

対になる L6 契約は `snapshot-runner-teardown-fence.md` の §2–3。

## 1. 対象と安全境界

対象関数は `dev/tests/global-setup.ts` の `setup()` が返す同期 teardown callback である。
Vitest child process の終了コードを観測し、snapshot runner の `run()` が受け取る子 process
status が teardown failure を表すことを確認する。

`dev/tests/support/runtime-hook-git-fixture.ts` の `gitFixture()` を使う。helper は継承した
`GIT_*` と `UT_TDD_*` を落とした環境で一時 Git root を作り、`git` / `init` 関数と安全な
cleanup を返す。execution・fence・head の小さな root と probe は helper の一時 root 内だけに
作り、Vitest child にも同 helper の環境を渡す。mutation probe の出力先は生成コード内で一時
fence root の固定 path に限定し、環境変数から任意 path を選ばせない。

child は `resolveNodeBinary()` で起動し、現在の execution snapshot にある Vitest CLI と
一時 root 内に生成した最小 config を使う。config は既存の `dev/tests/global-setup.ts` を
`globalSetup` に指定する。full snapshot runner を追加起動しない。

## 2. Oracle

| ID | 対象 | 入力・観測 | 期待 |
|---|---|---|---|
| `U-TESTHYGIENE-064` | `dev/tests/global-setup-fence.test.ts` | 専用 Git fixture の fence root を変更しない probe を child process で起動。status、probe marker、temporary root の shared fixture 残留を観測 | status `0`、control marker がある、shared fixture 残留なし |
| `U-TESTHYGIENE-065` | `dev/tests/global-setup-fence.test.ts` | 専用 Git fixture の fence root 内だけに固定名ファイルを作る probe を child process で起動。status と output、shared fixture 残留を観測 | status `1`、probe marker と正確な `test workspace fence violation` 診断がある、shared fixture 残留なし |

`065` は setup・Git fixture・Vitest spawn の一般失敗を Red の成功に数えない。status `1`
への期待と診断・probe marker・cleanup の確認をすべて通常 assertion として持つ。

## 3. 既存 oracle

`U-TESTHYGIENE-043` は sealed reference fingerprint の違反を snapshot runner child process で
検出する oracle として維持する。`064` / `065` は global setup の teardown callback が fence
assertion failure を終了 status に反映する責務だけを追加する。

### 成功側の既存実測

Windows run `52243129510` の 2/3 は全試験成功・reference 照合成功で、
`Timeout terminating forks worker` が単独 1 回出たが成功した。`error during close` と
`test workspace fence violation` はなかった。この記録は警告の実例であり、`064` / `065` に
新しいログ文字列判定を加えない。worker 異常・未完了試験・reference 照合未成功は成功例に
含めず、failure を抑制しない。

---
title: "L7 snapshot runner の寿命 索引 (U-SNAPLC)"
layer: L7
executed_at_layer: L7
artifact_type: test_design
status: confirmed
updated: 2026-12-08
pair_artifact: dev/docs/design/harness/L6-function-design/snapshot-runner-lifecycle.md
---

## snapshot runner の寿命 (Issue #1129) — 索引

L6 契約は `dev/docs/design/harness/L6-function-design/snapshot-runner-lifecycle.md` (未実装の目標契約)。
oracle の詳細 (入力・期待・殺す mutant) は専用の
`dev/docs/test-design/harness/L7-unit/L7-snapshot-runner-lifecycle-test-design.md` に置き、本節は索引だけを持つ。

| 範囲 | 検証面 | 詳細 |
| --- | --- | --- |
| CANDIDATE-U-SNAPLC-001〜002、021 | identity による liveness 判定 (pid 再利用・unknown) と親監視の判定 (観測不能の上限) | 専用文書 §3 |
| CANDIDATE-U-SNAPLC-003〜012 | sweeper の純粋な計画 (取得失敗・runner 生存・identity 証明・pid 再利用・root 削除の範囲・決定性・名前で選ばない) | 専用文書 §3 |
| CANDIDATE-U-SNAPLC-013〜017、020 | 実プロセス (親喪失での停止・強制終了後の回収と他 lane の保護・stage 切替・unknown・起動時 fail-close・hook 入口) | 専用文書 §3 |
| CANDIDATE-U-SNAPLC-018〜019 | 自分自身に tree kill を掛けない・出力文面を解析しない | 専用文書 §3 |

上表の ID は backtick 無し表記である。候補台帳への再掲ではなく専用文書への参照であり、U-VMSRC-009 の一意性検査の対象外とする。
正規 `U-SNAPLC-*` への昇格は、実プロセスの oracle (013〜017・020) の Red を追加する PR の後に、src/ を含まない別 PR で行う (正式宣言を citation より先に作らない)。

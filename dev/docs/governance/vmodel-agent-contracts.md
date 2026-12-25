---
title: "Vモデル agent contract 正本"
status: confirmed
owner: PO / TL
updated: 2026-07-08
---

# Vモデル agent contract 正本

## 0. 役割

本書は `Vモデル設計ドキュメント_checked.zip` の各 doc にある `agent.defines` / `agent.read_first` /
`agent.done_when` を、HARNESS の authoring source 契約へ翻訳した正本である。

ZIP の `python tools/build.py detect` green 条件は、HARNESS では Python runtime の移植ではなく
`doctor:<gate-id>` の green 条件へ変換する。DB は正本ではない。本書を `agent_contracts` へ投影し、
read_first / done_when の欠落や gate 未定義を doctor が検出する。

## 1. agent contract 宣言

```yaml
agent_contracts:
  - contract_id: VAGENT-002
    target_path: dev/docs/governance/vmodel-typed-spec-definitions.md
    # VMS-008/VMS-009 は VAGENT-004 (function-spec.md) の単独所有へ訂正 (PLAN-L7-459 H2。
    # 二重宣言は typed-spec-definitions.md §4 の単一所有不変条件に違反していた)
    defines: [VMS-004, VMS-007]
    read_first:
      - dev/docs/test-design/harness/L7-unit/L7-unit-test-design.md
    done_when:
      - doctor:db-currency
      - doctor:typed-spec-trace-closure
      - doctor:typed-spec-ledger-body-sync
      - doctor:typed-spec-owned-artifact-dispersal
      - doctor:typed-spec-phase-layer-alignment
  - contract_id: VAGENT-004
    target_path: dev/docs/design/harness/L6-function-design/function-spec.md
    defines: [VMS-008, VMS-009]
    read_first:
      - dev/docs/governance/vmodel-agent-contracts.md
      - dev/docs/governance/vmodel-typed-spec-definitions.md
    done_when:
      - doctor:agent-contract-detection
      - doctor:l6-completion
```

工程表の VAGENT-001 と activation の VAGENT-003 は S7 で退役した。
VAGENT-001 が使っていた `doctor:db-currency` は、VAGENT-002 の仕様 IR 投影の検証で維持する。

## 2. 解釈規則

- `contract_id` は `VAGENT-*` とする。
- `target_path` は契約を持つ authoring source の path である。
- `defines` は target が所有する typed spec ID である。
- `read_first` は編集前に読むべき repository-owned artifact である。
- `done_when` は HARNESS 上の `doctor:<gate-id>` で表す。ZIP の `detect green` はこの gate 群の green に翻訳する。

## 3. 不変条件

- DB projection は `agent_contracts` row を作るだけで、本書や target artifact を更新しない。
- `read_first` の存在しない path、空の `defines`、空の `done_when`、未知 doctor gate は finding にする。
- `done_when` は Python command 文字列を正本にしない。HARNESS の gate ID へ翻訳された構造契約だけを読む。

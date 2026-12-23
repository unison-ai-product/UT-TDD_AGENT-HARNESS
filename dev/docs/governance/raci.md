---
title: "工程 × 役割の責任分担表 (RACI)"
status: confirmed
owner: PM
issue: 770
updated: 2026-12-23
---

# 工程 × 役割の責任分担表 (RACI)

UTV4-FR-002 / UTV4-AC-003 (Issue #770) の表である。表の読み方と検査の規則は `dev/docs/design/harness/L6-function-design/raci-table-lint.md` が定める。この表は既存の gate の担当を 1 枚に写すもので、人の手順を増やさない。

## 凡例

- R = 実行、A = 最終責任 (工程ごとにちょうど 1 つ)、C = 相談、I = 通知。1 つの cell に複数を書くときは `/` でつなぐ (例 `A/R`)。空 cell は関与なし。
- 列は harness の既存 role (po / pm / tl / se / aim / qa / uiux) と、AI の役割 (control = control lane、worker、reviewer) である。
- reviewer は、成果物を書いていない family の AI である。G1 / G3 / G4 の review を担い、運用チーム (ops) の review 参加は置かない。ops の review に当たる確認は reviewer が行う (人の手を増やさない。ops の役割がメンバー registry に実在した時に C 列へ足す)。
- 発注者 / 受託者と契約形態の列は持たない。
- 本表は責任の分担を示し、gate の承認条件を置き換えない。承認役は `vmodel-contract.yaml` の `approval_role` による (例: G12 は両方の義務の承認役が PO/TL)。

## 表

| 工程 | po | pm | tl | se | aim | qa | uiux | control | worker | reviewer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G0.5 企画 (価値検証の trace) | A | R | C | I | I | C | I | R | I | C |
| G1 要件確定 | A | R | C | C | I | C | C | R | I | C |
| G2 画面 (モック凍結) | A | R | C | C | I | C | R | R | R | C |
| G3 要件定義の確定 | A | R | C | C | I | C | C | R | I | C |
| G4 基本設計の確定 | I | C | A | R | I | C | C | R | I | C |
| G5-G6 詳細・関数設計 | I | I | A | R | I | C | C | R | R | C |
| G7 実装 (TDD) | I | I | C | A | I | C | I | R | R | C |
| G8 設計差分の突合 | I | I | A | R | I | R | I | R | R | C |
| G9 結合テスト | I | I | A | R | I | R | I | R | R | C |
| G10 システムテスト | I | I | A | R | I | R | I | R | R | C |
| G11 UX 検証 | I | I | C | R | I | C | A | R | R | C |
| G12 受入とデプロイ (UAT を含む) | A | R | C | R | R | R | C | R | R | C |
| G13-G14 デプロイ後検証と運用 | A | R | C | R | R | C | I | R | R | C |

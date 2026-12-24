<!-- Typed PR trace contract v2。trace block は手書きせず
     `node src/cli.ts github pr render --route-mode <mode> --issue-number <n>` の出力を貼る。
     検証: `node src/cli.ts github pr validate --body-file <body.md>` -->

## 概要

## 関連 Issue

`Closes #<issue-number>`（通常Forwardを含む全PRで必須。空の`Closes #`を残さない）

## V-model artifact (該当に ✓)

- [ ] ① 設計 (docs/design/)
- [ ] ② 実装 (src/)
- [ ] ③ テスト設計 (docs/test-design/)
- [ ] ④ テストコード (dev/tests/)

## 検証

- [ ] typecheck pass
- [ ] 全回帰 pass
- [ ] review 前置 通過 (frontier-reviewer / intra_runtime_subagent)

## UT-TDD trace (machine-readable)

_ここに `github pr render` の出力 (`ut-tdd:trace/v2` block) をそのまま貼る。_

---
title: "L7 common work item test design"
layer: L6
executed_at_layer: L7
artifact_type: test_design
status: confirmed
pair_artifact: dev/docs/design/harness/L6-function-design/vmodel-pair-freeze.md
parent_doc: dev/docs/design/harness/L6-function-design/vmodel-pair-freeze.md
issue: 1078
owner: PM
---

# UTV4-AC-038 共通 work item と設計 freeze の境界 (UTV4-FR-004 / #1078)

L6 の正本は `dev/docs/design/harness/L6-function-design/vmodel-pair-freeze.md` §9。次の候補は AC-038 の三ケースをそれぞれ一軸で確かめる。候補 ID は実装済み test ID ではなく、実装前の契約 oracle である。

| Candidate | 刺激 / 変異 | 反証可能な oracle |
|---|---|---|
| `CANDIDATE-U-WORKITEM-001` | AC-038(a) の運用判断を確かめる2つの fixture Issue 案を用意する。違反案は FR-004 必須 3 欄を満たすが、「やること」に L4 以上の具体的な設計本文・判断があり、対応する設計文書 path/revision がない。対照案は設計本文・判断をL4文書へ置き、「やること」に作業と path/revision、「ゴールの検証」に根拠コマンド、「親の参照」に親を記す。freeze 要求はどちらも行わない。これらを Issue 著者と、実際に作業を受領する人が本文を読む場面として提示する。 | 違反案は受領者が既存 Issue コメントで移設を求めて着手を拒否し不合格とする。対照案は受領者が既存 Issue コメントで作業として受領し合格とする。コメント例は「この設計判断は Issue では受領できない。L4 文書へ移し、path/revision で参照してください」と「移設と参照を確認したので作業として受領します」。L7 候補が観測するのは、この2案に対する著者/受領者の判断と既存コメント上の結果であり、単体テストがGitHub Issueを機械的に評価する実装ではない。 |
| `CANDIDATE-U-WORKITEM-002` | 必須 3 欄がそろう work item の「やること」に L5 詳細設計の改訂、L6 仕様の改訂、または Reverse を指定する。lease / scope / base・HEAD / budget / digest field は与えない。 | いずれも有効な作業 ticket として受け付ける。取消済み lease 前提の復活や ticket による書込み権限付与は起きない (AC-038 (b)、UTV4-FR-004 / V4D-056)。 |
| `CANDIDATE-U-WORKITEM-003` | L7 oracle として、L4 design doc とその L9 test-design pair を `draft` のままにし、対応 ticket を close または対応 PR を merge した後の L4 artifact の状態遷移を検証する。別軸の対照では設計 pair の freeze review PASS と status-only freeze commit を行う。 | ticket close / merge だけでは L4 本文・`status` は変わらず L4 は未 accept。L7 oracle は L4 artifact に対するこの不正な accept 遷移を確認するもので、L7 自身が L4 を accept するのではない。L4 と pair の freeze review PASS 後の status-only commit だけが confirmed への遷移を許す (AC-038 (c)、`operating-rules-review-merge.md` の confirmed 条件)。 |

この候補群は ticket prose の静的な keyword 検査を追加しない。AC-038 (a) は著者が設計文書を正本にして Issue を記し、実際の作業受領者が着手可否を判断する責任を定める。候補001の二つの fixture に対する deny / accept と Issue コメント例は、この期待動作をレビュー時に反証可能にする oracle である。L7 単体テストはGitHub上のIssue intakeを機械実行するという主張ではなく、候補を実装へ昇格するときはこの判断例を検証可能な手順にする。(b) は L5/L6/Reverse 作業 ticket の受理、(c) は ticket lifecycle と設計文書 freeze の分離を扱う。

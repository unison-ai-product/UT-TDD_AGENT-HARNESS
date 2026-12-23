# 資料の整合検査結果

> **2026-11-13 の見直し前の記録。現行の割り当ては README の版のはしご** ([README](README.md))。要件の区分は `ut-tdd-concept-v4-requirements.md` の最初の表が正本で、この文書に残る旧版 (R03〜R09、0.6.0〜0.9.0 など) の割り当てや要件の区分は、見直し前のものである。

## 版2.2 (2026-10-13)

`data/*.json` と生成 Markdown は変えていない。README の「現在地」(ut-tdd roadmap status へ参照) と「移行の進み具合の指標」と工程 ③ の行、04_ISSUE_INTAKE の追補だけを足した。検査は次の 2 つ (repo 外の一時コマンド)。

| 検査 | 結果 | 詳細 |
|---|---|---|
| open issue の割当漏れ | PASS | `gh issue list --state open` の 178 件が、すべて 04_ISSUE_INTAKE の表か追補の行にある (漏れ 0) |
| 追記した issue / PR 番号の実在 | PASS | 追記行の `#NNN` をすべて `gh issue view` / `gh pr view` で解決できた |

## 版2.1 (2026-10-08)

`data/*.json` は変えていないため、ID・coverage・DAG・生成 Markdown の同一性の検査は再実行していません (python tool は repo 外へ退避済み、[INTAKE_MANIFEST.md](INTAKE_MANIFEST.md))。生成元から作られた Markdown (release・trace) には冒頭の注記だけを手で足したので、生成物との同一性は成り立ちません。再生成と再計算は工程 ⑥ で行います。

node の一時スクリプト (repo 外) で行った検査:

| 検査 | 結果 | 詳細 |
|---|---|---|
| JSON parse | PASS | 10 files |
| 相対 Markdown リンク | PASS | 確認 123 件、切れ・ディレクトリ外 0 件 |
| 文字化け (U+FFFD) | PASS | 0 files |
| issue 割当の網羅と親子 | PASS (例外 1) | open 157 件をすべて 1 工程に割当。子の工程が親より後になるのは #705 の 1 件 ([execution/04_ISSUE_INTAKE.md](execution/04_ISSUE_INTAKE.md)) |

## 版2.0 (2026-09-08)

**結果：PASS（資料検査のみ）。**

これは計画のID・参照・依存・移行順と、固定した架空scheduleの検査です。UTの実装/CI/セキュリティ試験/非著者レビュー/製品受入を実行した結果ではありません。

| 検査 | 結果 | 詳細 |
|---|---|---|
| JSON parse | PASS | {"files": 9} |
| ID・対応付け・依存 DAG・前提・移行順 (IDs / coverage / DAG / prerequisite / migration order) | PASS | {"releases": 11, "work_packages": 39, "original_BR_mapped": 32, "original_FR_mapped": 59, "original_AC_mapped": 72, "additional_requirements": 13, "release_acceptance_cases": 54, "additional_acceptance_cases": 39, "migration_domains": 20, "capabilities": 20} |
| 生成 Markdown の同一性 (Generated Markdown parity) | PASS | CHECK OK: 16 generated Markdown files |
| 相対 Markdown リンク (Relative Markdown links) | PASS | {"checked_relative_links": 111, "missing_or_escape": 0} |
| 架空 schedule の資源・依存・段階順 (Synthetic schedule resource / dependency / stage order) | PASS | {"makespan_fixture_units": 24, "dependency_violation_count": 0, "resource_conflict_count": 0, "task_count": 5} |
| validator の負系 self-test (Validator negative self-tests) | PASS | {"rejected_invalid_fixtures": 7, "scope": "documentation validator only"} |
| PR517 向け短い差し込み (PR517 compact handoff) | PASS | {"characters": 2076, "max": 4000} |

構造上のcoverageは「元の要求IDがどの版へ割り当てられたか」の点検です。元文書と新しい設計の意味的な全整合や、その実装成功を保証しません。正式反映時のBR→FR→AC照合、設計判断採択、実テスト、独立レビューは別途必要です。

scheduling例の時間はすべて検証用の架空値です。実プロジェクトのETA、最適解、削減効果を示していません。負系self-testもこの資料validatorの検査であって、UT dispatcherの負系試験ではありません。

再実行：`python tools/render_roadmap.py --check` / `python tools/validate_roadmap.py`。外部通信なし。

[JSON結果](../../../../../docs/archive/v4-roadmap-pre-20261113/data/validation_results.json) / [総目次](README.md)

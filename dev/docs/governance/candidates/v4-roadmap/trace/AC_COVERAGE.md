# 受入候補の版対応

> **2026-11-13 の改訂メモ (#1005 のコメント 6822862705 / 6844628646):** 受入候補 95 件 (release 必須 yes 39 件 / no 56 件。2026-11-16 に UTV4-AC-083 を yes にした) の全行を載せ、「対応FR」を受入候補に揃えた。「release 必須」は受入候補の列、「新しい版」は README の「版のはしご」で、その受入が受ける要求の段のうち最も遅い段 (全要求が 1.0.0 の対象外なら「対象外」) である。「一式受入目標 (旧版)」は版 2.0 の割当のまま残す。表は `node docs/governance/candidates/v4-ledger-check.mjs` が受入候補・要件候補・README と突き合わせる。

> **2026-12-09 の注記 (版2.17、Refs #2460):** 状態の列は、2026-12-09 の調査で根拠 (file / release tag / issue) が示され、origin/main で確かめられた 11 行だけ実態に直した。他の行は「未実行」のままで、「判定不能」とされた行も変えていない。「受入済み」は公開済み canary の release note に合格の記録があるものである。

**2026-10-08 の注記 (2026-11-13 に改訂):** 「一式受入目標 (旧版)」は旧候補 72 AC の割当です。旧版の割当と新しい版が食い違うときは、「新しい版」の列を使います。

生成元：生成元は無い。2026-11-13 に要件候補・受入候補・README の版のはしごから作り直した表で、再生成の仕組みは UTV4-FR-080 の範囲 (退役した旧 data/requirement_trace.json は `docs/archive/v4-roadmap-pre-20261113/data/` にある)。各候補をtest-designへ降下して実行する計画。各行の証跡・判定状態は表内に記録し、証跡の有無や非著者判定を公開版の受入と同一視しない。表の行があることだけをテスト通過と数えない。

| AC | 対応FR | 一式受入目標 (旧版) | release 必須 | 新しい版 | 状態 |
|---|---|---|---|---|---|
| UTV4-AC-001 | UTV4-FR-001 | R05 | yes | 0.3.0 | 未実行 |
| UTV4-AC-002 | UTV4-FR-002 | R05 | no | 0.3.0 | 未実行 |
| UTV4-AC-003 | UTV4-FR-002 | R05 | yes | 0.3.0 | 証跡あり・非著者判定待ち。dev/tests/raci-table-lint-red.test.ts:90,98,108 (CANDIDATE-U-RACI-003/004/005: A が 0 個・複数の行の拒否と A 1 個の受理。it で有効)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-004 | UTV4-FR-003 | R05 | no | 0.3.0 | 未実行 |
| UTV4-AC-005 | UTV4-FR-003 | R05 | no | 0.3.0 | 未実行 |
| UTV4-AC-006 | UTV4-FR-004 | R05 | no | 0.3.0 | 未実行 |
| UTV4-AC-007 | UTV4-FR-005 | R05 | no | 0.3.0 | 未実行 |
| UTV4-AC-008 | UTV4-FR-005 | R05 | no | 0.3.0 | 未実行 |
| UTV4-AC-009 | UTV4-FR-005 | R05 | ― | 廃止 | 廃止 (受入候補に行が無い) |
| UTV4-AC-010 | UTV4-FR-005 | R05 | yes | 0.3.0 | 証跡あり・非著者判定待ち ((a)(b))。dev/tests/review-request-split-guard.test.ts:186-482 (CANDIDATE-U-RVSPLIT-001〜011、004 が (b))、dev/tests/review-request-split-roots-timeout.test.ts:17。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-011 | UTV4-FR-006 | R03 | yes | 0.3.0 | 部分実行証跡: main `67aa70cb9904b452accc7f3d6f52cbd309844b73` の [CI run 49232154754 / Linux job 151474798217](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/49232154754/job/151474798217) で全回帰 `vitest run` と governance doctor が成功。`dev/tests/record-placement.test.ts:47-127` の `CANDIDATE-U-RECPL-001..007` が対象。#2476 の記録参照。ローカル targeted runner は lock `query_failed` で開始せず。これらは実装テストの実行証跡であり、AC全条件・公開版受入は未判定。受入昇格なし |
| UTV4-AC-012 | UTV4-FR-006 | R03 | yes | 0.3.0 | 部分実行証跡: main `67aa70cb9904b452accc7f3d6f52cbd309844b73` の [CI run 49232154754 / Linux job 151474798217](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/49232154754/job/151474798217) で `node src/cli.ts db rebuild --json` step 成功 (#1128/#2045)。ただし前後の索引内容一致と DB-only state 0 件の証跡はなく、AC条件は未検証。CIのrebuild成功だけでは合格としない。受入昇格なし |
| UTV4-AC-013 | UTV4-FR-007 (撤回) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-014 | UTV4-FR-008 | R04 | no | 1.0.0 | 未実行 |
| UTV4-AC-015 | UTV4-FR-008 | R04 | no | 1.0.0 | 未実行 |
| UTV4-AC-016 | UTV4-FR-009 (先送り) | R04 | no | 対象外 | 未実行 |
| UTV4-AC-017 | UTV4-FR-009 (先送り) | R04 | no | 対象外 | 未実行 |
| UTV4-AC-018 | UTV4-FR-010 | R09 | no | 0.5.0 | 未実行 |
| UTV4-AC-019 | UTV4-FR-010 | R09 | no | 0.5.0 | 未実行 |
| UTV4-AC-020 | UTV4-FR-011 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-021 | UTV4-FR-012 (先送り) | R05 | no | 対象外 | 未実行 |
| UTV4-AC-022 | UTV4-FR-013, UTV4-FR-023 | R08 | yes | 0.4.0 | 非著者判定済み (Codex lane 2026-12-18、main 1dec5c11d、#2472 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2472#issuecomment-7827040844)。1.0.0 hybrid 対象の (a)(c)(d)(e) は適合。同family・旧HEADのPASS拒否は `dev/tests/review-dispatch.test.ts:828` (U-RVDISP-036)、同familyのmerge拒否と別family対照は `dev/tests/ac-pr-merge-entry-evidence.test.ts`、孤立依頼・受領は `dev/tests/review-dispatch-orphan.test.ts` 001–003 (doctor finding の確認)、(e) stall は `dev/tests/stall-detection-red.test.ts:43`。警告をmerge許可に使わない。(b) は 1.0.0 適用外。判定範囲は main 1dec5c11d の実行証跡で、公開版の合格は主張しない) |
| UTV4-AC-023 | UTV4-FR-014 | R00 | yes | 0.3.0 | 非著者判定済み (Codex lane 2026-12-18、main 1dec5c11d、#2472 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2472#issuecomment-7827040844)。`dev/tests/ac-pr-merge-entry-evidence.test.ts:243` の負例 (旧green と現行 failure を同時に与え `ok === false`) で適合。公開版合格は主張しない) |
| UTV4-AC-024 | UTV4-FR-015 | R07 | no | 0.5.0 | 未実行 |
| UTV4-AC-025 | UTV4-FR-016 (撤回) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-026 | UTV4-FR-017 | R07 | no | 0.5.0 | 未実行 |
| UTV4-AC-027 | UTV4-FR-018 | R07 | yes | 0.5.0 | 未実行 |
| UTV4-AC-028 | UTV4-FR-019 | R09 | yes | 0.4.0 | 証跡あり ((b) のみ。dev/tests/memory.test.ts:63-77 (secret)、:83-120 (raw log 8 形)、dev/tests/memory-progress-statement.test.ts:67-90 (progress 語)。test は読んだだけで未実行。受入済みではない。非著者判定待ち) |
| UTV4-AC-029 | UTV4-FR-020 (撤回) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-030 | UTV4-FR-021 (撤回) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-031 | UTV4-FR-022 (撤回) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-032 | UTV4-FR-023 | R08 | yes | 0.4.0 | 非著者判定済み (Codex lane 2026-12-18、main 1dec5c11d、#2472 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2472#issuecomment-7827040844)。(b)(c) は適合: hybrid の `intra_runtime_subagent` と単一 runtime の `cross_agent` 僭称を `dev/tests/gate-review-tier.test.ts:123` 以降で拒否、`dev/tests/review-merge-evidence-tier.test.ts:172,194` で実 family から tier を導出。`cross_family` と `cross_agent` の別名扱いは不要。(a) は 1.0.0 適用外。公開版の合格は主張しない) |
| UTV4-AC-033 | UTV4-FR-023 | R08 | yes | 0.4.0 | 部分判定 (非著者、Claude 検収 main d3cadad97、#2470 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2470#issuecomment-7899710396)。(b) 適合: CI が green でない HEAD への verdict を拒否 (`dev/tests/ac-pr-merge-entry-evidence.test.ts:166`、`dev/tests/review-dispatch.test.ts:202` U-RVDISP-005、`dev/tests/review-merge-gate.test.ts:622` U-RVMG-010)。(a) 部分: 同族 reviewer の拒否は実装・別テストで確認できるが、(a-1) AC が名指す `dev/tests/review-attestation.test.ts:496` (U-RVATT-014) は `state not.toBe("merge_ready")` のみで型付き理由 `same_family_reviewer` を見ていない。(a-2) attestation の無い receipt に対応する負例が無く、`orphan_receipt` は request 不一致の receipt を指す。補強 (U-RVATT-014 へ reasons 追加、attestation 欠落の負例) の修正 PR は進行中。公開版合格は主張しない) |
| UTV4-AC-034 | UTV4-FR-023, UTV4-FR-024 (先送り) | R08 | yes | 0.4.0 | CI 実行証跡: [main 12ffd85ad harness-check-linux job 154963151097](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50242321519/job/154963151097) で `dev/tests/provider-stop-fallback-deny.test.ts` 4 dev/tests pass。#2834 の CANDIDATE-U-PSFD-001/004 が検出 hybrid から宣言 single-runtime への格下げを判断ゲートおよび CLI 境界で拒否し、002 は対象外入力の既存挙動を保ち、003 は同族 reviewer を拒否する。旧 `dev/tests/gate-review-tier.test.ts:123-136` は引き続き AC-032 (b) のみ。record がある場合の admission は 1.0.0 で実装しない。(a)(c) は 1.0.0 の適用外。受入済みではない |
| UTV4-AC-035 | UTV4-FR-025 | R09 | no | 0.5.0 | 未実行 |
| UTV4-AC-036 | UTV4-FR-026 | R09 | yes | 0.5.0 | 未実行 |
| UTV4-AC-037 | UTV4-FR-027 | R05 | yes | 0.3.0 | 証跡あり ((a)(c) のみ。main の CI run 49232154754、#2476。(b) は証跡なし。gc が dirty / 未 merge の worktree を回収することの拒否は、worktree-lifecycle の `CANDIDATE-U-WTLIFE-052` (g)、`054` (b)、`060`、`061`、`062` (reap 後の変更と mtime 偽装を実 byte の再検査で拒否) が Green になるまで未達で、順は #2614、reap / branch adapter、`evaluateAutoPurge`。置き換えの経緯は #2470。canary release note の合格記録は未確認で、受入済みではない。非著者判定待ち) |
| UTV4-AC-038 | UTV4-FR-004 | R05 | yes | 0.3.0 | 契約のみ (L4 の記述だけ) |
| UTV4-AC-039 | UTV4-FR-028 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-040 | UTV4-FR-029 | R07 | yes | 0.3.0 | 部分実行証跡: #2512 PR head `87b9cb6b09631b92f5b635ab6fe9c5b1367b4a9e` の [CI run 48496132107 / Linux job 148979383128](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/48496132107/job/148979383128) で全回帰 `vitest run` 成功。これはPR-head実行であり、merge commit `01eeac44745bf07340f9d13d2ab47050ccf2bc62` は main に含まれる。`dev/tests/design-doc-owner.test.ts:34-202` の `CANDIDATE-U-DOWN-001..019` は owner 数・baseline 等の (a) 関連証跡。(b) の既存freeze gate証跡はowner値とGitHub actorの対応を検証せず、現ACとの適合は未判定。公開版受入・AC全体の合格は主張しない。受入昇格なし |
| UTV4-AC-041 | UTV4-FR-030 (撤回) | R05 | no | 対象外 | 未実行 |
| UTV4-AC-042 | UTV4-FR-031 | R05 | no | 0.5.0 | 未実行 |
| UTV4-AC-043 | UTV4-FR-032 | R05 | yes | 0.3.0 | 実装済み・受入未実行 ((c) の U-RVMG-003 のみ) |
| UTV4-AC-044 | UTV4-FR-033 | R05 | no | 2.0.0 | 未実行 |
| UTV4-AC-045 | UTV4-FR-034 | R05 | no | 2.0.0 | 未実行 |
| UTV4-AC-046 | UTV4-FR-035 | R07 | yes | 0.3.0 | 非著者判定済み (Codex lane 2026-12-18 W8、main 1dec5c11d、#2477 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2477#issuecomment-7826983409)。(b)(c)(e) PASS: (b) `src/roadmap/next.ts:160–167` と `dev/tests/roadmap-next-red-select.test.ts:328–404` でラベル完全一致の除外、(c) フォーム必須欄 `dev/tests/merge-hold.test.ts:285–312` と draft-readiness `dev/tests/roadmap-draft-readiness.test.ts:225–343`、(e) 着手拒否 `src/roadmap/draft-evidence.ts:35–145` と `dev/tests/` 同 353–468 行。(e) の label 解除は control 判断 (2026-12-15) で開始 gate による fail-closed を採用。(a)(d) は本判定の対象外。公開版の実機受入は別) |
| UTV4-AC-047 | UTV4-FR-036 (撤回) | R05 | no | 対象外 | 未実行 |
| UTV4-AC-048 | UTV4-FR-008 | R04 | no | 1.0.0 | 未実行 |
| UTV4-AC-049 | UTV4-FR-037 | R05 | yes | 0.4.0 | 非著者判定済み (Codex lane 2026-12-18 W8、main 1dec5c11d、#2477 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2477#issuecomment-7826983409)。(b) PASS: `src/github/merge-hold.ts:40–66`、`dev/tests/merge-hold.test.ts:94–256`。(d) は保護の別件として #2471 の改訂 bundle へ移管 (control 判断、#2477)、本 AC の対象外。公開版の実機受入は別) |
| UTV4-AC-050 | UTV4-FR-038 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-051 | UTV4-FR-039 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-052 | UTV4-FR-040 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-053 | UTV4-FR-041 (撤回) | R03 | no | 対象外 | 未実行 |
| UTV4-AC-054 | UTV4-FR-042 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-055 | UTV4-FR-043 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-056 | UTV4-FR-044 | R09 | yes | 0.5.0 | 証跡あり・非著者判定待ち ((a) のみ)。dev/tests/ac-023-056-evidence.test.ts:73-107 (台帳の行なしの deny 条件昇格を failure にする 2 件)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-057 | UTV4-FR-045 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-058 | UTV4-FR-046 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-059 | UTV4-FR-047 (撤回) | R04 | no | 対象外 | 未実行 |
| UTV4-AC-060 | UTV4-FR-048 | R07 | yes | 0.4.0 | 非著者判定済み (Codex lane 2026-12-18 W8 (b)、2026-12-21 (a)、main 1172830c9、#2477 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2477#issuecomment-7899219777 (a)、同 #2477 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2477#issuecomment-7826983409 (b))。(a)(b) とも PASS。(b) は `src/github/merge-hold.ts` 系と `dev/tests/merge-hold.test.ts:94–256` で PR 自身・closing/Refs の open Issue・読取不能を含めて判定。(a) は #2832 (merge 136fbb2d1、main の祖先) の `runBackflowCheck` を隔離環境で再現し、2件目を #20 へ 1 件の backflow-duplicate event として集約、再実行で追加投稿 0。実 GitHub 上の自動閉鎖や公開版実機受入は判定範囲外 |
| UTV4-AC-061 | UTV4-FR-049 | R08 | no | 0.4.0 | 未実行 |
| UTV4-AC-062 | UTV4-FR-050 | R08 | yes | 0.4.0 | 非著者判定済み (Codex lane 2026-12-18、main 1dec5c11d、#2472 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2472#issuecomment-7827040844、および Claude 非著者検収 main d3cadad97、#2470 コメント https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/2470#issuecomment-7899710396)。(a) は適合: verdict なしの依頼は merge を呼ばず deny receipt を残す (`dev/tests/review-merge-gate.test.ts:465` U-RVMG-003、`dev/tests/ac-pr-merge-entry-evidence.test.ts:177`)。orchestrator か否かの識別は AC 側で除外済みで検証しない。(b)(c) は撤回済み。公開版合格は主張しない) |
| UTV4-AC-063 | UTV4-FR-051 | R08 | yes | 0.4.0 | 未実行 |
| UTV4-AC-064 | UTV4-FR-052 | R05 | no | 0.5.0 | 未実行 |
| UTV4-AC-065 | UTV4-FR-053 (先送り) | R09 | no | 対象外 | 未実行 |
| UTV4-AC-066 | UTV4-FR-054 | R05 | yes | 0.3.0 | 証跡あり・非著者判定待ち ((a)(d)(e))。dev/tests/review-merge-gate-admission.test.ts:50-90 (CANDIDATE-U-RVMG-ADM-001〜004、(a)(e))、dev/tests/review-request-admission.test.ts:244,449 ((d) 同 family の reviewer・provider を deny)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-067 | UTV4-FR-055 | R05 | yes | 0.4.0 | 証跡あり・非著者判定待ち ((b) のみ)。dev/tests/review-merge-evidence-tier.test.ts:87-153 (CANDIDATE-U-RVMG-TIER-001/002/006 ほか: 異族 cross_agent、同族 intra_runtime_subagent、tier 導出不能の拒否)。merge 証跡への ReviewKind 束縛は未カバー (同ファイル:137 に記載)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-068 | UTV4-FR-056 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-069 | UTV4-FR-057 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-070 | UTV4-FR-056 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-071 | UTV4-FR-058 | R07 | yes | 0.5.0 | 未実行 |
| UTV4-AC-072 | UTV4-FR-059 (先送り) | R07 | no | 対象外 | 未実行 |
| UTV4-AC-073 | UTV4-FR-060 (撤回) | ― | no | 対象外 | 未実行 |
| UTV4-AC-074 | UTV4-FR-061 (撤回) | ― | no | 対象外 | 未実行 |
| UTV4-AC-075 | UTV4-FR-062 (撤回) | ― | no | 対象外 | 未実行 |
| UTV4-AC-076 | UTV4-FR-063 (先送り) | ― | no | 対象外 | 未実行 |
| UTV4-AC-077 | UTV4-FR-064 | ― | yes | 0.3.0 | 一部受入済み (G1 のみ: canary.14、#2183。G2 は未受入) |
| UTV4-AC-078 | UTV4-FR-065 | ― | yes | 0.5.0 | 未実行 |
| UTV4-AC-079 | UTV4-FR-066 | ― | no | 0.3.0 | 未実行 |
| UTV4-AC-080 | UTV4-FR-067 | ― | yes | 0.5.0 | 証跡あり ((a)(b)(c)。dev/tests/l8-discrepancy-register.test.ts:42,151,183 (a)、:62,69 (b)、:76,84 (c)。doctor `l8-discrepancy-gate` は src/doctor/check-definition-groups.ts:192 で配線済み。family は自己申告の値で強証明ではない。register は空。test は読んだだけで未実行。受入済みではない。非著者判定待ち) |
| UTV4-AC-081 | UTV4-FR-068 (撤回) | ― | no | 対象外 | 未実行 |
| UTV4-AC-082 | UTV4-FR-069 | ― | no | 0.3.0 | 未実行 |
| UTV4-AC-083 | UTV4-FR-070 | ― | yes | 0.3.0 | 実装済み・受入未実行 (placement guard、受入 script と判定関数は main。実機の記録なし) |
| UTV4-AC-084 | UTV4-FR-071 | ― | yes | 0.3.0 | 一部受入済み (動的検査: canary.14、CI の in-place 版上げ: canary.15) |
| UTV4-AC-085 | UTV4-FR-072 (先送り) | ― | no | 対象外 | 未実行 |
| UTV4-AC-086 | UTV4-FR-073 (撤回) | ― | no | 対象外 | 未実行 |
| UTV4-AC-087 | UTV4-FR-074 | ― | yes | 0.4.0 | 未実行 |
| UTV4-AC-088 | UTV4-FR-075 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-089 | UTV4-FR-076 (撤回) | ― | no | 対象外 | 未実行 |
| UTV4-AC-090 | UTV4-FR-006, UTV4-FR-007 (撤回), UTV4-FR-013 | ― | no | 0.4.0 | 未実行 |
| UTV4-AC-091 | UTV4-FR-019 | ― | yes | 0.4.0 | 証跡あり ((a) のみ。dev/tests/work-guard.test.ts:260-333 (evaluateProviderMemoryWrite、hook spawn)、:337-404 (r1、CLI 経路)。test は読んだだけで未実行。受入済みではない。非著者判定待ち) |
| UTV4-AC-092 | UTV4-FR-077 | ― | yes | 0.4.0 | 証跡あり・非著者判定待ち ((a)(b))。dev/tests/redteam-mechanism.test.ts:90-102 (CANDIDATE-U-REDTEAM-002 threat_without_scenario、003 surface_uncovered)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-093 | UTV4-FR-077, UTV4-FR-078 | ― | yes | 0.4.0 | 証跡あり・非著者判定待ち。dev/tests/redteam-mechanism.test.ts:159-182 (CANDIDATE-U-REDTEAM-006 同族の攻撃役は拒否・別族は受理。172 は製品 staging の場合)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-094 | UTV4-FR-078 | ― | yes | 0.4.0 | 証跡あり・非著者判定待ち ((b) のみ)。dev/tests/redteam-mechanism.test.ts:195-204 (CANDIDATE-U-REDTEAM-008 本番を対象にしない)。(a)(c) は本確認では証跡を見つけず。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-095 | UTV4-FR-079 | ― | yes | 0.3.0 | 実装済み・受入未実行 (判定の単体検証まで。canary.15 は部分合格) |
| UTV4-AC-096 | UTV4-FR-080 | ― | no | 0.3.0 | 未実行 |
| UTV4-AC-097 | UTV4-FR-081 | ― | yes | 0.3.0 | 受入済み (canary.14、#2153) |
| UTV4-AC-098 | UTV4-FR-082 | ― | yes | 0.3.0 | 証跡あり・非著者判定待ち ((a)〜(d) の一部)。dev/tests/roadmap-next-red-select.test.ts:103-199 (CANDIDATE-U-RMNEXT-001〜004、it で有効)。roadmap-next 系 test の it.fails は 0 件 (2026-12-21 確認)。main CI [harness-check-linux](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50708809560/job/156474873380) 成功 (run 50708809560、head 648194cbf)。受入昇格なし |
| UTV4-AC-099 | UTV4-FR-083 | ― | yes | 0.3.0 | 証跡あり ((a)〜(g) と解消。dev/tests/stall-detection-red.test.ts:44-57,99-119,144-163,211-236、dev/tests/stall-detection-lane-red.test.ts:37-125。session 開始 digest と `roadmap next` に配線済み。main の CI run 49232154754、#2073。lane の既定しきい値 30 分は #1465 の確定待ち。受入済みではない。非著者判定待ち) |
| UTV4-AC-100 | UTV4-FR-084 | ― | yes | 0.3.0 | 受入済み (canary.14 の純関数・CLI・pre-push、canary.15 の CI step #2224) |
| UTV4-AC-101 | UTV4-FR-085 | ― | yes | 0.3.0 | 一部受入済み ((b)(c): canary.14。(a) 物理 E4 は未検証) |
| UTV4-AC-102 | UTV4-FR-086 | ― | yes | 0.5.0 | 未実行 |
| UTV4-AC-103 | UTV4-FR-087 | ― | yes | 1.0.0 | 未実行 |
| UTV4-AC-104 | UTV4-FR-088 | ― | no | 対象外 | 未実行 |
| UTV4-AC-105 | UTV4-FR-089 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-106 | UTV4-FR-090 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-107 | UTV4-FR-091 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-108 | UTV4-FR-092 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-109 | UTV4-FR-093 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-110 | UTV4-FR-094 | ― | no | 2.0.0 | 未実行 |
| UTV4-AC-111 | UTV4-FR-095 | ― | yes | 1.0.0 | 実行証跡: [main 12ffd85ad harness-check-linux job 154963151097](https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/actions/runs/50242321519/job/154963151097) で `forward-compat-provenance-imports` 24、`forward-compat-issue-refs` 13、`forward-compat-product-manifest` 6、`forward-compat-operator-id` 6 dev/tests pass。該当 suite は #2812/#2803/#2818。AC-111 (e) は未証明、AC-095 も未証明。これら5 lint は `DEFERRED_LINTS` として doctor への wiring が deferred (`dev/tests/lint-wiring.test.ts`) のため、この実行は doctor 全体による lint enforcement の証拠ではなく、AC-111 全体の受入も主張しない。 |

元の刺激/oracleはPR #517の固定HEADの候補を参照。追加要求の対応は[要件の対応表](REQUIREMENT_COVERAGE.md)と各workstreamにある。sourceへの参照は[出典](../SOURCES.md)。

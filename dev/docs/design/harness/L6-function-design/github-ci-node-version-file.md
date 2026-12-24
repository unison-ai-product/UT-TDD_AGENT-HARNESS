---
layer: L6
artifact_type: design_doc
status: confirmed
sub_doc: function-spec
artifact_role: topic_github_ci_node_version_file
pair_artifact: dev/docs/test-design/harness/L7-unit/L7-github-ci-node-version-file-test-design.md
parent_doc: dev/docs/design/harness/L5-detailed-design/internal-processing.md
issue: 1873
---

# GitHub CI の Node の版の参照を .node-version に集約する (Issue #1873)

> **L6 contract marker**: `analyzeGithubCiPolicy(docs) => GithubCiPolicyResult` (`src/lint/github-ci-policy.ts`) の期待 step (`commonSteps` / `harnessAggregateSteps`、`github-ci-windows-shard.ts` の aggregate step、`attestation_runtime`) の `actions/setup-node` の `with` は unit-test-granularity contract である。pre: `docs` は source workflow・`review-attestation`・Pack template・consumer template の読込み結果。post: setup-node の `with` が §1 の形でない doc ごとに、既存の step 不一致の違反を返す。invariant: 版の正本は `.node-version` の 1 つで、consumer template の literal は `NODE_TOOLCHAIN_POLICY.nodeVersion` と完全一致する。Action の参照の形は §2 に置く。oracle は `dev/docs/test-design/harness/L7-unit/L7-github-ci-node-version-file-test-design.md` の `CANDIDATE-U-CIPOL-042`〜`050` が固定する。

L5 `internal-processing.md` の「Node toolchain authority」節の項目 2 (source workflow pin) の持ち方だけを、この文書で改める。L5 の他の項目 (版の正本の検査、封印) は変えない。L5 の文書は doc-split の上限にあるので、改訂はこの文書に置く。

## 1. 契約

**workflow の版の参照は `.node-version` の 1 か所に集約する（Issue #1873、Refs #1589）**。項目 2 のうち「source workflow pin」の
   持ち方だけを改める。審査済みの 1 点（版）の正本は `.node-version` であり、`NODE_TOOLCHAIN_POLICY.nodeVersion` との完全一致は
   `toolchain-pin` が引き続き検査する。Node の封印（版・archive digest・`dev/docs/governance/node-toolchain-provenance.json`・
   executable receipt）は変えない。新しい機構・rule は足さない。
   - **source workflow（実測 2026-11-20: `harness-check.yml` に 5 か所、`review-attestation.yml` に 1 か所の `node-version` リテラル。
     その後に増えた `merge-hold.yml` と `release-upgrade.yml` も同じ形にする）**:
     `actions/setup-node` の `with` は `node-version-file: .node-version` を持ち、`node-version` キーを持たない。`cache: npm` など
     他のキーは変えない。`node-version-file` は checkout 済みの作業ツリーから読むので、各 setup-node は同じ job 内で先行する
     `actions/checkout` の後ろに置く（現状の全 job で成立済み）。`review-attestation.yml` は default branch を checkout するため、
     読む `.node-version` は信頼できる base 側であり、PR head の値を取り込まない。`code-health.yml` と `security.yml` は
     すでにこの形であり、変更しない。
   - **`github-ci-policy` の検査**: runtime 各脚と aggregate の期待 step（`commonSteps`、`harnessAggregateSteps`）の `with` は、
     `node-version` のリテラルではなく `node-version-file: .node-version` を完全一致で要求する。リテラルの `node-version` が残る、
     値が `.node-version` 以外のパスを指す、`node-version` と `node-version-file` が併存する、のいずれも違反とする
     （併存は、`node-version` が優先されて `.node-version` が無視されるため、集約が崩れる）。
     `review-attestation.yml`（`attestation_runtime`）と Pack template も同じ形を要求する。
   - **Pack template（`pack-harness-check.yml`）**: Pack は `.node-version` を同梱する（`CLEAN_REQUIRED_PATHS`、
     `CLEAN_ALLOW_FILES`）ので、`node-version-file: .node-version` へ移す。Pack policy fixture（`dev/tests/github-ci-policy.test.ts`）は
     template の正例として同じ形を表し、drift をテストで拒否する（項目 2 の趣旨は維持）。
   - **consumer template（`product/parts/templates/github/common/harness-check.yml` と `src/setup/consumer-ci-workflow.ts` の
     `CONSUMER_CI_WORKFLOW`）は移さない**。consumer の repo には `setup` が `.node-version` を配らない（実測: `src/setup` に
     `.node-version` の書き出しはない）。consumer は自分の Node の版を持ってよい（項目 1: `engines.node` は範囲）ため、
     存在しないか別の版のファイルを読ませると、固定済みの release asset を実行する CI の runtime が不定になる。
     template はリテラルの `node-version: "24.22.3"` を保つ。ただし版の正本は 1 つのままにするため、リテラルは
     `NODE_TOOLCHAIN_POLICY.nodeVersion` と完全一致しなければならず、`github-ci-policy` はこの一致を検査する
     （`.node-version` ← `NODE_TOOLCHAIN_POLICY` ← template のリテラルの鎖。上げ漏れを止める）。
   - **windows shard の aggregate step（`src/lint/github-ci-windows-shard.ts`）** の期待値も `node-version-file: .node-version` へ改める。
   - **違反の理由（既存の `reason` の語彙を使い、新しい `reason` は足さない）**: 期待 step との不一致は既存の step 完全一致の違反として
     報告し、`detail` に「`node-version` のリテラルが残っている」「`node-version-file` が `.node-version` でない」を書く。
     consumer template の literal 不一致は `detail` に template のリテラルと `NODE_TOOLCHAIN_POLICY.nodeVersion` の両方を書く。
   - **範囲外**: Node の版を上げる作業そのもの（#1254 の系統）、`toolchain-pin` の rule、provenance registry、
     `.node-version` を consumer へ配る方式の変更。consumer へ配る変更は別の設計判断であり、この項目では行わない。

## 2. Action の参照は commit SHA で固定する (Refs #1741)

ゼロトラストダウンロード原則 1 (PO ルール 2026-11-17、`operating-rules-general.md` の同名の節) は、GitHub Action を commit SHA で指し、
タグだけの参照を使わないと定める。`github-ci-policy` は以前、`actions/checkout@v5` のようなタグの文字列を求めていて、規則に従うと赤になった。

- **期待する形**: 期待 step の Action は `<owner>/<repo>@<40 桁の小文字 16 進の commit SHA>` とする。検査が照合するのは Action の名前と、
  参照が 40 桁の SHA であることの 2 つで、SHA の値は固定しない。値を検査に書くと、Dependabot の更新 PR のたびに検査の書き換えが要るためである。
  SHA の値の妥当性 (公式 repo の tag が指す commit か) は、更新 PR の review で見る。
- **拒否する形**: タグ (`@v5`)、branch (`@main`)、短い SHA、参照なし、別の Action。既存の `missing_step` / `missing_runtime_leg` /
  `missing_aggregate_result_guard` で報告し、新しい `reason` は足さない。
- **対象**: これまでタグの文字列で照合していた期待 step (source の runtime 各脚と aggregate、`attestation_runtime` の checkout、Pack template) と、
  名前だけを見ていた `actions/attest-build-provenance`。consumer template (`source_template` / `setup_builtin`) は今までどおり step を照合しない。
- **workflow の書き方**: SHA の後ろに `# v5` のように版をコメントで残す (人が版を読むためと、Dependabot が更新するため)。検査はコメントを見ない。
- `dev/tests/fixtures/ci/harness-check-contract.json` (ci-job-split.md §6) の `uses` も、同じ正規化をした形 (SHA の部分を 0 が 40 個) で持つ。
  SHA だけの更新では manifest は変わらず、Action の差し替えとタグへの逆戻りは不一致になる。

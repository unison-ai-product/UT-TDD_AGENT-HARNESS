import { logicalCommand, logicalName } from "../shared/logical-scan.ts";

/** Exact standalone Node scripts approved for execution under scripts/. */
const WINDOWS_CI_SHARD_CHECKS = ["aggregate", "evidence", "partition", "measurement"];

export const ALLOWED_NODE_SCRIPTS = new Set([
  "scripts/build-node.mjs",
  "scripts/node-generation-ci.mjs",
  "scripts/node-generation-ci-aggregate.mjs",
  "scripts/oracle-baseline-ratchet.mjs",
  "scripts/measure-path-impact.mjs",
  "scripts/pack-canary-acceptance.mjs",
  "scripts/codemod-restructure.mjs",
  // Internal gate entry defined by restructure-codemod §13; it receives effectiveTree outside the CLI.
  "scripts/codemod-restructure-internal.mjs",
  // The pinned tree-hash acceptance test invokes this verifier from the execution snapshot with Node.
  "scripts/verify-restructure-tree.mjs",
  "scripts/hosted-pack-build.mjs",
  // AT-DIST-003 collector companions: standalone Node verification and public reads without source dependencies.
  "scripts/pack-canary-public-read.mjs",
  "scripts/pack-canary-publish-comment.mjs",
  "scripts/pack-canary-published-input.mjs",
  ...["005", "005b"].map((id) => `scripts/at-canary-upgrade-${id}.mjs`),
  // UTV4-AC-083 restructure upgrade acceptance (#2421): standalone Node script run by tests/restructure-upgrade-acceptance.test.ts.
  "scripts/at-restructure-upgrade-083.mjs",
  // 共通の実証シナリオ ランナー (#2470): 受入の証跡を取る standalone の Node script。
  "scripts/scenario-run.mjs",
  "scripts/ci-unit-selection.mjs",
  // 6 単位の各ジョブの完了印を書く (#2524、L6 ci-unit-selection §13)。
  "scripts/ci-unit-done.mjs",
  // release-upgrade の前段 job: 依存の install なしで PR の diff から版上げを省けるかを判定する (#2321)。
  "scripts/release-upgrade-scope.mjs",
  // harness-check-pr-discipline の step 入口: Policy Guard 段 A を実行する (#2556)。
  "scripts/harness-policy-stage-a.mjs",
  ...WINDOWS_CI_SHARD_CHECKS.map((check) => `scripts/windows-ci-shard-${check}.mjs`),
]);

/** package.json の script が snapshot runner か vitest run を起動するか。照合は論理名で行う。 */
export function runsVitest(script: string): boolean {
  const command = logicalCommand(script);
  // runner は path の前後の終端まで照合する (`…runner.tsDISABLED` のような別の名前は起動とみなさない)。
  const runner = logicalName("scripts/run-vitest-snapshot.ts").replaceAll(".", "\\.");
  return (
    /\bvitest\s+run\b/.test(command) || new RegExp(`\\b${runner}(?=$|[\\s"'&|;)])`).test(command)
  );
}

/** build の script が Node の builder を起動するか。 */
export function runsNodeBuilder(script: string): boolean {
  const builder = logicalName("scripts/build-node.mjs");
  return [...logicalCommand(script).matchAll(/\bnode\s+(\S+)/g)].some(
    ([, path]) => path === builder,
  );
}

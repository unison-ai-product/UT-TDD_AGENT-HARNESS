import type { Command } from "commander";
import {
  createGhPrMergePorts,
  type GhPrMergePorts,
  runPrMerge,
} from "../feedback/review-merge-gate.ts";
import { refreshAfterMerge, refreshPoDirectives } from "./po-directives.ts";
import { registerPrHoldCommands } from "./pr-hold.ts";

export function registerPrMergeCommands(
  program: Command,
  dependencies: {
    ports?: GhPrMergePorts;
    now?: () => string;
    repoRoot?: string;
    refreshPoDirectives?: (repoRoot: string) => void;
  } = {},
): void {
  const pr = program.command("pr").description("PR operations with the UT-TDD review gate");
  registerPrHoldCommands(pr);
  pr.command("merge")
    .description("merge a PR only when the exact-head review dispatch is merge_ready")
    .requiredOption("--pr <number>", "PR number")
    .option("--json", "JSON output")
    .action((options: { pr: string; json?: boolean }) => {
      const repoRoot = dependencies.repoRoot ?? process.cwd();
      const result = runPrMerge({
        repoRoot,
        pr: Number(options.pr),
        ports: dependencies.ports ?? createGhPrMergePorts(),
        now: dependencies.now,
      });
      if (options.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        process.stdout.write(
          `pr merge — ${result.ok ? "MERGED" : "DENY"} pr=#${result.pr} head=${result.headSha ?? "unknown"} reason=${result.reason}\n`,
        );
      }
      if (!options.json && /^baseline_conflict(?!_unknown)/.test(result.reason)) {
        process.stdout.write(
          "baseline を持つ gate の対象を並行 PR が変更しています。git merge origin/main で main を取り込み、CI が緑になってから再実行してください (新しい head には新しい review が必要です)。\n",
        );
      }
      if (!options.json && result.reason.includes("po_directive_closing:")) {
        process.stdout.write(
          "PO 指示の Issue は、main で動かした証拠を書いてから閉じます。PR 本文の Closes を Refs に変えてから再実行してください。\n",
        );
      }
      if (result.ok)
        refreshAfterMerge(dependencies.refreshPoDirectives ?? refreshPoDirectives, repoRoot);
      else process.exitCode = 1;
    });
}

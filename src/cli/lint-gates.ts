import type { Command } from "commander";
import { analyzeAc082Commit } from "../lint/ac082-transition.ts";
import { registerAutofixCommands } from "./autofix.ts";
import { registerCodeSizeCommands } from "./code-size.ts";
import { registerDocSplitCommands } from "./doc-split.ts";
import { registerPrivacyScanCommands } from "./privacy-scan.ts";
import { registerRegenerateCommands } from "./regenerate.ts";
import { registerRoadmapCommands } from "./roadmap.ts";

/** Repository lint gates that own a CLI group, registered in their former `cli.ts` order. */
export function registerLintGateCommands(program: Command): void {
  registerDocSplitCommands(program);
  registerPrivacyScanCommands(program);
  registerCodeSizeCommands(program);
  registerRoadmapCommands(program);
  registerAutofixCommands(program);
  registerRegenerateCommands(program);
  program
    .command("ac082")
    .description("Audit the AC-082 transition in a committed Git tree")
    .requiredOption("--commit <sha>", "full Git commit SHA to inspect")
    .action(({ commit }: { commit: string }) => {
      const report = analyzeAc082Commit(process.cwd(), commit);
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      if (report.findings.length > 0) process.exitCode = 1;
    });
}

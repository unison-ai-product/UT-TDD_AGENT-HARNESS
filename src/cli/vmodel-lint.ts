import type { Command } from "commander";
import { lintVmodel } from "../vmodel/lint.ts";

export function registerVmodelLintCommand(vmodel: Command): void {
  vmodel
    .command("lint")
    .allowExcessArguments(false)
    .showHelpAfterError()
    .description("V-model 4 artifact trace lint")
    .action(() => {
      const result = lintVmodel();
      for (const message of result.messages) process.stdout.write(`${message}\n`);
      process.exitCode = result.ok ? 0 : 1;
    });
}

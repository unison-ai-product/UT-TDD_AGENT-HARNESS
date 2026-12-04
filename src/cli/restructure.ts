import type { Command } from "commander";
import { runCodemod, verifyRestructure } from "../restructure/codemod.ts";
import { gitText } from "../restructure/git-tree.ts";
import { readMoveTableFile, validateMoveTable } from "../restructure/move-table.ts";
import { renderImpact, scanReferences } from "../restructure/reference-scan.ts";

/** 再編リハーサルの道具 (`ut-tdd restructure ...`、#2196 spike)。Registered from src/cli/lint-gates.ts. */
export function registerRestructureCommands(program: Command): void {
  const restructure = program
    .command("restructure")
    .description(
      "repository restructure rehearsal: impact scan, codemod, tree-hash verify (#2196 spike)",
    );
  const emit = (value: unknown, ok: boolean) => {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    process.exitCode = ok ? 0 : 1;
  };
  const repoRoot = () => gitText(process.cwd(), ["rev-parse", "--show-toplevel"]);

  restructure
    .command("impact")
    .description(
      "list files/lines referencing each move-table `from` at base_commit (deterministic JSON)",
    )
    .requiredOption("--table <file>", "move table JSON")
    .action((opts: { table: string }) => {
      const repo = repoRoot();
      const validation = validateMoveTable(repo, readMoveTableFile(opts.table));
      if (!validation.ok) return emit({ ok: false, issues: validation.issues }, false);
      const { base_commit, moves } = validation.table;
      emit(renderImpact(scanReferences(repo, base_commit, moves), moves), true);
    });

  restructure
    .command("codemod")
    .description(
      "validate the move table, then git mv + rewrite references in a throwaway worktree (fail-close)",
    )
    .requiredOption("--table <file>", "move table JSON")
    .requiredOption("--worktree <dir>", "new throwaway worktree path (must not exist)")
    .option("--branch <name>", "throwaway branch name (default: detached)")
    .action((opts: { table: string; worktree: string; branch?: string }) => {
      const result = runCodemod(repoRoot(), readMoveTableFile(opts.table), opts);
      emit(result, result.ok);
    });

  restructure
    .command("verify")
    .description(
      "regenerate the expected tree from base_commit and compare its hash with the exact head tree",
    )
    .requiredOption("--table <file>", "move table JSON")
    .requiredOption("--head <sha>", "exact 40-hex head commit to compare")
    .requiredOption("--worktree <dir>", "throwaway worktree path (removed after the comparison)")
    .action((opts: { table: string; head: string; worktree: string }) => {
      const result = verifyRestructure(
        repoRoot(),
        readMoveTableFile(opts.table),
        opts.head,
        opts.worktree,
      );
      emit(result, result.ok);
    });
}

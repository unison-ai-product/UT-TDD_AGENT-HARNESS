import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Command } from "commander";
import {
  attachImpactBlock,
  evaluateChangeClosure,
  expectedImpactIds,
  parseImpactBlock,
  renderImpactBlock,
} from "../change/change-unit.ts";
import { findResidualChangeDocs } from "../change/residual-docs.ts";
import { classifyPlacementPath } from "../schema/file-placement.ts";
import { defaultHarnessDbPath, openHarnessDb } from "../state-db/index.ts";
import { migrate } from "../state-db/migration.ts";
import { analyzeTraceImpact } from "../trace/impact.ts";

function readBody(opts: { issue?: string; bodyFile?: string }): string {
  if (opts.bodyFile) return readFileSync(opts.bodyFile, "utf8");
  if (!opts.issue) throw new Error("--issue or --body-file is required");
  const out = execFileSync("gh", ["issue", "view", opts.issue, "--json", "body", "-q", ".body"], {
    encoding: "utf8",
  });
  return out.replace(/\r?\n$/, "");
}

/** 要件変更の単位 (`ut-tdd change ...`、#2483)。src/cli.ts から登録する。 */
export function registerChangeUnitCommands(program: Command): void {
  const change = program.command("change").description("requirement change unit (Issue) impact");
  change
    .command("attach")
    .description("attach the trace impact list of a spec id to an Issue body")
    .requiredOption("--id <id>", "changed spec id")
    .option("--issue <n>", "GitHub Issue number")
    .option("--body-file <path>", "read body from a file and print the result instead of writing")
    .action((opts: { id: string; issue?: string; bodyFile?: string }) => {
      const db = openHarnessDb(defaultHarnessDbPath(process.cwd()), { repoRoot: process.cwd() });
      try {
        migrate(db);
        const result = analyzeTraceImpact(db, opts.id);
        if (!result.ok) {
          for (const f of result.findings) process.stderr.write(`[${f.severity}] ${f.code}\n`);
          process.exitCode = 1;
          return;
        }
        const body = readBody(opts);
        const prior = parseImpactBlock(body);
        if (prior === "malformed") {
          process.stderr.write("malformed-block\n");
          process.exitCode = 1;
          return;
        }
        const next = attachImpactBlock(body, renderImpactBlock(result, prior));
        if (opts.bodyFile || !opts.issue) process.stdout.write(next);
        else execFileSync("gh", ["issue", "edit", opts.issue, "--body-file", "-"], { input: next });
      } finally {
        db.close();
      }
    });
  change
    .command("check")
    .description("fail unless the impact list matches trace and every item is handled")
    .requiredOption("--issue <n>", "GitHub Issue number")
    .option("--body-file <path>", "read body from a file")
    .option("--base <ref>", "base ref of the change unit's diff", "origin/main")
    .action((opts: { issue: string; bodyFile?: string; base: string }) => {
      const body = readBody(opts);
      const parsed = parseImpactBlock(body);
      const root = typeof parsed === "object" ? parsed.root : "";
      const db = openHarnessDb(defaultHarnessDbPath(process.cwd()), { repoRoot: process.cwd() });
      let expectedIds: string[] | undefined;
      try {
        migrate(db);
        expectedIds = root ? expectedImpactIds(analyzeTraceImpact(db, root)) : undefined;
      } finally {
        db.close();
      }
      const residualDocs = findResidualChangeDocs(changedFiles(opts.base), (p) =>
        classifyPlacementPath(p, () => false),
      );
      const verdict = evaluateChangeClosure(body, { expectedIds, residualDocs });
      for (const f of verdict.findings) {
        process.stderr.write(`${f.code}${f.specId ? `: ${f.specId}` : ""}\n`);
      }
      process.exitCode = verdict.ok ? 0 : 1;
    });
}

/** 変更の単位の diff (merge-base..HEAD の追加・変更 file)。解決できなければ undefined。 */
function changedFiles(base: string): string[] | undefined {
  try {
    const mergeBase = execFileSync("git", ["merge-base", base, "HEAD"], {
      encoding: "utf8",
    }).trim();
    const out = execFileSync(
      "git",
      ["diff", "--name-only", "-z", "--diff-filter=AMR", `${mergeBase}..HEAD`],
      { encoding: "utf8", maxBuffer: 1 << 28 },
    );
    return out.split("\0").filter((p) => p !== "");
  } catch {
    return undefined;
  }
}

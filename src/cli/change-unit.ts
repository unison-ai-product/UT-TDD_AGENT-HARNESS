import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import type { Command } from "commander";
import {
  attachImpactBlock,
  evaluateChangeClosure,
  expectedImpactIds,
  parseImpactBlock,
  renderImpactBlock,
} from "../change/change-unit.ts";
import { findResidualChangeDocs } from "../change/residual-docs.ts";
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
    .action((opts: { issue: string; bodyFile?: string }) => {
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
      const tracked = execFileSync("git", ["ls-files", "-z"], {
        encoding: "utf8",
        maxBuffer: 1 << 28,
      })
        .split("\0")
        .filter((p) => p !== "");
      const residualDocs = findResidualChangeDocs(opts.issue, tracked, readHead);
      const verdict = evaluateChangeClosure(body, { expectedIds, residualDocs });
      for (const f of verdict.findings) {
        process.stderr.write(`${f.code}${f.specId ? `: ${f.specId}` : ""}\n`);
      }
      process.exitCode = verdict.ok ? 0 : 1;
    });
}

function readHead(path: string): string {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(2048);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

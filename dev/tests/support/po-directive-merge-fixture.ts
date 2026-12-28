import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { registerPrMergeCommands } from "../../../src/cli/pr-merge.ts";
import type { HoldFacts } from "../../../src/feedback/merge-hold.ts";
import type { GhPrMergePorts } from "../../../src/feedback/review-merge-gate.ts";
import { noGuardFacts, noHoldFacts, openPrFacts } from "../fixtures/merge-ports.ts";

const HEAD = "a".repeat(40);
const PR = 465;

function seedPassReview(root: string): void {
  const identity = { memoryId: "review:465:head:1", pr: PR, reviewRevision: "review-r1" };
  const write = (kind: "requests" | "receipts", value: object) => {
    const directory = join(root, ".ut-tdd", "review", kind);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "1.json"), JSON.stringify({ ...identity, ...value }));
  };
  write("requests", {
    exactHead: HEAD,
    authorFamily: "claude",
    requestedAt: "2026-08-07T00:30:00.000Z",
  });
  write("receipts", {
    head: HEAD,
    reviewerFamily: "codex",
    kind: "verdict",
    verdict: "PASS",
    blockingFindings: [],
    at: "2026-08-07T00:45:00.000Z",
  });
}

export interface PrMergeRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  merges: number;
  refreshes: number;
}

/** review が PASS の PR に `ut-tdd pr merge` の実際の CLI の入口を通す。GitHub への操作は数えるだけにする。 */
export async function runPrMergeCli(
  readHoldFacts: (pr: number) => HoldFacts = noHoldFacts,
  refreshPoDirectives: () => void = () => {},
): Promise<PrMergeRun> {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-podir-merge-"));
  const run: PrMergeRun = { stdout: "", stderr: "", exitCode: 0, merges: 0, refreshes: 0 };
  const ports: GhPrMergePorts = {
    ...noGuardFacts,
    readAdmission: () => ({ author: "alice", admitter: "bob" }),
    getPullRequest: () => openPrFacts(PR, HEAD),
    mergePullRequest: () => {
      run.merges += 1;
    },
    checkBaselineConflict: () => null,
    getPullRequestChanges: () => [],
    readHoldFacts,
  };
  const { stdout, stderr } = process;
  const original = { out: stdout.write, err: stderr.write, exitCode: process.exitCode };
  try {
    seedPassReview(root);
    const program = new Command();
    registerPrMergeCommands(program, {
      ports,
      now: () => "2026-08-07T01:00:00.000Z",
      repoRoot: root,
      refreshPoDirectives: () => {
        run.refreshes += 1;
        refreshPoDirectives();
      },
    });
    stdout.write = ((text: string) => {
      run.stdout += text;
      return true;
    }) as typeof stdout.write;
    stderr.write = ((text: string) => {
      run.stderr += text;
      return true;
    }) as typeof stderr.write;
    process.exitCode = 0;
    await program.parseAsync(["node", "ut-tdd", "pr", "merge", "--pr", String(PR)]);
    run.exitCode = Number(process.exitCode ?? 0);
  } finally {
    stdout.write = original.out;
    stderr.write = original.err;
    process.exitCode = original.exitCode;
    rmSync(root, { recursive: true, force: true });
  }
  return run;
}

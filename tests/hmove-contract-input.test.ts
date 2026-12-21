import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyHMoveContractInput } from "../src/restructure/hmove-contract-input.ts";

const repoRoot = process.cwd();
const moveTablePath = "docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json";
const contractPath = "docs/process/vmodel-contract.yaml";
const moveTableBytes = readFileSync(resolve(repoRoot, moveTablePath));
const sourceBytes = readFileSync(resolve(repoRoot, contractPath));
const moveTableDigest = `sha256:${createHash("sha256").update(moveTableBytes).digest("hex")}`;

function git(...args: string[]): string {
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
}

const hMoveCommit = git("rev-parse", "HEAD");
const hMoveTreeDigest = git("rev-parse", `${hMoveCommit}^{tree}`);
const t0Commit = JSON.parse(moveTableBytes.toString("utf8")).base_commit as string;

const validInput = () => ({
  repoRoot,
  t0Commit,
  moveTablePath,
  moveTableDigest,
  hMoveCommit,
  hMoveTreeDigest,
  contractPath,
  sourceBytes,
});

describe("verifyHMoveContractInput against production-r2 and committed Git trees", () => {
  it("accepts the real move table, exact H_move tree and contract bytes", () => {
    const result = verifyHMoveContractInput(validInput());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.hMoveCheck).toMatchObject({
        t0Commit,
        moveTableDigest,
        hMoveTreeDigest,
        contractPath,
      });
      expect(result.hMoveCheck.sourceBytes).toEqual(sourceBytes);
    }
  });

  it.each([
    ["move table digest", { moveTableDigest: `sha256:${"0".repeat(64)}` }],
    ["H_move tree digest", { hMoveTreeDigest: `sha1:${"0".repeat(40)}` }],
    ["T0 commit", { t0Commit: `0${t0Commit.slice(1)}` }],
    ["contract path", { contractPath: "docs/process/missing-contract.yaml" }],
    ["contract bytes", { sourceBytes: Buffer.from(`${sourceBytes.toString("utf8")}\n`) }],
  ] as const)("rejects a changed %s", (_label, overrides) => {
    const result = verifyHMoveContractInput({ ...validInput(), ...overrides });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toEqual(expect.any(String));
  });
});

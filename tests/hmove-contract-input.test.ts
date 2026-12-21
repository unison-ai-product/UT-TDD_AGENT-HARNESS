import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GitRepo } from "./support/restructure-tree-hash-fixture.ts";
import { verifyHMoveContractInput } from "../src/restructure/hmove-contract-input.ts";

const tablePath = "docs/governance/candidates/v4-roadmap/migration/issue2234-move-table-production-r2.json";
const oldPath = "docs/process/vmodel-contract.yaml";
const tableBytes = readFileSync(tablePath);
const oldBytes = readFileSync(oldPath);
const moveTable = JSON.parse(tableBytes.toString("utf8")) as {
  base_commit: string;
  moves: Array<{ from: string; to: string; kind: string }>;
};
const contractMove = moveTable.moves
  .filter((move) => oldPath === move.from || (move.kind === "dir" && oldPath.startsWith(`${move.from}/`)))
  .sort((a, b) => b.from.length - a.from.length)[0];
if (!contractMove) throw new Error("production-r2 does not move the contract path");
const newPath = `${contractMove.to}${oldPath.slice(contractMove.from.length)}`;
const tableDigest = `sha256:${createHash("sha256").update(tableBytes).digest("hex")}`;

function fixture() {
  const repo = GitRepo.init();
  const t0Tree = repo.tree({
    [tablePath]: { content: tableBytes },
    [oldPath]: { content: oldBytes },
  });
  const t0 = repo.commit(t0Tree, []);
  const hTree = repo.tree({
    [tablePath]: { content: tableBytes },
    [newPath]: { content: oldBytes },
  });
  const hMove = repo.commit(hTree, [t0], "H_move: apply production-r2 contract move");
  const treeDigest = repo.git(["rev-parse", `${hMove}^{tree}`]);
  return { repo, t0, hMove, treeDigest };
}

describe("verifyHMoveContractInput with an actual move from production-r2", () => {
  it("accepts the moved contract bytes at the table-derived path in H_move", () => {
    const f = fixture();
    try {
      const result = verifyHMoveContractInput({
        repoRoot: f.repo.dir,
        t0Commit: f.t0,
        moveTablePath: tablePath,
        moveTableDigest: tableDigest,
        hMoveCommit: f.hMove,
        hMoveTreeDigest: f.treeDigest,
        contractPath: newPath,
        sourceBytes: oldBytes,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.hMoveCheck.contractPath).toBe(newPath);
    } finally {
      f.repo.cleanup();
    }
  });

  it.each(["source path", "double-moved path", "altered bytes", "wrong table digest", "wrong tree digest"]) (
    "rejects %s",
    (mutation) => {
      const f = fixture();
      try {
        const input = {
          repoRoot: f.repo.dir,
          t0Commit: f.t0,
          moveTablePath: tablePath,
          moveTableDigest: tableDigest,
          hMoveCommit: f.hMove,
          hMoveTreeDigest: f.treeDigest,
          contractPath: newPath,
          sourceBytes: oldBytes,
        };
        if (mutation === "source path") input.contractPath = oldPath;
        if (mutation === "double-moved path") input.contractPath = `dev/${newPath}`;
        if (mutation === "altered bytes") input.sourceBytes = Buffer.concat([oldBytes, Buffer.from("\n")]);
        if (mutation === "wrong table digest") input.moveTableDigest = `sha256:${"0".repeat(64)}`;
        if (mutation === "wrong tree digest") input.hMoveTreeDigest = `sha1:${"0".repeat(40)}`;
        const result = verifyHMoveContractInput(input);
        expect(result.ok).toBe(false);
      } finally {
        f.repo.cleanup();
      }
    },
  );
});

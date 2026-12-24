import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "./support/hook-bounds.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const mod = await import("../scripts/at-restructure-upgrade-083.mjs");
const TABLE_DIR = "docs/governance/candidates/v4-roadmap/migration";

function fixtureSource(tablePath: string | undefined, tableBytes: Buffer | undefined, existing: string[]) {
  const root = mkdtempSync(join(tmpdir(), "rstup-p0-"));
  writeFileSync(join(root, "README.md"), "# fixture\n");
  if (tablePath && tableBytes) {
    const target = join(root, ...tablePath.split("/"));
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, tableBytes);
  }
  for (const rel of existing) {
    const target = join(root, ...rel.split("/"));
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, "x");
  }
  for (const args of [
    ["init", "--quiet", "--initial-branch=main"],
    ["config", "user.name", "UT-TDD test"],
    ["config", "user.email", "test@example.invalid"],
    ["add", "-A"],
    ["commit", "--quiet", "-m", "fixture"],
  ]) {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
    if (result.status !== 0) throw new Error(`fixture git ${args[0]} failed: ${result.stderr}`);
  }
  return root;
}

describe("restructure upgrade P0 precondition (#2421)", () => {
  it("§4 evidence keeps the frozen T0 identity, verified canary pins, and record lists", () => {
    const samplePin = {
      repository: "o/r",
      tag: "v0.2.0-canary.14",
      assets: [{ name: "consumer.tgz", sha256: `sha256:${"a".repeat(64)}` }],
      consumer_anchor: `sha256:${"b".repeat(64)}`,
    };
    const records = { before: [["docs/a.md", "644 abc"]], afterUpgrade: [["docs/a.md", "644 abc"]] };
    const evidence = mod.buildEvidence({
      rehearse: false,
      exit: 0,
      precondition: {
        ok: true,
        tablePath: "docs/governance/candidates/v4-roadmap/migration/t0.json",
        tableSha256: "c".repeat(64),
        baseCommit: "d".repeat(40),
      },
      post: { sourceSha: "e".repeat(40), c1: "f".repeat(40) },
      results: [{ origin: "canary14", exit: 0, pin: samplePin, records }],
      seconds: 12,
    });
    expect(evidence.frozenMoveTable).toEqual({
      path: "docs/governance/candidates/v4-roadmap/migration/t0.json",
      sha256: "c".repeat(64),
      baseCommit: "d".repeat(40),
    });
    expect(evidence.originPins).toEqual([{ origin: "canary14", ...samplePin }]);
    expect(evidence.recordLists).toEqual([{ origin: "canary14", ...records }]);
  });

  it("CANDIDATE-U-RSTUP-001: only the verifier-frozen T0 table passes after all from paths are gone", () => {
    const pin = mod.readFrozenMoveTablePin(headSnapshotRoot());
    if (!pin) throw new Error("verification-side frozen move table row missing");
    const canonicalBytes = readFileSync(join(headSnapshotRoot(), ...pin.tablePath.split("/")));
    const canonical = JSON.parse(canonicalBytes.toString("utf8"));
    const movedFrom = canonical.moves.find((move: { kind: string }) => move.kind === "file").from;
    const none = fixtureSource(undefined, undefined, []);
    const remaining = fixtureSource(pin.tablePath, canonicalBytes, [movedFrom]);
    const done = fixtureSource(pin.tablePath, canonicalBytes, []);
    try {
      expect(mod.checkRestructurePrecondition(none).ok).toBe(false);
      expect(mod.checkRestructurePrecondition(remaining)).toMatchObject({
        present: true,
        ok: false,
        remainingFrom: [movedFrom],
      });
      expect(mod.checkRestructurePrecondition(done)).toMatchObject({ present: true, ok: true });
    } finally {
      for (const root of [none, remaining, done]) removeTestTree(root);
    }
  });

  it("CANDIDATE-U-RSTUP-011: old table alone or copied over the canonical path fails the frozen digest check", () => {
    const pin = mod.readFrozenMoveTablePin(headSnapshotRoot());
    if (!pin) throw new Error("verification-side frozen move table row missing");
    const oldName = readdirSync(join(headSnapshotRoot(), TABLE_DIR)).find(
      (name) => name.startsWith("issue") && name.includes("-move-table-production") && `${TABLE_DIR}/${name}` !== pin.tablePath,
    );
    if (!oldName) throw new Error("superseded production table fixture missing");
    const oldPath = `${TABLE_DIR}/${oldName}`;
    const oldBytes = readFileSync(join(headSnapshotRoot(), ...oldPath.split("/")));
    const oldOnly = fixtureSource(oldPath, oldBytes, []);
    const oldAtCanonicalPath = fixtureSource(pin.tablePath, oldBytes, []);
    try {
      expect(mod.checkRestructurePrecondition(oldOnly).ok).toBe(false);
      expect(mod.checkRestructurePrecondition(oldAtCanonicalPath).ok).toBe(false);
    } finally {
      for (const root of [oldOnly, oldAtCanonicalPath]) removeTestTree(root);
    }
  });
});

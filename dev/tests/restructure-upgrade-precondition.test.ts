import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, heavyIt, it } from "./support/hook-bounds.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

// Keep dynamic loading aligned with the sister acceptance suite repair in 7d91b6521.
const moduleName = "../scripts/at-restructure-upgrade-083.mjs";
const mod = await import(moduleName);
const TABLE_DIR = "docs/governance/candidates/v4-roadmap/migration";

type FixtureMutation =
  | { kind: "edit"; path: string; contents: string }
  | { kind: "stage-restore"; path: string; stagedContents: string; restoredContents: string }
  | { kind: "skip-worktree-remove"; path: string; directory?: string };

function fixtureSource(
  tablePath: string | undefined,
  tableBytes: Buffer | undefined,
  existing: string[],
  mutation?: FixtureMutation,
) {
  const root = mkdtempSync(join(tmpdir(), "rstup-p0-"));
  const globalConfigRoot = mkdtempSync(join(tmpdir(), "rstup-git-config-"));
  const globalConfig = join(globalConfigRoot, "config");
  const isolatedHooks = join(root, "isolated-hooks");
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: globalConfig,
  };
  writeFileSync(globalConfig, "");
  mkdirSync(isolatedHooks);
  writeFileSync(join(root, "README.md"), "# fixture\n");
  if (tablePath && tableBytes) {
    const target = join(root, ...tablePath.split("/"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, tableBytes);
  }
  for (const rel of existing) {
    const target = join(root, ...rel.split("/"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, "x");
  }
  try {
    for (const args of [
      ["init", "--quiet", "--initial-branch=main"],
      ["config", "user.name", "UT-TDD test"],
      ["config", "user.email", "test@example.invalid"],
      ["config", "core.autocrlf", "false"],
      ["config", "core.hooksPath", isolatedHooks],
      ["add", "-A"],
      ["commit", "--quiet", "-m", "fixture"],
    ]) {
      const result = spawnSync("git", args, {
        cwd: root,
        env,
        encoding: "utf8",
        windowsHide: true,
      });
      if (result.status !== 0) throw new Error(`fixture git ${args[0]} failed: ${result.stderr}`);
    }
  } finally {
    rmSync(globalConfigRoot, { recursive: true, force: true });
  }
  if (mutation?.kind === "edit") {
    writeFileSync(join(root, ...mutation.path.split("/")), mutation.contents);
  } else if (mutation?.kind === "stage-restore") {
    const target = join(root, ...mutation.path.split("/"));
    writeFileSync(target, mutation.stagedContents);
    const result = spawnSync("git", ["add", "--", mutation.path], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.status !== 0) throw new Error(`fixture git add failed: ${result.stderr}`);
    writeFileSync(target, mutation.restoredContents);
  } else if (mutation?.kind === "skip-worktree-remove") {
    const result = spawnSync("git", ["update-index", "--skip-worktree", "--", mutation.path], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.status !== 0) throw new Error(`fixture git update-index failed: ${result.stderr}`);
    rmSync(join(root, ...mutation.path.split("/")));
    if (mutation.directory)
      rmSync(join(root, ...mutation.directory.split("/")), { recursive: true, force: true });
  }
  return root;
}

function nonRepoSource(tablePath: string, tableBytes: Buffer, existing: string[]) {
  const root = mkdtempSync(join(tmpdir(), "rstup-no-git-"));
  for (const [path, bytes] of [
    [tablePath, tableBytes] as const,
    ...existing.map((path) => [path, Buffer.from("x")] as const),
  ]) {
    const target = join(root, ...path.split("/"));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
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
    const records = {
      before: [["docs/a.md", "644 abc"]],
      afterUpgrade: [["docs/a.md", "644 abc"]],
    };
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
    expect(evidence.results[0].pin).toEqual(samplePin);
    expect(evidence.results[0].records).toEqual(records);
  });

  heavyIt(
    "CANDIDATE-U-RSTUP-001: only the verifier-frozen T0 table passes after all from paths are gone",
    "git",
    () => {
      const pin = mod.readFrozenMoveTablePin(headSnapshotRoot());
      if (!pin) throw new Error("verification-side frozen move table row missing");
      const canonicalBytes = readFileSync(join(headSnapshotRoot(), ...pin.tablePath.split("/")));
      const canonical = JSON.parse(canonicalBytes.toString("utf8"));
      const movedFrom = canonical.moves.find((move: { kind: string }) => move.kind === "file").from;
      const directoryMove = canonical.moves.find((move: { kind: string }) => move.kind === "dir");
      if (!directoryMove) throw new Error("frozen move table has no directory move");
      const directoryChild = `${directoryMove.from}/head-only-child.txt`;
      const none = fixtureSource(undefined, undefined, []);
      const remaining = fixtureSource(pin.tablePath, canonicalBytes, [movedFrom]);
      const done = fixtureSource(pin.tablePath, canonicalBytes, []);
      const headOnly = fixtureSource(pin.tablePath, canonicalBytes, [directoryChild], {
        kind: "skip-worktree-remove",
        path: directoryChild,
        directory: directoryMove.from,
      });
      try {
        expect(existsSync(join(headOnly, ...directoryMove.from.split("/")))).toBe(false);
        expect(mod.checkRestructurePrecondition(none).ok).toBe(false);
        expect(mod.checkRestructurePrecondition(remaining)).toMatchObject({
          present: true,
          ok: false,
          remainingFrom: [movedFrom],
        });
        expect(mod.checkRestructurePrecondition(headOnly)).toMatchObject({
          present: true,
          ok: false,
          remainingFrom: [directoryMove.from],
        });
        expect(mod.checkRestructurePrecondition(done)).toMatchObject({ present: true, ok: true });
      } finally {
        for (const root of [none, remaining, done, headOnly]) removeTestTree(root);
      }
    },
  );

  it("CANDIDATE-U-RSTUP-012: tracked source edits stop before P0 with exit 2", async () => {
    const pin = mod.readFrozenMoveTablePin(headSnapshotRoot());
    if (!pin) throw new Error("verification-side frozen move table row missing");
    const canonicalBytes = readFileSync(join(headSnapshotRoot(), ...pin.tablePath.split("/")));
    const canonical = JSON.parse(canonicalBytes.toString("utf8"));
    const movedFrom = canonical.moves.find((move: { kind: string }) => move.kind === "file").from;
    const source = fixtureSource(pin.tablePath, canonicalBytes, [movedFrom], {
      kind: "edit",
      path: movedFrom,
      contents: "uncommitted tracked change\n",
    });
    const stagedSource = fixtureSource(pin.tablePath, canonicalBytes, [movedFrom], {
      kind: "stage-restore",
      path: movedFrom,
      stagedContents: "staged but restored in worktree\n",
      restoredContents: "x",
    });
    const workParent = mkdtempSync(join(tmpdir(), "rstup-dirty-work-"));
    const work = join(workParent, "work");
    const stagedWorkParent = mkdtempSync(join(tmpdir(), "rstup-staged-work-"));
    const stagedWork = join(stagedWorkParent, "work");
    const nonRepo = nonRepoSource(pin.tablePath, canonicalBytes, [movedFrom]);
    const nonRepoWorkParent = mkdtempSync(join(tmpdir(), "rstup-no-git-work-"));
    const nonRepoWork = join(nonRepoWorkParent, "work");
    try {
      await expect(
        mod.main(["--source-dir", source, "--work", work, "--origin", "canary14"]),
      ).resolves.toBe(2);
      expect(readdirSync(source).sort()).toContain("README.md");
      expect(existsSync(work)).toBe(false);

      await expect(
        mod.main(["--source-dir", stagedSource, "--work", stagedWork, "--origin", "canary14"]),
      ).resolves.toBe(2);
      expect(existsSync(stagedWork)).toBe(false);

      await expect(
        mod.main(["--source-dir", nonRepo, "--work", nonRepoWork, "--origin", "canary14"]),
      ).resolves.toBe(2);
      expect(existsSync(nonRepoWork)).toBe(false);
    } finally {
      removeTestTree(source);
      removeTestTree(stagedSource);
      removeTestTree(nonRepo);
      removeTestTree(workParent);
      removeTestTree(stagedWorkParent);
      removeTestTree(nonRepoWorkParent);
    }
  });

  heavyIt(
    "CANDIDATE-U-RSTUP-011: old table alone or copied over the canonical path fails the frozen digest check",
    "git",
    () => {
      const pin = mod.readFrozenMoveTablePin(headSnapshotRoot());
      if (!pin) throw new Error("verification-side frozen move table row missing");
      const oldName = readdirSync(join(headSnapshotRoot(), TABLE_DIR)).find(
        (name) =>
          name.startsWith("issue") &&
          name.includes("-move-table-production") &&
          `${TABLE_DIR}/${name}` !== pin.tablePath,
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
    },
  );
});

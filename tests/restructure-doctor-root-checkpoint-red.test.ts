import { createHash } from "node:crypto";
import { describe } from "vitest";
import { type RedContext, redWithPreparationPair } from "./support/red-pair.ts";
import { importRepoModule } from "./support/repo-layout.ts";
import { type Files, GitRepo } from "./support/restructure-tree-hash-fixture.ts";

const MODULE_PATH = "src/restructure/doctor-test-design-naming-root-checkpoint.ts";
const OLD_ROOT = ["docs", "test" + "-design", "harness"].join("/");
const TARGET_ROOT = ["dev", "docs", "test" + "-design", "harness"].join("/");
const MOVE_TABLE_PATH = [
  "docs",
  "governance",
  "candidates",
  "v4-roadmap",
  "migration",
  "checkpoint-fixture.json",
].join("/");
const loaded: Record<string, (input: Record<string, unknown>) => unknown> | null =
  await importRepoModule(MODULE_PATH).then(
    (module) => module as Record<string, (input: Record<string, unknown>) => unknown>,
    () => null,
  );
const noop: unknown = new Proxy(() => noop, { get: () => noop, apply: () => noop });

function api(t: RedContext) {
  return {
    verify: (input: Record<string, unknown>) => {
      if (t.mode === "pair") return noop;
      const fn = loaded?.verifyTestDesignNamingRootCheckpoint;
      if (typeof fn !== "function")
        throw new Error(`not implemented: ${MODULE_PATH}#verifyTestDesignNamingRootCheckpoint`);
      return fn(input) as Record<string, unknown>;
    },
  };
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function files(paths: readonly string[]): Files {
  return Object.fromEntries(paths.map((path) => [path, { content: `${path}\n` }]));
}

function fixture(
  sourcePaths = [`${OLD_ROOT}/L9-old/L10-sample-test-design.md`],
  moves = sourcePaths.map((from) => ({
    from,
    to: from.replace(`${OLD_ROOT}/`, `${TARGET_ROOT}/`).replace("L9-old", "L10-new"),
    kind: "file" as const,
  })),
) {
  const repo = GitRepo.init();
  const oldResidual = `${OLD_ROOT}/resource-kernel-fixture-manifest.yaml`;
  const baseFiles = files([...sourcePaths, oldResidual]);
  const base = repo.commit(repo.tree(baseFiles), [], "approved T0");
  const tableBytes = Buffer.from(
    `${JSON.stringify({ schema_version: 1, base_commit: base, moves })}\n`,
  );
  const codemodFiles = { ...baseFiles, [MOVE_TABLE_PATH]: { content: tableBytes } };
  const codemodCommit = repo.commit(repo.tree(codemodFiles), [base], "freeze move table");
  const targetPaths = moves.map((move) => move.to);
  const expectedFiles = files([...targetPaths, oldResidual]);
  const expectedTree = repo.tree(expectedFiles);
  const head = repo.commit(expectedTree, [codemodCommit], "checkpoint head");
  const verificationFor = (exactHead: string, actualTree: string) => ({
    inputs: {
      base_commit: base,
      move_table: { path: MOVE_TABLE_PATH, sha256: sha256(tableBytes) },
      codemod_commit: codemodCommit,
      exact_head: exactHead,
    },
    expected_tree: expectedTree,
    actual_tree: actualTree,
    match: expectedTree === actualTree,
    rerun_expected_tree: expectedTree,
    rerun_diff: 0,
    mismatch: { counts: {}, entries: [] },
  });
  return {
    repo,
    base,
    codemodCommit,
    head,
    oldResidual,
    targetPaths,
    expectedTree,
    tableSha256: sha256(tableBytes),
    verificationFor,
    verification: verificationFor(head, expectedTree),
  };
}

describe("④-B exact-head naming root path multiset (Red)", () => {
  redWithPreparationPair(
    "CANDIDATE-U-TDNROOT-010/011/012/019: bind and compare exact path counts",
    (t) => {
      const s = fixture();
      try {
        const common = {
          repoRoot: s.repo.dir,
          t0Commit: s.base,
          codemodCommit: s.codemodCommit,
          moveTable: s.verification.inputs.move_table,
          verification: s.verification,
          exactHead: s.head,
          checkpoint: "4A-exit",
          readiness: { ok: true, failures: [] },
        };
        const good = api(t).verify(common) as {
          ok?: boolean;
          expected?: { path: string; count: number }[];
          actual?: { path: string; count: number }[];
          binding?: Record<string, unknown>;
        };
        t.expect(good.ok).toBe(true);
        const expected = [{ path: s.targetPaths[0] as string, count: 1 }];
        t.expect(good.expected).toEqual(expected);
        t.expect(good.actual).toEqual(expected);
        t.expect(good.binding).toEqual({
          checkpoint: "4A-exit",
          exactHead: s.head,
          t0Commit: s.base,
          moveTableSha256: s.tableSha256,
          expectedTree: s.expectedTree,
        });

        const replacement = `${TARGET_ROOT}/L10-new/L10-replacement-test-design.md`;
        const substitutedTree = s.repo.tree(files([replacement, s.oldResidual]));
        const substitutedHead = s.repo.commit(
          substitutedTree,
          [s.codemodCommit],
          "same-count substitution",
        );
        const substituted = api(t).verify({
          ...common,
          checkpoint: "4C-entry",
          exactHead: substitutedHead,
          verification: s.verificationFor(substitutedHead, substitutedTree),
        }) as {
          ok?: boolean;
          missing?: { path: string; count: number }[];
          extra?: { path: string; count: number }[];
        };
        t.expect(substituted.ok).toBe(false);
        t.expect(substituted.missing).toEqual([{ path: s.targetPaths[0] as string, count: 1 }]);
        t.expect(substituted.extra).toEqual([{ path: replacement, count: 1 }]);

        const duplicate = fixture(
          [
            `${OLD_ROOT}/L9-old/L10-first-test-design.md`,
            `${OLD_ROOT}/L9-old/L10-second-test-design.md`,
          ],
          [
            {
              from: `${OLD_ROOT}/L9-old/L10-first-test-design.md`,
              to: `${TARGET_ROOT}/L10-new/L10-same-test-design.md`,
              kind: "file",
            },
            {
              from: `${OLD_ROOT}/L9-old/L10-second-test-design.md`,
              to: `${TARGET_ROOT}/L10-new/L10-same-test-design.md`,
              kind: "file",
            },
          ],
        );
        try {
          const duplicateResult = api(t).verify({
            repoRoot: duplicate.repo.dir,
            t0Commit: duplicate.base,
            codemodCommit: duplicate.codemodCommit,
            moveTable: duplicate.verification.inputs.move_table,
            verification: duplicate.verification,
            exactHead: duplicate.head,
            checkpoint: "4A-exit",
            readiness: { ok: true, failures: [] },
          }) as { ok?: boolean; duplicates?: unknown[] };
          t.expect(duplicateResult.ok).toBe(false);
          t.expect(duplicateResult.duplicates).toContainEqual({
            path: `${TARGET_ROOT}/L10-new/L10-same-test-design.md`,
            count: 2,
          });
        } finally {
          duplicate.repo.cleanup();
        }

        const readinessFailure = api(t).verify({
          ...common,
          readiness: { ok: false, failures: [{ code: "old_prefix_transitional_mismatch" }] },
        }) as { ok?: boolean };
        t.expect(readinessFailure.ok).toBe(false);

        const wrongDigest = api(t).verify({
          ...common,
          moveTable: { path: MOVE_TABLE_PATH, sha256: "0".repeat(64) },
        }) as { ok?: boolean };
        t.expect(wrongDigest.ok).toBe(false);

        const wrongT0 = api(t).verify({ ...common, t0Commit: "f".repeat(40) }) as { ok?: boolean };
        t.expect(wrongT0.ok).toBe(false);

        const wrongExpectedTree = api(t).verify({
          ...common,
          verification: { ...s.verification, expected_tree: "f".repeat(40) },
        }) as { ok?: boolean };
        t.expect(wrongExpectedTree.ok).toBe(false);

        const wrongCheckpoint = api(t).verify({ ...common, checkpoint: "4A" }) as { ok?: boolean };
        t.expect(wrongCheckpoint.ok).toBe(false);

        const unreadableHead = api(t).verify({ ...common, exactHead: "f".repeat(40) }) as {
          ok?: boolean;
        };
        t.expect(unreadableHead.ok).toBe(false);

        const reusedAtOtherHead = api(t).verify({
          ...common,
          checkpoint: "4C-entry",
          exactHead: s.repo.commit(
            s.repo.tree(files(s.targetPaths)),
            [s.codemodCommit],
            "later head",
          ),
        }) as { ok?: boolean };
        t.expect(reusedAtOtherHead.ok).toBe(false);

        const empty = fixture([], []);
        try {
          const emptyResult = api(t).verify({
            repoRoot: empty.repo.dir,
            t0Commit: empty.base,
            codemodCommit: empty.codemodCommit,
            moveTable: empty.verification.inputs.move_table,
            verification: empty.verification,
            exactHead: empty.head,
            checkpoint: "4A-exit",
            readiness: { ok: true, failures: [] },
          }) as { ok?: boolean };
          t.expect(emptyResult.ok).toBe(false);
        } finally {
          empty.repo.cleanup();
        }
      } finally {
        s.repo.cleanup();
      }
    },
  );
});

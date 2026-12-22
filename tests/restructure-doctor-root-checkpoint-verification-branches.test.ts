import { createHash } from "node:crypto";
import { checkOldPrefixReadiness } from "../src/schema/old-prefix-readiness.ts";
import { greenOracle, type RedContext } from "./support/red-pair.ts";
import { importRepoModule } from "./support/repo-layout.ts";
import { type Files, GitRepo } from "./support/restructure-tree-hash-fixture.ts";

const MODULE_PATH = "src/restructure/doctor-test-design-naming-root-checkpoint.ts";
// Synthetic fixture paths stay outside restructure-codemod's literal-reference scan.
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
  extraT0Files: string[] = [],
) {
  const repo = GitRepo.init();
  const oldResidual = `${OLD_ROOT}/resource-kernel-fixture-manifest.yaml`;
  const baseFiles = files([...sourcePaths, oldResidual, ...extraT0Files]);
  const base = repo.commit(repo.tree(baseFiles), [], "approved T0");
  const moves = sourcePaths.map((from) => ({
    from,
    to: from.replace(`${OLD_ROOT}/`, `${TARGET_ROOT}/`).replace("L9-old", "L10-new"),
    kind: "file" as const,
  }));
  const tableBytes = Buffer.from(
    `${JSON.stringify({ schema_version: 1, base_commit: base, moves })}\n`,
  );
  const codemodFiles = { ...baseFiles, [MOVE_TABLE_PATH]: { content: tableBytes } };
  const codemodCommit = repo.commit(repo.tree(codemodFiles), [base], "freeze move table");
  const targetPaths = moves.map((move) => move.to);
  const expectedTree = repo.tree(files([...targetPaths, oldResidual]));
  const head = repo.commit(expectedTree, [codemodCommit], "checkpoint head");
  const verificationFor = (
    exactHead: string,
    actualTree: string,
    verifiedTree: string = expectedTree,
  ) => ({
    inputs: {
      base_commit: base,
      move_table: { path: MOVE_TABLE_PATH, sha256: sha256(tableBytes) },
      codemod_commit: codemodCommit,
      exact_head: exactHead,
    },
    expected_tree: verifiedTree,
    actual_tree: actualTree,
    match: verifiedTree === actualTree,
    rerun_expected_tree: verifiedTree,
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

function input(s: ReturnType<typeof fixture>, checkpoint: "4A-exit" | "4C-entry" = "4A-exit") {
  return {
    repoRoot: s.repo.dir,
    t0Commit: s.base,
    codemodCommit: s.codemodCommit,
    moveTable: s.verification.inputs.move_table,
    verification: s.verification,
    exactHead: s.head,
    checkpoint,
    readiness: { ok: true, failures: [] },
  };
}

greenOracle("CANDIDATE-U-TDNROOT-019: match false alone fails", (t) => {
  const s = fixture();
  try {
    const verification = { ...s.verification, match: false };
    const result = api(t).verify({ ...input(s), verification }) as {
      ok?: boolean;
      missing?: unknown[];
      extra?: unknown[];
      duplicates?: unknown[];
      readinessFailures?: unknown[];
    };
    t.expect(result.ok).toBe(false);
    t.expect(result.missing).toEqual([]);
    t.expect(result.extra).toEqual([]);
    t.expect(result.duplicates).toEqual([]);
    t.expect(result.readinessFailures).toEqual([]);
  } finally {
    s.repo.cleanup();
  }
});

greenOracle("CANDIDATE-U-TDNROOT-019: rerun_diff alone fails", (t) => {
  const s = fixture();
  try {
    const verification = { ...s.verification, rerun_diff: 1 };
    const result = api(t).verify({ ...input(s), verification }) as {
      ok?: boolean;
      missing?: unknown[];
      extra?: unknown[];
      duplicates?: unknown[];
      readinessFailures?: unknown[];
    };
    t.expect(result.ok).toBe(false);
    t.expect(result.missing).toEqual([]);
    t.expect(result.extra).toEqual([]);
    t.expect(result.duplicates).toEqual([]);
    t.expect(result.readinessFailures).toEqual([]);
  } finally {
    s.repo.cleanup();
  }
});

greenOracle("CANDIDATE-U-TDNROOT-019: unregistered T0 residual takes fail-closed fallback", (t) => {
  const unregistered = `${OLD_ROOT}/unregistered-t0.yaml`;
  const s = fixture(undefined, [unregistered]);
  try {
    const tree = s.repo.tree(files([...s.targetPaths, s.oldResidual]));
    const head = s.repo.commit(tree, [s.codemodCommit], "remove unregistered T0 residual");
    const result = api(t).verify({
      ...input(s),
      exactHead: head,
      verification: s.verificationFor(head, tree, tree),
    }) as {
      ok?: boolean;
      readinessFailures?: unknown[];
      missing?: unknown[];
      extra?: unknown[];
    };
    t.expect(result.ok).toBe(false);
    t.expect(result.missing).toEqual([]);
    t.expect(result.extra).toEqual([]);
    t.expect(result.readinessFailures).toEqual([
      { code: "old_prefix_transitional_mismatch", prefix: `${OLD_ROOT}/` },
    ]);
  } finally {
    s.repo.cleanup();
  }
});

greenOracle(
  "CANDIDATE-U-PLACEGUARD-034: old-prefix helper rejects unregistered and missing paths",
  (t) => {
    const prefix = `${OLD_ROOT}/`;
    const trn = `${prefix}registered.yaml`;
    t.expect(
      checkOldPrefixReadiness({
        trackedFiles: [trn],
        oldPrefixes: [prefix],
        transitionalRows: [{ path: trn }],
      }),
    ).toEqual([]);
    t.expect(
      checkOldPrefixReadiness({
        trackedFiles: [`${prefix}unknown.yaml`],
        oldPrefixes: [prefix],
        transitionalRows: [{ path: trn }],
      }),
    ).toEqual([{ code: "old_prefix_populated", prefix }]);
    t.expect(
      checkOldPrefixReadiness({
        trackedFiles: [],
        oldPrefixes: [prefix],
        transitionalRows: [{ path: trn }],
      }),
    ).toEqual([{ code: "old_prefix_transitional_mismatch", prefix }]);
  },
);

greenOracle("CANDIDATE-U-PLACEGUARD-035: empty old-prefix set passes", (t) => {
  t.expect(
    checkOldPrefixReadiness({ trackedFiles: [], oldPrefixes: [], transitionalRows: [] }),
  ).toEqual([]);
});

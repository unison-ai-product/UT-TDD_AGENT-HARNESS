/**
 * #1128 AC-012 Red tests for the L6 projection comparison contract.
 * Contract: docs/design/harness/L6-function-design/ac012-projection-rebuild-equivalence.md
 * Oracles: docs/test-design/harness/L7-ac012-projection-rebuild-equivalence-test-design.md
 *
 * All source bytes live under a temp fixture root and both projection snapshots come from
 * separate `:memory:` databases. No test opens or writes the repository harness.db.
 * The one-table registry is a unit fixture for comparison semantics, not evidence that the
 * production HARNESS_DB_TABLES source map is complete or that AC-012 acceptance has passed.
 * The contract names the function but not its source path; this Red slice reserves the
 * state-db module path below for the implementation to supply.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { openHarnessDb } from "../src/state-db/index.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

type ProjectionValue = null | boolean | number | string | Uint8Array;
type ProjectionRow = Record<string, ProjectionValue>;
type ProjectionTableRows = {
  table: string;
  columns: string[];
  primaryKey: string[];
  rows: ProjectionRow[];
  readComplete: boolean;
};
type ProjectionRebuildComparisonInput = {
  sourceSnapshotIdCanonical: string;
  sourceSnapshotIdBefore: string;
  sourceSnapshotIdRebuilt: string;
  registeredTables: string[];
  sourceMap: Array<{
    table: string;
    owner: string;
    sourceRef: string;
    primaryKey: string[];
    rebuildMethod: string;
  }>;
  canonicalRows: ProjectionTableRows[];
  before: ProjectionTableRows[];
  rebuilt: ProjectionTableRows[];
};
type ProjectionRebuildFinding = {
  table?: string;
  key?: Record<string, ProjectionValue>;
  kind:
    | "existing_only"
    | "rebuilt_only"
    | "content_mismatch"
    | "source_unmapped"
    | "source_snapshot_mismatch"
    | "read_failed"
    | "canonical_only"
    | "database_only";
  columns?: string[];
  reason?: string;
};
type ProjectionRebuildComparison = {
  ok: boolean;
  complete: boolean;
  sourceSnapshotId: string;
  comparedTables: string[];
  dbOnlyCount: number;
  findings: ProjectionRebuildFinding[];
};
type ComparatorModule = {
  compareProjectionRebuildRows?: (
    input: ProjectionRebuildComparisonInput,
  ) => ProjectionRebuildComparison;
};

const MODULE_PATH = "src/state-db/projection-rebuild-comparison.ts";
const MODULE_SPEC = "../src/state-db/projection-rebuild-comparison.ts";
const TEST_PATH = "tests/projection-rebuild-equivalence-red.test.ts";
const TABLE = "ac012_projection_fixture";
const COLUMNS = ["entry_id", "status", "attempt"];
type FixtureEntry = { entry_id: string; status: string; attempt: number | string };
const ENTRIES: FixtureEntry[] = [
  { entry_id: "candidate-a", status: "open", attempt: 1 },
  { entry_id: "candidate-b", status: "accepted", attempt: 2 },
];
const tempRoots: string[] = [];

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true });
});

function moduleUrlAt(root: string): URL {
  return new URL(MODULE_SPEC, pathToFileURL(join(root, TEST_PATH)));
}

async function importModuleAt(root: string): Promise<unknown> {
  return await import(/* @vite-ignore */ moduleUrlAt(root).href);
}

async function loadComparator(): Promise<Partial<ComparatorModule>> {
  // The source path is checked only in the detached HEAD supplied by the test harness. Missing
  // implementation is the intended Red condition; a present but broken module still throws.
  const root = headSnapshotRoot();
  if (!existsSync(join(root, MODULE_PATH))) return {};
  return (await importModuleAt(root)) as Partial<ComparatorModule>;
}

async function compare(
  input: ProjectionRebuildComparisonInput,
): Promise<ProjectionRebuildComparison> {
  const module = await loadComparator();
  expect(module.compareProjectionRebuildRows).toBeTypeOf("function");
  return (
    module.compareProjectionRebuildRows as NonNullable<
      ComparatorModule["compareProjectionRebuildRows"]
    >
  )(input);
}

function makeSourceFixture(entries: readonly FixtureEntry[] = ENTRIES) {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-ac012-source-"));
  tempRoots.push(root);
  const fixtureDir = join(root, "fixtures");
  mkdirSync(fixtureDir, { recursive: true });
  const bytes = Buffer.from(`${JSON.stringify(entries)}\n`, "utf8");
  writeFileSync(join(fixtureDir, "projection.json"), bytes);
  const sourceRows = JSON.parse(
    readFileSync(join(fixtureDir, "projection.json"), "utf8"),
  ) as FixtureEntry[];
  const sourceSnapshotId = createHash("sha256").update(bytes).digest("hex");
  const canonical: ProjectionTableRows = {
    table: TABLE,
    columns: [...COLUMNS],
    primaryKey: ["entry_id"],
    rows: sourceRows,
    readComplete: true,
  };
  return { sourceSnapshotId, canonical, entries: sourceRows };
}

function makeMemoryProjection(entries: readonly ProjectionRow[], columns = COLUMNS) {
  const db = openHarnessDb(":memory:");
  db.exec(`CREATE TABLE ${TABLE} (entry_id TEXT PRIMARY KEY, status, attempt)`);
  const insert = db.prepare(`INSERT INTO ${TABLE} (entry_id, status, attempt) VALUES (?, ?, ?)`);
  for (const row of entries) insert.run(row.entry_id, row.status, row.attempt);
  const rows = db.prepare(`SELECT ${columns.join(", ")} FROM ${TABLE}`).all() as ProjectionRow[];
  return {
    db,
    projection: {
      table: TABLE,
      columns: [...columns],
      primaryKey: ["entry_id"],
      rows,
      readComplete: true,
    } satisfies ProjectionTableRows,
  };
}

function makeInput(
  sourceSnapshotId: string,
  canonical: ProjectionTableRows,
  before: ProjectionTableRows,
  rebuilt: ProjectionTableRows,
): ProjectionRebuildComparisonInput {
  return {
    sourceSnapshotIdCanonical: sourceSnapshotId,
    sourceSnapshotIdBefore: sourceSnapshotId,
    sourceSnapshotIdRebuilt: sourceSnapshotId,
    registeredTables: [TABLE],
    sourceMap: [
      {
        table: TABLE,
        owner: "AC-012 isolated source fixture",
        sourceRef: "fixtures/projection.json",
        primaryKey: ["entry_id"],
        rebuildMethod: "read fixture rows into a separate in-memory DB",
      },
    ],
    canonicalRows: [canonical],
    before: [before],
    rebuilt: [rebuilt],
  };
}

describe("#1128 CANDIDATE-U-DBREBUILD-001..005 (AC-012 Red)", () => {
  it("loads the comparator cleanly if it exists at the measured HEAD", async () => {
    const module = await loadComparator();
    if (existsSync(join(headSnapshotRoot(), MODULE_PATH))) {
      expect(module.compareProjectionRebuildRows).toBeTypeOf("function");
    }
  });

  it("resolves MODULE_SPEC to src/state-db under a synthetic repository fixture", async () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-ac012-module-resolution-"));
    try {
      mkdirSync(join(root, "tests"), { recursive: true });
      mkdirSync(join(root, "src", "state-db"), { recursive: true });
      writeFileSync(join(root, TEST_PATH), "// synthetic import anchor\n");
      writeFileSync(
        join(root, MODULE_PATH),
        'export const resolutionMarker = "ac012-synthetic-module";\n',
      );
      const resolved = moduleUrlAt(root);
      expect(fileURLToPath(resolved)).toBe(join(root, MODULE_PATH));
      await expect(importModuleAt(root)).resolves.toMatchObject({
        resolutionMarker: "ac012-synthetic-module",
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.fails("001: compares every source/before/rebuilt value; independent DBs and row/column order do not matter", async () => {
    const source = makeSourceFixture();
    const beforeDb = makeMemoryProjection([...source.entries].reverse());
    const rebuiltDb = makeMemoryProjection(source.entries, ["attempt", "entry_id", "status"]);
    try {
      expect(beforeDb.db).not.toBe(rebuiltDb.db);
      const input = makeInput(
        source.sourceSnapshotId,
        source.canonical,
        beforeDb.projection,
        rebuiltDb.projection,
      );
      const original = structuredClone(input);
      const result = await compare(input);
      expect(result).toMatchObject({ ok: true, complete: true, dbOnlyCount: 0, findings: [] });
      expect(result.comparedTables).toEqual([TABLE]);
      expect(input).toEqual(original);
    } finally {
      beforeDb.db.close();
      rebuiltDb.db.close();
    }
  });

  it.fails("002: reports same-key value and type mismatches with the exact columns", async () => {
    const source = makeSourceFixture();
    const beforeDb = makeMemoryProjection(source.entries);
    const changed = source.entries.map((entry) =>
      entry.entry_id === "candidate-a" ? { ...entry, status: "rejected" } : entry,
    );
    const rebuiltDb = makeMemoryProjection(changed);
    try {
      const result = await compare(
        makeInput(
          source.sourceSnapshotId,
          source.canonical,
          beforeDb.projection,
          rebuiltDb.projection,
        ),
      );
      expect(result.ok).toBe(false);
      expect(result.findings).toContainEqual(
        expect.objectContaining({
          table: TABLE,
          key: { entry_id: "candidate-a" },
          kind: "content_mismatch",
          columns: ["status"],
        }),
      );

      const typeChanged = source.entries.map((entry) =>
        entry.entry_id === "candidate-a" ? { ...entry, attempt: "1" } : entry,
      );
      const typeDb = makeMemoryProjection(typeChanged);
      try {
        const typeResult = await compare(
          makeInput(
            source.sourceSnapshotId,
            source.canonical,
            beforeDb.projection,
            typeDb.projection,
          ),
        );
        expect(typeResult.ok).toBe(false);
        expect(typeResult.findings).toContainEqual(
          expect.objectContaining({
            table: TABLE,
            key: { entry_id: "candidate-a" },
            kind: "content_mismatch",
            columns: ["attempt"],
          }),
        );
      } finally {
        typeDb.db.close();
      }
    } finally {
      beforeDb.db.close();
      rebuiltDb.db.close();
    }
  });

  it.fails("003: counts an existing-only ghost row as DB-only and fails", async () => {
    const source = makeSourceFixture();
    const beforeDb = makeMemoryProjection([
      ...source.entries,
      { entry_id: "db-only-ghost", status: "open", attempt: 99 },
    ]);
    const rebuiltDb = makeMemoryProjection(source.entries);
    try {
      const result = await compare(
        makeInput(
          source.sourceSnapshotId,
          source.canonical,
          beforeDb.projection,
          rebuiltDb.projection,
        ),
      );
      expect(result).toMatchObject({ ok: false, complete: true, dbOnlyCount: 1 });
      expect(result.findings).toContainEqual(
        expect.objectContaining({
          table: TABLE,
          key: { entry_id: "db-only-ghost" },
          kind: "existing_only",
        }),
      );
    } finally {
      beforeDb.db.close();
      rebuiltDb.db.close();
    }
  });

  it.fails("004: unknown/duplicate/missing tables and incomplete source mappings fail closed", async () => {
    const source = makeSourceFixture();
    const beforeDb = makeMemoryProjection(source.entries);
    const rebuiltDb = makeMemoryProjection(source.entries);
    try {
      const base = makeInput(
        source.sourceSnapshotId,
        source.canonical,
        beforeDb.projection,
        rebuiltDb.projection,
      );
      const unmapped = await compare({ ...base, sourceMap: [] });
      expect(unmapped).toMatchObject({ ok: false, complete: false });
      expect(unmapped.findings).toContainEqual(
        expect.objectContaining({ kind: "source_unmapped" }),
      );

      const ownerless = await compare({
        ...base,
        sourceMap: [{ ...base.sourceMap[0], owner: "", sourceRef: "" }],
      });
      expect(ownerless).toMatchObject({ ok: false, complete: false });
      expect(ownerless.findings).toContainEqual(
        expect.objectContaining({ kind: "source_unmapped" }),
      );

      for (const malformed of [
        { ...base, registeredTables: [TABLE, "unknown_fixture_table"] },
        { ...base, registeredTables: [TABLE, TABLE] },
        { ...base, before: [] },
        { ...base, rebuilt: [] },
      ]) {
        const result = await compare(malformed);
        expect(result).toMatchObject({ ok: false, complete: false });
        expect(result.findings).toContainEqual(
          expect.objectContaining({ kind: "source_unmapped" }),
        );
      }

      const snapshotCases = [
        { ...base, sourceSnapshotIdCanonical: "different-canonical" },
        { ...base, sourceSnapshotIdBefore: "different-before" },
        { ...base, sourceSnapshotIdRebuilt: "different-rebuilt" },
        { ...base, sourceSnapshotIdCanonical: "" },
        { ...base, sourceSnapshotIdBefore: "" },
        { ...base, sourceSnapshotIdRebuilt: "" },
      ];
      for (const mismatch of snapshotCases) {
        const result = await compare(mismatch);
        expect(result).toMatchObject({
          ok: false,
          complete: false,
          sourceSnapshotId: mismatch.sourceSnapshotIdCanonical,
        });
        expect(result.findings).toContainEqual(
          expect.objectContaining({ kind: "source_snapshot_mismatch" }),
        );
        const finding = result.findings.find(
          (candidate) => candidate.kind === "source_snapshot_mismatch",
        );
        expect(finding?.table).toBeUndefined();
      }

      for (const unreadable of [
        { ...base, canonicalRows: [{ ...source.canonical, readComplete: false }] },
        { ...base, before: [{ ...base.before[0], readComplete: false }] },
        { ...base, rebuilt: [{ ...base.rebuilt[0], readComplete: false }] },
      ]) {
        const result = await compare(unreadable);
        expect(result).toMatchObject({ ok: false, complete: false });
        expect(result.findings).toContainEqual(expect.objectContaining({ kind: "read_failed" }));
      }
    } finally {
      beforeDb.db.close();
      rebuiltDb.db.close();
    }
  });

  it.fails("005: distinguishes all nonzero PK-presence patterns and counts DB-only keys", async () => {
    const source = makeSourceFixture();
    const canonicalRows = [
      ...source.entries,
      { entry_id: "before-missing-rebuilt", status: "accepted", attempt: 20 },
      { entry_id: "rebuilt-missing-before", status: "accepted", attempt: 21 },
    ];
    const sourceWithCases = makeSourceFixture(canonicalRows);
    const beforeDb = makeMemoryProjection([
      ...sourceWithCases.entries.filter((entry) => entry.entry_id !== "rebuilt-missing-before"),
      { entry_id: "before-only", status: "open", attempt: 10 },
      { entry_id: "database-only", status: "open", attempt: 11 },
    ]);
    const rebuiltDb = makeMemoryProjection([
      ...sourceWithCases.entries.filter((entry) => entry.entry_id !== "before-missing-rebuilt"),
      { entry_id: "rebuilt-only", status: "open", attempt: 12 },
      { entry_id: "database-only", status: "open", attempt: 11 },
    ]);
    try {
      const result = await compare(
        makeInput(
          sourceWithCases.sourceSnapshotId,
          sourceWithCases.canonical,
          beforeDb.projection,
          rebuiltDb.projection,
        ),
      );
      expect(result.ok).toBe(false);
      expect(result.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: "existing_only", key: { entry_id: "before-only" } }),
          expect.objectContaining({ kind: "rebuilt_only", key: { entry_id: "rebuilt-only" } }),
          expect.objectContaining({
            kind: "existing_only",
            key: { entry_id: "before-missing-rebuilt" },
          }),
          expect.objectContaining({
            kind: "rebuilt_only",
            key: { entry_id: "rebuilt-missing-before" },
          }),
          expect.objectContaining({ kind: "database_only", key: { entry_id: "database-only" } }),
        ]),
      );
      expect(result.dbOnlyCount).toBe(2);
    } finally {
      beforeDb.db.close();
      rebuiltDb.db.close();
    }
  });

  it.fails("006: reports a canonical-only PK omitted from both databases", async () => {
    const source = makeSourceFixture([
      ...ENTRIES,
      { entry_id: "canonical-only", status: "accepted", attempt: 20 },
    ]);
    const beforeDb = makeMemoryProjection(ENTRIES);
    const rebuiltDb = makeMemoryProjection(ENTRIES);
    try {
      const result = await compare(
        makeInput(
          source.sourceSnapshotId,
          source.canonical,
          beforeDb.projection,
          rebuiltDb.projection,
        ),
      );
      expect(result).toMatchObject({
        ok: false,
        complete: true,
        sourceSnapshotId: source.sourceSnapshotId,
        dbOnlyCount: 0,
      });
      expect(result.findings).toContainEqual(
        expect.objectContaining({
          table: TABLE,
          key: { entry_id: "canonical-only" },
          kind: "canonical_only",
        }),
      );
    } finally {
      beforeDb.db.close();
      rebuiltDb.db.close();
    }
  });

  it.fails("007: rejects before/rebuilt agreement when both differ from the canonical value", async () => {
    const source = makeSourceFixture([
      ...ENTRIES,
      { entry_id: "same-stale-row", status: "accepted", attempt: 30 },
    ]);
    const staleDb = makeMemoryProjection([
      ...source.entries.filter((entry) => entry.entry_id !== "same-stale-row"),
      { entry_id: "same-stale-row", status: "rejected", attempt: 30 },
    ]);
    const secondStaleDb = makeMemoryProjection([
      ...source.entries.filter((entry) => entry.entry_id !== "same-stale-row"),
      { entry_id: "same-stale-row", status: "rejected", attempt: 30 },
    ]);
    try {
      const result = await compare(
        makeInput(
          source.sourceSnapshotId,
          source.canonical,
          staleDb.projection,
          secondStaleDb.projection,
        ),
      );
      expect(result).toMatchObject({ ok: false, complete: true, dbOnlyCount: 0 });
      expect(result.findings).toContainEqual(
        expect.objectContaining({
          table: TABLE,
          key: { entry_id: "same-stale-row" },
          kind: "content_mismatch",
          columns: ["status"],
        }),
      );
    } finally {
      staleDb.db.close();
      secondStaleDb.db.close();
    }
  });
});

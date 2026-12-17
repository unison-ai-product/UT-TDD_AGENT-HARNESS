import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  type HarnessDb,
  openHarnessDb,
} from "../src/state-db/index.ts";
import { migrate } from "../src/state-db/migration.ts";
import { SCHEMA_VERSION } from "../src/schema/harness-db.ts";
import {
  cleanupPlanretV33Fixtures,
  addDuplicateNullPrimaryKeyScheduleRows,
  createPlanretV33Fixture,
  databaseState,
  ensureSnapshotDirectoryBlocked,
  fixtureFacts,
  migrateCapturingError,
  PLANRET_V33_INDEXES,
  PLANRET_V33_TABLES,
  projectV2Snapshot,
  retiredTableSnapshot,
  snapshotPaths,
  snapshotRetiredRows,
  tableDefinitions,
  type PlanretV33Shape,
} from "./support/planret-s7-v33-migration.ts";

afterEach(cleanupPlanretV33Fixtures);

const shapeCases: {
  shape: PlanretV33Shape;
  tables: string[];
  indexes: string[];
  version: number;
  snapshot: boolean;
}[] = [
  {
    shape: "0321f31c",
    tables: [...PLANRET_V33_TABLES],
    indexes: [...PLANRET_V33_INDEXES],
    version: 30,
    snapshot: true,
  },
  {
    shape: "d77dad26f",
    tables: PLANRET_V33_TABLES.filter(
      (name) => !["execution_readiness_projection", "github_review_lane_receipts"].includes(name),
    ),
    indexes: PLANRET_V33_INDEXES.filter(
      (name) =>
        !["idx_execution_readiness_state_order", "idx_github_review_lane_subject"].includes(name),
    ),
    version: 30,
    snapshot: true,
  },
  {
    shape: "4cc1f8577",
    tables: ["plan_registry", "roadmap_rollups", "roadmap_band_coverage", "roadmap_gate_progress"],
    indexes: ["idx_plan_layer_drive_status", "idx_roadmap_band_status", "idx_roadmap_gate_plan"],
    version: 30,
    snapshot: true,
  },
  { shape: "07aafdf90", tables: [], indexes: [], version: 30, snapshot: false },
  {
    shape: "v31",
    tables: [...PLANRET_V33_TABLES],
    indexes: [...PLANRET_V33_INDEXES],
    version: 31,
    snapshot: true,
  },
  {
    shape: "v32",
    tables: [...PLANRET_V33_TABLES],
    indexes: [...PLANRET_V33_INDEXES],
    version: 32,
    snapshot: true,
  },
];

const fixtureCommits: Record<PlanretV33Shape, string> = {
  "0321f31c": "0321f31c68ef4af5d42cc02a533d8e66b994be22",
  "d77dad26f": "d77dad26f31b7301ec98420a2e47ff7c1c23e3f3",
  "4cc1f8577": "4cc1f85772cd6baf24b4b5d1291e9cbfc51e8c58",
  "07aafdf90": "07aafdf902db4c3ff0316cea836768454c88e991",
  v31: "33f979e8e0ec2176d892a9d8b6a5e7b7450a56a1",
  v32: "87a72f6c2c2bf88e0ae2e0371a9388f98ebdffe5",
};

function namesFor(db: HarnessDb, type: "table" | "index", allow: readonly string[]): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = ? ORDER BY name")
    .all(type)
    .map((row) => String(row.name))
    .filter((name) => allow.includes(name));
}

function withInjectedExec(db: HarnessDb, intercept: (sql: string) => boolean): HarnessDb {
  return {
    path: db.path,
    driver: db.driver,
    prepare: (sql) => db.prepare(sql),
    userVersion: () => db.userVersion(),
    setUserVersion: (version) => db.setUserVersion(version),
    close: () => db.close(),
    exec(sql) {
      if (intercept(sql)) throw new Error("PLANRET-V33-INJECTED-FAULT");
      db.exec(sql);
    },
  };
}

function expectSchemaFixture(shape: PlanretV33Shape, tables: readonly string[], indexes: readonly string[]) {
  const facts = fixtureFacts(shape);
  expect(facts.commit).toBe(fixtureCommits[shape]);
  expect(facts.version).toBe(shape === "v31" ? 31 : shape === "v32" ? 32 : 30);
  const created = createPlanretV33Fixture(shape);
  expect(namesFor(created.db, "table", PLANRET_V33_TABLES).sort()).toEqual([...tables].sort());
  expect(namesFor(created.db, "index", PLANRET_V33_INDEXES).sort()).toEqual([...indexes].sort());
  const rows = retiredTableSnapshot(created.db);
  for (const table of rows) {
    expect(table.rows).toHaveLength(2);
    expect(table.rows.some((row) => Object.values(row).some((value) => value === "text"))).toBe(true);
    expect(
      table.rows.every((row) =>
        Object.entries(row).some(([column, value]) =>
          column.endsWith("__storage") && ["integer", "real", "text"].includes(String(value)),
        ),
      ),
    ).toBe(true);
  }
  const scheduleRows = rows.find((table) => table.table === "schedule_entries")?.rows ?? [];
  if (scheduleRows.length > 0) {
    const nonKeyValues = (row: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(row).filter(
          ([column]) => column !== "schedule_entry_id" && column !== "schedule_entry_id__storage",
        ),
      );
    expect(nonKeyValues(scheduleRows[0]!)).toEqual(nonKeyValues(scheduleRows[1]!));
  }
  expect(projectV2Snapshot(created.db)).toEqual({
    github_object_bindings: expect.any(Array),
    github_project_item_projection: expect.any(Array),
    github_projection_outbox: expect.any(Array),
  });
}

describe("CANDIDATE-U-PLANRET-029 v33 fixture identity", () => {
  for (const scenario of shapeCases) {
    it(`precondition: ${scenario.shape} fixture is the frozen ${scenario.tables.length}/${scenario.indexes.length} retired shape`, () => {
      expectSchemaFixture(scenario.shape, scenario.tables, scenario.indexes);
    });
  }
});

describe("CANDIDATE-U-PLANRET-029 versioned old-table retirement", () => {
  for (const scenario of shapeCases) {
    it(`precondition: ${scenario.shape} legacy DB migrates through the current version without throwing`, () => {
      const fixture = createPlanretV33Fixture(scenario.shape);
      const outcome = migrateCapturingError(fixture.db);
      expect(outcome.error).toBeUndefined();
      expect(outcome.result?.toVersion).toBe(SCHEMA_VERSION);
    });
  }

  it("precondition: present retired tables can be empty while Project V2 has rows", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32, { seedRetiredRows: false });
    expect(retiredTableSnapshot(fixture.db)).toHaveLength(PLANRET_V33_TABLES.length);
    expect(retiredTableSnapshot(fixture.db).every((table) => table.rows.length === 0)).toBe(true);
    expect(Object.values(projectV2Snapshot(fixture.db)).flat().length).toBeGreaterThan(0);
    expect(migrate(fixture.db).toVersion).toBe(SCHEMA_VERSION);
    expect(snapshotPaths(fixture.root)).toEqual([]);
  });

  it.fails("CANDIDATE-U-PLANRET-029 empty retired tables reach v33 without creating a file snapshot", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32, { seedRetiredRows: false });
    const projectRows = projectV2Snapshot(fixture.db);
    const outcome = migrateCapturingError(fixture.db);
    if (outcome.error) throw outcome.error;
    expect(outcome.result?.toVersion).toBe(33);
    expect(namesFor(fixture.db, "table", PLANRET_V33_TABLES)).toEqual([]);
    expect(namesFor(fixture.db, "index", PLANRET_V33_INDEXES)).toEqual([]);
    expect(projectV2Snapshot(fixture.db)).toEqual(projectRows);
    expect(snapshotPaths(fixture.root)).toEqual([]);
  });

  it("precondition: file-backed SQLite fixture preserves two identical rows with NULL TEXT primary keys", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32);
    addDuplicateNullPrimaryKeyScheduleRows(fixture.db);
    const schedule = retiredTableSnapshot(fixture.db).find((table) => table.table === "schedule_entries");
    const duplicates = schedule?.rows.filter((row) => row.schedule_entry_id === null) ?? [];
    expect(duplicates).toHaveLength(2);
    expect(duplicates[0]).toEqual(duplicates[1]);
    expect(migrate(fixture.db).toVersion).toBe(SCHEMA_VERSION);
    expect(snapshotPaths(fixture.root)).toEqual([]);
  });

  it.fails("CANDIDATE-U-PLANRET-029 snapshot preserves duplicate NULL-primary-key rows as a multiset", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32);
    addDuplicateNullPrimaryKeyScheduleRows(fixture.db);
    const oldRows = retiredTableSnapshot(fixture.db);
    const outcome = migrateCapturingError(fixture.db);
    if (outcome.error) throw outcome.error;
    expect(outcome.result?.toVersion).toBe(33);
    const paths = snapshotPaths(fixture.root);
    expect(paths).toHaveLength(1);
    const archivedRows = snapshotRetiredRows(paths[0]!, fixture.root).rows;
    expect(archivedRows).toEqual(oldRows);
    const schedule = archivedRows.find((table) => table.table === "schedule_entries");
    expect(schedule?.rows.filter((row) => row.schedule_entry_id === null)).toHaveLength(2);
  });

  for (const scenario of shapeCases) {
    it.fails(`CANDIDATE-U-PLANRET-029 ${scenario.shape} reaches v33 with exact schema, retained snapshot, and Project V2 rows`, () => {
      const fixture = createPlanretV33Fixture(scenario.shape);
      const oldRows = retiredTableSnapshot(fixture.db);
      const projectRows = projectV2Snapshot(fixture.db);
      const outcome = migrateCapturingError(fixture.db);
      if (outcome.error) throw outcome.error;

      expect(outcome.result?.toVersion).toBe(33);
      expect(fixture.db.userVersion()).toBe(33);
      expect(namesFor(fixture.db, "table", PLANRET_V33_TABLES)).toEqual([]);
      expect(namesFor(fixture.db, "index", PLANRET_V33_INDEXES)).toEqual([]);
      expect(projectV2Snapshot(fixture.db)).toEqual(projectRows);

      const fresh = openHarnessDb(":memory:");
      try {
        migrate(fresh);
        expect(tableDefinitions(fixture.db)).toEqual(tableDefinitions(fresh));
      } finally {
        fresh.close();
      }

      const paths = snapshotPaths(fixture.root);
      expect(paths).toHaveLength(scenario.snapshot ? 1 : 0);
      if (scenario.snapshot) {
        expect(paths[0]).toContain(join(".ut-tdd", "archive", "plan-retirement-v33"));
        expect(snapshotRetiredRows(paths[0]!, fixture.root)).toEqual({
          integrity: "ok",
          rows: oldRows,
        });
        const bytesBeforeRetry = readFileSync(paths[0]!);
        const beforeRetry = databaseState(fixture.db);
        expect(migrate(fixture.db).applied).toBe(false);
        expect(databaseState(fixture.db)).toEqual(beforeRetry);
        expect(snapshotPaths(fixture.root)).toEqual(paths);
        expect(readFileSync(paths[0]!)).toEqual(bytesBeforeRetry);
      }
    }, 120_000);
  }
});

describe("CANDIDATE-U-PLANRET-008 unknown old-table shape fails closed", () => {
  const unknowns: { name: string; install: (db: HarnessDb) => void }[] = [
    {
      name: "unknown same-name table DDL",
      install: (db) => db.exec("ALTER TABLE plan_registry ADD COLUMN legacy_unknown TEXT"),
    },
    {
      name: "unknown dependent index",
      install: (db) =>
        db.exec("CREATE INDEX idx_plan_registry_unknown ON plan_registry (plan_id)"),
    },
    {
      name: "unknown trigger",
      install: (db) =>
        db.exec("CREATE TRIGGER plan_registry_unknown AFTER INSERT ON plan_registry BEGIN SELECT 1; END"),
    },
    {
      name: "unknown view dependency",
      install: (db) =>
        db.exec("CREATE VIEW plan_registry_unknown AS SELECT plan_id FROM plan_registry"),
    },
    {
      name: "unknown inbound foreign key",
      install: (db) =>
        db.exec(
          "CREATE TABLE plan_registry_unknown (plan_id TEXT REFERENCES plan_registry(plan_id))",
        ),
    },
  ];

  for (const unknown of unknowns) {
    it.fails(`CANDIDATE-U-PLANRET-008 ${unknown.name} leaves the DB and user_version unchanged`, () => {
      const fixture = createPlanretV33Fixture("0321f31c", 32);
      unknown.install(fixture.db);
      const before = databaseState(fixture.db);
      const result = migrateCapturingError(fixture.db);
      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message.toLowerCase()).toMatch(/plan|schema|shape|unknown|unsupported|depend/);
      expect(databaseState(fixture.db)).toEqual(before);
      expect(snapshotPaths(fixture.root)).toEqual([]);
    });
  }
});

describe("CANDIDATE-U-PLANRET-029 snapshot and transaction refusal", () => {
  it.fails("snapshot path creation failure refuses migration before changing schema, rows, or version", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32);
    const blocker = ensureSnapshotDirectoryBlocked(fixture.root);
    const before = databaseState(fixture.db);
    let error: Error | undefined;
    try {
      migrate(fixture.db);
    } catch (caught) {
      error = caught instanceof Error ? caught : new Error(String(caught));
    }
    expect(error).toBeInstanceOf(Error);
    expect(error?.message.toLowerCase()).toContain("snapshot");
    expect(databaseState(fixture.db)).toEqual(before);
    expect(existsSync(blocker)).toBe(true);
  });

  it.fails("DROP failure rolls back DDL, rows, and user_version while retaining the verified snapshot", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32);
    const before = databaseState(fixture.db);
    const failing = withInjectedExec(fixture.db, (sql) => {
      if (!/^\s*DROP\s+TABLE\s+plan_registry\b/i.test(sql)) return false;
      fixture.db.exec(sql);
      return true;
    });
    let error: Error | undefined;
    try {
      migrate(failing);
    } catch (caught) {
      error = caught instanceof Error ? caught : new Error(String(caught));
    }
    expect(error?.message).toBe("PLANRET-V33-INJECTED-FAULT");
    expect(databaseState(fixture.db)).toEqual(before);
    expect(snapshotPaths(fixture.root)).toHaveLength(1);
  });

  it.fails("COMMIT failure rolls back DDL, rows, and user_version while retaining the verified snapshot", () => {
    const fixture = createPlanretV33Fixture("0321f31c", 32);
    const before = databaseState(fixture.db);
    const failing = withInjectedExec(fixture.db, (sql) => /^\s*COMMIT\s*$/i.test(sql));
    let error: Error | undefined;
    try {
      migrate(failing);
    } catch (caught) {
      error = caught instanceof Error ? caught : new Error(String(caught));
    }
    expect(error?.message).toBe("PLANRET-V33-INJECTED-FAULT");
    expect(databaseState(fixture.db)).toEqual(before);
    expect(snapshotPaths(fixture.root)).toHaveLength(1);
  });
});

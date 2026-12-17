import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type HarnessDb,
  openHarnessDb,
  openReadOnlyHarnessDb,
} from "../../src/state-db/index.ts";
import { migrate } from "../../src/state-db/migration.ts";
import { removeTestTree } from "../support/temp-tree.ts";

export const PLANRET_V33_TABLES = [
  "plan_registry",
  "schedule_entries",
  "activation_entries",
  "activation_schedule_reviews",
  "execution_readiness_projection",
  "roadmap_rollups",
  "roadmap_band_coverage",
  "roadmap_gate_progress",
  "github_review_lane_receipts",
] as const;

export const PLANRET_V33_INDEXES = [
  "idx_plan_layer_drive_status",
  "idx_schedule_plan_status",
  "idx_schedule_layer_subdoc_status",
  "idx_activation_profile_status",
  "idx_activation_version_status",
  "idx_activation_schedule_plan_profile",
  "idx_activation_schedule_scope_rag",
  "idx_execution_readiness_state_order",
  "idx_roadmap_band_status",
  "idx_roadmap_gate_plan",
  "idx_github_review_lane_subject",
] as const;

export const PROJECT_V2_TABLES = [
  "github_object_bindings",
  "github_project_item_projection",
  "github_projection_outbox",
] as const;

const fixtureSources = {
  "0321f31c": "tests/fixtures/planret-s7-v30-shapes-0321f31c.json",
  "d77dad26f": "tests/fixtures/planret-s7-v30-shapes-d77dad26f.json",
  "4cc1f8577": "tests/fixtures/planret-s7-v30-shapes-4cc1f8577.json",
  "07aafdf90": "tests/fixtures/planret-s7-v30-shapes-07aafdf90.json",
  v31: "tests/fixtures/planret-s7-v31.json",
  v32: "tests/fixtures/planret-s7-v32.json",
} as const;

export type PlanretV33Shape = keyof typeof fixtureSources;

interface SchemaFixture {
  commit: string;
  version: number;
  ddlSha256: string;
  ddls: string[];
}

const roots: string[] = [];
const opened: HarnessDb[] = [];

function fixture(shape: PlanretV33Shape): SchemaFixture {
  const path = join(process.cwd(), fixtureSources[shape]);
  const loaded = JSON.parse(readFileSync(path, "utf8")) as SchemaFixture;
  const digest = createHash("sha256").update(JSON.stringify(loaded.ddls), "utf8").digest("hex");
  if (digest !== loaded.ddlSha256)
    throw new Error(`PLANRET v33 fixture digest mismatch: ${shape}`);
  return loaded;
}

export function fixtureFacts(shape: PlanretV33Shape) {
  const loaded = fixture(shape);
  const names = loaded.ddls
    .map(objectName)
    .filter((name): name is string => name !== null);
  return {
    commit: loaded.commit,
    version: loaded.version,
    tables: names.filter((name) => PLANRET_V33_TABLES.includes(name as (typeof PLANRET_V33_TABLES)[number])),
    indexes: names.filter((name) => PLANRET_V33_INDEXES.includes(name as (typeof PLANRET_V33_INDEXES)[number])),
  };
}

function objectName(ddl: string): string | null {
  const match = ddl.match(
    /^CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s+([^\s(]+)/i,
  );
  return match?.[1]?.replaceAll('"', "") ?? null;
}

function v30RetiredDdls(): string[] {
  const base = fixture("0321f31c");
  const names = new Set<string>([...PLANRET_V33_TABLES, ...PLANRET_V33_INDEXES]);
  return base.ddls.filter((ddl) => {
    const name = objectName(ddl);
    return name !== null && names.has(name);
  });
}

function fixtureDdls(shape: PlanretV33Shape): { commit: string; version: number; ddls: string[] } {
  const loaded = fixture(shape);
  const ddls = [...loaded.ddls];
  if (shape === "v31" || shape === "v32") {
    const present = new Set(ddls.map(objectName).filter((name): name is string => name !== null));
    for (const ddl of v30RetiredDdls()) {
      const name = objectName(ddl);
      if (name && !present.has(name)) ddls.push(ddl);
    }
  }
  return { commit: loaded.commit, version: loaded.version, ddls };
}

function columnNames(db: HarnessDb, table: string): string[] {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((row) => String(row.name));
}

function insertRow(db: HarnessDb, table: string, values: Record<string, unknown>): void {
  const columns = columnNames(db, table).filter((column) => column in values);
  const placeholders = columns.map(() => "?").join(", ");
  db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`).run(
    ...columns.map((column) => values[column]),
  );
}

export function addDuplicateNullPrimaryKeyScheduleRows(db: HarnessDb): void {
  const columns = columnNames(db, "schedule_entries");
  const quoted = columns.map((column) => `"${column}"`);
  const source = db
    .prepare(`SELECT ${quoted.join(", ")} FROM schedule_entries WHERE schedule_entry_id = ?`)
    .get("SCHEDULE-V33-A");
  if (!source) throw new Error("PLANRET v33 duplicate-row fixture source is missing");
  const values = columns.map((column) => (column === "schedule_entry_id" ? null : source[column]));
  const statement = db.prepare(
    `INSERT INTO schedule_entries (${quoted.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
  );
  statement.run(...values);
  statement.run(...values);
}

function seedRetiredTables(db: HarnessDb): void {
  const names = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name)),
  );
  if (!names.has("plan_registry")) return;
  const insertRetired = (table: (typeof PLANRET_V33_TABLES)[number], row: Record<string, unknown>) => {
    if (names.has(table)) insertRow(db, table, row);
  };

  for (const planId of ["PLAN-V33-A", "PLAN-V33-B"])
    insertRetired("plan_registry", {
      plan_id: planId,
      kind: "design",
      layer: "L6",
      sub_doc: "function-spec",
      drive: "db",
      status: "confirmed",
      route_mode: "codex-only",
      updated_at: "2026-12-17",
      source_hash: "same-old-row",
    });

  const repeated = [
    {
      plan_id: "PLAN-V33-A",
      layer: "L6",
      sub_doc: "function-spec",
      v_pair: "L6-L7",
      predecessor_plan_ids: "[]",
      current_location: "L6",
      rag: "RED",
      status: "active",
      blocked_reason: "same-old-row",
      source_path: "docs/plans/PLAN-V33-A.md",
      plan_revision: "r1",
      source_hash: "same-old-row",
      indexed_at: "2026-12-17T00:00:00.000Z",
    },
    {
      plan_id: "PLAN-V33-A",
      layer: "L6",
      sub_doc: "function-spec",
      v_pair: "L6-L7",
      predecessor_plan_ids: "[]",
      current_location: "L6",
      rag: "RED",
      status: "active",
      blocked_reason: "same-old-row",
      source_path: "docs/plans/PLAN-V33-A.md",
      plan_revision: "r1",
      source_hash: "same-old-row",
      indexed_at: "2026-12-17T00:00:00.000Z",
    },
  ];
  for (const [index, scheduleEntryId] of ["SCHEDULE-V33-A", "SCHEDULE-V33-B"].entries())
    insertRetired("schedule_entries", {
      schedule_entry_id: scheduleEntryId,
      ...repeated[index],
    });

  for (const [index, activationEntryId] of ["ACTIVATION-V33-A", "ACTIVATION-V33-B"].entries())
    insertRetired("activation_entries", {
      activation_entry_id: activationEntryId,
      profile_id: "PROFILE-V33",
      target_kind: "skill",
      target_id: "skill-v33",
      scope_status: "active",
      target_version: "1",
      defer_reason: "same-old-row",
      enabled: index,
      source_path: "docs/plans/PLAN-V33-A.md",
      plan_id: "PLAN-V33-A",
      indexed_at: "2026-12-17T00:00:00.000Z",
    });

  for (const [index, reviewId] of ["REVIEW-V33-A", "REVIEW-V33-B"].entries())
    insertRetired("activation_schedule_reviews", {
      activation_schedule_review_id: reviewId,
      profile_id: "PROFILE-V33",
      plan_id: "PLAN-V33-A",
      schedule_entry_id: `SCHEDULE-V33-${index === 0 ? "A" : "B"}`,
      activation_entry_id: `ACTIVATION-V33-${index === 0 ? "A" : "B"}`,
      target_kind: "skill",
      target_id: "skill-v33",
      scope_status: "active",
      enabled: index,
      target_version: "1",
      defer_reason: "same-old-row",
      current_location: "L6",
      rag: "RED",
      schedule_status: "active",
      layer: "L6",
      sub_doc: "function-spec",
      v_pair: "L6-L7",
      source_path: "docs/plans/PLAN-V33-A.md",
      indexed_at: "2026-12-17T00:00:00.000Z",
    });

  for (const [index, planId] of ["PLAN-V33-A", "PLAN-V33-B"].entries())
    insertRetired("execution_readiness_projection", {
      plan_id: planId,
      plan_revision: "r1",
      readiness: "ready",
      current_gate: "G1",
      implementation_order: index,
      predecessor_plan_ids: "[]",
      blocked_reason: "same-old-row",
      unlock_condition: "same-old-row",
      next_plan_ids: "[]",
      unlocked_plan_ids: "[]",
      computed_at: "2026-12-17T00:00:00.000Z",
    });

  for (const [index, rollupId] of ["ROLLUP-V33-A", "ROLLUP-V33-B"].entries())
    insertRetired("roadmap_rollups", {
      rollup_id: rollupId,
      total_bands: index === 0 ? 1 : 1.5,
      covered_bands: 1,
      parked_bands: 0,
      uncovered_bands: 0,
      total_gates: 2,
      reached_gates: 1,
      total_spans: 2,
      confirmed_spans: 1,
      frontier: "same-old-row",
      computed_at: "2026-12-17T00:00:00.000Z",
    });

  for (const [index, bandId] of ["BAND-V33-A", "BAND-V33-B"].entries())
    insertRetired("roadmap_band_coverage", {
      band_id: bandId,
      name: "same-old-row",
      status: "confirmed",
      roadmap_ids: "[]",
      computed_at: "2026-12-17T00:00:00.000Z",
    });

  for (const [index, gateId] of ["GATE-V33-A", "GATE-V33-B"].entries())
    insertRetired("roadmap_gate_progress", {
      roadmap_gate_id: gateId,
      plan_id: "PLAN-V33-A",
      gate_id: "G1",
      total_spans: index === 0 ? 1 : 1.5,
      confirmed_spans: 1,
      reached: index,
      computed_at: "2026-12-17T00:00:00.000Z",
    });

  for (const [index, receiptId] of ["RECEIPT-V33-A", "RECEIPT-V33-B"].entries())
    insertRetired("github_review_lane_receipts", {
      review_lane_receipt_id: receiptId,
      plan_id: "PLAN-V33-A",
      plan_revision: "r1",
      lane: "codex",
      subject_head: (index === 0 ? "a" : "b").repeat(40),
      verdict: "PASS",
      reviewed_at: "2026-12-17T00:00:00.000Z",
      tests_green_at: "2026-12-17T00:00:00.000Z",
      worker_model: "worker-fixture",
      reviewer_model: "reviewer-fixture",
      attack_trials: index,
      citations_json: "[]",
      source: "fixture",
    });
}

function seedProjectV2Tables(db: HarnessDb): void {
  insertRow(db, "github_object_bindings", {
    binding_id: "BINDING-V33-A",
    repository_id: "repo-v33",
    plan_id: "PLAN-V33-A",
    plan_revision: "r1",
    project_item_id: "item-v33-a",
    object_kind: "issue",
    object_id: "42",
    object_url: "https://github.com/example/repo/issues/42",
    head_sha: "a".repeat(40),
    state: "active",
    observed_at: "2026-12-17T00:00:00.000Z",
  });
  insertRow(db, "github_project_item_projection", {
    projection_id: "PROJECTION-V33-A",
    repository_id: "repo-v33",
    project_id: "project-v33",
    project_item_id: "item-v33-a",
    plan_id: "PLAN-V33-A",
    plan_revision: "r1",
    content_node_id: "content-v33-a",
    head_sha: "a".repeat(40),
    sync_status: "synced",
    last_reconciled_at: "2026-12-17T00:00:00.000Z",
  });
  insertRow(db, "github_projection_outbox", {
    outbox_id: "OUTBOX-V33-A",
    repository_id: "repo-v33",
    plan_id: "PLAN-V33-A",
    plan_revision: "r1",
    operation: "update",
    payload_json: "{}",
    payload_digest: "b".repeat(64),
    status: "pending",
    attempt_count: 1,
    last_error: "",
    created_at: "2026-12-17T00:00:00.000Z",
    updated_at: "2026-12-17T00:00:00.000Z",
  });
}

export function createPlanretV33Fixture(
  shape: PlanretV33Shape = "0321f31c",
  versionOverride?: number,
  options: { seedRetiredRows?: boolean } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "planret-v33-"));
  roots.push(root);
  mkdirSync(join(root, ".ut-tdd"), { recursive: true });
  const db = openHarnessDb(join(root, ".ut-tdd", "harness.db"), { repoRoot: root });
  opened.push(db);
  const loaded = fixtureDdls(shape);
  db.exec("BEGIN");
  try {
    for (const ddl of loaded.ddls) db.exec(ddl);
    if (options.seedRetiredRows !== false) seedRetiredTables(db);
    seedProjectV2Tables(db);
    db.setUserVersion(versionOverride ?? loaded.version);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { root, db, shape, version: versionOverride ?? loaded.version };
}

export function cleanupPlanretV33Fixtures(): void {
  for (const db of opened.splice(0)) db.close();
  for (const root of roots.splice(0)) removeTestTree(root);
}

function queryRows(db: Pick<HarnessDb, "prepare">, table: string): Record<string, unknown>[] {
  return stableRows(db.prepare(`SELECT * FROM ${table}`).all().map((row) => ({ ...row })));
}

function stableRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.sort((left, right) =>
    JSON.stringify(left).localeCompare(JSON.stringify(right)),
  );
}

export function tableDefinitions(db: Pick<HarnessDb, "prepare">) {
  return db
    .prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('table', 'index', 'trigger', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .all()
    .map((row) => ({ ...row }));
}

export function retiredTableSnapshot(db: Pick<HarnessDb, "prepare">) {
  const present = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row.name)),
  );
  return PLANRET_V33_TABLES.filter((table) => present.has(table)).map((table) => {
    const columns = columnNames(db as HarnessDb, table);
    const selectColumns = columns.map((column) => `\"${column}\"`).join(", ");
    const storageTypes = columns.map((column) => `typeof(\"${column}\") AS \"${column}__storage\"`);
    const rows = db
      .prepare(`SELECT ${selectColumns}, ${storageTypes.join(", ")} FROM ${table}`)
      .all()
      .map((row) => ({ ...row }));
    const ddl = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table)?.sql;
    return { table, columns, ddl, rows: stableRows(rows) };
  });
}

export function projectV2Snapshot(db: Pick<HarnessDb, "prepare">) {
  return Object.fromEntries(PROJECT_V2_TABLES.map((table) => [table, queryRows(db, table)]));
}

export function snapshotPaths(root: string): string[] {
  const dir = join(root, ".ut-tdd", "archive", "plan-retirement-v33");
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".db"))
      .sort()
      .map((name) => join(dir, name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function snapshotRetiredRows(snapshotPath: string, root: string) {
  const snapshot = openReadOnlyHarnessDb(snapshotPath, { repoRoot: root });
  try {
    const integrity = snapshot.prepare("PRAGMA integrity_check").get()?.integrity_check;
    return { integrity, rows: retiredTableSnapshot(snapshot) };
  } finally {
    snapshot.close();
  }
}

export function migrateCapturingError(db: HarnessDb): { result?: ReturnType<typeof migrate>; error?: Error } {
  try {
    return { result: migrate(db) };
  } catch (error) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
}

export function ensureSnapshotDirectoryBlocked(root: string): string {
  const archiveDir = join(root, ".ut-tdd", "archive");
  mkdirSync(archiveDir, { recursive: true });
  const path = join(archiveDir, "plan-retirement-v33");
  writeFileSync(path, "snapshot path blocked\n", "utf8");
  return path;
}

export function databaseState(db: HarnessDb) {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => String(row.name));
  return {
    version: db.userVersion(),
    definitions: tableDefinitions(db),
    tables: Object.fromEntries(tables.map((table) => [table, queryRows(db, table)])),
  };
}

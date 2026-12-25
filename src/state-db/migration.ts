/**
 * harness.db migration — registry-driven DDL 適用 + user_version 管理 (PLAN-L7-45, span ①)。
 *
 * physical-data.md は migration/version 方式を明示しないため、SQLite 標準の `PRAGMA user_version`
 * で schema バージョンを追跡する (専用 schema table を増やさない最小設計、単一正本 = harness-db.ts)。
 * DDL は `CREATE TABLE/INDEX IF NOT EXISTS` で冪等。同 DB に複数回適用しても安全 (deterministic)。
 */

import type { ColumnDef } from "../schema/harness-db.ts";
import {
  assertSqlIdentifier,
  HARNESS_DB_TABLE_BY_NAME,
  HARNESS_DB_TABLES,
  SCHEMA_VERSION,
  schemaDdl,
} from "../schema/harness-db.ts";
import type { HarnessDb, ReadOnlyHarnessDb } from "./index.ts";
import { runSqliteTransaction } from "./sqlite-transaction.ts";

export interface MigrationResult {
  /** 適用前の user_version。 */
  fromVersion: number;
  /** 適用後の user_version (= SCHEMA_VERSION)。 */
  toVersion: number;
  /** 実際に DDL を適用したか (既に最新なら false)。 */
  applied: boolean;
  /** 適用後に存在する table 名 (昇順)。 */
  tables: string[];
}

/** DB に存在する table 名を昇順で返す。 */
export function tableNames(db: Pick<HarnessDb, "prepare">): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all();
  return rows.map((r) => String(r.name));
}

function columnNames(db: HarnessDb, table: string): Set<string> {
  assertSqlIdentifier(table);
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  return new Set(rows.map((r) => String(r.name)));
}

function tablePrimaryKeyColumns(db: HarnessDb, table: string): Set<string> {
  assertSqlIdentifier(table);
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  return new Set(rows.filter((r) => Number(r.pk ?? 0) > 0).map((r) => String(r.name)));
}

function addColumnSql(table: string, column: ColumnDef): string {
  assertSqlIdentifier(table);
  assertSqlIdentifier(column.name);
  return `ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.type}`;
}

function primaryKeyCompatibilityIndexName(table: string, column: string): string {
  const indexName = `idx_${table}_${column}_pk_compat`;
  assertSqlIdentifier(indexName);
  return indexName;
}

function addMissingPrimaryKeyCompatibility(db: HarnessDb, table: string, column: ColumnDef): void {
  db.exec(addColumnSql(table, { ...column, primaryKey: false }));
  const indexName = primaryKeyCompatibilityIndexName(table, column.name);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${indexName} ON ${table} (${column.name})`);
}

function addMissingColumns(db: HarnessDb): number {
  const present = new Set(tableNames(db));
  let added = 0;
  for (const table of HARNESS_DB_TABLES) {
    if (!present.has(table.name)) continue;
    const columns = columnNames(db, table.name);
    for (const column of table.columns) {
      if (columns.has(column.name)) continue;
      if (column.primaryKey) {
        addMissingPrimaryKeyCompatibility(db, table.name, column);
      } else {
        db.exec(addColumnSql(table.name, column));
      }
      columns.add(column.name);
      added += 1;
    }
  }
  return added;
}

function ensurePrimaryKeyCompatibilityIndexes(db: HarnessDb): void {
  const present = new Set(tableNames(db));
  for (const table of HARNESS_DB_TABLES) {
    if (!present.has(table.name)) continue;
    const columns = columnNames(db, table.name);
    const actualPrimaryKeys = tablePrimaryKeyColumns(db, table.name);
    for (const column of table.columns) {
      if (!column.primaryKey || !columns.has(column.name) || actualPrimaryKeys.has(column.name)) {
        continue;
      }
      const indexName = primaryKeyCompatibilityIndexName(table.name, column.name);
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${indexName} ON ${table.name} (${column.name})`);
    }
  }
}

function rebuildVersion26ProjectionTables(db: HarnessDb, fromVersion: number): boolean {
  if (fromVersion >= 26) return false;
  const present = new Set(tableNames(db));
  const rebuild = [
    "document_scale_profile_reviews",
    "document_scale_profile_entries",
    "document_catalog_entries",
  ];
  let changed = false;
  for (const table of rebuild) {
    if (!present.has(table)) continue;
    assertSqlIdentifier(table);
    db.exec(`DROP TABLE ${table}`);
    changed = true;
  }
  return changed;
}

function rebuildVersion30ProjectionTables(db: HarnessDb, fromVersion: number): boolean {
  if (fromVersion >= 30) return false;
  if (!tableNames(db).includes("vmodel_item_target_edges")) return false;
  db.exec("DROP TABLE vmodel_item_target_edges");
  return true;
}

/**
 * v32 removes the retired PLAN_ALIAS enum value from the two active V-model target edge tables.
 * Like v26/v30/v31, drop and recreate them from the registry; rows are re-projected from canonical sources.
 */
function rebuildVersion32TargetTables(db: HarnessDb, fromVersion: number): boolean {
  if (fromVersion >= 32) return false;
  const present = new Set(tableNames(db));
  let changed = false;
  for (const table of ["vmodel_source_target_edges", "vmodel_item_target_edges"]) {
    if (!present.has(table)) continue;
    assertSqlIdentifier(table);
    db.exec(`DROP TABLE ${table}`);
    changed = true;
  }
  return changed;
}

/**
 * schema を現行 SCHEMA_VERSION まで適用する。
 * user_version < SCHEMA_VERSION のときのみ DDL を流し、適用後に user_version を更新する。
 * 冪等 (既に最新なら applied=false で no-op)。
 */
export function migrate(db: HarnessDb): MigrationResult {
  return runSqliteTransaction(
    db,
    () => {
      const fromVersion = db.userVersion();
      const rebuiltProjectionTables = rebuildVersion26ProjectionTables(db, fromVersion);
      const rebuiltIssueTargetTable = rebuildVersion30ProjectionTables(db, fromVersion);
      const rebuiltVersion32TargetTables = rebuildVersion32TargetTables(db, fromVersion);
      // v31 は旧 CHECK を持つ投影表を再作成し、行は source から再投影する。
      if (fromVersion < 31) db.exec("DROP TABLE IF EXISTS document_scale_profile_entries");
      // v33 は読み書きの無い review_evidence_registry 表を退役させる。
      if (fromVersion < 33) db.exec("DROP TABLE IF EXISTS review_evidence_registry");
      // v34 は毎 rebuild で作って捨てる document export 投影 5 表を退役させる。
      if (fromVersion < 34) {
        for (const table of [
          "document_export_artifacts",
          "document_export_datasets",
          "document_export_runs",
          "document_export_triggers",
          "document_export_profiles",
        ]) {
          db.exec(`DROP TABLE IF EXISTS ${table}`);
        }
      }
      const ddls = schemaDdl();
      for (const ddl of ddls.filter((s) => s.startsWith("CREATE TABLE"))) db.exec(ddl);
      const addedColumns = addMissingColumns(db);
      ensurePrimaryKeyCompatibilityIndexes(db);
      for (const ddl of ddls.filter((s) => s.startsWith("CREATE INDEX"))) db.exec(ddl);
      if (fromVersion < SCHEMA_VERSION) db.setUserVersion(SCHEMA_VERSION);
      const toVersion = fromVersion > SCHEMA_VERSION ? fromVersion : SCHEMA_VERSION;
      return {
        fromVersion,
        toVersion,
        applied:
          fromVersion < SCHEMA_VERSION ||
          addedColumns > 0 ||
          rebuiltProjectionTables ||
          rebuiltIssueTargetTable ||
          rebuiltVersion32TargetTables,
        tables: tableNames(db),
      };
    },
    { beginMode: "deferred" },
  );
}

/** registry が宣言する全 table が DB に存在するか検査する (status 用)。 */
export function missingTables(db: Pick<HarnessDb, "prepare">): string[] {
  const present = new Set(tableNames(db));
  return HARNESS_DB_TABLES.map((t) => t.name).filter((name) => !present.has(name));
}

/** table 名 → 行数 (status 用、registry 宣言 table のみ)。 */
export function rowCounts(db: Pick<ReadOnlyHarnessDb, "prepare">): Record<string, number> {
  const counts: Record<string, number> = {};
  const present = new Set(tableNames(db));
  for (const table of HARNESS_DB_TABLES) {
    if (!present.has(table.name)) continue;
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table.name}`).get();
    counts[table.name] = Number(row?.n ?? 0);
  }
  return counts;
}

export { HARNESS_DB_TABLE_BY_NAME, SCHEMA_VERSION };

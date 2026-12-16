import { describe, expect } from "vitest";
import { inspectHarnessDbSchema } from "../src/lint/schema-inventory.ts";
import { HARNESS_DB_INDEXES, HARNESS_DB_TABLES, SCHEMA_VERSION } from "../src/schema/harness-db.ts";
import { openHarnessDb } from "../src/state-db/index.ts";
import { migrate } from "../src/state-db/migration.ts";
import { redWithPreparationPair } from "./support/red-pair.ts";

const activeTargetTables = ["vmodel_source_target_edges", "vmodel_item_target_edges"] as const;

function inventory(db: ReturnType<typeof openHarnessDb>) {
  return inspectHarnessDbSchema({
    db,
    manifests: [
      { version: SCHEMA_VERSION, tables: HARNESS_DB_TABLES, indexes: HARNESS_DB_INDEXES },
    ],
    transitions: [],
  });
}

/**
 * Reproduce the v30-only CHECK delta present at 0321f31c: PLAN_ALIAS was still an allowed
 * target kind in both live vmodel edge tables. The rest of the DB comes from current DDL so
 * this narrowly isolates the historical CHECK shape without copying unrelated schema.
 */
function createV30WithPlanAliasChecks() {
  const db = openHarnessDb(":memory:");
  migrate(db);
  db.exec("PRAGMA foreign_keys = OFF");
  for (const table of activeTargetTables) {
    const sql = String(
      db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
        ?.sql ?? "",
    );
    if (!sql) throw new Error(`missing fixture table: ${table}`);
    const column = table === "vmodel_source_target_edges" ? "target_type" : "target_kind";
    const legacySql = sql.replace(
      new RegExp(`(${column} IN \\()('artifact_family')`),
      "$1'plan_alias', $2",
    );
    if (legacySql === sql) throw new Error(`v30 CHECK fixture did not change: ${table}`);
    db.exec(`DROP TABLE ${table}`);
    db.exec(legacySql);
    const actual = String(
      db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
        ?.sql ?? "",
    );
    if (!actual.includes("'plan_alias'"))
      throw new Error(`v30 CHECK precondition missing: ${table}`);
  }
  db.exec("PRAGMA foreign_keys = ON");
  db.setUserVersion(30);
  return db;
}

describe("CANDIDATE-IT-SCHEMA-INVENTORY-003 v30 CHECK compatibility (#2694)", () => {
  redWithPreparationPair(
    "migrate replaces both historical PLAN_ALIAS CHECKs with the current active definitions",
    (t) => {
      const db = createV30WithPlanAliasChecks();
      try {
        const oldSql = activeTargetTables.map((table) =>
          db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table),
        );
        expect(oldSql).toHaveLength(2);
        expect(oldSql.every((row) => String(row?.sql ?? "").includes("'plan_alias'"))).toBe(true);
        const result = migrate(db);
        expect(result).toMatchObject({ fromVersion: 30, toVersion: SCHEMA_VERSION, applied: true });
        const presentTables = db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?) ORDER BY name",
          )
          .all(...activeTargetTables);
        expect(presentTables).toEqual([
          { name: "vmodel_item_target_edges" },
          { name: "vmodel_source_target_edges" },
        ]);
        const migratedFindings = inventory(db).findings;
        expect(migratedFindings).toHaveLength(4);
        expect(migratedFindings.every((finding) => finding.code === "constraint_drift")).toBe(true);
        expect([...new Set(migratedFindings.map((finding) => finding.object))].sort()).toEqual(
          [...activeTargetTables].sort().map((table) => `${table}:check`),
        );
        t.expect(migratedFindings).toEqual([]);
      } finally {
        db.close();
      }
    },
  );
});

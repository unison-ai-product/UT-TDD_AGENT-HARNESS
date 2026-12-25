import { describe, expect } from "vitest";
import { inspectHarnessDbSchema } from "../../src/lint/schema-inventory.ts";
import {
  createIndexSql,
  HARNESS_DB_INDEXES,
  HARNESS_DB_TABLES,
  SCHEMA_VERSION,
} from "../../src/schema/harness-db.ts";
import { openHarnessDb } from "../../src/state-db/index.ts";
import { migrate } from "../../src/state-db/migration.ts";
import { greenOracle } from "./support/red-pair.ts";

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

// Compare an older-version DB against the current catalog (the manifest version is the DB's own).
function legacyCheckInventory(db: ReturnType<typeof openHarnessDb>) {
  return inspectHarnessDbSchema({
    db,
    manifests: [
      { version: db.userVersion(), tables: HARNESS_DB_TABLES, indexes: HARNESS_DB_INDEXES },
    ],
    transitions: [],
  });
}

/**
 * Reproduce the v30-only CHECK delta present at 0321f31c: PLAN_ALIAS was still an allowed
 * target kind in both live vmodel edge tables. The rest of the DB comes from current DDL so
 * this narrowly isolates the historical CHECK shape without copying unrelated schema.
 */
function seedTargetRows(db: ReturnType<typeof openHarnessDb>, includeLegacyAlias = false) {
  db.prepare(
    `INSERT INTO vmodel_sources
      (source_id, ordinal, source_title, disposition, target_ref, reason, row_digest, manifest_digest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "SOURCE-2694",
    1,
    "migration source",
    "reference",
    "docs/retained.md",
    "fixture",
    "source-row",
    "manifest",
  );
  db.prepare(
    "INSERT INTO vmodel_categories (category_id, category_name, row_digest) VALUES (?, ?, ?)",
  ).run("CATEGORY-2694", "migration category", "category-row");
  db.prepare(
    `INSERT INTO vmodel_semantic_items
      (item_id, item_name, category_id, source_status, source_ref, source_file, row_digest)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "ITEM-2694",
    "migration item",
    "CATEGORY-2694",
    "adopted",
    "SOURCE-2694",
    "docs/retained.md",
    "item-row",
  );
  db.prepare(
    `INSERT INTO vmodel_source_target_edges
      (edge_id, source_id, disposition, target_type, target_ref, row_digest)
      VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    "SOURCE-EDGE-2694",
    "SOURCE-2694",
    "reference",
    "artifact_path",
    "docs/retained.md",
    "source-edge-row",
  );
  db.prepare(
    `INSERT INTO vmodel_item_target_edges
      (edge_id, item_id, target_status, target_kind, target_ref, issue, reason, source_digest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "ITEM-EDGE-2694",
    "ITEM-2694",
    "reference",
    includeLegacyAlias ? "plan_alias" : "artifact_path",
    "docs/retained.md",
    null,
    "fixture",
    "item-edge-row",
  );
}

function activeRows(db: ReturnType<typeof openHarnessDb>) {
  return {
    source: db.prepare("SELECT * FROM vmodel_source_target_edges ORDER BY edge_id").all(),
    item: db.prepare("SELECT * FROM vmodel_item_target_edges ORDER BY edge_id").all(),
  };
}

function expectSeedRows(db: ReturnType<typeof openHarnessDb>, includeLegacyAlias = false) {
  const rows = activeRows(db);
  expect(rows.source).toHaveLength(1);
  expect(rows.source[0]?.edge_id).toBe("SOURCE-EDGE-2694");
  expect(rows.item).toHaveLength(1);
  expect(rows.item[0]?.edge_id).toBe("ITEM-EDGE-2694");
  expect(rows.item[0]?.target_kind).toBe(includeLegacyAlias ? "plan_alias" : "artifact_path");
}

function expectLegacyPlanAliasCheckDrift(db: ReturnType<typeof openHarnessDb>) {
  const findings = legacyCheckInventory(db).findings;
  expect(findings).toHaveLength(4);
  expect(findings.every((finding) => finding.code === "constraint_drift")).toBe(true);
  expect([...new Set(findings.map((finding) => finding.object))].sort()).toEqual(
    [...activeTargetTables].sort().map((table) => `${table}:check`),
  );
}

function createV30WithPlanAliasChecks(version = 30, includeLegacyAlias = false) {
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
    for (const index of HARNESS_DB_INDEXES.filter((candidate) => candidate.table === table))
      db.exec(createIndexSql(index));
    const actual = String(
      db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
        ?.sql ?? "",
    );
    if (!actual.includes("'plan_alias'"))
      throw new Error(`v30 CHECK precondition missing: ${table}`);
  }
  db.exec("PRAGMA foreign_keys = ON");
  seedTargetRows(db, includeLegacyAlias);
  db.setUserVersion(version);
  return db;
}

describe("CANDIDATE-IT-SCHEMA-INVENTORY-003 v30 CHECK compatibility (#2694)", () => {
  for (const [fromVersion, includeLegacyAlias] of [
    [30, false],
    [31, false],
    [30, true],
  ] as const) {
    greenOracle(
      `migrate drops and recreates both historical PLAN_ALIAS CHECK tables from v${fromVersion} (legacyAlias=${includeLegacyAlias})`,
      () => {
        const db = createV30WithPlanAliasChecks(fromVersion, includeLegacyAlias);
        try {
          expectSeedRows(db, includeLegacyAlias);
          if (!includeLegacyAlias) expectLegacyPlanAliasCheckDrift(db);
          const oldSql = activeTargetTables.map((table) =>
            db
              .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
              .get(table),
          );
          expect(oldSql).toHaveLength(2);
          expect(oldSql.every((row) => String(row?.sql ?? "").includes("'plan_alias'"))).toBe(true);
          const result = migrate(db);
          expect(result).toMatchObject({
            fromVersion,
            toVersion: SCHEMA_VERSION,
            applied: true,
          });
          const presentTables = db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?) ORDER BY name",
            )
            .all(...activeTargetTables);
          expect(presentTables).toEqual([
            { name: "vmodel_item_target_edges" },
            { name: "vmodel_source_target_edges" },
          ]);
          expect(inventory(db).findings).toEqual([]);
          expect(activeRows(db)).toEqual({ source: [], item: [] });
          const second = migrate(db);
          expect(second).toMatchObject({ fromVersion: SCHEMA_VERSION, applied: false });
        } finally {
          db.close();
        }
      },
    );
  }

  greenOracle(
    "an unrelated unknown object survives migration and remains an inventory finding",
    () => {
      const db = createV30WithPlanAliasChecks();
      try {
        db.exec("CREATE TABLE rogue_migration_table (id TEXT PRIMARY KEY)");
        db.exec("CREATE INDEX rogue_migration_index ON findings(status)");
        migrate(db);
        expect(
          inventory(db).findings.map((finding) => `${finding.code}:${finding.object}`),
        ).toEqual(
          expect.arrayContaining([
            "table_unexpected:rogue_migration_table",
            "index_unexpected:rogue_migration_index",
          ]),
        );
      } finally {
        db.close();
      }
    },
  );
});

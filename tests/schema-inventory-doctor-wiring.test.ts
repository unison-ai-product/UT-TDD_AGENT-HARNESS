import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildFullDoctorCheckDefinitions } from "../src/doctor/check-definitions.ts";
import { FULL_DOCTOR_OUTPUT_IDS } from "../src/doctor/profiles.ts";
import { DEFERRED_LINTS } from "../src/lint/lint-wiring.ts";
import { checkSchemaInventory } from "../src/lint/schema-inventory-inputs.ts";
import { HARNESS_DB_INDEXES, HARNESS_DB_TABLES, SCHEMA_VERSION } from "../src/schema/harness-db.ts";
import { openHarnessDb } from "../src/state-db/index.ts";
import { migrate } from "../src/state-db/migration.ts";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function repoWithDb(mutate?: (db: ReturnType<typeof openHarnessDb>) => void) {
  const root = mkdtempSync(join(tmpdir(), "schema-inv-wiring-"));
  roots.push(root);
  mkdirSync(join(root, ".ut-tdd"), { recursive: true });
  const db = openHarnessDb(join(root, ".ut-tdd", "harness.db"));
  migrate(db);
  mutate?.(db);
  db.close();
  return root;
}

const TRANSITIONS = "harness-db-schema-transitions.json";
const MANIFESTS = "harness-db-schema-manifests.json";

function writeRaw(root: string, name: string, body: string) {
  mkdirSync(join(root, "docs", "governance"), { recursive: true });
  writeFileSync(join(root, "docs", "governance", name), body);
}
const writeJson = (root: string, name: string, value: unknown) =>
  writeRaw(root, name, JSON.stringify(value));

const prevManifest = {
  version: SCHEMA_VERSION - 1,
  tables: [
    ...HARNESS_DB_TABLES,
    { name: "old_projection", columns: [{ name: "id", type: "TEXT", primaryKey: true }] },
  ],
  indexes: HARNESS_DB_INDEXES,
};
const retire = (object: string) => ({
  fromVersion: SCHEMA_VERSION - 1,
  toVersion: SCHEMA_VERSION,
  migration: `migrate@v${SCHEMA_VERSION}`,
  object,
  disposition: "retire",
  dataPreservation: "projection rebuilt from ledger",
});

const dropOne = (db: ReturnType<typeof openHarnessDb>) => {
  db.exec("PRAGMA foreign_keys = OFF");
  const victim = HARNESS_DB_TABLES[HARNESS_DB_TABLES.length - 1]?.name as string;
  db.exec(`DROP TABLE ${victim}`);
};

describe("schema-inventory doctor wiring (AC-036 b / #1128)", () => {
  it("CANDIDATE-U-SCHEMA-INVENTORY-007: migration-less schema drop fails; only a matching transition passes", () => {
    expect(checkSchemaInventory(repoWithDb()).ok).toBe(true);
    // (i) DB から現行 manifest の table が消えている
    const dropped = checkSchemaInventory(repoWithDb(dropOne));
    expect(dropped.ok).toBe(false);
    expect(dropped.messages.join("\n")).toContain("table_missing");
    // (ii) 前 version の manifest にあった object が現行から消え、transition が無い
    const root = repoWithDb();
    writeJson(root, MANIFESTS, [prevManifest]);
    const bad = checkSchemaInventory(root);
    expect(bad.ok).toBe(false);
    expect(bad.messages.join("\n")).toContain("retirement_unapproved");
    writeJson(root, TRANSITIONS, [retire("old_projection")]);
    expect(checkSchemaInventory(root).ok).toBe(true);
    // (iii) 無関係な object の transition では通らない
    writeJson(root, TRANSITIONS, [retire("some_other_table")]);
    expect(checkSchemaInventory(root).ok).toBe(false);
  });

  it("CANDIDATE-U-SCHEMA-INVENTORY-008: no DB / older pass advisory; newer version and corrupt transitions fail", () => {
    const empty = mkdtempSync(join(tmpdir(), "schema-inv-wiring-"));
    roots.push(empty);
    expect(checkSchemaInventory(empty).ok).toBe(true);
    const older = repoWithDb((db) => db.exec(`PRAGMA user_version = ${SCHEMA_VERSION - 1}`));
    const olderResult = checkSchemaInventory(older);
    expect(olderResult.ok).toBe(true);
    expect(olderResult.messages.join("\n")).toContain("advisory");
    const newer = repoWithDb((db) => db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`));
    expect(checkSchemaInventory(newer).ok).toBe(false);
    const corrupt = repoWithDb();
    writeRaw(corrupt, TRANSITIONS, "{not json");
    expect(checkSchemaInventory(corrupt).ok).toBe(false);
  });

  it("CANDIDATE-U-SCHEMA-INVENTORY-009: wired into doctor, no longer deferred, DB untouched", () => {
    expect(FULL_DOCTOR_OUTPUT_IDS).toContain("schema-inventory");
    const defs = buildFullDoctorCheckDefinitions({ repoRoot: "." } as never);
    expect(defs.map((d) => d.id)).toContain("schema-inventory");
    expect(Object.hasOwn(DEFERRED_LINTS, "schema-inventory")).toBe(false);
    const root = repoWithDb();
    const before = checkSchemaInventory(root);
    const after = checkSchemaInventory(root);
    expect(after).toEqual(before);
  });
});

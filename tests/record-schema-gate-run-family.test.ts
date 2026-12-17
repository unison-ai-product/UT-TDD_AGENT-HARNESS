import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildGateRunEvidence } from "../src/gate/run-evidence.ts";
import { GATE_RUN_TMP_PREFIX } from "../src/gate/run-evidence-envelope.ts";
import { nodeInventoryFs } from "../src/records/create-record-schema-install-hooks.ts";
import {
  collectRecordInventory,
  RECORD_ROOTS,
  RECORD_SCHEMA_REGISTRY,
} from "../src/records/record-inventory.ts";
import {
  readRecord,
  type SchemaRegistry,
  startUpgrade,
  validateSchemaRegistry,
} from "../src/records/schema-compat.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

// CANDIDATE-U-RSUPG-019〜022 (L6 record-schema-update-gate.md §13)。最初の family: gate-run-evidence。
const ROOT = ".ut-tdd/gate_runs";
const cleanups: string[] = [];
afterEach(() => {
  for (const dir of cleanups.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function consumerRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "gate-run-family-"));
  cleanups.push(dir);
  mkdirSync(join(dir, ROOT), { recursive: true });
  return dir;
}

function inventoryOf(dir: string) {
  return collectRecordInventory({ consumerRoot: dir, roots: RECORD_ROOTS }, nodeInventoryFs());
}

function upgrade(dir: string, next: SchemaRegistry = RECORD_SCHEMA_REGISTRY) {
  return startUpgrade({ next, installed: inventoryOf(dir) }, { proceed: () => {} });
}

describe("gate-run-evidence family", () => {
  it("CANDIDATE-U-RSUPG-019: tracked registry equals the code constant and is valid", () => {
    const tracked = JSON.parse(
      readFileSync(join(headSnapshotRoot(), "docs/governance/record-schema-registry.json"), "utf8"),
    ) as SchemaRegistry;
    expect(tracked).toEqual(RECORD_SCHEMA_REGISTRY);
    expect(tracked.families).toEqual([
      {
        schema_id: "gate-run-evidence",
        readable_versions: [1],
        writable_version: 1,
        migration_ref: null,
      },
    ]);
    expect(RECORD_ROOTS).toEqual([ROOT]);
    expect(validateSchemaRegistry(tracked)).toEqual([]);
  });

  it("CANDIDATE-U-RSUPG-020: the writer emits the envelope and keeps schema_version", () => {
    const evidence = buildGateRunEvidence({ repoRoot: "x", gateId: "G1", status: "passed" });
    expect(evidence.schema_id).toBe("gate-run-evidence");
    expect(evidence.schema_revision).toBe(1);
    expect(evidence.schema_version).toBe(1);
    const read = readRecord({
      registry: RECORD_SCHEMA_REGISTRY,
      expectedSchemaId: "gate-run-evidence",
      raw: JSON.parse(JSON.stringify(evidence)),
      subject: "r.json",
    });
    expect(read.ok).toBe(true);
  });

  it("CANDIDATE-U-RSUPG-021: envelope-less schema_version 1 records count as revision 1", () => {
    const dir = consumerRoot();
    const legacy = `{"schema_version":1,"gate_run_id":"a","gate_id":"g","checked_at":"t"}\n`;
    writeFileSync(join(dir, ROOT, "legacy.json"), legacy);
    writeFileSync(
      join(dir, ROOT, "new.json"),
      JSON.stringify({ schema_id: "gate-run-evidence", schema_revision: 1, schema_version: 1 }),
    );
    const inventory = inventoryOf(dir);
    expect(inventory.records).toEqual([
      { path: `${ROOT}/legacy.json`, schema_id: "gate-run-evidence", schema_revision: 1 },
      { path: `${ROOT}/new.json`, schema_id: "gate-run-evidence", schema_revision: 1 },
    ]);
    expect(readFileSync(join(dir, ROOT, "legacy.json"), "utf8")).toBe(legacy);
    expect(upgrade(dir).allowStart).toBe(true);

    writeFileSync(
      join(dir, ROOT, "future.json"),
      JSON.stringify({ schema_id: "gate-run-evidence", schema_revision: 2 }),
    );
    const blocked = upgrade(dir);
    expect(blocked.allowStart).toBe(false);
    expect(blocked.findings.map((f) => f.reason)).toContain("version-not-readable");
  });

  it("CANDIDATE-U-RSUPG-021: other envelope-less or broken .json files stay uncovered", () => {
    for (const body of [
      `{"schema_version":2}`,
      "{broken",
      `[1]`,
      `{"schema_version":1,"schema_revision":2}`,
      `{"schema_version":1,"schema_revision":1}`,
      `{"schema_version":1}`,
      `{"schema_version":1,"gate_run_id":"a"}`,
    ]) {
      const dir = consumerRoot();
      writeFileSync(join(dir, ROOT, "x.json"), body);
      const inventory = inventoryOf(dir);
      expect(inventory.records).toEqual([]);
      expect(inventory.allRecordPaths).toEqual([`${ROOT}/x.json`]);
      expect(upgrade(dir).allowStart).toBe(false);
    }
  });

  it("CANDIDATE-U-RSUPG-021: schema_id without schema_revision is not legacy and blocks", () => {
    const dir = consumerRoot();
    writeFileSync(
      join(dir, ROOT, "x.json"),
      `{"schema_version":1,"schema_id":"gate-run-evidence"}`,
    );
    expect(inventoryOf(dir).records).toEqual([
      { path: `${ROOT}/x.json`, schema_id: "gate-run-evidence", schema_revision: null },
    ]);
    const decision = upgrade(dir);
    expect(decision.allowStart).toBe(false);
    expect(decision.findings.map((f) => f.reason)).toContain("envelope-missing");
  });

  it("CANDIDATE-U-RSUPG-022: only root-level regular .tmp- files are ignored", () => {
    const dir = consumerRoot();
    writeFileSync(join(dir, ROOT, `${GATE_RUN_TMP_PREFIX}abc`), "partial");
    expect(inventoryOf(dir).allRecordPaths).toEqual([]);
    expect(upgrade(dir).allowStart).toBe(true);

    mkdirSync(join(dir, ROOT, "sub"));
    writeFileSync(join(dir, ROOT, "sub", `${GATE_RUN_TMP_PREFIX}nested`), "x");
    expect(inventoryOf(dir).allRecordPaths).toEqual([`${ROOT}/sub/${GATE_RUN_TMP_PREFIX}nested`]);
    expect(upgrade(dir).allowStart).toBe(false);
  });

  it("CANDIDATE-U-RSUPG-022: a .tmp-*.json file is an ordinary record and an unsupported one blocks", () => {
    const dir = consumerRoot();
    const name = `${GATE_RUN_TMP_PREFIX}abc.json`;
    writeFileSync(
      join(dir, ROOT, name),
      JSON.stringify({ schema_id: "gate-run-evidence", schema_revision: 2 }),
    );
    expect(inventoryOf(dir).records).toEqual([
      { path: `${ROOT}/${name}`, schema_id: "gate-run-evidence", schema_revision: 2 },
    ]);
    const decision = upgrade(dir);
    expect(decision.allowStart).toBe(false);
    expect(decision.findings.map((f) => f.reason)).toContain("version-not-readable");

    mkdirSync(join(dir, ROOT, "sub"));
    writeFileSync(
      join(dir, ROOT, "sub", name),
      JSON.stringify({ schema_id: "gate-run-evidence", schema_revision: 2 }),
    );
    expect(inventoryOf(dir).records).toHaveLength(2);
  });

  it("CANDIDATE-U-RSUPG-022: a .tmp- symlink is still counted", () => {
    const dir = consumerRoot();
    try {
      symlinkSync(join(dir, ROOT), join(dir, ROOT, `${GATE_RUN_TMP_PREFIX}link`), "junction");
    } catch {
      return; // symlink 作成権限が無い環境では対象外
    }
    expect(inventoryOf(dir).allRecordPaths).toContain(`${ROOT}/${GATE_RUN_TMP_PREFIX}link`);
  });
});

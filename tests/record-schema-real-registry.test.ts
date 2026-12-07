import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  requireRecordSchemaModule,
  type SchemaRegistry,
} from "./support/record-schema-compat-fixture.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const registryPath = "docs/governance/record-schema-registry.json";
const root = headSnapshotRoot();

function readRealRegistry(): SchemaRegistry {
  return JSON.parse(readFileSync(join(root, registryPath), "utf8")) as SchemaRegistry;
}

// origin/main の登録簿。基点に登録簿が無い (ref も file も無い) ときは契約どおり null。
function readBaseRegistry(): unknown {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    git("cat-file", "-e", `origin/main:${registryPath}`);
  } catch {
    return null;
  }
  return JSON.parse(git("show", `origin/main:${registryPath}`));
}

const exists = (path: string) => existsSync(join(root, path));

describe("record schema real registry", () => {
  describe("U-RECSCHEMA-024", () => {
    it("(a) the real registry is valid, (b) its bump from origin/main is allowed", async () => {
      const { validateSchemaRegistry, checkWritableBump } = await requireRecordSchemaModule();
      const real = readRealRegistry();
      expect(validateSchemaRegistry(real)).toEqual([]);
      expect(checkWritableBump(readBaseRegistry(), real, { exists })).toEqual([]);
    });

    it("(c) a writable_version bump without migration_ref is denied, even when families is empty", async () => {
      const { checkWritableBump } = await requireRecordSchemaModule();
      const real = readRealRegistry();
      const prev: SchemaRegistry = structuredClone(real);
      if (prev.families.length === 0) {
        prev.families.push({
          schema_id: "synthetic-family",
          readable_versions: [1],
          writable_version: 1,
          migration_ref: null,
        });
      }
      const next: SchemaRegistry = structuredClone(prev);
      const family = next.families[0];
      if (!family) throw new Error("family required");
      family.writable_version += 1;
      family.readable_versions = [...family.readable_versions, family.writable_version];
      family.migration_ref = null;
      expect(checkWritableBump(prev, next, { exists })).toEqual([
        {
          rule: "record-schema-bump-denied",
          subject: family.schema_id,
          reason: "migration-ref-absent",
        },
      ]);
    });
  });
});

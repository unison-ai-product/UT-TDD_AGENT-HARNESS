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

type GitRun = (...args: string[]) => string;

// origin/main の登録簿。基点に登録簿が無い (ref が無い、または ref に file が無い) ときだけ契約どおり null。
// それ以外の Git の失敗 (権限・破損・git 不在) は null にせず投げる。
function readBaseRegistryWith(git: GitRun): unknown {
  const ref = `origin/main:${registryPath}`;
  try {
    git("cat-file", "-e", ref);
  } catch (error) {
    const text = `${(error as { stderr?: unknown }).stderr ?? ""}${(error as Error).message ?? ""}`;
    if (
      /does not exist|exists on disk, but not in|Not a valid object name|bad object/i.test(text)
    ) {
      return null;
    }
    throw error;
  }
  return JSON.parse(git("show", ref));
}

function readBaseRegistry(): unknown {
  return readBaseRegistryWith((...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
  );
}

const exists = (path: string) => existsSync(join(root, path));

describe("record schema real registry", () => {
  describe("CANDIDATE-U-RECSCHEMA-024", () => {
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

  describe("base registry read narrowing", () => {
    const failure = (stderr: string) => () => {
      throw Object.assign(new Error("git failed"), { stderr });
    };

    it("a missing ref or a file absent from the base is the only case that maps to prev = null", () => {
      expect(
        readBaseRegistryWith(failure("fatal: path 'x' does not exist in 'origin/main'")),
      ).toBeNull();
      expect(
        readBaseRegistryWith(failure("fatal: Not a valid object name origin/main:x")),
      ).toBeNull();
    });

    it("any other Git failure is not treated as a missing base", () => {
      expect(() => readBaseRegistryWith(failure("fatal: unable to read tree"))).toThrow();
      expect(() => readBaseRegistryWith(failure("fatal: detected dubious ownership"))).toThrow();
    });
  });
});

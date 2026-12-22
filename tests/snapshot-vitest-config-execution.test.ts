import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildSnapshotVitestArgs } from "../scripts/run-vitest-snapshot.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTestTree(root);
});
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "snapshot-config-path-"));
  roots.push(root);
  return root;
};

describe("snapshot runner Vitest config execution arguments", () => {
  it("passes an explicit config path while preserving test and reporter arguments", () => {
    const root = fixture();
    writeFileSync(join(root, "vitest.config.ts"), "export default {};");
    expect(buildSnapshotVitestArgs(root, ["tests/a.test.ts", "--reporter=dot"])).toEqual([
      join("node_modules", "vitest", "vitest.mjs"),
      "run",
      "--config",
      join(root, "vitest.config.ts"),
      "tests/a.test.ts",
      "--reporter=dot",
    ]);
  });

  it("accepts the new-only config, identical coexisting configs, and rejects conflicts", () => {
    const newOnly = fixture();
    mkdirSync(join(newOnly, "dev"));
    writeFileSync(join(newOnly, "dev", "vitest.config.ts"), "export default {};\n");
    expect(buildSnapshotVitestArgs(newOnly, [])[3]).toBe(join(newOnly, "dev", "vitest.config.ts"));

    const identical = fixture();
    mkdirSync(join(identical, "dev"));
    writeFileSync(join(identical, "vitest.config.ts"), "export default {};\n");
    writeFileSync(join(identical, "dev", "vitest.config.ts"), "export default {};\n");
    expect(buildSnapshotVitestArgs(identical, [])[3]).toBe(join(identical, "vitest.config.ts"));

    const conflicting = fixture();
    mkdirSync(join(conflicting, "dev"));
    writeFileSync(join(conflicting, "vitest.config.ts"), "export default {};\n");
    writeFileSync(join(conflicting, "dev", "vitest.config.ts"), "export default { test: {} };\n");
    expect(() => buildSnapshotVitestArgs(conflicting, [])).toThrow("configs conflict");
  });

  it("rejects missing config before producing any Vitest invocation", () => {
    expect(() => buildSnapshotVitestArgs(fixture(), [])).toThrow("config is missing");
  });

  it("rejects every config override spelling, including -c=value", () => {
    const root = fixture();
    writeFileSync(join(root, "vitest.config.ts"), "export default {};");
    for (const args of [
      ["--config", "other.ts"],
      ["--config=other.ts"],
      ["-c", "other.ts"],
      ["-c=other.ts"],
    ]) {
      expect(() => buildSnapshotVitestArgs(root, args)).toThrow(
        "controlled by the snapshot runner",
      );
    }
  });
});

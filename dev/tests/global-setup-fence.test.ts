import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveNodeBinary } from "../scripts/run-vitest-snapshot.ts";
import { gitFixture } from "./support/runtime-hook-git-fixture.ts";

function runWorkspaceFenceProbe(mode: "control" | "violation") {
  const fixture = gitFixture();
  try {
    const executionRoot = fixture.repo;
    const fenceRoot = join(fixture.root, "fence");
    const headRoot = join(fixture.root, "head");
    for (const root of [executionRoot, fenceRoot, headRoot]) {
      mkdirSync(root, { recursive: true });
      fixture.init(root);
      writeFileSync(join(root, "tracked.txt"), "fixture\n");
      fixture.git(["add", "tracked.txt"], root);
      fixture.git(["commit", "--quiet", "-m", "fixture"], root);
    }

    const testFile = join(executionRoot, "workspace-fence-probe.test.mjs");
    const vitestModuleUrl = import.meta.resolve("vitest");
    const mutation =
      mode === "violation"
        ? `writeFileSync(${JSON.stringify(join(fenceRoot, "fence-trip.txt"))}, "probe\\n", { flag: "wx" });\n`
        : "";
    writeFileSync(
      testFile,
      `import { writeFileSync } from "node:fs";\n` +
        `import { it } from ${JSON.stringify(vitestModuleUrl)};\n` +
        `it("isolated ${mode} probe", () => {\n` +
        `  ${mutation}` +
        `  console.log("workspace fence probe ran: ${mode}");\n` +
        `});\n`,
    );
    const configFile = join(executionRoot, "vitest.config.mjs");
    writeFileSync(
      configFile,
      `export default { test: { include: ["workspace-fence-probe.test.mjs"], globalSetup: [${JSON.stringify(fileURLToPath(new URL("./global-setup.ts", import.meta.url)))}] } };\n`,
    );

    const result = spawnSync(
      resolveNodeBinary(),
      [join(process.cwd(), "node_modules", "vitest", "vitest.mjs"), "run", "--config", configFile],
      {
        cwd: executionRoot,
        encoding: "utf8",
        windowsHide: true,
        timeout: 180000,
        env: {
          ...fixture.env,
          TEMP: fixture.root,
          TMP: fixture.root,
          TMPDIR: fixture.root,
          UT_TDD_TEST_EXECUTION_ROOT: executionRoot,
          UT_TDD_TEST_FENCE_ROOT: fenceRoot,
          UT_TDD_HEAD_SNAPSHOT_ROOT: headRoot,
        },
      },
    );
    const leftovers = readdirSync(fixture.root).filter((entry) =>
      entry.startsWith("ut-tdd-shared-fixture-"),
    );
    return {
      status: result.status,
      output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
      error: result.error,
      leftovers,
    };
  } finally {
    fixture.cleanup();
  }
}

describe("global setup fence", () => {
  it("U-TESTHYGIENE-043: turns a sealed detached-reference teardown violation into a nonzero runner process", () => {
    // PLAN-L7-462 step 2: runner 実発火 oracle は node 直 spawn (bun/.cmd shell 経由なし)。
    const result = spawnSync(
      resolveNodeBinary(),
      ["dev/scripts/run-vitest-snapshot.ts", "dev/tests/fixtures/reference-fence-trip.test.ts"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        windowsHide: true,
        env: { ...process.env, UT_TDD_FENCE_TRIP: "1" },
      },
    );
    expect(result.status).toBe(1);
    expect(`${result.stdout}\n${result.stderr}`).toContain("test workspace fence violation");
  }, 180000); // 89s measured, #1063

  it("U-TESTHYGIENE-064: keeps a clean isolated global-setup run at zero and cleans its shared fixture", () => {
    const result = runWorkspaceFenceProbe("control");
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.output).toContain("workspace fence probe ran: control");
    expect(result.leftovers).toEqual([]);
  }, 180000);

  it("U-TESTHYGIENE-065: reports an isolated global-setup teardown fence violation as child failure", () => {
    const result = runWorkspaceFenceProbe("violation");
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.output).toContain("workspace fence probe ran: violation");
    expect(result.output).toContain("test workspace fence violation");
    expect(result.leftovers).toEqual([]);
  }, 180000);
});

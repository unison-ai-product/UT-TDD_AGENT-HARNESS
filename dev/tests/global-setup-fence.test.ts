import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveNodeBinary } from "../scripts/run-vitest-snapshot.ts";

function initGitFixture(root: string): void {
  mkdirSync(root, { recursive: true });
  execFileSync("git", ["init", "--quiet"], { cwd: root, windowsHide: true });
  execFileSync("git", ["config", "user.name", "UT-TDD test"], { cwd: root, windowsHide: true });
  execFileSync("git", ["config", "user.email", "ut-tdd-test@example.invalid"], {
    cwd: root,
    windowsHide: true,
  });
  writeFileSync(join(root, "tracked.txt"), "fixture\n");
  execFileSync("git", ["add", "tracked.txt"], { cwd: root, windowsHide: true });
  execFileSync("git", ["commit", "--quiet", "-m", "fixture"], { cwd: root, windowsHide: true });
}

function runWorkspaceFenceProbe(mode: "control" | "violation") {
  const tempRoot = mkdtempSync(join(tmpdir(), "ut-tdd-3015-"));
  try {
    const executionRoot = join(tempRoot, "execution");
    const fenceRoot = join(tempRoot, "fence");
    const headRoot = join(tempRoot, "head");
    initGitFixture(executionRoot);
    initGitFixture(fenceRoot);
    initGitFixture(headRoot);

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
          ...process.env,
          TEMP: tempRoot,
          TMP: tempRoot,
          TMPDIR: tempRoot,
          UT_TDD_TEST_EXECUTION_ROOT: executionRoot,
          UT_TDD_TEST_FENCE_ROOT: fenceRoot,
          UT_TDD_HEAD_SNAPSHOT_ROOT: headRoot,
        },
      },
    );
    const leftovers = readdirSync(tempRoot).filter((entry) =>
      entry.startsWith("ut-tdd-shared-fixture-"),
    );
    return {
      status: result.status,
      output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
      error: result.error,
      leftovers,
    };
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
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

  it.fails("U-TESTHYGIENE-065: reports an isolated global-setup teardown fence violation as child failure", () => {
    const result = runWorkspaceFenceProbe("violation");
    const exactViolationWasSwallowed =
      result.error === undefined &&
      result.status === 0 &&
      result.output.includes("workspace fence probe ran: violation") &&
      result.output.includes("test workspace fence violation") &&
      result.leftovers.length === 0;
    if (exactViolationWasSwallowed)
      throw new Error("Vitest child process swallowed its global-setup teardown fence violation");
  }, 180000);
});

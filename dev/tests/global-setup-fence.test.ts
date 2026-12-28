import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalPath, resolveNodeBinary } from "../scripts/run-vitest-snapshot.ts";

function runWorkspaceFenceProbe(mode: "control" | "violation") {
  const tempRoot = mkdtempSync(join(tmpdir(), "ut-tdd-3015-probe-"));
  try {
    const result = spawnSync(
      resolveNodeBinary(),
      ["dev/scripts/run-vitest-snapshot.ts", "dev/tests/fixtures/workspace-fence-probe.test.ts"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        windowsHide: true,
        timeout: 180000,
        env: {
          ...process.env,
          TEMP: tempRoot,
          TMP: tempRoot,
          TMPDIR: tempRoot,
          UT_TDD_SNAPSHOT_TIMING: "1",
          UT_TDD_WORKSPACE_FENCE_PROBE: mode,
        },
      },
    );
    const leftovers = readdirSync(tempRoot).filter((entry) =>
      /^ut-tdd-vitest-(?:head-|cache-)?/.test(entry),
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

  it("U-TESTHYGIENE-064: keeps a clean nested workspace-fence run at zero and cleans its runner roots", () => {
    const fenceRoot = process.env.UT_TDD_TEST_FENCE_ROOT;
    if (!fenceRoot) throw new Error("outer runner fence root is required");
    expect(canonicalPath(process.cwd())).not.toBe(canonicalPath(fenceRoot));

    const result = runWorkspaceFenceProbe("control");
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.output).toContain("workspace fence probe ran: control");
    expect(result.leftovers).toEqual([]);
  }, 180000);

  it.fails("U-TESTHYGIENE-065: reports a nested global-setup teardown fence violation as runner failure", () => {
    const fenceRoot = process.env.UT_TDD_TEST_FENCE_ROOT;
    if (!fenceRoot) throw new Error("outer runner fence root is required");
    expect(canonicalPath(process.cwd())).not.toBe(canonicalPath(fenceRoot));

    const result = runWorkspaceFenceProbe("violation");
    const exactViolationWasSwallowed =
      result.error === undefined &&
      result.status === 0 &&
      result.output.includes("workspace fence probe ran: violation") &&
      result.output.includes("test workspace fence violation") &&
      result.output.includes("snapshot-stage cleanup") &&
      result.leftovers.length === 0;
    if (exactViolationWasSwallowed)
      throw new Error("nested runner swallowed its global-setup teardown fence violation");
  }, 180000);
});

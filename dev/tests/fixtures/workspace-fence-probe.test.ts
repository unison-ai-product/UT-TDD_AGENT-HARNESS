import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";

const mode = process.env.UT_TDD_WORKSPACE_FENCE_PROBE;

describe.skipIf(mode !== "control" && mode !== "violation")("workspace fence probe", () => {
  it("runs the requested nested-runner probe", () => {
    const fenceRoot = process.env.UT_TDD_TEST_FENCE_ROOT;
    const executionRoot = process.env.UT_TDD_TEST_EXECUTION_ROOT;
    if (!fenceRoot || !executionRoot)
      throw new Error("workspace fence probe requires both runner roots");
    if (fenceRoot === executionRoot)
      throw new Error("workspace fence probe roots must be isolated");

    if (mode === "violation")
      writeFileSync(join(fenceRoot, "ut-tdd-3015-workspace-fence-trip.txt"), "probe\n", {
        flag: "wx",
      });
    process.stdout.write(`workspace fence probe ran: ${mode}\n`);
  });
});

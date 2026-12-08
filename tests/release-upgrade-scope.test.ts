/**
 * #2321: CANDIDATE-U-CIUPG-009 — PR の文書だけの変更で release-upgrade を省く判定 (fail-close)。
 * 契約: docs/design/harness/L6-function-design/release-harness-development.md §5.3、
 * docs/test-design/harness/L7-release-harness-development-test-design.md §5。
 * 期待値は literal で持つ。
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCleanDistributionPlan } from "../src/setup/distribution.ts";
import { selectPackBuildInputs } from "../src/setup/pack-build-inputs.ts";
import { RELEASE_UPGRADE_SKIP_PREFIXES, releaseUpgradeScope } from "../src/shared/change-lane.ts";
import { describe, expect, it } from "./support/hook-bounds.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const ROOT = headSnapshotRoot();
const pr = (changedFiles: readonly string[] | null) =>
  releaseUpgradeScope({ eventName: "pull_request", changedFiles });

describe("CANDIDATE-U-CIUPG-009: release-upgrade scope (fail-close)", () => {
  it("(a)(b) skips a PR that only changes non-shipped doc trees", () => {
    expect(
      pr(["docs/design/harness/L6-function-design/x.md", "docs/test-design/harness/y.md"]).run,
    ).toBe(false);
    expect(pr(["docs/plans/z.md", "docs/archive/w.md"]).run).toBe(false);
  });

  it("(c)-(g) runs when any path may reach the Pack, or the diff is empty or unknown", () => {
    const base = "docs/design/harness/L6-function-design/x.md";
    for (const other of [
      "docs/governance/vmodel-document-catalog.md",
      "docs/reference/pack-release-runbook.md",
      "docs/templates/vmodel/x.md",
      "docs/skills/x.md",
      "README.md",
      "docs/test-design/x.json",
      "src/cli.ts",
      ".github/workflows/release-upgrade.yml",
    ]) {
      expect(pr([base, other]).run, other).toBe(true);
    }
    expect(pr([]).run).toBe(true);
    expect(pr(null).run).toBe(true);
  });

  it("(h) never skips outside pull_request", () => {
    for (const eventName of ["push", "workflow_dispatch", ""]) {
      expect(
        releaseUpgradeScope({ eventName, changedFiles: ["docs/plans/z.md"] }).run,
        eventName,
      ).toBe(true);
    }
  });

  it("every skip prefix is outside the shipped Pack and the build inputs", () => {
    const samples = RELEASE_UPGRADE_SKIP_PREFIXES.map((prefix) => `${prefix}sample.md`);
    const plan = buildCleanDistributionPlan({ paths: samples });
    expect(plan.excludedPaths).toEqual([...samples].sort());
    const inputs = selectPackBuildInputs(samples);
    const selected = inputs.ok ? inputs.paths : [];
    expect(selected.filter((path) => samples.includes(path))).toEqual([]);
    expect(RELEASE_UPGRADE_SKIP_PREFIXES).toEqual([
      "docs/design/harness/",
      "docs/test-design/",
      "docs/plans/",
      "docs/handover/",
      "docs/archive/",
    ]);
  });

  it("the workflow pre-job script fails close when the diff cannot be resolved", () => {
    const dir = mkdtempSync(join(tmpdir(), "ru-scope-"));
    try {
      const output = join(dir, "out.txt");
      const result = spawnSync(
        process.execPath,
        [join(ROOT, "scripts/release-upgrade-scope.mjs")],
        {
          cwd: dir,
          encoding: "utf8",
          env: {
            ...process.env,
            GITHUB_OUTPUT: output,
            GITHUB_STEP_SUMMARY: "",
            SCOPE_EVENT_NAME: "pull_request",
            SCOPE_BASE_SHA: "0".repeat(40),
            SCOPE_HEAD_SHA: "1".repeat(40),
          },
        },
      );
      expect(result.status).toBe(0);
      expect(readFileSync(output, "utf8")).toBe("run=true\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import type { TestProject } from "vitest/node";
import { shouldPrebuildSharedFixtures } from "./support/shared-fixture-selection.ts";

function project(paths: readonly string[]): Pick<TestProject, "vitest"> {
  return {
    vitest: {
      state: { pathsSet: new Set(paths) },
    },
  } as Pick<TestProject, "vitest">;
}

describe("global setup shared fixture project selection", () => {
  it("uses the selected TestProject pathsSet", () => {
    expect(shouldPrebuildSharedFixtures(project(["tests/doctor.test.ts"]))).toBe(false);
    expect(shouldPrebuildSharedFixtures(project(["tests/shared-clean-pack.test.ts"]))).toBe(true);
    expect(
      shouldPrebuildSharedFixtures(
        project(["tests/doctor.test.ts", "tests/shared-clean-pack.test.ts"]),
      ),
    ).toBe(true);
    expect(shouldPrebuildSharedFixtures(project([]))).toBe(false);
  });

  it("does not use Vitest glob specifications in place of selected paths", () => {
    const projectWithGlobOnly = {
      vitest: {
        state: { pathsSet: new Set<string>() },
        globTestSpecifications: ["tests/shared-clean-pack.test.ts"],
      },
    } as unknown as Pick<TestProject, "vitest">;
    expect(shouldPrebuildSharedFixtures(projectWithGlobOnly)).toBe(false);
  });

  it("honors an explicit prebuild disable", () => {
    expect(
      shouldPrebuildSharedFixtures(project(["tests/shared-clean-pack.test.ts"]), {
        UT_TDD_SHARED_FIXTURE_PREBUILD: "0",
      }),
    ).toBe(false);
  });
});

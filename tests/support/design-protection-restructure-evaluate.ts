import { SystemGitCommandPort } from "../../src/github/git-diff.ts";
import type {
  CheckResult,
  MoveFixture,
  RestructureCodemodPort,
  RestructureMovePin,
} from "./design-protection-restructure-fixture.ts";
import { loadGate } from "./design-protection-restructure-gate.ts";

export function fixtureCodemod(
  fixture: MoveFixture,
  requests: unknown[] = [],
  report = fixture.report,
): RestructureCodemodPort {
  return {
    buildExpectedTree: (request) => {
      requests.push(request);
      return { ok: true, treeOid: fixture.expectedTree, report };
    },
  };
}

export async function evaluateMoveFixture(
  fixture: MoveFixture,
  headRef = fixture.head,
  requests: unknown[] = [],
  overrides: {
    baseRef?: string;
    paths?: { implementation: readonly string[]; protected: readonly string[] };
    pin?: RestructureMovePin | null;
    report?: MoveFixture["report"];
    codemodResult?: ReturnType<RestructureCodemodPort["buildExpectedTree"]>;
  } = {},
): Promise<CheckResult> {
  const codemod = fixtureCodemod(fixture, requests, overrides.report);
  return (await loadGate()).checkDesignProtection({
    baseRef: overrides.baseRef ?? fixture.base,
    headRef,
    git: new SystemGitCommandPort(fixture.root),
    paths: overrides.paths,
    pin:
      overrides.pin === undefined
        ? {
            moveTablePath: fixture.moveTablePath,
            moveTableSha256: fixture.moveTableSha256,
            handEditsPath: fixture.handEditsPath,
            handEditsSha256: fixture.handEditsSha256,
            codemodEntryPath: fixture.codemodEntryPath,
            resolutionsSha256: fixture.resolutionsSha256,
          }
        : overrides.pin,
    codemod: overrides.codemodResult
      ? {
          buildExpectedTree: (request) => {
            requests.push(request);
            return overrides.codemodResult as ReturnType<
              RestructureCodemodPort["buildExpectedTree"]
            >;
          },
        }
      : codemod,
  });
}

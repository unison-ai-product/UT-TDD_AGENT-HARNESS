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
    pin?: RestructureMovePin;
    report?: MoveFixture["report"];
    codemodResult?: ReturnType<RestructureCodemodPort["buildExpectedTree"]>;
  } = {},
): Promise<CheckResult> {
  const codemod = fixtureCodemod(fixture, requests, overrides.report);
  return (await loadGate()).checkDesignProtection({
    baseRef: fixture.base,
    headRef,
    git: new SystemGitCommandPort(fixture.root),
    pin: overrides.pin ?? {
      moveTablePath: fixture.moveTablePath,
      moveTableSha256: fixture.moveTableSha256,
      handEditsPath: fixture.handEditsPath,
      handEditsSha256: fixture.handEditsSha256,
      codemodEntryPath: fixture.codemodEntryPath,
      resolutionsSha256: fixture.resolutionsSha256,
    },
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

import { describe } from "vitest";
import { greenOracle } from "./support/red-pair.ts";
import {
  addSidecar,
  assertAdmitted,
  assertRejected,
  check6,
  checkReason,
  makeHead,
  makeReport,
  noOpSources,
  withScenario,
} from "./support/restructure-independent-check-red-helpers.ts";

const THIS_REPO = "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS";

describe("Issue #2238 independent Check 6 fail-closed review findings (PR #2546 r1)", () => {
  greenOracle(
    "CANDIDATE-U-RCODEMOD-2546a: a URL to this repo on a branch ref is a residual old path",
    (t) => {
      const link = `${THIS_REPO}/blob/main/tests/a.ts\n`;
      withScenario(
        (fixture) => {
          fixture.repo.git(["remote", "add", "origin", `${THIS_REPO}.git`]);
          addSidecar(fixture);
          const head = makeHead(fixture);
          const report = makeReport(fixture, head);
          const result = check6(t, fixture, head, report);
          t.expect(result.checks?.["8"]?.status).toBe("pass");
          t.expect(result.checks?.["6"]?.status).toBe("fail");
          checkReason(t, result, "6", "unpermitted_old_path_occurrence");

          const exempt = [
            `${THIS_REPO}/blob/${"a".repeat(40)}/tests/a.ts\n`,
            "https://github.com/other-owner/other-repo/blob/main/tests/a.ts\n",
          ];
          for (const text of exempt) {
            const files = { ...fixture.expectedFiles, "docs/links.md": { content: text } };
            const exemptHead = makeHead(fixture, files);
            assertAdmitted(t, check6(t, fixture, exemptHead, makeReport(fixture, exemptHead)));
          }
        },
        { "docs/links.md": { content: link } },
      );
    },
  );

  greenOracle(
    "CANDIDATE-U-RCODEMOD-2546b: a no-op remapped to another occurrence's HEAD offset is rejected",
    (t) => {
      withScenario(
        (fixture) => {
          addSidecar(fixture);
          const head = makeHead(fixture, {
            ...fixture.expectedFiles,
            "docs/paths.md": { content: "dev/tests tests\n" },
          });
          const forged = noOpSources(fixture, "docs/paths.md", "tests")
            .slice(0, 1)
            .map((source) => ({ ...source, headOffset: 10 }));
          const attack = makeReport(fixture, head, forged, { rewrittenFileCount: 1 });
          assertRejected(t, check6(t, fixture, head, attack), "no_op_head_mapping_not_one_to_one");

          const genuine = noOpSources(fixture, "docs/paths.md", "tests")
            .slice(1)
            .map((source) => ({ ...source, headOffset: 10 }));
          const control = makeReport(fixture, head, genuine, { rewrittenFileCount: 1 });
          assertAdmitted(t, check6(t, fixture, head, control));
        },
        { "docs/paths.md": { content: "tests tests\n" } },
      );
    },
  );
});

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
  greenOracle("CANDIDATE-U-RCODEMOD-2546a: only a full SHA pins same-repo URL references", (t) => {
    const link = `${THIS_REPO}/blob/main/tests/a.ts\n`;
    withScenario(
      (fixture) => {
        addSidecar(fixture);
        const head = makeHead(fixture);
        const report = makeReport(fixture, head);
        const result = check6(t, fixture, head, report);
        t.expect(result.checks?.["8"]?.status).toBe("pass");
        t.expect(result.checks?.["6"]?.status).toBe("fail");
        checkReason(t, result, "6", "unpermitted_old_path_occurrence");

        const exempt = [
          `${THIS_REPO}/blob/${"a".repeat(40)}/tests/a.ts\n`,
          `${THIS_REPO}/tree/${"A".repeat(40)}/tests/a.ts\n`,
          `https://raw.githubusercontent.com/unison-ai-product/UT-TDD_AGENT-HARNESS/${"b".repeat(40)}/tests/a.ts\n`,
          "https://github.com/other-owner/other-repo/blob/main/tests/a.ts\n",
          "https://github.com/other-owner/other-repo/unknown/branch/tests/a.ts\n",
        ];
        for (const text of exempt) {
          const files = { ...fixture.expectedFiles, "docs/links.md": { content: text } };
          const exemptHead = makeHead(fixture, files);
          assertAdmitted(t, check6(t, fixture, exemptHead, makeReport(fixture, exemptHead)));
        }

        const mutable = [
          `${THIS_REPO}/blob/feature-x/tests/a.ts`,
          `${THIS_REPO}/tree/main/tests/a.ts`,
          `${THIS_REPO}/blob/main/docs/tests/a.ts`,
          `${THIS_REPO}/raw/v1.2/tests/a.ts`,
          `${THIS_REPO}/blame/abcdef0/tests/a.ts`,
          `${THIS_REPO}/commits/release-branch/tests/a.ts`,
          `https://raw.githubusercontent.com/unison-ai-product/UT-TDD_AGENT-HARNESS/main/tests/a.ts`,
          `https://raw.githubusercontent.com/unison-ai-product/UT-TDD_AGENT-HARNESS/abcdef0/tests/a.ts`,
        ];
        for (const text of mutable) {
          withScenario(
            (candidate) => {
              addSidecar(candidate);
              const candidateHead = makeHead(candidate);
              const result = check6(
                t,
                candidate,
                candidateHead,
                makeReport(candidate, candidateHead),
              );
              t.expect(result.checks?.["8"]?.status).toBe("pass");
              t.expect(result.checks?.["6"]?.status).toBe("fail");
              checkReason(t, result, "6", "unpermitted_old_path_occurrence");
            },
            { "docs/links.md": { content: `${text}\n` } },
          );
        }

        for (const text of [
          `${THIS_REPO}/edit/main/tests/a.ts`,
          `${THIS_REPO}/blob/tests/a.ts`,
          `${THIS_REPO.replace("github.com", "github.com:443")}/blob/main/tests/a.ts`,
          `${THIS_REPO.replace("https://", "https://user@")}/blob/main/tests/a.ts`,
          "https://raw.githubusercontent.com/unison-ai-product/UT-TDD_AGENT-HARNESS/tests/a.ts",
        ]) {
          withScenario(
            (candidate) => {
              addSidecar(candidate);
              const candidateHead = makeHead(candidate);
              const result = check6(
                t,
                candidate,
                candidateHead,
                makeReport(candidate, candidateHead),
              );
              t.expect(result.checks?.["8"]?.status).toBe("pass");
              t.expect(result.checks?.["6"]?.status).toBe("fail");
              checkReason(t, result, "6", "url_occurrence_unresolved");
              t.expect(result.checks?.["6"]?.reasons).not.toContain(
                "unpermitted_old_path_occurrence",
              );
            },
            { "docs/links.md": { content: `${text}\n` } },
          );
        }

        const nonPath = [
          `${THIS_REPO}/blob/main/README.md?target=tests/a.ts`,
          `${THIS_REPO}/blob/main/README.md#tests/a.ts`,
        ];
        for (const text of nonPath) {
          const files = { ...fixture.expectedFiles, "docs/links.md": { content: `${text}\n` } };
          const nonPathHead = makeHead(fixture, files);
          assertAdmitted(t, check6(t, fixture, nonPathHead, makeReport(fixture, nonPathHead)));
        }
      },
      { "docs/links.md": { content: link } },
    );
  });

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

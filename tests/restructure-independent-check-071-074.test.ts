import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe } from "vitest";
import { treeMap } from "../src/restructure/independent-check-inputs.ts";
import { scanHead } from "../src/restructure/independent-head-scan.ts";
import { FAIL_CLOSED_URLS, scanOldPaths } from "../src/restructure/independent-raw-scan.ts";
import { greenOracle } from "./support/red-pair.ts";
import { rehashContractClass, sha256 } from "./support/restructure-check-report-fixture.ts";
import {
  addSidecar,
  assertAdmitted,
  assertRejected,
  check6,
  checkReason,
  cloneReport,
  contractRows,
  fixtureFiles,
  makeHead,
  makeReport,
  makeScenario,
  noOpFiles,
  noOpSources,
  withScenario,
} from "./support/restructure-independent-check-red-helpers.ts";
import { GitRepo, type Move, scenario } from "./support/restructure-tree-hash-fixture.ts";

type RootBindingProbe = [boolean, boolean, boolean, boolean, boolean];

function rootBindingProbe(
  root: string,
  expectedHead: string,
  expectedTree: string,
): RootBindingProbe {
  const script = `
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
const input = JSON.parse(readFileSync(0, "utf8"));
const canonicalize = (path) => realpathSync(path).replaceAll("\\\\", "/").replace(/\\/$/, "");
const git = (args) => { try { return execFileSync("git", ["-C", input.root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim(); } catch { return null; } };
const root = canonicalize(input.root);
const top = git(["rev-parse", "--show-toplevel"]);
const canonicalTop = top === null ? null : canonicalize(top);
process.stdout.write(JSON.stringify([top !== null, canonicalTop === root, canonicalTop !== null && canonicalTop.toLowerCase() === root.toLowerCase(), git(["rev-parse", "HEAD"]) === input.expectedHead, git(["rev-parse", "HEAD^{tree}"]) === input.expectedTree]));
`;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: root,
    input: JSON.stringify({ root, expectedHead, expectedTree }),
    encoding: "utf8",
    windowsHide: true,
  });
  return JSON.parse(output) as RootBindingProbe;
}

describe("Issue #2238 independent Check 6 public contract", () => {
  greenOracle(
    "CANDIDATE-U-RCODEMOD-071: count full relative paths and bind absolute paths to the trusted root",
    (t) => {
      const repo = GitRepo.init();
      const canonicalRoot = realpathSync(repo.dir).replaceAll("\\", "/").replace(/\/$/, "");
      const rooted = `${canonicalRoot}/tests/a.test.ts`;
      const files = fixtureFiles({
        ...noOpFiles,
        "docs/rooted-paths.md": { content: `${rooted}\n` },
      });
      const fixture = scenario({
        repo,
        files,
        moves: [{ from: "tests", to: "dev/tests", kind: "dir" }],
        rewrites: {},
      });
      try {
        addSidecar(fixture);
        const head = makeHead(fixture);
        fixture.repo.git(["checkout", "--detach", head]);
        if (fixture.repo.git(["rev-parse", "HEAD"]) !== head)
          throw new Error("checkout is not exact H");
        const sources = [
          ...noOpSources(fixture, "tests/a.test.ts", "tests/a.test.ts"),
          ...noOpSources(fixture, "docs/paths.md", "tests/a.test.ts"),
          {
            file: "docs/rooted-paths.md",
            offset: Buffer.byteLength(canonicalRoot) + 1,
            text: "tests/a.test.ts",
          },
        ];
        const report = makeReport(fixture, head, sources);
        const result = check6(t, fixture, head, report, { trustedRepoRoot: { path: repo.dir } });
        const rootMismatch = result.checks?.["6"]?.reasons?.includes(
          "trusted_root_identity_mismatch",
        );
        if (rootMismatch)
          throw new Error(
            `071 exact-root binding mismatch; child process root predicates: ${JSON.stringify(rootBindingProbe(repo.dir, head, repo.git(["rev-parse", `${head}^{tree}`])))}`,
          );
        assertAdmitted(t, result);
        const evidence = result.checks?.["6"]?.evidence;
        const rootDigest = sha256(canonicalRoot);
        t.expect(evidence).toMatchObject({
          head_commit: head,
          head_tree: repo.git(["rev-parse", `${head}^{tree}`]),
          trusted_root_sha256: rootDigest,
        });
        t.expect(JSON.stringify(evidence)).not.toContain(canonicalRoot);
        t.expect(isAbsolute(repo.dir)).toBe(true);

        const cloneRepo = GitRepo.init();
        try {
          const cloneFixture = scenario({
            repo: cloneRepo,
            files,
            moves: [{ from: "tests", to: "dev/tests", kind: "dir" }],
            rewrites: {},
          });
          addSidecar(cloneFixture);
          const cloneHead = makeHead(cloneFixture);
          if (cloneFixture.base !== fixture.base || cloneHead !== head) {
            throw new Error(
              "same-content clone fixture must reproduce the exact commit/tree objects",
            );
          }
          cloneRepo.git(["checkout", "--detach", cloneHead]);
          const cloneResult = check6(t, fixture, head, report, {
            trustedRepoRoot: { path: cloneRepo.dir },
          });
          t.expect(cloneResult.checks?.["8"]?.status).toBe("pass");
          t.expect(cloneResult.checks?.["6"]?.status).toBe("fail");
          checkReason(t, cloneResult, "6", "absolute_path_unresolved");
          t.expect(
            (cloneResult.checks?.["6"]?.evidence as Record<string, unknown>)?.trusted_root_sha256,
          ).not.toBe(rootDigest);
        } finally {
          cloneRepo.cleanup();
        }

        const noRoot = check6(t, fixture, head, report);
        t.expect(noRoot.checks?.["8"]?.status).toBe("pass");
        t.expect(noRoot.checks?.["6"]?.status).toBe("fail");
        checkReason(t, noRoot, "6", "absolute_path_unresolved");

        const alternateHead = repo.commit(
          repo.git(["rev-parse", `${head}^{tree}`]),
          [fixture.base],
          "different commit same tree",
        );
        repo.git(["checkout", "--detach", alternateHead]);
        const wrongRootHead = check6(t, fixture, head, report, {
          trustedRepoRoot: { path: repo.dir },
        });
        t.expect(wrongRootHead.checks?.["6"]?.status).toBe("fail");
        checkReason(t, wrongRootHead, "6", "trusted_root_identity_mismatch");
      } finally {
        fixture.repo.cleanup();
      }
    },
  );

  greenOracle(
    "CANDIDATE-U-RCODEMOD-086: a candidate under a confusable root prefix fails closed",
    (t) => {
      const repo = GitRepo.init();
      const canonicalRoot = realpathSync(repo.dir).replaceAll("\\", "/").replace(/\/$/, "");
      const confusableRootCandidate = `${canonicalRoot}2/tests/a.test.ts`;
      t.expect(
        scanOldPaths(
          Buffer.from(`${canonicalRoot}/unrelated/a.test.ts`),
          [{ from: "tests/a.test.ts", to: "dev/tests/a.test.ts", kind: "file" }],
          FAIL_CLOSED_URLS,
        ),
      ).toEqual([]);
      const fixture = scenario({
        repo,
        files: fixtureFiles({
          ...noOpFiles,
          "docs/rooted-paths.md": { content: `${confusableRootCandidate}\n` },
        }),
        moves: [{ from: "tests", to: "dev/tests", kind: "dir" }],
        rewrites: {},
      });
      try {
        addSidecar(fixture);
        const head = makeHead(fixture);
        repo.git(["checkout", "--detach", head]);
        if (repo.git(["rev-parse", "HEAD"]) !== head) throw new Error("checkout is not exact H");
        const report = makeReport(fixture, head);
        const result = check6(t, fixture, head, report, {
          trustedRepoRoot: { path: repo.dir },
        });
        const rootMismatch = result.checks?.["6"]?.reasons?.includes(
          "trusted_root_identity_mismatch",
        );
        if (rootMismatch)
          throw new Error(
            `086 exact-root binding mismatch; child process root predicates: ${JSON.stringify(rootBindingProbe(repo.dir, head, repo.git(["rev-parse", `${head}^{tree}`])))}`,
          );

        t.expect(result.checks?.["8"]?.status).toBe("pass");
        t.expect(result.checks?.["6"]?.status).toBe("fail");
        checkReason(t, result, "6", "absolute_path_unresolved");

        const wrongRootHead = repo.commit(
          repo.git(["rev-parse", `${head}^{tree}`]),
          [fixture.base],
          "different commit same tree",
        );
        repo.git(["checkout", "--detach", wrongRootHead]);
        const wrongRootResult = check6(t, fixture, head, report, {
          trustedRepoRoot: { path: repo.dir },
        });
        t.expect(wrongRootResult.checks?.["6"]?.status).toBe("fail");
        checkReason(t, wrongRootResult, "6", "trusted_root_identity_mismatch");
      } finally {
        repo.cleanup();
      }

      const driveRepo = GitRepo.init();
      const driveFixture = scenario({
        repo: driveRepo,
        files: fixtureFiles({
          ...noOpFiles,
          "docs/drive-root.md": { content: "C:/tests/a.test.ts\n" },
        }),
        moves: [{ from: "tests", to: "dev/tests", kind: "dir" }],
        rewrites: {},
      });
      try {
        addSidecar(driveFixture);
        const head = makeHead(driveFixture);
        const baseTree = treeMap(driveRepo.dir, driveFixture.base);
        const headTree = treeMap(driveRepo.dir, head);
        if (!baseTree || !headTree) throw new Error("drive-root fixture tree is unavailable");
        const result = scanHead({
          dir: driveRepo.dir,
          admitted: {
            urls: FAIL_CLOSED_URLS,
            moves: [{ from: "tests", to: "dev/tests", kind: "dir" }],
            noOps: [],
            mPaths: [],
            resolution: { status: "empty", path: "", sha256: "", rows: [] },
          },
          t0: baseTree,
          source: baseTree,
          head: headTree,
          rootCanonical: "C:/",
        });
        t.expect([...result.reasons]).toContain("unpermitted_old_path_occurrence");
        t.expect([...result.reasons]).not.toContain("absolute_path_unresolved");
      } finally {
        driveRepo.cleanup();
      }
    },
  );

  greenOracle(
    "CANDIDATE-U-RCODEMOD-072: allow only an exact HEAD no-op span admitted by Check 8",
    (t) => {
      const source = "tests/prefix.ts\n// keep tests/a.test.ts as prose\n";
      const target = "dev/tests/prefix.ts\n// keep tests/a.test.ts as prose\n";
      withScenario(
        (fixture) => {
          addSidecar(fixture);
          const head = makeHead(fixture);
          const sourceOffset = Buffer.byteLength(
            source.slice(0, source.indexOf("tests/a.test.ts")),
          );
          const headOffset = Buffer.byteLength(target.slice(0, target.indexOf("tests/a.test.ts")));
          if (sourceOffset === headOffset)
            throw new Error("preceding replacement must shift the no-op span");
          const report = makeReport(
            fixture,
            head,
            [
              {
                file: "tests/a.test.ts",
                offset: sourceOffset,
                text: "tests/a.test.ts",
                headOffset,
              },
            ],
            { rewrittenFileCount: 1 },
          );
          const result = check6(t, fixture, head, report);
          assertAdmitted(t, result);
          t.expect(contractRows(report)[0]).toMatchObject({
            head_offset: headOffset,
            head_end: headOffset + Buffer.byteLength("tests/a.test.ts"),
          });
          t.expect(JSON.stringify(result.checks?.["6"]?.evidence)).toContain("head_offset");
        },
        {
          "tests/a.test.ts": { content: source },
          "docs/paths.md": { content: "destination suffix dev/tests/a.test.ts is not a hit\n" },
        },
        { "dev/tests/a.test.ts": target },
      );
    },
  );

  greenOracle(
    "CANDIDATE-U-RCODEMOD-073: isolate no-op span, mapping, class, and schema failures",
    (t) => {
      const singleFiles = { "docs/paths.md": { content: "tests/a.test.ts\n" } };
      withScenario((fixture) => {
        addSidecar(fixture);
        const head = makeHead(fixture);
        const source = noOpSources(fixture, "docs/paths.md", "tests/a.test.ts");
        const good = makeReport(fixture, head, source);

        const shifted = cloneReport(good);
        const shiftedEntry = contractRows(shifted)[0] as Record<string, unknown>;
        shiftedEntry.head_offset = Number(shiftedEntry.head_offset) + 1;
        shiftedEntry.head_end = Number(shiftedEntry.head_end) + 1;
        rehashContractClass(shifted, "prose_bare");
        const shiftedResult = check6(t, fixture, head, shifted);
        assertRejected(t, shiftedResult, "no_op_head_span_bytes_mismatch");

        const alternateFiles = {
          ...fixture.expectedFiles,
          "docs/other.md": { content: "tests/a.test.ts\n" },
          "docs/paths.md": { content: "dev/tests/a.test.ts\n" },
        };
        const alternateHead = makeHead(fixture, alternateFiles);
        const firstSource = source[0];
        if (!firstSource) throw new Error("072 source occurrence is missing");
        const reassigned = makeReport(
          fixture,
          alternateHead,
          [{ ...firstSource, headFile: "docs/other.md", headOffset: 0 }],
          { rewrittenFileCount: 1 },
        );
        const reassignedResult = check6(t, fixture, alternateHead, reassigned);
        assertRejected(t, reassignedResult, "no_op_head_file_mismatch");

        const widenedFiles = { "docs/paths.md": { content: "tests/a.test.ts \n" } };
        const widenedFixture = makeScenario(widenedFiles);
        try {
          addSidecar(widenedFixture);
          const widenedHead = makeHead(widenedFixture);
          const widenedSource = noOpSources(widenedFixture, "docs/paths.md", "tests/a.test.ts ");
          const widenedReport = makeReport(widenedFixture, widenedHead, widenedSource);
          const widenedResult = check6(t, widenedFixture, widenedHead, widenedReport);
          t.expect(widenedResult.checks?.["8"]?.status).toBe("pass");
          t.expect(widenedResult.checks?.["6"]?.status).toBe("fail");
          checkReason(t, widenedResult, "6", "no_op_span_not_raw_path_occurrence");
        } finally {
          widenedFixture.repo.cleanup();
        }

        const duplicateFixture = makeScenario({
          "docs/paths.md": { content: "tests/a.test.ts; tests/a.test.ts\n" },
        });
        try {
          addSidecar(duplicateFixture);
          const duplicateHead = makeHead(duplicateFixture);
          const duplicateSources = noOpSources(
            duplicateFixture,
            "docs/paths.md",
            "tests/a.test.ts",
          );
          const duplicate = makeReport(duplicateFixture, duplicateHead, duplicateSources);
          const duplicateEntry = contractRows(duplicate)[1] as Record<string, unknown>;
          duplicateEntry.head_offset = contractRows(duplicate)[0]?.head_offset;
          duplicateEntry.head_end =
            Number(duplicateEntry.head_offset) + Buffer.byteLength("tests/a.test.ts");
          rehashContractClass(duplicate, "prose_bare");
          const duplicateResult = check6(t, duplicateFixture, duplicateHead, duplicate);
          assertRejected(t, duplicateResult, "no_op_head_mapping_not_one_to_one");

          const omitted = makeReport(duplicateFixture, duplicateHead, duplicateSources.slice(0, 1));
          const omittedResult = check6(t, duplicateFixture, duplicateHead, omitted);
          t.expect(omittedResult.checks?.["8"]?.status).toBe("pass");
          t.expect(omittedResult.checks?.["6"]?.status).toBe("fail");
          checkReason(t, omittedResult, "6", "unpermitted_old_path_occurrence");
        } finally {
          duplicateFixture.repo.cleanup();
        }

        const wrongClass = cloneReport(good);
        (contractRows(wrongClass)[0] as Record<string, unknown>).class = "join_anchored";
        rehashContractClass(wrongClass, "prose_bare");
        assertRejected(t, check6(t, fixture, head, wrongClass), "no_op_class_invalid");

        const missingKey = cloneReport(good);
        delete missingKey.counts;
        const missingResult = check6(t, fixture, head, missingKey);
        assertRejected(t, missingResult, "report_unreadable");
        t.expect(missingResult.checks?.["8"]?.reasons).not.toContain(
          "report_input_identity_mismatch",
        );

        const unknownKey = cloneReport(good);
        unknownKey.unrecognized = true;
        const unknownResult = check6(t, fixture, head, unknownKey);
        assertRejected(t, unknownResult, "report_unreadable");
        t.expect(unknownResult.checks?.["8"]?.reasons).not.toContain(
          "report_input_identity_mismatch",
        );
      }, singleFiles);
    },
  );

  greenOracle(
    "CANDIDATE-U-RCODEMOD-074: a fixed ref does not cover a bare old path on the same line",
    (t) => {
      const path = "docs/templates/prompts/a.md";
      const text = `https://github.com/unison-ai-product/ut-tdd_agent-harness/blob/${"a".repeat(40)}/${path} and ${path}\n`;
      const input = fixtureFiles({
        [path]: { content: "prompt\n" },
        "docs/readme.md": { content: text },
        "docs/x.md": { content: "xdocs/templates/prompts/a.md\n" },
        "docs/y.md": { content: "docs/templates/promptsx/a.md\n" },
      });
      const moves: Move[] = [
        { from: "docs/templates/prompts", to: "dev/docs/templates/prompts", kind: "dir" },
      ];
      const fixture = scenario({
        files: input,
        moves,
        rewrites: { "docs/readme.md": text.replace(` and ${path}`, ` and dev/${path}`) },
      });
      try {
        addSidecar(fixture);
        const head = makeHead(fixture);
        const report = makeReport(fixture, head, [], { rewrittenFileCount: 1 });
        assertAdmitted(t, check6(t, fixture, head, report));
        const residualFiles = { ...fixture.expectedFiles, "docs/readme.md": { content: text } };
        const residualHead = makeHead(fixture, residualFiles);
        const residualReport = makeReport(fixture, residualHead);
        const residual = check6(t, fixture, residualHead, residualReport);
        t.expect(residual.checks?.["8"]?.status).toBe("pass");
        t.expect(residual.checks?.["6"]?.status).toBe("fail");
        checkReason(t, residual, "6", "unpermitted_old_path_occurrence");
      } finally {
        fixture.repo.cleanup();
      }
    },
  );
});

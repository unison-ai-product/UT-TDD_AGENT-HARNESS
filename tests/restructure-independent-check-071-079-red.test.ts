import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe } from "vitest";
import { type RedContext, redWithPreparationPair } from "./support/red-pair.ts";
import { makeKeepLineageFixture } from "./support/restructure-independent-check-075-076-fixture.ts";
import {
  type Files,
  type Move,
  type Scenario,
  scenario,
} from "./support/restructure-tree-hash-fixture.ts";

// The Check 6 implementation is intentionally loaded lazily: this Candidate Red
// remains typecheckable before the public checker exists.
const checkerModule = "../src/restructure/independent-reference-check.ts";
type Check = (input: Record<string, unknown>) => unknown;
const loaded = await import(/* @vite-ignore */ checkerModule).then(
  (module) => module as Record<string, Check>,
  () => null,
);

function makeScenario(files: Files, rewrites: Record<string, string> = {}): Scenario {
  return scenario({ files, moves: [{ from: "tests", to: "dev/tests", kind: "dir" }], rewrites });
}

function check6(
  t: RedContext,
  s: Pick<Scenario, "repo" | "base" | "codemodCommit">,
  head: string,
  extra: Record<string, unknown> = {},
) {
  if (t.mode === "pair") return {};
  const fn = loaded?.checkPostMoveReferences;
  if (typeof fn !== "function") {
    throw new Error(
      "not implemented: src/restructure/independent-reference-check.ts#checkPostMoveReferences",
    );
  }
  return fn({ baseCommit: s.base, codemodCommit: s.codemodCommit, head, ...extra }) as {
    checks?: Record<string, { status?: string }>;
    evidence?: unknown;
    status?: string;
  };
}

function withScenario(
  body: (s: Scenario) => void,
  files: Files,
  rewrites?: Record<string, string>,
): void {
  const s = makeScenario(files, rewrites);
  try {
    body(s);
  } finally {
    s.repo.cleanup();
  }
}

const noOpFiles: Files = {
  "tests/a.test.ts": {
    content: "// tests/a.test.ts\n// keep tests/a.test.ts as prose\n",
  },
  "testsExtra/a.test.ts": { content: "testsExtra/a.test.ts\n" },
  "x/tests/a.test.ts": { content: "x/tests/a.test.ts\n" },
  "docs/paths.md": { content: "tests/a.test.ts\n" },
};

describe("Issue #2238 independent Check 6 public contract (Red)", () => {
  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-071: count full relative paths only and bind absolute paths to the trusted root",
    (t) => {
      withScenario((s) => {
        const head = s.head();
        s.repo.git(["checkout", "--detach", head]);
        const canonicalRoot = realpathSync(s.repo.dir).replaceAll("\\", "/").replace(/\/$/, "");
        const rootDigest = createHash("sha256").update(canonicalRoot, "utf8").digest("hex");
        const checkedOutHead = s.repo.git(["rev-parse", "HEAD"]);
        const headTree = s.repo.git(["rev-parse", "HEAD^{tree}"]);
        if (checkedOutHead !== head) throw new Error("fixture checkout is not the exact head");
        const result = check6(t, s, head, { trustedRepoRoot: { path: s.repo.dir } });
        const serialized = JSON.stringify(result);
        t.expect(serialized).toContain(rootDigest);
        t.expect(serialized).toContain(head);
        t.expect(serialized).toContain(headTree);
        t.expect(isAbsolute(s.repo.dir)).toBe(true);
        t.expect(serialized.includes(canonicalRoot)).toBe(false);
      }, noOpFiles);
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-072: allow only an exact HEAD no-op span validated by Check 8",
    (t) => {
      withScenario((s) => {
        const head = s.head();
        const result = check6(t, s, head);
        t.expect(result.checks?.["6"]?.status).toBe("pass");
        t.expect(JSON.stringify(result.evidence)).toContain("head_offset");
      }, noOpFiles);
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-073: reject shifted, widened, duplicated, and non-no-op no-op spans",
    (t) => {
      withScenario((s) => {
        const head = s.head();
        for (const mutation of [
          { head_offset: 1 },
          { head_blob: "0".repeat(40) },
          { text: "tests/a.test.ts adjacent" },
          { class: "join_anchored" },
        ]) {
          const result = check6(t, s, head, { reportMutation: mutation });
          t.expect(result.checks?.["6"]?.status).toBe("fail");
        }
      }, noOpFiles);
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-074: inspect a bare old path even beside a fixed-ref path on the same line",
    (t) => {
      const path = "docs/templates/prompts/a.md";
      const text = `https://example.invalid/blob/${"a".repeat(40)}/${path} and ${path}\n`;
      const input: Files = {
        [path]: { content: "prompt\n" },
        "docs/readme.md": { content: text },
        "docs/x.md": { content: "xdocs/templates/prompts/a.md\n" },
        "docs/y.md": { content: "docs/templates/promptsx/a.md\n" },
      };
      const mv: Move[] = [
        { from: "docs/templates/prompts", to: "dev/docs/templates/prompts", kind: "dir" },
      ];
      const s = scenario({
        files: input,
        moves: mv,
        rewrites: { "docs/readme.md": text.replace(` and ${path}`, ` and dev/${path}`) },
      });
      try {
        const head = s.head();
        const result = check6(t, s, head);
        t.expect(result.checks?.["6"]?.status).toBe("pass");
        const residual = check6(
          t,
          s,
          s.head((files) => {
            files["docs/readme.md"] = { content: text };
          }),
        );
        t.expect(residual.checks?.["6"]?.status).toBe("fail");
      } finally {
        s.repo.cleanup();
      }
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-075: bind keep to the effective-tree occurrence and preserve moved exclusion lineage",
    (t) => {
      const s = makeKeepLineageFixture();
      try {
        const t0Source = String(s.files["docs/readers/ref.md"]?.content);
        const t0PrimeSource = s.repo.git(["show", `${s.effectiveTree}:docs/readers/ref.md`]);
        if (t0Source === t0PrimeSource) throw new Error("B must shift the keep occurrence in T0′");
        if (s.keepOffset === Buffer.byteLength(t0Source.slice(0, t0Source.indexOf(s.keepText))))
          throw new Error("T0 and T0′ keep offsets must differ");
        if (s.repo.git(["rev-parse", `${s.head}^`]) !== s.base)
          throw new Error("H must have logical base T0 as its parent");
        if (s.repo.git(["rev-parse", `${s.codemodCommit}^`]) !== s.bCommit)
          throw new Error("C must follow trusted B");
        if (s.repo.git(["rev-parse", `${s.bCommit}^{tree}`]) !== s.effectiveTree)
          throw new Error("T0′ must be the tree produced by B");
        const t0Archive = s.repo.ls(s.base)["docs/archive/plans/old.md"];
        const bArchive = s.repo.ls(s.bCommit)["docs/archive/plans/old.md"];
        const headArchive = s.repo.ls(s.head)["dev/docs/archive/plans/old.md"];
        if (
          t0Archive?.mode !== bArchive?.mode ||
          t0Archive?.sha !== bArchive?.sha ||
          t0Archive?.mode !== headArchive?.mode ||
          t0Archive?.sha !== headArchive?.sha
        ) {
          throw new Error("the moved excluded blob must preserve path lineage and mode");
        }
        if (
          s.headFiles["dev/docs/archive/plans/old.md"]?.content !==
          s.files["docs/archive/plans/old.md"]?.content
        ) {
          throw new Error("the moved excluded blob must preserve its lineage");
        }
        const result = check6(t, s, s.head);
        t.expect(result.checks?.["6"]?.status).toBe("pass");
        const evidence = JSON.stringify(result.evidence);
        t.expect(evidence).toContain(s.base);
        t.expect(evidence).toContain(s.effectiveTree);
        t.expect(evidence).toContain(s.codemodCommit);
        t.expect(evidence).toContain(s.head);
        t.expect(evidence).toContain(s.effectiveBlob);
        t.expect(evidence).toContain(s.bCommit);
        t.expect(evidence).toContain("docs/readers/ref.md");
        t.expect(evidence).toContain("dev/docs/readers/ref.md");
        t.expect(evidence).toContain(String(s.keepOffset));
        t.expect(evidence).toContain("dev/docs/archive/plans/old.md");

        const negativeFiles = {
          ...s.headFiles,
          "dev/docs/archive/plans/new.md": { content: "docs/archive/plans/old.md\n" },
        };
        const negativeHead = s.repo.commit(
          s.repo.tree(negativeFiles),
          [s.base],
          "new file is not excluded lineage",
        );
        t.expect(check6(t, s, negativeHead).checks?.["6"]?.status).toBe("fail");
      } finally {
        s.repo.cleanup();
      }
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-076: apply one exact keep to one of two identical occurrences",
    (t) => {
      const s = makeKeepLineageFixture(true);
      try {
        t.expect(check6(t, s, s.head).checks?.["6"]?.status).toBe("pass");
        const bothFiles = {
          ...s.headFiles,
          "dev/docs/readers/ref.md": {
            content: `B changed the prefix\nkeep ${s.keepText}; ${s.keepText}\n`,
          },
        };
        const bothHead = s.repo.commit(
          s.repo.tree(bothFiles),
          [s.base],
          "both duplicate occurrences remain",
        );
        t.expect(check6(t, s, bothHead).checks?.["6"]?.status).toBe("fail");
      } finally {
        s.repo.cleanup();
      }
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-077: reject a no-op HEAD coordinate reassigned to another file",
    (t) => {
      withScenario((s) => {
        const head = s.head();
        const result = check6(t, s, head, {
          reportMutation: { head_file: "dev/tests/other.test.ts" },
        });
        t.expect(result.checks?.["6"]?.status).toBe("fail");
      }, noOpFiles);
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-078: reject remapping duplicate text to another or reused HEAD range",
    (t) => {
      withScenario(
        (s) => {
          const head = s.head();
          for (const mutation of [
            { head_offset: 24 },
            { entries: [{ head_offset: 0 }, { head_offset: 0 }] },
          ]) {
            const result = check6(t, s, head, { reportMutation: mutation });
            t.expect(result.checks?.["6"]?.status).toBe("fail");
          }
        },
        { "tests/a.test.ts": { content: "tests/a.test.ts; tests/a.test.ts; tests/a.test.ts\n" } },
      );
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-079: accept a correct one-to-one mapping for repeated no-op text",
    (t) => {
      withScenario(
        (s) => {
          const result = check6(t, s, s.head());
          t.expect(result.checks?.["6"]?.status).toBe("pass");
          t.expect(JSON.stringify(result.evidence)).toContain("head_offset");
        },
        { "tests/a.test.ts": { content: "tests/a.test.ts; tests/a.test.ts\n" } },
      );
    },
  );
});

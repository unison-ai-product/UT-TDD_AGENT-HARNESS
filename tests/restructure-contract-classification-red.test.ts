import { createHash } from "node:crypto";
import { describe, expect } from "vitest";
import type { TreeEntry } from "../src/restructure/git-tree.ts";
import type { Candidate } from "../src/restructure/reference-candidates.ts";
import * as candidateModule from "../src/restructure/reference-candidates.ts";
import type { MoveEntry } from "../src/restructure/reference-scan.ts";
import { type RedContext, redWithPreparationPair } from "./support/red-pair.ts";

type TreeSnapshot = {
  entries: TreeEntry[];
  blobs: ReadonlyMap<string, Buffer>;
};

type ClassificationInput = {
  candidate: Candidate;
  context: {
    file: string;
    blob: string;
    sourceBytes: Buffer;
    lineOffset: number;
    line: string;
  };
  tree: TreeSnapshot;
  resolutionRows: readonly Record<string, unknown>[];
};

type ClassificationResult = {
  action: string;
  contract_class?: string;
  pending_reason?: string;
};

const exports = candidateModule as unknown as Record<string, unknown>;
const candidatesForLine = candidateModule.candidatesForLine;

function gitBlobOid(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`, "ascii").update(bytes).digest("hex");
}

function treeSnapshot(files: ReadonlyMap<string, Buffer>): TreeSnapshot {
  const blobs = new Map<string, Buffer>();
  const entries = Array.from(files, ([path, bytes]) => {
    const oid = gitBlobOid(bytes);
    blobs.set(oid, bytes);
    return {
      mode: "100644",
      type: "blob" as const,
      oid,
      path,
      pathBytes: Buffer.from(path, "utf8"),
    };
  });
  return { entries, blobs };
}

function makeInput({
  file,
  source,
  target,
  move,
  destination,
  moveKind,
  treeFiles = new Map<string, Buffer>(),
}: {
  file: string;
  source: string;
  target: string;
  move: string;
  destination: string;
  moveKind: "file" | "dir";
  treeFiles?: ReadonlyMap<string, Buffer>;
}): ClassificationInput {
  const sourceBytes = Buffer.from(source, "utf8");
  const lines = source.split("\n");
  let lineOffset = 0;
  let targetLine: string | undefined;
  let targetStart = -1;
  for (const line of lines) {
    const index = line.indexOf(target);
    if (index >= 0) {
      targetLine = line;
      targetStart = index;
      break;
    }
    lineOffset += Buffer.byteLength(`${line}\n`, "utf8");
  }
  expect(targetLine).toBeDefined();
  expect(targetStart).toBeGreaterThanOrEqual(0);
  if (targetLine === undefined) throw new Error("classification fixture target line is missing");

  const moves: MoveEntry[] = [{ from: move, to: destination, kind: moveKind }];
  const allFiles = new Map(treeFiles);
  allFiles.set(file, sourceBytes);
  if (moveKind === "file") {
    allFiles.set(move, Buffer.from("tracked moved file\n", "utf8"));
  } else {
    allFiles.set(`${move}/fixture.test.ts`, Buffer.from("tracked moved descendant\n", "utf8"));
  }
  const files = new Set(allFiles.keys());
  const dirs = new Set<string>();
  for (const path of files) {
    const parts = path.split("/");
    for (let index = 1; index < parts.length; index += 1) dirs.add(parts.slice(0, index).join("/"));
  }
  const candidates = candidatesForLine(targetLine, file, { moves, files, dirs });
  const candidate = candidates.find((item) => item.start === targetStart && item.text === target);
  expect(candidate).toBeDefined();
  if (!candidate)
    throw new Error("reference candidate fixture did not produce the expected occurrence");

  const snapshot = treeSnapshot(allFiles);
  const sourceOid = gitBlobOid(sourceBytes);
  return {
    candidate,
    context: { file, blob: sourceOid, sourceBytes, lineOffset, line: targetLine },
    tree: snapshot,
    resolutionRows: [],
  };
}

function classify(input: ClassificationInput, t: RedContext): ClassificationResult | undefined {
  const classifyContractOccurrence = exports.classifyContractOccurrence;
  t.expect(typeof classifyContractOccurrence).toBe("function");
  if (typeof classifyContractOccurrence !== "function") return undefined;
  const result = (classifyContractOccurrence as (value: ClassificationInput) => unknown)(input);
  t.expect(result).toBeDefined();
  if (result === undefined) return undefined;
  return result as ClassificationResult;
}

function expectClassification(
  t: RedContext,
  input: ClassificationInput,
  expected: Partial<ClassificationResult>,
): void {
  const result = classify(input, t);
  if (result !== undefined) t.expect(result).toMatchObject(expected);
}

function markdownInput({
  file = "docs/notes.md",
  source,
  target,
  destination = "dev/checks",
  treeFiles,
}: {
  file?: string;
  source: string;
  target: string;
  destination?: string;
  treeFiles?: ReadonlyMap<string, Buffer>;
}): ClassificationInput {
  return makeInput({
    file,
    source,
    target,
    move: "tests",
    destination,
    moveKind: "dir",
    treeFiles,
  });
}

describe("L6 codemod contract classification: prose, machine-read Markdown, and stable suffixes", () => {
  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-053: prose_bare is limited to prose and comments",
    (t) => {
      const proseComments = [
        { file: "docs/notes.md", source: "Mention tests in prose.\n", target: "tests" },
        { file: "docs/notes.md", source: "- tests remain prose\n", target: "tests" },
        { file: "docs/notes.md", source: "> tests appear in a quotation.\n", target: "tests" },
        { file: "src/example.ts", source: "// tests\n", target: "tests" },
        { file: "src/example.ts", source: "/* tests */\n", target: "tests" },
        { file: "scripts/run.sh", source: "# tests\n", target: "tests" },
        { file: "docs/notes.md", source: "<!-- tests -->\n", target: "tests" },
      ];
      for (const fixture of proseComments) {
        const input = makeInput({
          ...fixture,
          move: "tests",
          destination: "dev/checks",
          moveKind: "dir",
        });
        expectClassification(t, input, { action: "no-op", contract_class: "prose_bare" });
      }
      const configName = makeInput({
        file: "docs/notes.md",
        source: "Mention vitest.config.ts in prose.\n",
        target: "vitest.config.ts",
        move: "vitest.config.ts",
        destination: "dev/vitest-config.ts",
        moveKind: "file",
      });
      expectClassification(t, configName, { action: "no-op", contract_class: "prose_bare" });

      const structuredMarkdown = [
        "| tests |",
        "# tests",
        "---\npath: tests\n---",
        "`tests`",
        "```text\ntests\n```",
      ];
      for (const source of structuredMarkdown) {
        const input = markdownInput({ file: "docs/notes.md", source, target: "tests" });
        expectClassification(t, input, { action: "stop", pending_reason: "unresolved" });
      }
      const stringWithCommentMarker = makeInput({
        file: "src/example.ts",
        source: 'const example = "// tests";\n',
        target: "tests",
        move: "tests",
        destination: "dev/tests",
        moveKind: "dir",
      });
      expectClassification(t, stringWithCommentMarker, {
        action: "stop",
        pending_reason: "unresolved",
      });
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-054: M1 and T0-derived M2 are not prose_bare",
    (t) => {
      const m1Paths = ["CLAUDE.md", "AGENTS.md", ".claude/CLAUDE.md", "docs/governance/README.md"];
      for (const file of m1Paths) {
        const input = markdownInput({
          file,
          source:
            file === ".claude/CLAUDE.md"
              ? "- Edit|Write hooks handle tests paths\n"
              : "tests is described here.\n",
          target: "tests",
        });
        expectClassification(t, input, { action: "stop", pending_reason: "m_set_member" });
      }

      const referencedDoc = Buffer.from("tests is described here.\n", "utf8");
      for (const [index, root] of ["src/", "tests/", "scripts/", ".claude/hooks/"].entries()) {
        const targetPath = `docs/automation-policy-${index}.md`;
        const caller = Buffer.from(`const policy = "${targetPath}";\n`, "utf8");
        const m2 = markdownInput({
          file: targetPath,
          source: referencedDoc.toString("utf8"),
          target: "tests",
          treeFiles: new Map([[`${root}policy-reader.ts`, caller]]),
        });
        expectClassification(t, m2, { action: "stop", pending_reason: "m_set_member" });
      }

      const unreferenced = markdownInput({
        file: "docs/unreferenced.md",
        source: "tests is described here.\n",
        target: "tests",
        treeFiles: new Map([
          ["docs/design/policy-reader.md", Buffer.from('"docs/unreferenced.md"\n')],
        ]),
      });
      expectClassification(t, unreferenced, { action: "no-op", contract_class: "prose_bare" });
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-059: suffix_stable is confined to unresolved Markdown mentions",
    (t) => {
      const from = "docs/design/harness/L6-function-design";
      const to = "product/parts/L6-function-design";
      const stableMove = { move: from, destination: to, moveKind: "dir" as const };
      for (const source of ["L6-function-design appears in prose.\n", "`L6-function-design`\n"]) {
        const input = makeInput({
          file: "docs/notes.md",
          source,
          target: "L6-function-design",
          ...stableMove,
        });
        expectClassification(t, input, { action: "no-op", contract_class: "suffix_stable" });
      }

      const excludedContexts = [
        {
          file: "docs/notes.md",
          source: "`../L6-function-design`\n",
          target: "L6-function-design",
        },
        {
          file: "docs/notes.md",
          source: "`git ls-files L6-function-design`\n",
          target: "L6-function-design",
        },
        {
          file: ".claude/CLAUDE.md",
          source: "L6-function-design appears in prose.\n",
          target: "L6-function-design",
        },
        {
          file: "src/example.ts",
          source: 'const name = "L6-function-design";\n',
          target: "L6-function-design",
        },
      ];
      for (const fixture of excludedContexts) {
        const input = makeInput({ ...fixture, ...stableMove });
        expectClassification(t, input, {
          action: "stop",
          pending_reason: fixture.file === ".claude/CLAUDE.md" ? "m_set_member" : "unresolved",
        });
      }
      const changedBasename = makeInput({
        file: "docs/notes.md",
        source: "L6-function-design\n",
        target: "L6-function-design",
        move: from,
        destination: "docs/design/harness/L6-function-spec",
        moveKind: "dir",
      });
      expectClassification(t, changedBasename, {
        action: "no-op",
        contract_class: "prose_bare",
      });
      const linkDestination = makeInput({
        file: "docs/notes.md",
        source: "[reference](L6-function-design)\n",
        target: "L6-function-design",
        ...stableMove,
      });
      expectClassification(t, linkDestination, {
        action: "stop",
        pending_reason: "unresolved",
      });
    },
  );

  redWithPreparationPair(
    "CANDIDATE-U-RCODEMOD-066: same basename in code or M is not suffix_stable",
    (t) => {
      const move = {
        move: "vitest.config.ts",
        destination: "dev/vitest.config.ts",
        moveKind: "file" as const,
      };
      for (const fixture of [
        { file: "src/example.ts", source: 'const name = "vitest.config.ts";\n' },
        { file: "src/example.ts", source: 'name.endsWith("vitest.config.ts");\n' },
        { file: "package.json", source: '{"scripts":"vitest.config.ts"}\n' },
        { file: "CLAUDE.md", source: "vitest.config.ts is configured here.\n" },
      ]) {
        const input = makeInput({ ...fixture, target: "vitest.config.ts", ...move });
        expectClassification(t, input, {
          action: "stop",
          pending_reason: fixture.file === "CLAUDE.md" ? "m_set_member" : "unresolved",
        });
      }
      const humanProse = makeInput({
        file: "docs/notes.md",
        source: "vitest.config.ts is mentioned.\n",
        target: "vitest.config.ts",
        ...move,
      });
      expectClassification(t, humanProse, { action: "no-op", contract_class: "suffix_stable" });
    },
  );
});

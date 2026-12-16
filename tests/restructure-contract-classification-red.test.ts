import { createHash } from "node:crypto";
import { describe, expect } from "vitest";
import type { TreeEntry } from "../src/restructure/git-tree.ts";
import type { Candidate } from "../src/restructure/reference-candidates.ts";
import { candidatesForLine } from "../src/restructure/reference-candidates.ts";
import { classifyContractOccurrence } from "../src/restructure/reference-contract-classification.ts";
import type { MoveEntry } from "../src/restructure/reference-scan.ts";
import { greenOracle, type RedContext } from "./support/red-pair.ts";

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

type ClassificationResult = ReturnType<typeof classifyContractOccurrence>;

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
  targetOccurrence = 0,
}: {
  file: string;
  source: string;
  target: string;
  move: string;
  destination: string;
  moveKind: "file" | "dir";
  treeFiles?: ReadonlyMap<string, Buffer>;
  targetOccurrence?: number;
}): ClassificationInput {
  const sourceBytes = Buffer.from(source, "utf8");
  const lines = source.split("\n");
  let lineOffset = 0;
  let targetLine: string | undefined;
  let targetStart = -1;
  let occurrence = 0;
  for (const line of lines) {
    for (let index = line.indexOf(target); index >= 0; index = line.indexOf(target, index + 1)) {
      if (occurrence === targetOccurrence) {
        targetLine = line;
        targetStart = index;
        break;
      }
      occurrence += 1;
    }
    if (targetLine !== undefined) break;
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

function classify(input: ClassificationInput): ClassificationResult {
  return classifyContractOccurrence(input);
}

function expectClassification(
  t: RedContext,
  input: ClassificationInput,
  expected: Partial<ClassificationResult>,
): void {
  t.expect(classify(input)).toMatchObject(expected);
}

function markdownInput({
  file = "docs/notes.md",
  source,
  target,
  destination = "dev/checks",
  treeFiles,
  targetOccurrence,
}: {
  file?: string;
  source: string;
  target: string;
  destination?: string;
  treeFiles?: ReadonlyMap<string, Buffer>;
  targetOccurrence?: number;
}): ClassificationInput {
  return makeInput({
    file,
    source,
    target,
    move: "tests",
    destination,
    moveKind: "dir",
    treeFiles,
    targetOccurrence,
  });
}

describe("L6 codemod contract classification: prose, machine-read Markdown, and stable suffixes", () => {
  greenOracle("CANDIDATE-U-RCODEMOD-053: prose_bare is limited to prose and comments", (t) => {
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
      "| reference |\n|---|\n| tests |",
      "# tests",
      "> # tests",
      "- # tests",
      "---\npath: tests\n---",
      "```text\ntests\n```",
    ];
    for (const source of structuredMarkdown) {
      const input = markdownInput({ file: "docs/notes.md", source, target: "tests" });
      expectClassification(t, input, { action: "stop", pending_reason: "unresolved" });
    }
    const pipeParagraphControl = markdownInput({
      file: "docs/notes.md",
      source: "| tests |\n",
      target: "tests",
    });
    expectClassification(t, pipeParagraphControl, {
      action: "no-op",
      contract_class: "prose_bare",
    });
    const proseThenInlineCode = "Mention tests, then `tests` in the same paragraph.\n";
    const firstRepeatedBareMention = markdownInput({
      file: "docs/notes.md",
      source: proseThenInlineCode,
      target: "tests",
      targetOccurrence: 0,
    });
    expectClassification(t, firstRepeatedBareMention, {
      action: "no-op",
      contract_class: "prose_bare",
    });
    const repeatedInlineCodeMention = markdownInput({
      file: "docs/notes.md",
      source: proseThenInlineCode,
      target: "tests",
      targetOccurrence: 1,
    });
    expectClassification(t, repeatedInlineCodeMention, {
      action: "stop",
      pending_reason: "unresolved",
    });
    const nestedListInlineCode = markdownInput({
      file: "docs/notes.md",
      source: "- tests is prose, while `tests` is inline code.\n",
      target: "tests",
      targetOccurrence: 1,
    });
    expectClassification(t, nestedListInlineCode, {
      action: "stop",
      pending_reason: "unresolved",
    });
    const inlineCodeWithChangedBasename = markdownInput({
      file: "docs/notes.md",
      source: "`tests`\n",
      target: "tests",
      destination: "dev/checks",
    });
    expectClassification(t, inlineCodeWithChangedBasename, {
      action: "stop",
      pending_reason: "unresolved",
    });
    const nestedFenceWithoutBlankLines = markdownInput({
      file: "docs/notes.md",
      source: "- ```\n  tests\n  ```\n  tests\n",
      target: "tests",
      targetOccurrence: 0,
    });
    expectClassification(t, nestedFenceWithoutBlankLines, {
      action: "stop",
      pending_reason: "unresolved",
    });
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
    const catchLeadingComment = makeInput({
      file: "src/lint/tracked-canonical.ts",
      source: "try {\n  operation();\n} catch (error) {\n  // tests\n}\n",
      target: "tests",
      move: "tests",
      destination: "dev/checks",
      moveKind: "dir",
    });
    expectClassification(t, catchLeadingComment, {
      action: "no-op",
      contract_class: "prose_bare",
    });
    for (const source of [
      "const singleLineTemplate = `" + "$" + "{heading} // tests`;\n",
      "const multiLineTemplate = `" + "$" + "{heading}\n// tests\n`;\n",
      "const regex = /\\/\\//; tests\n",
    ]) {
      const codeWithNonCommentMarker = makeInput({
        file: "src/example.ts",
        source,
        target: "tests",
        move: "tests",
        destination: "dev/tests",
        moveKind: "dir",
      });
      expectClassification(t, codeWithNonCommentMarker, {
        action: "stop",
        pending_reason: "unresolved",
      });
    }
    const shellParameterRemoval = makeInput({
      file: "scripts/run.sh",
      source: `value=\${value#tests}\n`,
      target: "tests",
      move: "tests",
      destination: "dev/checks",
      moveKind: "dir",
    });
    expectClassification(t, shellParameterRemoval, {
      action: "stop",
      pending_reason: "unresolved",
    });
    const yamlUnseparatedHash = makeInput({
      file: "scripts/settings.yaml",
      source: "value: prefix#tests\n",
      target: "tests",
      move: "tests",
      destination: "dev/checks",
      moveKind: "dir",
    });
    expectClassification(t, yamlUnseparatedHash, {
      action: "stop",
      pending_reason: "unresolved",
    });
    const t0YamlComment = makeInput({
      file: "docs/templates/github/common/pack-harness-check.yml",
      source:
        "# Do not replace test:pack with raw `vitest run`; full source-regression tests intentionally require source-only governance artifacts.\n",
      target: "tests",
      move: "tests",
      destination: "dev/checks",
      moveKind: "dir",
    });
    expectClassification(t, t0YamlComment, {
      action: "no-op",
      contract_class: "prose_bare",
    });

    const adr004Line =
      "- `docs/skills/` 空問題は「生成基盤の欠如」でなく「curate 未着手 + drift lint 未実装」として扱える。";
    const adr004PrefixLength = 4351 - adr004Line.indexOf("skills");
    const adr004Occurrence = makeInput({
      file: "docs/adr/ADR-004-internal-asset-ts-control-boundary.md",
      source: `${"x".repeat(adr004PrefixLength - 1)}\n${adr004Line}\n`,
      target: "skills",
      move: "skills",
      destination: "dev/skills",
      moveKind: "dir",
    });
    expect(adr004Occurrence.context.lineOffset + adr004Occurrence.candidate.start).toBe(4351);
    expectClassification(t, adr004Occurrence, {
      action: "stop",
      pending_reason: "unresolved",
    });

    const consumerDocSplitLine =
      "- `classifyDoc` は、解決した root を引数に取る形 (`classifyDoc(path, roots)`) に替える。種別の規則は `doc-split-gate.md` §2 のまま、root の接頭辞だけを `roots` から作る。`l6-topic` は `<designRoot>/L6-function-design/` 配下、`l7-topic` は `<testDesignRoot>/` 配下で `L7-` で始まる `.md`、それ以外の対象は `layer-doc` とする。path だけから `docs/design/` 直下を対象にしない (本体で `docs/design/` 直下の `.md` が新たに対象へ入るのを防ぐ)。";
    const consumerDocSplitPrefixLength = 2986 - consumerDocSplitLine.indexOf("L6-function-design");
    const consumerDocSplitOccurrence = makeInput({
      file: "docs/design/harness/L6-function-design/consumer-doc-split.md",
      source: `${"x".repeat(consumerDocSplitPrefixLength - 1)}\n${consumerDocSplitLine}\n`,
      target: "L6-function-design",
      move: "docs/design/harness/L6-function-design",
      destination: "product/parts/L6-function-design",
      moveKind: "dir",
    });
    expect(
      consumerDocSplitOccurrence.context.lineOffset + consumerDocSplitOccurrence.candidate.start,
    ).toBe(2986);
    expectClassification(t, consumerDocSplitOccurrence, {
      action: "stop",
      pending_reason: "unresolved",
    });

    const resolvedE1 = markdownInput({
      file: "docs/notes.md",
      source: "Mention tests in prose.\n",
      target: "tests",
    });
    resolvedE1.resolutionRows = [
      {
        file: resolvedE1.context.file,
        blob: resolvedE1.context.blob,
        offset:
          resolvedE1.context.lineOffset +
          Buffer.byteLength(resolvedE1.context.line.slice(0, resolvedE1.candidate.start), "utf8"),
        text: resolvedE1.candidate.text,
        action: "keep",
      },
    ];
    expectClassification(t, resolvedE1, { action: "keep" });
  });

  greenOracle("CANDIDATE-U-RCODEMOD-054: M1 and T0-derived M2 are not prose_bare", (t) => {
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
  });

  greenOracle(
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
      for (const source of [
        "`git diff <Red の head>..<commit> -- tests src`\n",
        "`biome check --write src tests`\n",
        '`join(root, "tests", "x.test.ts")`\n',
        '`join(root,"tests","x.test.ts")`\n',
      ]) {
        const input = makeInput({
          file: "docs/unreferenced.md",
          source,
          target: "tests",
          move: "tests",
          destination: "dev/tests",
          moveKind: "dir",
        });
        expectClassification(t, input, { action: "stop", pending_reason: "unresolved" });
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

  greenOracle("CANDIDATE-U-RCODEMOD-066: same basename in code or M is not suffix_stable", (t) => {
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
  });
});

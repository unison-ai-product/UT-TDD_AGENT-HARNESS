import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ReferenceCodemodReport } from "../../src/restructure/reference-codemod.ts";
import { loadGate } from "./design-protection-restructure-gate.ts";
import { gitTextRaw as git } from "./git.ts";
import { removeTestTree } from "./temp-tree.ts";

export type Change =
  | { kind: "added"; path: string }
  | { kind: "modified"; path: string }
  | { kind: "deleted"; path: string }
  | { kind: "renamed"; from: string; path: string };

interface Violation {
  code: string;
  path: string;
  from?: string;
}
export interface CheckResult {
  ok: boolean;
  classification: "implementation" | "non-implementation" | "restructure-move" | "unknown";
  implementationPaths: string[];
  violations: Violation[];
  error?: { code: string; detail: string };
  restructure?: {
    evaluated: boolean;
    moveTableSha256?: string;
    handEditsSha256?: string;
    codemodCommit?: string;
    expectedTree?: string;
    headTree?: string;
    reasons: { code: string; path?: string; detail?: string }[];
  };
}
export interface RestructureMovePin {
  moveTablePath: string;
  moveTableSha256: string;
  handEditsPath: string;
  handEditsSha256: string;
  codemodEntryPath: string;
  resolutionsSha256: string | null;
}
export interface RestructureCodemodPort {
  buildExpectedTree(request: {
    codemodCommit: string;
    codemodEntryPath: string;
    moveTablePath: string;
    moveTableSha256: string;
  }):
    | { ok: true; treeOid: string; report: unknown }
    | { ok: false; exitCode: number; stopReasons: string[] };
}
export { loadGate } from "./design-protection-restructure-gate.ts";

const encoder = new TextEncoder();
function nul(...fields: string[]): Uint8Array {
  return encoder.encode(fields.length === 0 ? "" : `${fields.join("\0")}\0`);
}
function diffFor(changes: readonly Change[]): Uint8Array {
  const fields: string[] = [];
  for (const change of changes) {
    if (change.kind === "renamed") fields.push("R100", change.from, change.path);
    else
      fields.push(
        change.kind === "added" ? "A" : change.kind === "modified" ? "M" : "D",
        change.path,
      );
  }
  return nul(...fields);
}
export function fixturePin(): RestructureMovePin {
  return {
    moveTablePath:
      "docs/governance/candidates/v4-roadmap/migration/issue9999-move-table-fixture.json",
    moveTableSha256: "a".repeat(64),
    handEditsPath:
      "docs/governance/candidates/v4-roadmap/migration/issue9999-move-hand-edits-fixture.json",
    handEditsSha256: "b".repeat(64),
    codemodEntryPath: "scripts/fixture-codemod.mjs",
    resolutionsSha256: null,
  };
}
export function countingCodemod(calls: { count: number }): RestructureCodemodPort {
  return {
    buildExpectedTree: () => {
      calls.count += 1;
      return { ok: true, treeOid: "e".repeat(40), report: {} };
    },
  };
}
export async function checkRestructureGate(
  changes: readonly Change[],
  pin: RestructureMovePin | null,
  codemod: RestructureCodemodPort,
  commands: string[][] = [],
): Promise<CheckResult> {
  const api = await loadGate();
  return api.checkDesignProtection({
    baseRef: "base",
    headRef: "head",
    git: {
      run: (args) => {
        commands.push([...args]);
        if (args[0] === "rev-parse")
          return encoder.encode(
            `${args.at(-1)?.includes("base") ? "a".repeat(40) : "b".repeat(40)}\n`,
          );
        if (args[0] === "merge-base" && args[1] === "--end-of-options")
          return encoder.encode(`${"c".repeat(40)}\n`);
        if (args[0] === "merge-base" && args[1] === "--is-ancestor") return encoder.encode("");
        if (args[0] === "diff") return diffFor(changes);
        throw new Error(`unexpected git command: ${args.join(" ")}`);
      },
    },
    pin,
    codemod,
  });
}
export function writeRepoFile(root: string, path: string, content: string): void {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}
export function commit(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", message);
  return git(root, "rev-parse", "HEAD").trim();
}

export type PoisonedInput = "entry" | "move-table" | "resolution-table" | "helper";

export interface MoveFixture {
  root: string;
  original: string;
  effectiveCommit: string;
  base: string;
  head: string;
  pr: string;
  expectedTree: string;
  moveTablePath: string;
  moveTableSha256: string;
  handEditsPath: string;
  handEditsSha256: string;
  codemodEntryPath: string;
  resolutionPath: string;
  resolutionsSha256: string | null;
  report: ReferenceCodemodReport;
}

function fixtureRepositoryPlacement(
  row: {
    path: string;
    digest: string;
    baseCommit: string;
  } | null,
): string {
  const rows = row
    ? `| \`${row.path}\` | \`${row.digest}\` | \`${row.baseCommit}\` | fixture | fixture |\n`
    : "";
  return [
    "**凍結した表の一覧**",
    "",
    "| 版 (表の file) | digest (git blob の sha256) | `base_commit` | 用途 | 凍結 |",
    "|---|---|---|---|---|",
    rows.trimEnd(),
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function fixtureMoveDesign(pin: RestructureMovePin | null): string {
  const rows = pin
    ? `| ${pin.moveTablePath} | ${pin.moveTableSha256} | ${pin.handEditsPath} | ${pin.handEditsSha256} | ${pin.codemodEntryPath} | ${pin.resolutionsSha256 ?? "null"} | fixture |\n`
    : "";
  return [
    `許可した pin の一覧 (${pin ? 1 : 0} 行):`,
    "",
    "| moveTablePath | moveTableSha256 | handEditsPath | handEditsSha256 | codemodEntryPath | resolutionsSha256 | 用途 |",
    "|---|---|---|---|---|---|---|",
    rows.trimEnd(),
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function fixturePinSource(pin: RestructureMovePin | null): string {
  return [
    "export interface RestructureMovePin { moveTablePath: string; moveTableSha256: string; handEditsPath: string; handEditsSha256: string; codemodEntryPath: string; resolutionsSha256: string | null; }",
    `export const RESTRUCTURE_MOVE_PIN: RestructureMovePin | null = ${JSON.stringify(pin)};`,
    "",
  ].join("\n");
}

export function makeMoveFixture(
  options: {
    protectedMove?: boolean;
    ordinaryProtectedEdit?: boolean;
    poison?: PoisonedInput;
    protectedMutation?: "byte" | "mode" | "added";
    protectedMoveToArchive?: boolean;
    moveBookkeepingDesign?: boolean;
    omitBookkeepingFromT0?: string;
    moveExtraCodemodSource?: boolean;
    archiveTargetHandEdit?: boolean;
    largeProtectedMove?: boolean;
    appendNewlineToBaseMoveTable?: boolean;
    includeResolutionTable?: boolean;
    resolutionFile?: string;
    outsideImplementationEdit?: boolean;
    omitReferenceRewrite?: boolean;
    omitManualEdit?: boolean;
    handEditsInvalid?: "descending" | "duplicate";
    gateModuleHandEdit?: boolean;
    entryHandEdit?: boolean;
    modifyGateModule?: boolean;
    modifyPackageLock?: boolean;
    secondManualEdit?: boolean;
    missingMoveTable?: boolean;
    missingHandEdits?: boolean;
    missingBaseCommit?: boolean;
    implementationMoveOut?: boolean;
    codemodEntrySource?: (context: {
      expectedTree: string;
      original: string;
      effectiveCommit: string;
      moveTablePath: string;
      moveTableSha256: string;
      binaryPatch: Buffer;
    }) => string;
  } = {},
): MoveFixture {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-dprot-move-"));
  const moveTablePath =
    "docs/governance/candidates/v4-roadmap/migration/issue9999-move-table-fixture.json";
  const handEditsPath =
    "docs/governance/candidates/v4-roadmap/migration/issue9999-move-hand-edits-fixture.json";
  const codemodEntryPath = "scripts/fixture-codemod.mjs";
  const helperPath = "scripts/fixture-codemod-lib.mjs";
  const bookkeeping = [
    "docs/design/harness/L4-basic-design/repository-placement.md",
    "docs/design/harness/L6-function-design/design-protection-restructure-move.md",
    "src/github/design-protection.ts",
  ] as const;
  const resolutionPath =
    "docs/governance/candidates/v4-roadmap/migration/issue9999-move-resolutions-fixture.json";
  const sha256 = (value: string): string =>
    createHash("sha256").update(value, "utf8").digest("hex");
  const protectedMove = options.protectedMove ?? false;
  try {
    git(root, "init", "--quiet");
    git(root, "config", "user.email", "test@example.invalid");
    git(root, "config", "user.name", "UT-TDD test");
    if (options.protectedMutation === "mode") git(root, "config", "core.filemode", "false");
    writeRepoFile(root, "docs/design/harness/x.md", "original\n");
    writeRepoFile(
      root,
      "docs/design/harness/L6-function-design/design-protection-diff-gate.md",
      "frozen fixture design\n",
    );
    writeRepoFile(root, "docs/test-design/harness/y.md", "test design\n");
    writeRepoFile(root, "src/a.ts", 'export const design = "docs/design/harness/x.md";\n');
    if (options.moveExtraCodemodSource)
      writeRepoFile(
        root,
        "src/github/design-protection.test.ts",
        'export const move = "docs/templates/p";\n',
      );
    writeRepoFile(root, "docs/templates/p/template.txt", "template\n");
    writeRepoFile(root, "docs/templates/v.json", '{"version":1}\n');
    writeRepoFile(root, "tests/t.test.ts", 'test("original", () => {});\n');
    writeRepoFile(
      root,
      "src/github/design-protection-restructure-move.ts",
      "// fixture gate module\n",
    );
    writeRepoFile(
      root,
      "src/github/design-protection-restructure-codemod.ts",
      "// fixture gate module\n",
    );
    writeRepoFile(
      root,
      "src/github/design-protection-restructure-inputs.ts",
      "// fixture gate module\n",
    );
    writeRepoFile(root, bookkeeping[0], fixtureRepositoryPlacement(null));
    if (options.omitBookkeepingFromT0 !== bookkeeping[1])
      writeRepoFile(root, bookkeeping[1], fixtureMoveDesign(null));
    writeRepoFile(root, bookkeeping[2], fixturePinSource(null));
    writeRepoFile(
      root,
      codemodEntryPath,
      'export { runCodemodWithEffectiveTree } from "./fixture-codemod-lib.mjs";\n',
    );
    writeRepoFile(root, helperPath, "export const fixture = true;\n");
    if (options.secondManualEdit)
      writeRepoFile(root, "tests/u.test.ts", 'test("original-u", () => {});\n');
    if (options.gateModuleHandEdit || options.modifyGateModule)
      writeRepoFile(root, "src/github/design-protection.ts", "export const pin = null;\n");
    if (options.modifyPackageLock) writeRepoFile(root, "package-lock.json", "{}\n");
    if (options.largeProtectedMove) {
      for (let index = 1; index <= 60; index += 1) {
        writeRepoFile(
          root,
          `docs/design/harness/bulk/${String(index).padStart(3, "0")}.md`,
          `original-bulk-${String(index).padStart(3, "0")}\n`,
        );
      }
    }
    const original = commit(root, "fixture O");

    const moves = [
      ...(protectedMove
        ? [
            {
              from: "docs/design/harness/x.md",
              to: options.protectedMoveToArchive ? "docs/archive/x.md" : "design/harness/x.md",
              kind: "file",
            },
          ]
        : []),
      ...(options.moveBookkeepingDesign
        ? [
            {
              from: bookkeeping[1],
              to: "docs/archive/design-protection-restructure-move.md",
              kind: "file",
            },
          ]
        : []),
      ...(options.largeProtectedMove
        ? [{ from: "docs/design/harness/bulk", to: "design/harness/bulk", kind: "dir" }]
        : []),
      ...(options.implementationMoveOut
        ? [{ from: "src/a.ts", to: "product/a.ts", kind: "file" }]
        : []),
      ...(!options.implementationMoveOut
        ? [
            { from: "docs/templates/p", to: "product/parts/templates/prompts", kind: "dir" },
            {
              from: "docs/templates/v.json",
              to: "product/parts/templates/state/vmodel.json",
              kind: "file",
            },
          ]
        : []),
      ...(options.moveExtraCodemodSource
        ? [
            {
              from: "src/github/design-protection.test.ts",
              to: "src/github/design-protection-smoke.test.ts",
              kind: "file",
            },
          ]
        : []),
    ];
    moves.sort((left, right) => left.from.localeCompare(right.from));
    const moveTable = `${JSON.stringify(
      {
        schema_version: 1,
        base_commit: options.missingBaseCommit ? "f".repeat(40) : original,
        moves,
      },
      null,
      2,
    )}\n`;
    const moveTableSha256 = sha256(moveTable);
    const handEditFiles = [
      ...(protectedMove ? [{ path: "tests/t.test.ts", reason: "fixture manual edit" }] : []),
      ...(protectedMove && options.secondManualEdit
        ? [{ path: "tests/u.test.ts", reason: "fixture second manual edit" }]
        : []),
      ...(options.gateModuleHandEdit
        ? [{ path: "src/github/design-protection.ts", reason: "fixture gate edit" }]
        : []),
      ...(options.entryHandEdit ? [{ path: codemodEntryPath, reason: "fixture entry edit" }] : []),
      ...(options.archiveTargetHandEdit
        ? [{ path: "docs/archive/x.md", reason: "fixture outside-prefix edit" }]
        : []),
    ].sort((left, right) => left.path.localeCompare(right.path));
    const firstHandEdit = handEditFiles[0];
    if (options.handEditsInvalid === "duplicate" && firstHandEdit)
      handEditFiles.push({ ...firstHandEdit });
    if (options.handEditsInvalid === "descending") handEditFiles.reverse();
    const handEdits = `${JSON.stringify(
      {
        schema_version: 1,
        move_table_sha256: moveTableSha256,
        files: handEditFiles,
      },
      null,
      2,
    )}\n`;
    const handEditsSha256 = sha256(handEdits);

    git(root, "checkout", "-b", "base", original);
    if (!options.missingMoveTable)
      writeRepoFile(
        root,
        moveTablePath,
        options.appendNewlineToBaseMoveTable ? `${moveTable}\n` : moveTable,
      );
    if (!options.missingHandEdits) writeRepoFile(root, handEditsPath, handEdits);
    const resolutionFile = options.resolutionFile ?? "docs/design/harness/x.md";
    const resolutionBlob = git(root, "rev-parse", `${original}:${resolutionFile}`).trim();
    const resolutionText = git(root, "show", `${original}:${resolutionFile}`).slice(0, 8);
    const resolutionsContent = options.includeResolutionTable
      ? `${JSON.stringify(
          {
            schema_version: 1,
            move_table_sha256: moveTableSha256,
            supersedes: null,
            resolutions: [
              {
                file: resolutionFile,
                blob: resolutionBlob,
                offset: 0,
                text: resolutionText,
                action: "replace",
                replacement: resolutionText,
              },
            ],
          },
          null,
          2,
        )}\n`
      : null;
    const resolutionsSha256 = resolutionsContent ? sha256(resolutionsContent) : null;
    if (resolutionsContent) writeRepoFile(root, resolutionPath, resolutionsContent);
    const pin: RestructureMovePin = {
      moveTablePath,
      moveTableSha256,
      handEditsPath,
      handEditsSha256,
      codemodEntryPath,
      resolutionsSha256,
    };
    writeRepoFile(
      root,
      bookkeeping[0],
      fixtureRepositoryPlacement({
        path: moveTablePath,
        digest: moveTableSha256,
        baseCommit: original,
      }),
    );
    writeRepoFile(root, bookkeeping[1], fixtureMoveDesign(pin));
    writeRepoFile(root, bookkeeping[2], fixturePinSource(pin));
    const firstBase = commit(root, "fixture B with pinned inputs");

    git(root, "checkout", "-b", "expected", original);
    git(root, "checkout", firstBase, "--", ...bookkeeping);
    const effectiveCommit = commit(root, "fixture T0 prime overlay");
    if (protectedMove || options.largeProtectedMove)
      mkdirSync(join(root, "design", "harness"), { recursive: true });
    if (protectedMove && options.protectedMoveToArchive)
      mkdirSync(join(root, "docs", "archive"), { recursive: true });
    if (options.moveBookkeepingDesign)
      mkdirSync(join(root, "docs", "archive"), { recursive: true });
    if (options.moveBookkeepingDesign)
      git(root, "mv", bookkeeping[1], "docs/archive/design-protection-restructure-move.md");
    if (protectedMove)
      git(
        root,
        "mv",
        "docs/design/harness/x.md",
        options.protectedMoveToArchive ? "docs/archive/x.md" : "design/harness/x.md",
      );
    if (options.largeProtectedMove)
      git(root, "mv", "docs/design/harness/bulk", "design/harness/bulk");
    if (options.implementationMoveOut) {
      mkdirSync(join(root, "product"), { recursive: true });
      git(root, "mv", "src/a.ts", "product/a.ts");
    }
    if (options.moveExtraCodemodSource)
      git(
        root,
        "mv",
        "src/github/design-protection.test.ts",
        "src/github/design-protection-smoke.test.ts",
      );
    if (!options.implementationMoveOut) {
      mkdirSync(join(root, "product", "parts", "templates"), { recursive: true });
      git(root, "mv", "docs/templates/p", "product/parts/templates/prompts");
      mkdirSync(join(root, "product", "parts", "templates", "state"), { recursive: true });
      git(root, "mv", "docs/templates/v.json", "product/parts/templates/state/vmodel.json");
    }
    if (protectedMove)
      writeRepoFile(
        root,
        "src/a.ts",
        `export const design = "${options.protectedMoveToArchive ? "docs/archive/x.md" : "design/harness/x.md"}";\n`,
      );
    if (options.largeProtectedMove) {
      for (let index = 1; index <= 60; index += 1) {
        writeRepoFile(
          root,
          `design/harness/bulk/${String(index).padStart(3, "0")}.md`,
          `rewritten-bulk-${String(index).padStart(3, "0")}-${"x".repeat(60)}\n`,
        );
      }
    }
    const expectedCommit = commit(root, "fixture expected tree");
    const expectedTree = git(root, "rev-parse", `${expectedCommit}^{tree}`).trim();

    git(root, "checkout", "base");
    let base = firstBase;
    if (options.codemodEntrySource) {
      const codemodSource = options.codemodEntrySource({
        expectedTree,
        original,
        effectiveCommit,
        moveTablePath,
        moveTableSha256,
        binaryPatch: execFileSync(
          "git",
          ["-C", root, "diff", "--binary", effectiveCommit, expectedCommit],
          {
            encoding: "buffer",
          },
        ),
      });
      writeRepoFile(root, helperPath, codemodSource);
      base = commit(root, "fixture private codemod implementation");
    }

    git(root, "checkout", "-b", "pr");
    if (protectedMove || options.largeProtectedMove || options.implementationMoveOut) {
      const codemodDiff = execFileSync(
        "git",
        ["-C", root, "diff", "--binary", effectiveCommit, expectedCommit],
        { encoding: "buffer" },
      );
      execFileSync("git", ["-C", root, "apply", "--index"], { input: codemodDiff });
    }
    if (protectedMove) {
      if (!options.omitManualEdit)
        writeRepoFile(root, "tests/t.test.ts", 'test("manual", () => {});\n');
      if (options.secondManualEdit)
        writeRepoFile(root, "tests/u.test.ts", 'test("manual-u", () => {});\n');
      if (options.archiveTargetHandEdit)
        writeRepoFile(root, "docs/archive/x.md", "manual outside-prefix edit\n");
      if (options.omitReferenceRewrite)
        writeRepoFile(
          root,
          "src/a.ts",
          'export const design = "docs/design/harness/x.md";\nexport const userEdit = true;\n',
        );
    }
    if (options.protectedMutation === "byte")
      writeRepoFile(root, "design/harness/x.md", "Original\n");
    if (options.protectedMutation === "mode")
      git(root, "update-index", "--chmod=+x", "--", "design/harness/x.md");
    if (options.protectedMutation === "added")
      writeRepoFile(root, "docs/design/harness/new.md", "added protected document\n");
    if (options.outsideImplementationEdit)
      writeRepoFile(root, "src/b.ts", "export const outsideHandEdit = true;\n");
    if (options.modifyGateModule)
      writeRepoFile(root, "src/github/design-protection.ts", "export const pin = true;\n");
    if (options.modifyPackageLock) writeRepoFile(root, "package-lock.json", '{"changed":true}\n');
    if (options.entryHandEdit)
      writeRepoFile(root, codemodEntryPath, 'import "./fixture-codemod-lib.mjs";\n// edited\n');
    if (options.ordinaryProtectedEdit) {
      writeRepoFile(
        root,
        "src/a.ts",
        'export const design = "docs/design/harness/x.md";\nexport const changed = true;\n',
      );
      writeRepoFile(root, "docs/design/harness/x.md", "changed\n");
    }
    if (options.poison === "entry") writeRepoFile(root, codemodEntryPath, "// head-side entry\n");
    if (options.poison === "move-table") writeRepoFile(root, moveTablePath, `${moveTable}\n`);
    if (options.poison === "resolution-table")
      writeRepoFile(
        root,
        resolutionPath,
        `${JSON.stringify({
          schema_version: 1,
          move_table_sha256: moveTableSha256,
          supersedes: null,
          resolutions: [],
        })}\n`,
      );
    if (options.poison === "helper") writeRepoFile(root, helperPath, "export const head = true;\n");
    const pr = commit(root, "fixture PR changes");

    git(root, "checkout", "base");
    git(root, "merge", "--quiet", "--no-ff", "pr", "-m", "fixture H");
    const head = git(root, "rev-parse", "HEAD").trim();
    const report: ReferenceCodemodReport = {
      report_kind: "restructure-codemod",
      base_commit: original,
      move_table_path: moveTablePath,
      move_table_sha256: moveTableSha256,
      codemod_commit: base,
      resolution_table: resolutionsContent
        ? { status: "selected", path: resolutionPath, sha256: resolutionsSha256 ?? "" }
        : { status: "empty", path: "", sha256: "" },
      counts: {},
      hits: [],
      stop_reasons: [],
      stopped: [],
      tail_generic: [],
      excluded: [],
      moved_file_count: options.implementationMoveOut
        ? 1
        : (protectedMove ? 3 : 2) + (options.largeProtectedMove ? 60 : 0),
      rewritten_file_count: (protectedMove ? 1 : 0) + (options.largeProtectedMove ? 60 : 0),
      tree_oid: expectedTree,
    };
    return {
      root,
      original,
      effectiveCommit,
      base,
      head,
      pr,
      expectedTree,
      moveTablePath,
      moveTableSha256,
      handEditsPath,
      handEditsSha256,
      codemodEntryPath,
      resolutionPath,
      resolutionsSha256,
      report,
    };
  } catch (error) {
    removeTestTree(root);
    throw error;
  }
}

export function fixturePinFrom(fixture: MoveFixture): RestructureMovePin {
  return {
    moveTablePath: fixture.moveTablePath,
    moveTableSha256: fixture.moveTableSha256,
    handEditsPath: fixture.handEditsPath,
    handEditsSha256: fixture.handEditsSha256,
    codemodEntryPath: fixture.codemodEntryPath,
    resolutionsSha256: fixture.resolutionsSha256,
  };
}

export { evaluateMoveFixture, fixtureCodemod } from "./design-protection-restructure-evaluate.ts";

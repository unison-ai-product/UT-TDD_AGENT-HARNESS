import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as designProtection from "../../src/github/design-protection.ts";
import { type GitCommandPort, SystemGitCommandPort } from "../../src/github/git-diff.ts";
import type { ReferenceCodemodReport } from "../../src/restructure/reference-codemod.ts";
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
interface GateApi {
  checkDesignProtection(input: {
    baseRef: string;
    headRef: string;
    git: GitCommandPort;
    pin?: RestructureMovePin | null;
    codemod?: RestructureCodemodPort;
  }): CheckResult;
}
const encoder = new TextEncoder();
export async function loadGate(): Promise<GateApi> {
  return designProtection as unknown as GateApi;
}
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
): Promise<CheckResult> {
  const api = await loadGate();
  return api.checkDesignProtection({
    baseRef: "base",
    headRef: "head",
    git: {
      run: (args) => {
        if (args[0] === "rev-parse")
          return encoder.encode(
            `${args.at(-1)?.includes("base") ? "a".repeat(40) : "b".repeat(40)}\n`,
          );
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
  base: string;
  head: string;
  pr: string;
  expectedTree: string;
  moveTablePath: string;
  moveTableSha256: string;
  handEditsPath: string;
  handEditsSha256: string;
  codemodEntryPath: string;
  report: ReferenceCodemodReport;
}

export function makeMoveFixture(
  options: {
    protectedMove?: boolean;
    ordinaryProtectedEdit?: boolean;
    poison?: PoisonedInput;
  } = {},
): MoveFixture {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-dprot-move-"));
  const moveTablePath =
    "docs/governance/candidates/v4-roadmap/migration/issue9999-move-table-fixture.json";
  const handEditsPath =
    "docs/governance/candidates/v4-roadmap/migration/issue9999-move-hand-edits-fixture.json";
  const codemodEntryPath = "scripts/fixture-codemod.mjs";
  const helperPath = "scripts/fixture-codemod-lib.mjs";
  const moveResolutionPath =
    "docs/governance/candidates/v4-roadmap/migration/issue9999-resolution-table-fixture.json";
  const sha256 = (value: string): string =>
    createHash("sha256").update(value, "utf8").digest("hex");
  const protectedMove = options.protectedMove ?? false;
  try {
    git(root, "init", "--quiet");
    git(root, "config", "user.email", "test@example.invalid");
    git(root, "config", "user.name", "UT-TDD test");
    writeRepoFile(root, "docs/design/harness/x.md", "original\n");
    writeRepoFile(root, "docs/test-design/harness/y.md", "test design\n");
    writeRepoFile(root, "src/a.ts", 'export const design = "docs/design/harness/x.md";\n');
    writeRepoFile(root, "docs/templates/p/template.txt", "template\n");
    writeRepoFile(root, "docs/templates/v.json", '{"version":1}\n');
    writeRepoFile(root, "tests/t.test.ts", 'test("original", () => {});\n');
    const original = commit(root, "fixture O");

    const moves = [
      ...(protectedMove
        ? [{ from: "docs/design/harness/x.md", to: "design/harness/x.md", kind: "file" }]
        : []),
      { from: "docs/templates/p", to: "product/parts/templates/prompts", kind: "dir" },
      {
        from: "docs/templates/v.json",
        to: "product/parts/templates/state/vmodel.json",
        kind: "file",
      },
    ];
    const moveTable = `${JSON.stringify({ schema_version: 1, base_commit: original, moves }, null, 2)}\n`;
    const moveTableSha256 = sha256(moveTable);
    const handEdits = `${JSON.stringify(
      {
        schema_version: 1,
        move_table_sha256: moveTableSha256,
        files: protectedMove ? [{ path: "tests/t.test.ts", reason: "fixture manual edit" }] : [],
      },
      null,
      2,
    )}\n`;
    const handEditsSha256 = sha256(handEdits);

    git(root, "checkout", "-b", "expected");
    if (protectedMove) {
      mkdirSync(join(root, "design", "harness"), { recursive: true });
      git(root, "mv", "docs/design/harness/x.md", "design/harness/x.md");
    }
    mkdirSync(join(root, "product", "parts", "templates"), { recursive: true });
    git(root, "mv", "docs/templates/p", "product/parts/templates/prompts");
    mkdirSync(join(root, "product", "parts", "templates", "state"), { recursive: true });
    git(root, "mv", "docs/templates/v.json", "product/parts/templates/state/vmodel.json");
    if (protectedMove)
      writeRepoFile(root, "src/a.ts", 'export const design = "design/harness/x.md";\n');
    const expectedCommit = commit(root, "fixture expected tree");
    const expectedTree = git(root, "rev-parse", `${expectedCommit}^{tree}`).trim();

    git(root, "checkout", "-b", "base", original);
    writeRepoFile(root, moveTablePath, moveTable);
    writeRepoFile(root, handEditsPath, handEdits);
    writeRepoFile(root, codemodEntryPath, 'import "./fixture-codemod-lib.mjs";\n');
    writeRepoFile(root, helperPath, "export const fixture = true;\n");
    const base = commit(root, "fixture B with pinned inputs");

    git(root, "checkout", "-b", "pr");
    if (protectedMove) {
      const codemodDiff = execFileSync(
        "git",
        ["-C", root, "diff", "--binary", original, expectedCommit],
        { encoding: "buffer" },
      );
      execFileSync("git", ["-C", root, "apply", "--index"], { input: codemodDiff });
    }
    if (protectedMove) {
      writeRepoFile(root, "tests/t.test.ts", 'test("manual", () => {});\n');
    }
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
      writeRepoFile(root, moveResolutionPath, '{"schema_version":1,"rows":[]}\n');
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
      resolution_table: { status: "empty", path: "", sha256: "" },
      counts: {},
      hits: [],
      stop_reasons: [],
      stopped: [],
      tail_generic: [],
      excluded: [],
      moved_file_count: protectedMove ? 3 : 2,
      rewritten_file_count: protectedMove ? 1 : 0,
      tree_oid: expectedTree,
    };
    return {
      root,
      original,
      base,
      head,
      pr,
      expectedTree,
      moveTablePath,
      moveTableSha256,
      handEditsPath,
      handEditsSha256,
      codemodEntryPath,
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
    resolutionsSha256: null,
  };
}

export function fixtureCodemod(
  fixture: MoveFixture,
  requests: unknown[] = [],
): RestructureCodemodPort {
  return {
    buildExpectedTree: (request) => {
      requests.push(request);
      return { ok: true, treeOid: fixture.expectedTree, report: fixture.report };
    },
  };
}

export async function evaluateMoveFixture(
  fixture: MoveFixture,
  headRef = fixture.head,
  requests: unknown[] = [],
): Promise<CheckResult> {
  return (await loadGate()).checkDesignProtection({
    baseRef: fixture.base,
    headRef,
    git: new SystemGitCommandPort(fixture.root),
    pin: fixturePinFrom(fixture),
    codemod: fixtureCodemod(fixture, requests),
  });
}

export function makeMetadataOnlyCommit(fixture: MoveFixture): string {
  const tree = git(fixture.root, "rev-parse", `${fixture.head}^{tree}`).trim();
  return execFileSync(
    "git",
    [
      "-C",
      fixture.root,
      "-c",
      "user.name=Alternate fixture author",
      "-c",
      "user.email=alternate@example.invalid",
      "commit-tree",
      tree,
      "-p",
      fixture.base,
      "-p",
      fixture.pr,
    ],
    {
      encoding: "utf8",
      input: "fixture H with alternate metadata\n",
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: "2001-01-01T00:00:00Z",
        GIT_COMMITTER_DATE: "2001-01-01T00:00:00Z",
      },
    },
  ).trim();
}

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PinnedNodeDependencyError,
  writePinnedNodeDependencyBootstrap,
} from "../src/restructure/pinned-node-dependency-bootstrap.ts";
import { buildRestructureCommit } from "../src/restructure/reference-codemod.ts";
import { planReferenceRewrites, rewriteBlob } from "../src/restructure/reference-rewrite.ts";
import { scanReferences } from "../src/restructure/reference-scan.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const SNAPSHOT_ROOT = headSnapshotRoot();

function git(root: string, args: readonly string[], input?: Buffer): Buffer {
  return execFileSync("git", ["-C", root, ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

describe("restructure codemod orchestration", () => {
  it("CANDIDATE-U-RCODEMOD-091: rejects invalid pinned dependency inputs before writing a loader", () => {
    const sourceLock = JSON.parse(
      readFileSync(join(SNAPSHOT_ROOT, "package-lock.json"), "utf8"),
    ) as {
      packages: Record<string, { dependencies?: Record<string, unknown>; version?: unknown }>;
    };
    type InvalidCase = {
      name: string;
      skipLock?: boolean;
      lockText?: string;
      prepare?: (lock: typeof sourceLock, dependency: string) => void;
      resolve?: (root: string, dependency: string) => string;
      preparePackage?: (root: string, dependency: string, version: string) => string;
    };
    const cases: InvalidCase[] = [
      { name: "missing lock", skipLock: true },
      { name: "invalid lock JSON", lockText: "{invalid" },
      {
        name: "missing package table",
        prepare: (lock: typeof sourceLock) => Reflect.set(lock, "packages", undefined),
      },
      {
        name: "missing root package specifier",
        prepare: (lock: typeof sourceLock, dependency: string) => {
          const dependencies = lock.packages[""]?.dependencies;
          if (!dependencies) throw new Error("test lock has no root dependency table");
          delete dependencies[dependency];
        },
      },
      {
        name: "missing package entry",
        prepare: (lock: typeof sourceLock, dependency: string) =>
          delete lock.packages[`node_modules/${dependency}`],
      },
      {
        name: "missing package version",
        prepare: (lock: typeof sourceLock, dependency: string) => {
          const entry = lock.packages[`node_modules/${dependency}`];
          if (!entry) throw new Error("test lock has no package entry");
          delete entry.version;
        },
      },
      {
        name: "range instead of exact pin",
        prepare: (lock: typeof sourceLock, dependency: string) => {
          const version = lock.packages[`node_modules/${dependency}`]?.version;
          const dependencies = lock.packages[""]?.dependencies;
          if (version === undefined || !dependencies)
            throw new Error("test lock is missing the expected package pin");
          dependencies[dependency] = `^${String(version)}`;
        },
      },
      {
        name: "root pin differs from lock version",
        prepare: (lock: typeof sourceLock, dependency: string) => {
          const dependencies = lock.packages[""]?.dependencies;
          if (!dependencies) throw new Error("test lock has no root dependency table");
          dependencies[dependency] = "0.0.0";
        },
      },
      {
        name: "unresolvable dependency",
        resolve: (root: string, dependency: string) => {
          throw new Error(`ERR_MODULE_NOT_FOUND: ${dependency} from ${root}`);
        },
      },
      {
        name: "non-file URL",
        resolve: (_root: string, dependency: string) =>
          dependency === "marked" ? "node:fs" : "https://example.invalid/typescript.js",
      },
      {
        name: "resolved entry does not exist",
        resolve: (root: string, dependency: string) =>
          pathToFileURL(join(root, `${dependency}.missing.js`)).href,
      },
      {
        name: "resolved entry is not a regular file",
        resolve: (root: string, dependency: string) => {
          const directory = join(root, dependency);
          mkdirSync(directory);
          return pathToFileURL(directory).href;
        },
      },
      {
        name: "package metadata is missing",
        preparePackage: (root: string, dependency: string) => {
          const entry = join(root, `${dependency}.js`);
          writeFileSync(entry, "export {};\n", "utf8");
          return pathToFileURL(entry).href;
        },
      },
      {
        name: "package metadata name differs",
        preparePackage: (root: string, dependency: string, version: string) => {
          const directory = join(root, dependency);
          mkdirSync(directory);
          writeFileSync(join(directory, "index.js"), "export {};\n", "utf8");
          writeFileSync(
            join(directory, "package.json"),
            JSON.stringify({ name: "other", version }),
            "utf8",
          );
          return pathToFileURL(join(directory, "index.js")).href;
        },
      },
      {
        name: "installed version differs",
        preparePackage: (root: string, dependency: string) => {
          const directory = join(root, dependency);
          mkdirSync(directory);
          writeFileSync(join(directory, "index.js"), "export {};\n", "utf8");
          writeFileSync(
            join(directory, "package.json"),
            JSON.stringify({ name: dependency, version: "0.0.0" }),
            "utf8",
          );
          return pathToFileURL(join(directory, "index.js")).href;
        },
      },
    ];

    for (const dependency of ["marked", "typescript"])
      for (const testCase of cases) {
        const root = mkdtempSync(join(tmpdir(), "ut-tdd-pinned-dependency-invalid-"));
        const bootstrapPath = join(root, "pinned-dependencies.mjs");
        try {
          const lock = structuredClone(sourceLock);
          testCase.prepare?.(lock, dependency);
          const lockfilePath = join(root, "package-lock.json");
          if (!testCase.skipLock)
            writeFileSync(lockfilePath, testCase.lockText ?? JSON.stringify(lock), "utf8");
          const validPackageUrls = new Map<string, string>();
          for (const name of ["marked", "typescript"]) {
            const directory = join(root, `valid-${name}`);
            mkdirSync(directory);
            writeFileSync(join(directory, "index.js"), "export {};\n", "utf8");
            writeFileSync(
              join(directory, "package.json"),
              JSON.stringify({
                name,
                version: String(sourceLock.packages[`node_modules/${name}`]?.version),
              }),
              "utf8",
            );
            validPackageUrls.set(name, pathToFileURL(join(directory, "index.js")).href);
          }
          const resolvedPackage = testCase.preparePackage?.(
            root,
            dependency,
            String(sourceLock.packages[`node_modules/${dependency}`]?.version ?? "0.0.0"),
          );
          expect(
            () =>
              writePinnedNodeDependencyBootstrap({
                path: bootstrapPath,
                lockfilePath,
                resolveDependency: (specifier: string) => {
                  if (specifier !== dependency) {
                    const url = validPackageUrls.get(specifier);
                    if (!url) throw new Error(`no test package URL for ${specifier}`);
                    return url;
                  }
                  const url =
                    resolvedPackage ??
                    testCase.resolve?.(root, specifier) ??
                    validPackageUrls.get(specifier);
                  if (!url) throw new Error(`no test package URL for ${specifier}`);
                  return url;
                },
              }),
            `${dependency}: ${testCase.name}`,
          ).toThrow(PinnedNodeDependencyError);
          expect(
            existsSync(bootstrapPath),
            `${dependency}: ${testCase.name} writes no loader`,
          ).toBe(false);
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      }
  });

  it("keeps same-directory TS imports relative while recomputing Markdown links", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-relative-same-dir-"));
    try {
      git(root, ["init", "--quiet"]);
      git(root, ["config", "user.name", "Fixture"]);
      git(root, ["config", "user.email", "fixture@example.invalid"]);
      mkdirSync(join(root, "src"), { recursive: true });
      mkdirSync(join(root, "docs", "guide"), { recursive: true });
      const moduleSource = Buffer.from('import next from "./b.js";\n', "utf8");
      const markdownSource = Buffer.from("[next](./b.md)\n", "utf8");
      writeFileSync(join(root, "src", "a.ts"), moduleSource);
      writeFileSync(join(root, "src", "b.js"), "export default 1;\n", "utf8");
      writeFileSync(join(root, "docs", "guide", "a.md"), markdownSource);
      writeFileSync(join(root, "docs", "guide", "b.md"), "# Next\n", "utf8");
      git(root, ["add", "."]);
      git(root, ["commit", "--quiet", "-m", "base"]);
      const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
      const moves = [
        { from: "src", to: "lib", kind: "dir" as const },
        { from: "docs/guide", to: "docs/manual", kind: "dir" as const },
      ];
      const scan = scanReferences({ repo: root, baseCommit, moves });
      const plan = planReferenceRewrites({
        hits: scan.hits.map((hit) => ({ ...hit, replacement: "" })),
        moves,
        resolutions: [],
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) throw new Error(JSON.stringify(plan));
      const moduleRewrite = rewriteBlob(
        moduleSource,
        plan.edits.filter((edit) => edit.file === "src/a.ts"),
      );
      const markdownRewrite = rewriteBlob(
        markdownSource,
        plan.edits.filter((edit) => edit.file === "docs/guide/a.md"),
      );

      expect(moduleRewrite.ok).toBe(true);
      expect(markdownRewrite.ok).toBe(true);
      if (!moduleRewrite.ok || !markdownRewrite.ok) {
        throw new Error(JSON.stringify({ moduleRewrite, markdownRewrite }));
      }
      expect(moduleRewrite.bytes.toString("utf8")).toBe('import next from "./b.js";\n');
      expect(markdownRewrite.bytes.toString("utf8")).toBe("[next](b.md)\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("applies one scan plan into a parented exact head without changing checkout state", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-build-"));
    try {
      git(root, ["init", "--quiet"]);
      git(root, ["config", "user.name", "Fixture"]);
      git(root, ["config", "user.email", "fixture@example.invalid"]);
      git(root, ["config", "core.autocrlf", "false"]);
      mkdirSync(join(root, "docs", "templates", "prompts"), { recursive: true });
      writeFileSync(
        join(root, "docs", "templates", "prompts", "README.md"),
        "template\r\n",
        "utf8",
      );
      writeFileSync(join(root, "consumer.ts"), "docs/templates/prompts\r\n", "utf8");
      git(root, ["add", "docs/templates/prompts/README.md", "consumer.ts"]);
      git(root, ["commit", "--quiet", "-m", "base"]);

      const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
      const templateOid = git(root, ["rev-parse", "HEAD:docs/templates/prompts/README.md"])
        .toString("ascii")
        .trim();
      const consumerOid = git(root, ["rev-parse", "HEAD:consumer.ts"]).toString("ascii").trim();
      const templateBytes = git(root, ["cat-file", "blob", templateOid]);
      const consumerBytes = git(root, ["cat-file", "blob", consumerOid]);
      expect(consumerBytes).toEqual(Buffer.from("docs/templates/prompts\r\n", "utf8"));
      const indexBefore = readFileSync(join(root, ".git", "index"));
      const refsBefore = git(root, ["show-ref", "--head"]);
      const oldPath = "docs/templates/prompts";

      const result = buildRestructureCommit({
        repo: root,
        baseCommit,
        codemodCommit: baseCommit,
        moveTablePath: "docs/governance/candidates/v4-roadmap/migration/issue2237-moves.json",
        moveTableSha256: "a".repeat(64),
        moves: [{ from: "docs/templates/prompts", to: "product/parts/prompts", kind: "dir" }],
        baseEntries: [
          { mode: "100644", oid: templateOid, path: "docs/templates/prompts/README.md" },
          { mode: "100644", oid: consumerOid, path: "consumer.ts" },
        ],
        baseBlobs: new Map([
          [templateOid, templateBytes],
          [consumerOid, consumerBytes],
        ]),
        hits: [
          {
            file: "consumer.ts",
            blob: consumerOid,
            offset: 0,
            end: Buffer.byteLength(oldPath),
            kind: "path",
            from: oldPath,
            text: oldPath,
            replacement: "product/parts/prompts",
          },
        ],
        counts: { path: 1 },
        resolutionTables: [],
        normalizePath: (path) => path.toLowerCase(),
        commitMessage: "codemod exact head",
      });

      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(JSON.stringify(result.report));
      expect(
        git(root, ["rev-parse", `${result.commitOid}^`])
          .toString("ascii")
          .trim(),
      ).toBe(baseCommit);
      expect(
        git(root, ["rev-parse", `${result.commitOid}^{tree}`])
          .toString("ascii")
          .trim(),
      ).toBe(result.treeOid);
      expect(git(root, ["show", `${result.commitOid}:consumer.ts`])).toEqual(
        Buffer.from("product/parts/prompts\r\n", "utf8"),
      );
      expect(git(root, ["show", `${result.commitOid}:product/parts/prompts/README.md`])).toEqual(
        templateBytes,
      );
      expect(result.report).toMatchObject({
        tree_oid: result.treeOid,
        moved_file_count: 1,
        rewritten_file_count: 1,
        stopped: [],
      });
      expect(readFileSync(join(root, ".git", "index"))).toEqual(indexBefore);
      expect(git(root, ["show-ref", "--head"])).toEqual(refsBefore);
      expect(readFileSync(join(root, "docs", "templates", "prompts", "README.md"))).toEqual(
        Buffer.from("template\r\n", "utf8"),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports unresolved stopping hits without creating a commit or moving refs", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-unresolved-"));
    try {
      git(root, ["init", "--quiet"]);
      git(root, ["config", "user.name", "Fixture"]);
      git(root, ["config", "user.email", "fixture@example.invalid"]);
      writeFileSync(join(root, "notes.md"), "L6-function-design\n", "utf8");
      git(root, ["add", "notes.md"]);
      git(root, ["commit", "--quiet", "-m", "base"]);
      const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
      const blobOid = git(root, ["rev-parse", "HEAD:notes.md"]).toString("ascii").trim();
      const blobBytes = git(root, ["cat-file", "blob", blobOid]);
      const refsBefore = git(root, ["show-ref", "--head"]);
      const result = buildRestructureCommit({
        repo: root,
        baseCommit,
        codemodCommit: baseCommit,
        moveTablePath: "docs/governance/candidates/v4-roadmap/migration/issue2237-moves.json",
        moveTableSha256: "a".repeat(64),
        moves: [{ from: "notes.md", to: "new-notes.md", kind: "file" }],
        baseEntries: [{ mode: "100644", oid: blobOid, path: "notes.md" }],
        baseBlobs: new Map([[blobOid, blobBytes]]),
        hits: [
          {
            file: "notes.md",
            blob: blobOid,
            offset: 0,
            end: Buffer.byteLength("L6-function-design"),
            kind: "tail_distinctive",
            from: "docs/design/harness/L6-function-design",
            text: "L6-function-design",
            replacement: "",
          },
        ],
        counts: { tail_distinctive: 1 },
        resolutionTables: [],
        normalizePath: (path) => path.toLowerCase(),
        commitMessage: "must not be created",
      });

      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected unresolved content stop");
      expect(result.report.stop_reasons).toMatchObject([{ reason: "unresolved" }]);
      expect(result.report.stopped[0]?.hits?.[0]?.kind).toBe("tail_distinctive");
      expect(git(root, ["show-ref", "--head"])).toEqual(refsBefore);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("writes deterministic report bytes separately from commit OIDs across author dates", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-cli-report-"));
    try {
      git(root, ["init", "--quiet"]);
      git(root, ["config", "user.name", "Fixture"]);
      git(root, ["config", "user.email", "fixture@example.invalid"]);
      mkdirSync(join(root, "docs", "templates", "prompts"), { recursive: true });
      writeFileSync(join(root, "docs", "templates", "prompts", "readme.md"), "template\n", "utf8");
      writeFileSync(join(root, "consumer.ts"), "docs/templates/prompts\n", "utf8");
      git(root, ["add", "."]);
      git(root, ["commit", "--quiet", "-m", "base"]);
      const baseCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
      git(root, ["update-ref", "refs/remotes/origin/main", baseCommit]);

      const tablePath = "docs/governance/candidates/v4-roadmap/migration/issue2237-moves-cli.json";
      const tableBytes = Buffer.from(
        `${JSON.stringify({
          schema_version: 1,
          base_commit: baseCommit,
          moves: [{ from: "docs/templates/prompts", to: "product/parts/prompts", kind: "dir" }],
        })}\n`,
        "utf8",
      );
      mkdirSync(join(root, ...tablePath.split("/").slice(0, -1)), { recursive: true });
      writeFileSync(join(root, ...tablePath.split("/")), tableBytes);
      git(root, ["add", tablePath]);
      git(root, ["commit", "--quiet", "-m", "freeze input"]);
      const codemodCommit = git(root, ["rev-parse", "HEAD"]).toString("ascii").trim();
      const tableSha256 = createHash("sha256").update(tableBytes).digest("hex");
      const reportPath = join(root, "report.json");
      const snapshotRoot = SNAPSHOT_ROOT;
      const scriptPath = join(snapshotRoot, "scripts", "codemod-restructure.mjs");
      expect(existsSync(join(root, "node_modules"))).toBe(false);
      const dependencyBootstrap = writePinnedNodeDependencyBootstrap({
        path: join(root, "pinned-dependencies.mjs"),
        lockfilePath: join(snapshotRoot, "package-lock.json"),
      });
      const args = [
        ...dependencyBootstrap,
        scriptPath,
        "--base-commit",
        baseCommit,
        "--move-table",
        tablePath,
        "--move-table-sha256",
        tableSha256,
        "--codemod-commit",
        codemodCommit,
        "--report-file",
        reportPath,
      ];
      const firstCommit = execFileSync(process.execPath, args, {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
          GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
        },
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
      const firstReport = readFileSync(reportPath);
      const secondCommit = execFileSync(process.execPath, args, {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: "2026-02-01T00:00:00Z",
          GIT_COMMITTER_DATE: "2026-02-01T00:00:00Z",
        },
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
      const secondReport = readFileSync(reportPath);

      expect(firstCommit).toMatch(/^[0-9a-f]{40}$/);
      expect(secondCommit).toMatch(/^[0-9a-f]{40}$/);
      expect(secondCommit).not.toBe(firstCommit);
      expect(secondReport).toEqual(firstReport);
      const report = JSON.parse(firstReport.toString("utf8"));
      expect(report).toMatchObject({
        base_commit: baseCommit,
        codemod_commit: codemodCommit,
        move_table_sha256: tableSha256,
        moved_file_count: 1,
        rewritten_file_count: 1,
      });
      expect(report).not.toHaveProperty("commit_oid");
      expect(JSON.stringify(report)).not.toContain(root);
      expect(
        git(root, ["rev-parse", `${firstCommit}^{tree}`])
          .toString("ascii")
          .trim(),
      ).toBe(report.tree_oid);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 90_000);

  it("CANDIDATE-U-RCODEMOD-092: resolves both pinned imports only through the isolated bootstrap", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-pinned-imports-"));
    try {
      expect(existsSync(join(root, "node_modules"))).toBe(false);
      const bootstrapArgs = writePinnedNodeDependencyBootstrap({
        path: join(root, "pinned-dependencies.mjs"),
        lockfilePath: join(SNAPSHOT_ROOT, "package-lock.json"),
      });
      const dependencyProbe = [
        "const marked = await import('marked');",
        "const typescript = await import('typescript');",
        "console.log(JSON.stringify({",
        "  markedUrl: import.meta.resolve('marked'),",
        "  typescriptUrl: import.meta.resolve('typescript'),",
        "  markedParse: typeof marked.parse,",
        "  typescriptVersion: typescript.version ?? typescript.default?.version,",
        "}));",
      ].join("\n");
      const dependencyProbeCommand = spawnSync(
        process.execPath,
        [...bootstrapArgs, "--input-type=module", "-e", dependencyProbe],
        { cwd: root, env: process.env, encoding: "utf8", windowsHide: true },
      );
      expect(
        dependencyProbeCommand.status,
        dependencyProbeCommand.error?.message ?? dependencyProbeCommand.stderr,
      ).toBe(0);
      const dependencyProbeResult = JSON.parse(dependencyProbeCommand.stdout) as {
        markedUrl: string;
        typescriptUrl: string;
        markedParse: string;
        typescriptVersion: string;
      };
      expect(dependencyProbeResult).toMatchObject({
        markedUrl: import.meta.resolve("marked"),
        typescriptUrl: import.meta.resolve("typescript"),
        markedParse: "function",
        typescriptVersion: "5.9.3",
      });

      const cleanChildEnv = { ...process.env };
      delete cleanChildEnv.NODE_OPTIONS;
      delete cleanChildEnv.NODE_PATH;
      const withoutBootstrap = spawnSync(
        process.execPath,
        ["--input-type=module", "-e", dependencyProbe],
        { cwd: root, env: cleanChildEnv, encoding: "utf8", windowsHide: true },
      );
      expect(withoutBootstrap.status).not.toBe(0);
      expect(withoutBootstrap.stderr).toContain("ERR_MODULE_NOT_FOUND");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a dependency lock mismatch before writing a Node bootstrap", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-restructure-dependency-lock-"));
    const snapshotRoot = SNAPSHOT_ROOT;
    try {
      const lock = JSON.parse(readFileSync(join(snapshotRoot, "package-lock.json"), "utf8")) as {
        packages?: Record<string, { dependencies?: Record<string, string>; version?: string }>;
      };
      const rootPackage = lock.packages?.[""];
      const markedPackage = lock.packages?.["node_modules/marked"];
      if (!rootPackage?.dependencies || !markedPackage)
        throw new Error("snapshot lockfile has no direct marked package entry");
      rootPackage.dependencies.marked = "0.0.0";
      markedPackage.version = "0.0.0";
      const lockfilePath = join(root, "package-lock.json");
      const bootstrapPath = join(root, "pinned-dependencies.mjs");
      writeFileSync(lockfilePath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");

      expect(() =>
        writePinnedNodeDependencyBootstrap({ path: bootstrapPath, lockfilePath }),
      ).toThrow(/marked.*(?:lock|version)|(?:lock|version).*marked/i);
      expect(existsSync(bootstrapPath)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

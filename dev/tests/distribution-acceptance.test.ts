import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { collectDistributionCandidatePaths } from "../../src/cli/distribution.ts";
import { CODEX_GIT_ROOT_PREFIX } from "../../src/lint/hook-invocation.ts";
import {
  deriveArtifactInventoryDigest,
  deriveReleaseId,
  deriveReleaseRecordDigest,
} from "../../src/schema/release-manifest.ts";
import {
  buildCleanDistributionPlan,
  gitAddPathspecCommands,
  materializeReleaseArtifacts,
} from "../../src/setup/index.ts";
import { derivePackPublicationAssets } from "../../src/setup/pack-publication-assets.ts";
import { VMODEL_TEMPLATE_C1_NAMES } from "../../src/setup/vmodel-template-assets.ts";
import {
  CLEAN_PACK_TAG,
  createCleanPackTree,
  type InstalledCleanPack,
  runBareUtTdd,
  runGit,
  runNode,
  runNpm,
} from "./support/clean-pack-acceptance-fixture.ts";
import { describe, expect, heavyAfterAll, heavyBeforeAll, it } from "./support/hook-bounds.ts";
import { c1GovJson, placed } from "./support/placed-repo-path.ts";
import * as privacyHome from "./support/privacy-denylist-home.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const repoRoot = process.cwd();

const tree = createCleanPackTree();
heavyAfterAll(["teardown", 180_000], () => tree.remove());

interface Candidate009RawGitEntry {
  readonly path: string;
  readonly mode: string;
  readonly bytes: Buffer;
}

function readCandidate009HeadTree(root: string): Map<string, Candidate009RawGitEntry> {
  const records = execFileSync("git", ["ls-tree", "-r", "-z", "--full-tree", "HEAD"], {
    cwd: root,
    encoding: "buffer",
  })
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const treeEntries = records.map((record) => {
    const match = /^(\d{6}) blob ([a-f0-9]{40})\t(.+)$/.exec(record);
    if (!match) throw new Error(`unexpected raw Git tree record: ${record}`);
    return { mode: match[1], objectId: match[2], path: match[3] };
  });
  const objectIds = [...new Set(treeEntries.map((entry) => entry.objectId))];
  const batch = objectIds.length
    ? execFileSync("git", ["cat-file", "--batch"], {
        cwd: root,
        input: Buffer.from(`${objectIds.join("\n")}\n`, "ascii"),
        encoding: "buffer",
        maxBuffer: 256 * 1024 * 1024,
      })
    : Buffer.alloc(0);
  const blobs = new Map<string, Buffer>();
  let offset = 0;
  for (const expectedObjectId of objectIds) {
    const headerEnd = batch.indexOf(0x0a, offset);
    if (headerEnd < 0) throw new Error("raw Git batch response is missing a header terminator");
    const header = batch.subarray(offset, headerEnd).toString("ascii");
    const match = /^([a-f0-9]{40}) blob (0|[1-9][0-9]*)$/.exec(header);
    if (!match || match[1] !== expectedObjectId)
      throw new Error(`unexpected raw Git batch header: ${header}`);
    const size = Number(match[2]);
    const contentStart = headerEnd + 1;
    const contentEnd = contentStart + size;
    if (!Number.isSafeInteger(size) || contentEnd >= batch.length || batch[contentEnd] !== 0x0a)
      throw new Error(`invalid raw Git batch blob size or delimiter: ${header}`);
    const bytes = Buffer.from(batch.subarray(contentStart, contentEnd));
    const actualObjectId = createHash("sha1")
      .update(Buffer.from(`blob ${size}\0`, "ascii"))
      .update(bytes)
      .digest("hex");
    if (actualObjectId !== expectedObjectId)
      throw new Error(`raw Git batch blob hash mismatch: ${expectedObjectId}`);
    blobs.set(expectedObjectId, bytes);
    offset = contentEnd + 1;
  }
  if (offset !== batch.length) throw new Error("raw Git batch response has trailing bytes");
  const entries = new Map<string, Candidate009RawGitEntry>();
  for (const entry of treeEntries) {
    const bytes = blobs.get(entry.objectId);
    if (!bytes) throw new Error(`raw Git batch blob missing: ${entry.objectId}`);
    entries.set(entry.path, { path: entry.path, mode: entry.mode, bytes });
  }
  return entries;
}

function candidate009Hash(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

describe("clean distribution local acceptance smoke", () => {
  it("source candidates use the HEAD tree and exclude untracked allowed-prefix files", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-distribution-candidates-"));
    try {
      mkdirSync(join(root, "scripts"), { recursive: true });
      writeFileSync(join(root, "scripts", "tracked.ts"), "export {}\n", "utf8");
      writeFileSync(join(root, "scripts", "untracked.ts"), "secret workspace state\n", "utf8");
      runGit(root, ["init", "--quiet"]);
      runGit(root, ["config", "user.email", "test@example.invalid"]);
      runGit(root, ["config", "user.name", "UT test"]);
      runGit(root, ["add", "scripts/tracked.ts"]);
      runGit(root, ["commit", "--quiet", "-m", "fixture"]);

      expect(collectDistributionCandidatePaths(root)).toEqual(["scripts/tracked.ts"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("Git work trees without a committed HEAD fail closed instead of using workspace files", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-distribution-unborn-head-"));
    try {
      mkdirSync(join(root, "scripts"), { recursive: true });
      writeFileSync(join(root, "scripts", "untracked.ts"), "workspace state\n", "utf8");
      runGit(root, ["init", "--quiet"]);

      expect(() => collectDistributionCandidatePaths(root)).toThrow(
        "Git work tree has no readable HEAD tree",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("clean unpacked trees use the filesystem candidate fallback without Git HEAD", () => {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-distribution-clean-tree-"));
    try {
      mkdirSync(join(root, "scripts"), { recursive: true });
      writeFileSync(join(root, "scripts", "pack-entry.js"), "console.log('ok')\n", "utf8");
      expect(collectDistributionCandidatePaths(root)).toEqual(["scripts/pack-entry.js"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("PLAN-L7-413 D-1: sync-stage is idempotent when the outDir already has its manifest", () => {
    const cleanRoot = tree.root();
    const stageDir = join(cleanRoot, ".stage");
    try {
      const args = [
        join(repoRoot, "src", "cli.ts"),
        "distribution",
        "sync-stage",
        "--tag",
        CLEAN_PACK_TAG,
        "--out",
        stageDir,
        "--json",
      ];
      const first = runNode(cleanRoot, args);
      expect(first.status, first.stderr || first.stdout).toBe(0);
      const second = runNode(cleanRoot, args);
      expect(second.status, second.stderr || second.stdout).toBe(0);
      expect(JSON.parse(second.stdout).ok).toBe(true);
    } finally {
      removeTestTree(stageDir);
    }
  }, 120_000);

  it("PLAN-L7-413 D-2: denied 入力は出荷集合へ決して到達しない (構造 fence)", () => {
    // deny 対象 (allow 外・allow 内 carve-out の両方) は excludedPaths 行きで、
    // artifactPaths / violation には現れない。violation は出力ガード (include filter 退行
    // や remap の denied 空間衝突時のみ fire) — 入力に denied があるだけでは blocked に
    // ならない (full repo walk は denied 常在のため、恒常 blocked は誤 fail-close)。
    const plan = buildCleanDistributionPlan({
      paths: [
        "README.md",
        "LICENSE",
        "package.json",
        "src/cli.ts",
        ".ut-tdd/x",
        "docs/plans/x.md",
        "src/web/leak.ts",
      ],
    });
    expect(plan.denylistViolations).toEqual([]);
    for (const denied of [".ut-tdd/x", "docs/plans/x.md", "src/web/leak.ts"]) {
      expect(plan.artifactPaths).not.toContain(denied);
      expect(plan.excludedPaths).toContain(denied);
    }
  });

  it("PLAN-L7-413 D-3: deletion paths are staged by generated Pack commands", () => {
    const commands = gitAddPathspecCommands("C:/pack", ["README.md"], ["obsolete.txt"]);
    expect(commands.join("\n")).toContain('git -C C:/pack rm --ignore-unmatch -- "obsolete.txt"');
  });

  it("PLAN-L7-413 D-4: a blocked export neither packages nor prunes", () => {
    privacyHome.stubSyntheticPrivacyHome();
    const cleanRoot = tree.root();
    const releaseDir = join(cleanRoot, ".release");
    const packDir = join(cleanRoot, ".pack");
    const license = join(cleanRoot, "LICENSE");
    const licenseBytes = readFileSync(license);
    try {
      // blocked は missingRequired で誘発する (denied 入力は D-2 followup により通常除外で
      // あって blocked にならないため)。
      rmSync(license);
      const cli = (...args: string[]) =>
        runNode(cleanRoot, [join(repoRoot, "src", "cli.ts"), "distribution", ...args]);
      const result = cli("package", "--tag", "v0.0.0-blocked", "--out", releaseDir, "--json");
      expect(result.status).toBe(1);
      expect(JSON.parse(result.stdout).ok).toBe(false);
      expect(existsSync(join(releaseDir, "v0.0.0-blocked.tar.gz"))).toBe(false);

      mkdirSync(packDir, { recursive: true });
      const obsolete = join(packDir, "obsolete.txt");
      writeFileSync(obsolete, "must not be pruned\n", "utf8");
      const pack = cli("sync-pack", "--repo-dir", packDir, "--prune-local", "--json");
      expect(pack.status).toBe(1);
      expect(JSON.parse(pack.stdout).pack.prunedPaths).toEqual([]);
      expect(existsSync(obsolete)).toBe(true);
    } finally {
      // 共有の tree を後の test のために元へ戻す。
      writeFileSync(license, licenseBytes);
      for (const path of [releaseDir, packDir]) removeTestTree(path);
    }
  }, 120_000);

  describe("installed clean Pack", () => {
    let pack: InstalledCleanPack;
    heavyBeforeAll("pack", async () => {
      pack = await tree.installed();
    });

    it("U-SETUP-013 / AT-DIST-001: the planned clean artifact set installs with npm ci", () => {
      const { plan, install, trackedBuildInputs, vmodelBuildInputs } = pack;
      expect(plan.ok).toBe(true);
      expect(plan.missingRequired).toEqual([]);
      expect(plan.denylistViolations).toEqual([]);
      expect(vmodelBuildInputs.length).toBe(VMODEL_TEMPLATE_C1_NAMES.length + 1);
      for (const path of vmodelBuildInputs) expect(trackedBuildInputs).toContain(path);
      expect(pack.tagCommit).toMatch(/^[a-f0-9]{40}$/);
      expect(install.status, install.stderr || install.stdout).toBe(0);
      const tagAfterInstall = runNode(
        pack.root,
        [
          "-e",
          "const { spawnSync } = require('node:child_process'); const r = spawnSync('git', ['rev-parse', '--verify', 'refs/tags/v0.0.0-accept^{commit}'], { encoding: 'utf8' }); process.stdout.write(JSON.stringify({ status: r.status, stdout: r.stdout, stderr: r.stderr }));",
        ],
        pack.env,
      );
      expect(tagAfterInstall.status, tagAfterInstall.stderr || tagAfterInstall.stdout).toBe(0);
      expect(JSON.parse(tagAfterInstall.stdout).stdout.trim()).toMatch(/^[a-f0-9]{40}$/);
      const packPackageJson = JSON.parse(readFileSync(join(pack.root, "package.json"), "utf8")) as {
        scripts: Record<string, string>;
      };
      expect(packPackageJson.scripts.test).toBe("npm run test:pack");
      expect(packPackageJson.scripts["test:pack"]).toContain("scripts/run-vitest-snapshot.ts");
      expect(packPackageJson.scripts["test:pack"]).toContain(
        "tests/distribution-acceptance.test.ts",
      );
      expect(packPackageJson.scripts["test:source"]).toBe("npm run test:vitest-snapshot");
    });

    it("U-SETUP-013 / AT-DIST-001: node and the bare ut-tdd command report the same status surface", () => {
      const status = runNode(pack.root, ["src/cli.ts", "status", "--json"], pack.env);
      expect(status.status, status.stderr || status.stdout).toBe(0);
      const statusJson = JSON.parse(status.stdout);
      expect(statusJson.availableRuntimes).toContain("codex");

      const bareStatus = runBareUtTdd(pack.root, ["status", "--json"], pack.env);
      expect(bareStatus.status, bareStatus.stderr || bareStatus.stdout).toBe(0);
      expect(JSON.parse(bareStatus.stdout).availableRuntimes).toContain("codex");

      const codexHooks = JSON.parse(
        readFileSync(join(pack.root, "docs/templates/adapter/.codex/hooks.json"), "utf8"),
      ) as {
        hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]>;
      };
      expect(codexHooks.hooks.PreToolUse).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            matcher: "collaborationspawn_agent|spawn_agent|spawn_agents_on_csv",
            hooks: [
              expect.objectContaining({
                command: `node "${CODEX_GIT_ROOT_PREFIX}.ut-tdd/bin/ut-tdd.mjs" hook agent-guard`,
              }),
            ],
          }),
          expect.objectContaining({
            matcher: "apply_patch|write_file",
            hooks: [
              expect.objectContaining({
                command: `node "${CODEX_GIT_ROOT_PREFIX}.ut-tdd/bin/ut-tdd.mjs" hook work-guard`,
              }),
            ],
          }),
        ]),
      );
    }, 120_000);

    it("U-SETUP-013 / AT-DIST-001: distribution plan exposes the clean export and fails readiness closed", () => {
      // S1-a readiness must observe the real Node runtime. Running this command
      // through Bun would expose Bun's compatibility value as process.versions.node
      // and would keep the retired Bun launcher on the acceptance path.
      const distribution = runNode(
        pack.root,
        ["src/cli.ts", "distribution", "plan", "--tag", "v0.1.0", "--json"],
        pack.env,
      );
      // A clean export has no consumer-local sealed runtime yet.  The
      // distribution surface remains usable, but readiness must fail closed
      // until setup admits and publishes that runtime.
      expect(distribution.status, distribution.stderr || distribution.stdout).toBe(0);
      const distributionJson = JSON.parse(distribution.stdout);
      expect(distributionJson).toMatchObject({
        ok: false,
        export: {
          ok: true,
          missingRequired: [],
          denylistViolations: [],
        },
        readiness: {
          ok: false,
        },
      });
      expect(distributionJson.readiness.checks).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: "ut-tdd-cli", ok: false })]),
      );
      expect(distributionJson.export.artifactPaths).toContain("src/cli.ts");
      expect(distributionJson.export.artifactPaths).toContain("CHANGELOG.md");
      expect(distributionJson.export.artifactPaths).toContain("package-lock.json");
      expect(distributionJson.export.artifactPaths).not.toContain("bun.lock");
      expect(distributionJson.export.artifactPaths).toContain("skills/SKILL_MAP.md");
      expect(distributionJson.export.artifactPaths).not.toContain("docs/skills/SKILL_MAP.md");
      expect(distributionJson.export.artifactPaths).toContain(
        "docs/templates/adapter/.codex/hooks.json",
      );
      expect(distributionJson.export.artifactPaths).toContain(
        "docs/templates/adapter/.claude/commands/build.md",
      );
      expect(distributionJson.export.artifactPaths).not.toContain(
        "docs/plans/PLAN-L7-157-distribution-clean-pull.md",
      );
      // A-172 review B 項目: 参照ゼロの孤立旧構想 doc (v1.1) は clean 配布に載せない
      // (PLAN-RECOVERY-06 同時修正、allowlist から除外)。
      expect(distributionJson.export.artifactPaths).not.toContain(
        "docs/governance/ai-dev-team-concept_v1.1.md",
      );
      expect(distributionJson.export.artifactPaths).not.toContain(
        "docs/governance/ai-dev-team-operations_v1.1.md",
      );
      expect(distributionJson.actualCutRequiresPoApproval).toBe(true);
    }, 120_000);

    it("U-PACKRT-011: distribution package binds the tarball and the consumer runtime to the artifact commit", () => {
      // PLAN-L7-361: package の tar は相対 -f + cwd 固定で bsdtar/GNU tar 両対応 (絶対
      // Windows パスは GNU tar が remote host 解釈)。実 tarball の生成と exit 契約を固定。
      const releaseDir = join(pack.root, ".ut-tdd", "release-accept");
      const pkg = runNode(
        pack.root,
        [
          "src/cli.ts",
          "distribution",
          "package",
          "--tag",
          "v0.0.0-accept",
          "--out",
          releaseDir,
          "--json",
        ],
        pack.env,
      );
      expect(pkg.status, pkg.stderr || pkg.stdout).toBe(0);
      const pkgJson = JSON.parse(pkg.stdout);
      expect(pkgJson.ok).toBe(true);
      expect(pkgJson.sourceRevision).toBe(pack.artifactCommit);
      expect(pkgJson.sourceRevision).not.toBe(pack.releaseCommit);
      expect(readdirSync(releaseDir).sort()).toEqual([
        "v0.0.0-accept.consumer-runtime.json",
        "v0.0.0-accept.consumer.sha256",
        "v0.0.0-accept.tar.gz",
        "v0.0.0-accept.tar.gz.sha256",
        "v0.0.0-accept.ut-tdd.mjs",
      ]);
      expect(existsSync(join(releaseDir, "v0.0.0-accept.tar.gz"))).toBe(true);
      expect(existsSync(join(releaseDir, "v0.0.0-accept.tar.gz.sha256"))).toBe(true);
      const runtime = JSON.parse(
        readFileSync(join(releaseDir, "v0.0.0-accept.consumer-runtime.json"), "utf8"),
      ) as {
        release: {
          tag: string;
          source_revision: string;
          materializer_version: string;
          product_id: string;
        };
        generation: { subject_revision: string };
        admission_input: { aggregate_input: { attestation: { artifactSourceCommit: string } } };
      };
      expect(runtime.release).toEqual({
        tag: "v0.0.0-accept",
        source_revision: pack.artifactCommit,
        materializer_version: "1",
        product_id: "ut-tdd",
      });
      expect(runtime.generation.subject_revision).toBe(pack.artifactCommit);
      expect(runtime.admission_input.aggregate_input.attestation.artifactSourceCommit).toBe(
        pack.artifactCommit,
      );
    }, 300_000);

    it("U-SETUP-013 / U-SETUP-014: setup --solo passes the setup smoke", () => {
      const setup = runNode(pack.root, ["src/cli.ts", "setup", "--solo"], pack.env);
      expect(setup.status, setup.stderr || setup.stdout).toBe(0);

      const wrapperHelp = runNode(pack.root, [".ut-tdd/bin/ut-tdd.mjs", "--help"], pack.env);
      expect(wrapperHelp.status, wrapperHelp.stderr || wrapperHelp.stdout).toBe(2);
      expect(wrapperHelp.stderr).toMatch(/consumer_runtime_absent.*setup --worktree/s);

      const setupSmoke = runNode(pack.root, ["src/cli.ts", "doctor", "--setup-smoke"], pack.env);
      expect(setupSmoke.status, setupSmoke.stderr || setupSmoke.stdout).toBe(0);
      expect(setupSmoke.stdout).toContain("doctor: setup-smoke - OK");
    }, 180_000);

    it("U-SETUP-013 / AT-DIST-001: the installed clean Pack typechecks", () => {
      const typecheck = runNpm(pack.root, ["run", "typecheck"], pack.env);
      expect(typecheck.status, typecheck.stderr || typecheck.stdout).toBe(0);
    }, 240_000);
  });
});

describe("U-OIDBASE-009 packaged default baseline authority", () => {
  let installed: InstalledCleanPack;
  heavyBeforeAll("pack", async () => {
    installed = await tree.installed();
  });

  it("loads the tracked JSON baseline from the real clean Pack independent of subject and cwd", () => {
    const outputRoot = mkdtempSync(join(tmpdir(), "ut-tdd-oidbase-009-assets-"));
    const packRoot = mkdtempSync(join(tmpdir(), "ut-tdd-oidbase-009-pack-"));
    const subjectRoot = mkdtempSync(join(tmpdir(), "ut-tdd-oidbase-009-subject-"));
    const cwdA = mkdtempSync(join(tmpdir(), "ut-tdd-oidbase-009-cwd-a-"));
    const cwdB = mkdtempSync(join(tmpdir(), "ut-tdd-oidbase-009-cwd-b-"));
    try {
      const writeScanFixture = (root: string, id: string, description: string): void => {
        const designRoot = join(root, "docs", "test-design");
        const testRoot = join(root, "tests");
        const governanceRoot = join(root, "docs", "governance");
        mkdirSync(designRoot, { recursive: true });
        mkdirSync(testRoot, { recursive: true });
        mkdirSync(governanceRoot, { recursive: true });
        writeFileSync(
          join(designRoot, "fixture.md"),
          [
            `| IT-ID | Given | When | Then |`,
            `| --- | --- | --- | --- |`,
            `| \`${id}\` | ${description} | scan fixture | observed |`,
            "",
          ].join("\n"),
          "utf8",
        );
        writeFileSync(
          join(testRoot, "fixture.test.ts"),
          `it("${id}: ${description}", () => {});\n`,
          "utf8",
        );
        writeFileSync(
          join(governanceRoot, "oracle-test-trace-baseline.json"),
          JSON.stringify({
            schemaVersion: 2,
            legacy: [`U-OIDBASE-${id.endsWith("009") ? "101" : id.slice(-3)}`],
            widened: [`U-OIDBASE-${id.endsWith("009") ? "102" : id.slice(-3)}`],
            citations: [`U-OIDBASE-${id.endsWith("009") ? "103" : id.slice(-3)}`],
          }),
          "utf8",
        );
      };
      writeScanFixture(subjectRoot, "U-OIDBASE-009", "subject fixture");
      writeScanFixture(cwdA, "U-OIDBASE-901", "cwd A decoy");
      writeScanFixture(cwdB, "U-OIDBASE-902", "cwd B decoy");
      const rawTree = readCandidate009HeadTree(repoRoot);
      const sourcePaths = collectDistributionCandidatePaths(repoRoot);
      expect([...rawTree.keys()].sort()).toEqual([...sourcePaths].sort());

      const plan = buildCleanDistributionPlan({
        paths: sourcePaths,
        sourceTag: "v0.0.0-oidbase-009",
      });
      expect(plan.ok).toBe(true);
      expect(plan.missingRequired).toEqual([]);
      expect(plan.denylistViolations).toEqual([]);
      if (!plan.ok) throw new Error("OIDBASE-009 clean distribution plan failed");

      const materialized = materializeReleaseArtifacts({
        materializerVersion: "1",
        entries: [...rawTree.values()].map((entry) => {
          if (entry.mode !== "100644" && entry.mode !== "100755" && entry.mode !== "120000")
            throw new Error(`OIDBASE-009 source mode is unsupported: ${entry.path}:${entry.mode}`);
          return { path: entry.path, mode: entry.mode, content: entry.bytes };
        }),
      });
      expect(materialized.ok).toBe(true);
      if (!materialized.ok)
        throw new Error(`OIDBASE-009 materialization failed: ${materialized.error}`);
      expect(materialized.entries.map((entry) => entry.path).sort()).toEqual(
        plan.artifactPaths.filter((path) => path !== "release/manifest.yaml").sort(),
      );

      // The Pack producer consumes a Git tree. Build that tree from the exact
      // materialized output so each Pack path has its own Git identity; the
      // original source tree remains the input to the real materializer above.
      const packGitRoot = mkdtempSync(join(outputRoot, "pack-git-"));
      for (const entry of materialized.entries) {
        if (entry.mode !== "100644" && entry.mode !== "100755")
          throw new Error(`OIDBASE-009 Pack mode is unsupported: ${entry.path}:${entry.mode}`);
        const destination = join(packGitRoot, ...entry.path.split("/"));
        mkdirSync(dirname(destination), { recursive: true });
        writeFileSync(destination, entry.content);
        chmodSync(destination, entry.mode === "100755" ? 0o755 : 0o644);
      }
      runGit(packGitRoot, ["init"]);
      runGit(packGitRoot, ["config", "user.name", "UT-TDD OIDBASE-009 fixture"]);
      runGit(packGitRoot, ["config", "user.email", "oidbase-009-fixture@example.invalid"]);
      runGit(packGitRoot, ["config", "core.autocrlf", "false"]);
      runGit(packGitRoot, ["config", "core.filemode", "true"]);
      execFileSync(
        "git",
        ["--literal-pathspecs", "add", "--pathspec-from-file=-", "--pathspec-file-nul"],
        {
          cwd: packGitRoot,
          input: Buffer.from(`${materialized.entries.map((entry) => entry.path).join("\0")}\0`),
        },
      );
      const executablePackPaths = materialized.entries
        .filter((entry) => entry.mode === "100755")
        .map((entry) => entry.path);
      if (executablePackPaths.length > 0) {
        execFileSync("git", ["update-index", "--chmod=+x", "-z", "--stdin"], {
          cwd: packGitRoot,
          input: Buffer.from(`${executablePackPaths.join("\0")}\0`),
        });
      }
      runGit(packGitRoot, ["commit", "-m", "OIDBASE-009 materialized Pack fixture"]);
      const packTree = readCandidate009HeadTree(packGitRoot);
      expect([...packTree.keys()].sort()).toEqual(
        materialized.entries.map((entry) => entry.path).sort(),
      );
      for (const entry of materialized.entries) {
        const raw = packTree.get(entry.path);
        if (!raw) throw new Error(`OIDBASE-009 Pack Git blob is missing: ${entry.path}`);
        expect(raw.mode, `OIDBASE-009 Pack Git mode changed: ${entry.path}`).toBe(entry.mode);
        expect(
          raw.bytes.equals(Buffer.from(entry.content)),
          `OIDBASE-009 Pack Git bytes changed (possible .gitattributes clean conversion): ${entry.path}`,
        ).toBe(true);
      }

      const publicationEntries = materialized.entries.map((entry) => {
        const sourcePath = entry.path;
        const raw = packTree.get(sourcePath);
        if (!raw) throw new Error(`OIDBASE-009 Pack Git source is missing: ${sourcePath}`);
        if (entry.mode !== "100644" && entry.mode !== "100755")
          throw new Error(
            `OIDBASE-009 publication mode is unsupported: ${entry.path}:${entry.mode}`,
          );
        const content = raw.bytes;
        return {
          sourcePath,
          destinationPath: entry.path,
          mode: entry.mode,
          size: content.length,
          contentDigest: candidate009Hash(content),
          content,
        };
      });
      const artifacts = publicationEntries.map(({ content: _content, ...artifact }) => artifact);
      const artifactSourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: packGitRoot,
        encoding: "utf8",
      }).trim();
      const releaseBase = {
        materializerVersion: "1",
        artifactSourceCommit,
        artifactSetDigest: materialized.digest,
        artifactInventoryDigest: deriveArtifactInventoryDigest(artifacts),
        releaseAssetInventoryDigest: `sha256:${"0".repeat(64)}`,
      };
      const release = {
        ...releaseBase,
        releaseId: deriveReleaseId("1", artifactSourceCommit, materialized.digest),
        releaseRecordDigest: deriveReleaseRecordDigest(releaseBase),
        artifacts,
      };
      const packed = derivePackPublicationAssets({ release, entries: publicationEntries });
      expect(packed.ok, packed.ok ? undefined : packed.error).toBe(true);
      if (!packed.ok) throw new Error(`OIDBASE-009 Pack producer failed: ${packed.error}`);
      const tarballName = "oidbase-009.tar.gz";
      writeFileSync(join(outputRoot, tarballName), packed.value.tarball.bytes);

      const list = spawnSync("tar", ["-tzf", tarballName], {
        cwd: outputRoot,
        encoding: "utf8",
        timeout: 30_000,
      });
      expect(list.status, list.stderr || list.stdout).toBe(0);
      const tarPaths = list.stdout.trim().split(/\r?\n/).filter(Boolean);
      // First intentional Red anchor: the real clean allowlist currently omits this asset.
      expect(
        tarPaths.filter((path) => path === "docs/governance/oracle-test-trace-baseline.json"),
      ).toHaveLength(1);

      const sourceBaseline = rawTree.get(placed(c1GovJson("oracle-test-trace-baseline")));
      if (!sourceBaseline) throw new Error("OIDBASE-009 HEAD baseline JSON is missing");
      const baselineArtifact = publicationEntries.find(
        (entry) => entry.destinationPath === "docs/governance/oracle-test-trace-baseline.json",
      );
      if (!baselineArtifact)
        throw new Error("OIDBASE-009 baseline is absent from materialized inventory");
      const extracted = spawnSync("tar", ["-xzf", tarballName, "-C", packRoot], {
        cwd: outputRoot,
        encoding: "utf8",
        timeout: 30_000,
      });
      expect(extracted.status, extracted.stderr || extracted.stdout).toBe(0);
      const packagedBaselinePath = join(
        packRoot,
        "docs",
        "governance",
        "oracle-test-trace-baseline.json",
      );
      const packagedBaselineBytes = readFileSync(packagedBaselinePath);
      expect(packagedBaselineBytes).toEqual(sourceBaseline.bytes);
      expect(packagedBaselineBytes.length).toBe(baselineArtifact.size);
      expect(candidate009Hash(packagedBaselineBytes)).toBe(baselineArtifact.contentDigest);

      // 依存の指定 (lock と、version 以外の package.json) が同じことを確かめ、npm ci の結果を使い回す。
      const { root: installedRoot, install } = installed;
      expect(install.status, install.stderr || install.stdout).toBe(0);
      const dependencySpec = (root: string) => ({
        lock: readFileSync(join(root, "package-lock.json"), "utf8"),
        manifest: { ...JSON.parse(readFileSync(join(root, "package.json"), "utf8")), version: "" },
      });
      expect(dependencySpec(packRoot)).toEqual(dependencySpec(installedRoot));
      symlinkSync(join(installedRoot, "node_modules"), join(packRoot, "node_modules"), "junction");

      type SerializedInput =
        | {
            ok: true;
            value: {
              declared: string[];
              referenced: string[];
              baseline: string[];
              widenedBaseline: string[];
              duplicateBaseline: string[] | null;
              citationBaseline: string[] | null;
            };
          }
        | {
            ok: false;
            typed: boolean;
            name?: string;
            reason?: string;
            message?: string;
          };
      const serializeInput = (moduleRoot: string, cwd: string): SerializedInput => {
        const moduleUrl = pathToFileURL(
          join(moduleRoot, "src", "lint", "oracle-test-trace.ts"),
        ).href;
        const code = [
          `const { loadOracleTestTraceInput, OracleTestTraceLoadError } = await import(${JSON.stringify(moduleUrl)});`,
          `try {`,
          `  const value = loadOracleTestTraceInput(${JSON.stringify(subjectRoot)});`,
          `  const sorted = (items) => [...items].sort();`,
          `  console.log(JSON.stringify({ ok: true, value: { declared: sorted(value.declared), referenced: sorted(value.referenced), baseline: sorted(value.baseline), widenedBaseline: sorted(value.widenedBaseline), duplicateBaseline: value.duplicateBaseline === undefined ? null : sorted(value.duplicateBaseline), citationBaseline: value.citationBaseline === undefined ? null : sorted(value.citationBaseline) } }));`,
          `} catch (error) { console.log(JSON.stringify({ ok: false, typed: error instanceof OracleTestTraceLoadError, name: error?.name, reason: error?.reason, message: error?.message })); }`,
        ].join("\n");
        const result = runNode(cwd, ["--input-type=module", "-e", code]);
        expect(result.status, result.stderr || result.stdout).toBe(0);
        return JSON.parse(result.stdout.trim()) as SerializedInput;
      };
      const sourceAtA = serializeInput(repoRoot, cwdA);
      const sourceAtB = serializeInput(repoRoot, cwdB);
      const packAtA = serializeInput(packRoot, cwdA);
      const packAtB = serializeInput(packRoot, cwdB);
      expect(sourceAtA.ok).toBe(true);
      expect(sourceAtB).toEqual(sourceAtA);
      expect(packAtA).toEqual(sourceAtA);
      expect(packAtB).toEqual(sourceAtA);
      if (!sourceAtA.ok || !sourceAtB.ok || !packAtA.ok || !packAtB.ok)
        throw new Error("OIDBASE-009 one-argument loader failed before missing-asset check");

      const baselineJson = JSON.parse(packagedBaselineBytes.toString("utf8")) as {
        schemaVersion: number;
        legacy: string[];
        widened: string[];
        citations: string[];
      };
      expect(baselineJson.schemaVersion).toBe(2);
      expect(Array.isArray(baselineJson.legacy)).toBe(true);
      expect(Array.isArray(baselineJson.widened)).toBe(true);
      expect(Array.isArray(baselineJson.citations)).toBe(true);
      const expectedLegacy = [...baselineJson.legacy].sort();
      const expectedWidened = [...baselineJson.widened].sort();
      const expectedCitations = [...baselineJson.citations].sort();
      for (const output of [sourceAtA.value, sourceAtB.value, packAtA.value, packAtB.value]) {
        expect(output.declared).toEqual(["U-OIDBASE-009"]);
        expect(output.referenced).toEqual(["U-OIDBASE-009"]);
        expect(output.baseline).toEqual(expectedLegacy);
        expect(output.widenedBaseline).toEqual(expectedWidened);
        expect(output.citationBaseline).toEqual(expectedCitations);
      }

      rmSync(packagedBaselinePath);
      const missing = serializeInput(packRoot, cwdB);
      expect(missing).toMatchObject({
        ok: false,
        typed: true,
        name: "OracleTestTraceLoadError",
        reason: "baseline_asset_missing",
      });
    } finally {
      removeTestTree(outputRoot);
      // 共有の node_modules を消さないよう、link だけを先に外す。
      rmSync(join(packRoot, "node_modules"), { force: true });
      removeTestTree(packRoot);
      removeTestTree(subjectRoot);
      removeTestTree(cwdA);
      removeTestTree(cwdB);
    }
  }, 420_000);
});

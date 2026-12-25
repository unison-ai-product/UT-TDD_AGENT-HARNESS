import { execFileSync, type SpawnSyncReturns, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import {
  deriveArtifactInventoryDigest,
  deriveReleaseId,
  deriveReleaseRecordDigest,
} from "../../../src/schema/release-manifest.ts";
import {
  buildCleanDistributionPlan,
  digestConsumerRuntimeBytes,
  materializeReleaseArtifacts,
} from "../../../src/setup/index.ts";
import { resolvePackBuildInputMappings } from "../../../src/setup/pack-build-inputs.ts";
import {
  createLocalGitObjectReader,
  resolveReleaseArtifacts,
} from "../../../src/setup/release-artifact-resolver.ts";
import { VMODEL_TEMPLATE_C1_NAMES } from "../../../src/setup/vmodel-template-assets.ts";
import { cleanArtifactForTag } from "./artifact-package-version.ts";
import { copyPackFiles } from "./pack-build-input-fixture.ts";
import { c1GovJson, placed } from "./placed-repo-path.ts";
import { writeSyntheticPrivacyDenylist } from "./privacy-denylist-home.ts";
import { removeTestTree } from "./temp-tree.ts";

const repoRoot = process.cwd();

/** 共有する clean Pack の package.json の version と、release commit に付ける tag。 */
export const CLEAN_PACK_TAG = "v0.0.0-accept";

export function walkCandidatePaths(root: string): string[] {
  const ignored = new Set([".git", "node_modules", "dist"]);
  const out: string[] = [];
  const walk = (dir: string, prefix = ""): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (ignored.has(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else {
        out.push(rel.replace(/\\/g, "/"));
      }
    }
  };
  walk(root);
  return out.sort();
}

export function runNode(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, args, {
    cwd,
    encoding: "utf8",
    env,
    timeout: 300_000,
  });
}

export function runGit(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

// Issue #506: node-toolchain equivalent of `bun install --frozen-lockfile` /
// `bun run <script>` for the clean-distribution fixture (npm ci / npm run).
export function runNpm(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  if (process.platform === "win32") {
    const cmdExe = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
    return spawnSync(cmdExe, ["/d", "/c", "npm", ...args], {
      cwd,
      encoding: "utf8",
      env,
      timeout: 300_000,
    });
  }
  return spawnSync("npm", args, { cwd, encoding: "utf8", env, timeout: 300_000 });
}

export function runBareUtTdd(cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  if (process.platform === "win32") {
    const cmdExe = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
    return spawnSync(cmdExe, ["/d", "/c", "ut-tdd", ...args], {
      cwd,
      encoding: "utf8",
      env,
      timeout: 120_000,
    });
  }
  return spawnSync("ut-tdd", args, { cwd, encoding: "utf8", env, timeout: 120_000 });
}

function writeFakeCodex(root: string): string {
  const binDir = join(root, ".fake-bin");
  mkdirSync(binDir, { recursive: true });
  if (process.platform === "win32") {
    const path = join(binDir, "codex.cmd");
    writeFileSync(path, "@echo off\r\necho codex 0.0.0\r\nexit /b 0\r\n", "utf8");
    return path;
  }
  const path = join(binDir, "codex");
  writeFileSync(path, "#!/bin/sh\necho codex 0.0.0\nexit 0\n", { encoding: "utf8", mode: 0o755 });
  return path;
}

function writeLocalUtTddShim(root: string): string {
  const binDir = join(root, ".fake-bin");
  mkdirSync(binDir, { recursive: true });
  if (process.platform === "win32") {
    const path = join(binDir, "ut-tdd.cmd");
    writeFileSync(path, '@echo off\r\nnode "%~dp0..\\src\\cli.ts" %*\r\n', "utf8");
    return path;
  }
  const path = join(binDir, "ut-tdd");
  writeFileSync(path, '#!/bin/sh\nexec node "$(dirname "$0")/../src/cli.ts" "$@"\n', {
    encoding: "utf8",
    mode: 0o755,
  });
  chmodSync(path, 0o755);
  return path;
}

export interface InstalledCleanPack {
  readonly root: string;
  readonly env: NodeJS.ProcessEnv;
  readonly install: SpawnSyncReturns<string>;
  readonly plan: ReturnType<typeof buildCleanDistributionPlan>;
  readonly vmodelBuildInputs: readonly string[];
  readonly trackedBuildInputs: readonly string[];
  readonly artifactCommit: string;
  readonly releaseCommit: string;
  readonly tagCommit: string;
}

/**
 * distribution-acceptance.test.ts の重い準備を file で 1 回だけ作る。
 * `root()` は Git の無い clean Pack、`installed()` は同じ tree に release commit / tag を作り
 * `npm ci` を済ませたもの。どちらも最初に使う test の hook で作り、`remove()` で消す。
 */
export function createCleanPackTree() {
  let tree: { root: string; plan: InstalledCleanPack["plan"] } | undefined;
  let installed: Promise<InstalledCleanPack> | undefined;
  const homes: string[] = [];

  const ensureTree = () => {
    if (tree) return tree;
    const sourcePaths = walkCandidatePaths(repoRoot);
    const sourceTag = "v0.1.0";
    const sourcePlan = buildCleanDistributionPlan({ paths: sourcePaths, sourceTag });
    const plan = buildCleanDistributionPlan({ paths: sourcePlan.artifactPaths, sourceTag });
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-clean-acceptance-"));
    tree = { root, plan };
    copyPackFiles(repoRoot, root, plan.artifactPaths, sourcePaths, (path, text) =>
      cleanArtifactForTag(path, text, CLEAN_PACK_TAG),
    );
    return tree;
  };

  const install = async (): Promise<InstalledCleanPack> => {
    const { root: cleanRoot, plan } = ensureTree();
    const injectedHome = mkdtempSync(join(tmpdir(), "ut-tdd-acceptance-home-"));
    homes.push(injectedHome);
    writeSyntheticPrivacyDenylist(injectedHome);
    // PLAN-L7-628: the producer builds from tagged source, independently of
    // the unchanged clean tarball. PR-2c adds tracked text-loader build inputs.
    // build-node と同じ選択規則: C1 名を追跡 path へ写す (template-governance-dual-root.md §3.2)。
    // 移動の前後で、C1 名から実 source (旧配置か product/parts/templates) を引く。
    const vmodelBuildMappings = resolvePackBuildInputMappings({
      c1Names: [...VMODEL_TEMPLATE_C1_NAMES, "docs/governance/vmodel-document-catalog.md"],
      treePaths: execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" })
        .split("\0")
        .filter(Boolean),
    });
    if (!vmodelBuildMappings.ok) throw new Error(JSON.stringify(vmodelBuildMappings.reasons));
    const vmodelBuildInputs = vmodelBuildMappings.mappings.map(({ sourcePath }) => sourcePath);
    // Node generation の sealed receipt は、clean Pack の出荷集合からは除外される
    // governance provenance を source checkout 側で照合する。tagged source fixture
    // にはその既存 artifact だけを追加し、tar の clean artifact 集合には入れない。
    const provenance = c1GovJson("node-toolchain-provenance");
    mkdirSync(dirname(join(cleanRoot, provenance)), { recursive: true });
    cpSync(join(repoRoot, placed(provenance)), join(cleanRoot, provenance));
    cpSync(join(repoRoot, "tsconfig.node.json"), join(cleanRoot, "tsconfig.node.json"));
    for (const path of vmodelBuildInputs) {
      const destination = join(cleanRoot, path);
      mkdirSync(dirname(destination), { recursive: true });
      cpSync(join(repoRoot, path), destination);
    }

    // PR-1 の package は、workspace の現在状態ではなく実在 tag が指す
    // release revision C2 を入力にする。C1 は artifact source、C2 は
    // release/manifest.yaml だけを追加した release commit として作る。
    const fixtureArtifact = Buffer.from("export const fixture = true;\n", "utf8");
    mkdirSync(join(cleanRoot, "releases", "canary"), { recursive: true });
    writeFileSync(join(cleanRoot, "releases", "canary", "entry.ts"), fixtureArtifact);
    runGit(cleanRoot, ["init", "--quiet"]);
    runGit(cleanRoot, ["config", "user.email", "test@example.invalid"]);
    runGit(cleanRoot, ["config", "user.name", "UT test"]);
    runGit(cleanRoot, ["remote", "add", "origin", "https://github.com/example/consumer.git"]);
    runGit(cleanRoot, ["add", "--", "."]);
    runGit(cleanRoot, ["commit", "--quiet", "-m", "fixture artifact"]);
    const trackedBuildInputs = execFileSync("git", ["ls-files", "-z"], {
      cwd: cleanRoot,
      encoding: "utf8",
    }).split("\0");
    const artifactCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: cleanRoot,
      encoding: "utf8",
    }).trim();
    const resolved = await resolveReleaseArtifacts(
      {
        repository: cleanRoot,
        release: {
          releaseId: `rel-sha256:${"0".repeat(64)}`,
          materializerVersion: "1",
          artifactSourceCommit: artifactCommit,
          artifactSetDigest: `sha256:${"0".repeat(64)}`,
        },
      },
      { git: createLocalGitObjectReader(), materialize: materializeReleaseArtifacts },
    );
    if (!resolved.ok) throw new Error(`fixture artifact resolution failed: ${resolved.error}`);
    const artifactSetDigest = resolved.digest;
    const publicationArtifacts = resolved.entries.map((item) => {
      if (item.mode !== "100644" && item.mode !== "100755")
        throw new Error("publication fixture mode is not supported");
      return {
        sourcePath: item.path,
        destinationPath: item.path,
        mode: item.mode,
        size: item.content.length,
        contentDigest: digestConsumerRuntimeBytes(item.content),
      };
    });
    const publicationBase = {
      materializerVersion: "1",
      artifactSourceCommit: artifactCommit,
      artifactSetDigest,
      artifactInventoryDigest: deriveArtifactInventoryDigest(publicationArtifacts),
      releaseAssetInventoryDigest: `sha256:${"c".repeat(64)}`,
      artifacts: publicationArtifacts,
    };
    const releaseId = deriveReleaseId("1", artifactCommit, artifactSetDigest);
    const manifest = {
      schema_version: "v2" as const,
      releases: {
        [releaseId]: {
          ...publicationBase,
          releaseRecordDigest: deriveReleaseRecordDigest(publicationBase),
        },
      },
      channels: { canary: releaseId, stable: releaseId },
      channelOrder: ["canary", "stable"],
    };
    mkdirSync(join(cleanRoot, "release"), { recursive: true });
    writeFileSync(join(cleanRoot, "release", "manifest.yaml"), stringify(manifest), "utf8");
    runGit(cleanRoot, ["add", "--", "release/manifest.yaml"]);
    runGit(cleanRoot, ["commit", "--quiet", "-m", "release manifest"]);
    const releaseCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: cleanRoot,
      encoding: "utf8",
    }).trim();
    runGit(cleanRoot, ["tag", CLEAN_PACK_TAG]);
    const tagCommit = execFileSync(
      "git",
      ["rev-parse", "--verify", `refs/tags/${CLEAN_PACK_TAG}^{commit}`],
      { cwd: cleanRoot, encoding: "utf8" },
    ).trim();

    const fakeCodex = writeFakeCodex(cleanRoot);
    writeLocalUtTddShim(cleanRoot);
    const env = {
      ...process.env,
      UT_TDD_CODEX_BIN: fakeCodex,
      // PLAN-L7-362: staged root には cache が無いため、status の update-check advisory が
      // 実 remote へ問い合わせないよう opt-out する (テスト決定論)。
      UT_TDD_SKIP_UPDATE_CHECK: "1",
      HOME: injectedHome,
      USERPROFILE: injectedHome,
      PATH: `${join(cleanRoot, ".fake-bin")}${process.platform === "win32" ? ";" : ":"}${process.env.PATH ?? ""}`,
    };
    return {
      root: cleanRoot,
      env,
      install: runNpm(cleanRoot, ["ci", "--no-audit", "--no-fund"], env),
      plan,
      vmodelBuildInputs,
      trackedBuildInputs,
      artifactCommit,
      releaseCommit,
      tagCommit,
    };
  };

  return {
    root: (): string => ensureTree().root,
    installed: (): Promise<InstalledCleanPack> => (installed ??= install()),
    remove(): void {
      if (tree) removeTestTree(tree.root);
      for (const home of homes) removeTestTree(home);
    },
  };
}

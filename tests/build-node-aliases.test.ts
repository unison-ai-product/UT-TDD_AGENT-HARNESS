import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  FIXTURE_PACK_BUILD_INPUT_C1_NAMES,
  projectedBuildInputMappings,
} from "./support/pack-build-inputs-wiring-oracle.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const repoRoot = resolve(import.meta.dirname, "..");
const tempRoots: string[] = [];
const fixturePaths = [
  "docs/governance/node-toolchain-provenance.json",
  "tsconfig.node.json",
  "docs/governance/vmodel-document-catalog.md",
  ...FIXTURE_PACK_BUILD_INPUT_C1_NAMES.filter((path) => path.startsWith("docs/templates/vmodel/")),
];
const projectedPaths = new Map(
  projectedBuildInputMappings().map(({ c1Name, sourcePath }) => [c1Name, sourcePath]),
);
const aliasC1Names = [
  ...FIXTURE_PACK_BUILD_INPUT_C1_NAMES.filter(
    (path) =>
      path === "docs/governance/vmodel-document-catalog.md" ||
      path.startsWith("docs/templates/vmodel/"),
  ),
  "docs/governance/gate-design.md",
  "docs/process/gates.md",
  "docs/process/vmodel-contract.yaml",
  "docs/governance/oracle-test-trace-baseline.json",
  "docs/governance/bun-debt-allowlist.json",
  "skills/example.md",
];
const aliasKeys = aliasC1Names.map((path) =>
  path.startsWith("docs/templates/vmodel/")
    ? `ut-tdd-vmodel-templates/${path.slice("docs/templates/vmodel/".length)}`
    : path === "docs/governance/vmodel-document-catalog.md"
      ? "ut-tdd-vmodel-document-catalog"
      : path.startsWith("skills/")
        ? `ut-tdd-skills/${path.slice("skills/".length)}`
        : path.startsWith("docs/governance/") && path.includes("oracle-test-trace-baseline")
          ? "ut-tdd-oracle-test-trace-baseline"
          : path.startsWith("docs/governance/") && path.includes("bun-debt-allowlist")
            ? "ut-tdd-bun-debt-allowlist"
            : `ut-tdd-gate-assets/${path}`,
);

function sourcePath(c1Name: string, layout: "old" | "moved" | "mixed", index: number): string {
  const moved = c1Name.startsWith("docs/process/")
    ? `dev/${c1Name}`
    : c1Name.startsWith("docs/governance/")
      ? `dev/${c1Name}`
      : c1Name === "skills/example.md"
        ? "product/parts/skills/example.md"
        : (projectedPaths.get(c1Name) ?? c1Name);
  return layout === "old" || (layout === "mixed" && index % 2 === 0) ? c1Name : moved;
}

function writeFixtureFile(root: string, path: string, content: string): void {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
}

function run(root: string, args: string[]): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function buildFixture(layout: "old" | "moved" | "mixed", invalid?: "missing" | "duplicate") {
  const root = mkdtempSync(join(tmpdir(), "ut-pack-build-node-alias-"));
  tempRoots.push(root);
  const files = [
    "scripts/build-node.mjs",
    "scripts/build-node-aliases.ts",
    "src/runtime/windows-hide.ts",
    "src/setup/pack-build-inputs.ts",
    "src/setup/vmodel-template-assets.ts",
    "src/schema/file-placement.ts",
    "src/schema/file-placement-table.ts",
  ];
  for (const path of files) {
    const source = join(repoRoot, path);
    if (existsSync(source)) {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(source, target);
    }
  }
  const tablePath = join(root, "src/schema/file-placement-table.ts");
  const table = readFileSync(tablePath, "utf8");
  const rowsAnchor =
    "export const TARGET_PLACEMENT_ROWS: readonly TargetPlacementRow[] = Object.freeze([\n";
  writeFileSync(
    tablePath,
    table.replace(
      rowsAnchor,
      `${rowsAnchor}  pathRow({ id: "TPR-079", cls: "dev", target: "dev/docs/process/", source: "docs/process/" }),\n`,
    ),
    "utf8",
  );
  const imports = aliasKeys.map(
    (key, index) => `import asset${index} from ${JSON.stringify(key)};`,
  );
  writeFixtureFile(
    root,
    "src/cli.ts",
    `${imports.join("\n")}\nexport const embedded = [${aliasKeys.map((_, i) => `asset${i}`).join(",")}];\n`,
  );
  writeFixtureFile(root, "package.json", '{"type":"module"}\n');
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root, windowsHide: true });
  execFileSync("git", ["add", "-A"], { cwd: root, windowsHide: true });
  for (const [index, c1Name] of aliasC1Names.entries()) {
    if (invalid === "missing" && c1Name === "docs/process/gates.md") continue;
    const path = sourcePath(c1Name, layout, index);
    writeFixtureFile(root, path, `fixture:${c1Name}\n`);
  }
  if (invalid === "duplicate") {
    writeFixtureFile(root, "docs/process/gates.md", "fixture:duplicate-old-gates\n");
    writeFixtureFile(root, "dev/docs/process/gates.md", "fixture:duplicate-new-gates\n");
  }
  for (const [index, c1Name] of fixturePaths.entries()) {
    if (!aliasC1Names.includes(c1Name))
      writeFixtureFile(root, sourcePath(c1Name, layout, index), `fixture:${c1Name}\n`);
  }
  execFileSync("git", ["add", "-A"], { cwd: root, windowsHide: true });
  const modules = join(root, "node_modules");
  mkdirSync(join(modules, "@esbuild"), { recursive: true });
  cpSync(join(repoRoot, "node_modules/esbuild"), join(modules, "esbuild"), { recursive: true });
  const platformPackage = `${process.platform}-${process.arch}`;
  cpSync(
    join(repoRoot, "node_modules/@esbuild", platformPackage),
    join(modules, "@esbuild", platformPackage),
    { recursive: true },
  );
  return {
    root,
    expectedSources: aliasC1Names.map((name, index) => sourcePath(name, layout, index)),
  };
}

afterAll(() => {
  for (const root of tempRoots) removeTestTree(root);
});

describe("scripts/build-node.mjs source aliases (#2234)", () => {
  it.each([
    "old",
    "moved",
    "mixed",
  ] as const)("builds the %s tracked layout with stable consumer aliases", (layout) => {
    const fixture = buildFixture(layout);
    const output = join(fixture.root, "dist/node.mjs");
    const metafile = join(fixture.root, "dist/node.metafile.json");
    const result = run(fixture.root, [
      join(fixture.root, "scripts/build-node.mjs"),
      output,
      metafile,
    ]);
    expect(result.status, result.output).toBe(0);
    const inputs = Object.keys(
      JSON.parse(readFileSync(metafile, "utf8")).inputs as Record<string, unknown>,
    );
    for (const expected of fixture.expectedSources) expect(inputs).toContain(expected);
    const bundle = readFileSync(output, "utf8");
    for (const c1Name of aliasC1Names) expect(bundle).toContain(`fixture:${c1Name}`);
  }, 300_000);

  it.each([
    ["missing", "pack_build_input_mapping_missing"],
    ["duplicate", "pack_build_input_mapping_duplicate"],
  ] as const)(
    "rejects %s source candidates with the existing mapping reason",
    (invalid, reason) => {
      const fixture = buildFixture("moved", invalid);
      const result = run(fixture.root, [join(fixture.root, "scripts/build-node.mjs")]);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain(reason);
    },
    300_000,
  );
});

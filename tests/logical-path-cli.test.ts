import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { loadDocIndex } from "../src/context/doc-router.ts";
import { buildRegenerateInput, loadRegistry, REGISTRY_PATH } from "../src/derive/regenerate-io.ts";
import { ROADMAP_RELATIVE_PATH } from "../src/roadmap/schema.ts";
import { singleLogicalRoot } from "../src/shared/logical-roots.ts";
import { scaffoldSkill } from "../src/skill-engine/scaffold.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTestTree(root);
});
function put(root: string, path: string, text: string) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}
function fixture(source: boolean) {
  const root = mkdtempSync(join(tmpdir(), "logpath-cli-"));
  roots.push(root);
  put(root, "package.json", JSON.stringify(source ? { utTdd: { artifactProfile: "source" } } : {}));
  return root;
}
const paths = [
  ROADMAP_RELATIVE_PATH,
  "docs/governance/candidates/ut-tdd-concept-v4-acceptance.md",
  "docs/governance/github-repository-policy.yaml",
  "docs/governance/topic.md",
  REGISTRY_PATH,
];
const registry = JSON.stringify({
  entries: [
    {
      id: "registry-index",
      output: "index.md",
      sources: [REGISTRY_PATH],
      generator: "registry-index@1",
      format: "markdown",
    },
  ],
});
it("CANDIDATE-U-LOGPATH-041: 同じ内容でも二重配置を拒否", () => {
  const root = fixture(true);
  for (const path of paths) {
    put(root, path, registry);
    put(root, "dev/" + path, registry);
    expect(() => loadDocIndex(root, path)).toThrow(/dual_root_file_ambiguous/);
  }
  expect(() => loadRegistry(root)).toThrow(/dual_root_file_ambiguous/);
});
it("CANDIDATE-U-LOGPATH-042: 本体の空のscriptsは拒否し導入先のdevは読まない", () => {
  const source = fixture(true);
  mkdirSync(join(source, "scripts"));
  expect(() => buildRegenerateInput(source, [])).toThrow(/logical_root_empty/);
  const consumer = fixture(false);
  put(consumer, "scripts/a.ts", "old");
  put(consumer, "dev/scripts/b.ts", "other");
  expect(buildRegenerateInput(consumer, []).commandSurface.scripts).toEqual([
    { path: "scripts/a.ts", text: "old" },
  ]);
});
it("CANDIDATE-U-LOGPATH-043: 登録簿から作る一覧のバイト列を維持", () => {
  const outputs = [];
  for (const [source, prefix] of [
    [true, ""],
    [true, "dev/"],
    [false, ""],
  ] as const) {
    const root = fixture(source);
    for (const path of paths) {
      put(root, prefix + path, registry);
      expect(loadDocIndex(root, path)?.path).toBe(path);
    }
    const script = prefix + "scripts/tool.ts";
    put(root, script, "code");
    const input = buildRegenerateInput(root, []);
    expect(input.commandSurface.scripts).toEqual([{ path: script, text: "code" }]);
    expect(input.registry).toEqual(JSON.parse(registry).entries);
    const text = input.read(REGISTRY_PATH);
    expect(text).toBe(registry);
    const output = input.generators["registry-index@1"]?.([
      { path: REGISTRY_PATH, text: text ?? "" },
    ]);
    expect(output).toContain("registry-index@1");
    outputs.push(Buffer.from(output ?? ""));
  }
  expect(outputs[1]).toEqual(outputs[0]);
  expect(outputs[2]).toEqual(outputs[0]);
});
it("CANDIDATE-U-LOGPATH-044: skill の作成先を一意に決め、重複時は書き込まない", () => {
  for (const [source, dir] of [
    [true, "skills"],
    [true, "product/parts/skills"],
    [false, "skills"],
  ] as const) {
    const root = fixture(source);
    mkdirSync(join(root, dir), { recursive: true });
    const run = () =>
      scaffoldSkill(
        {
          name: "Writing Style",
          category: "domain",
          domainTags: ["style"],
          description: "writing style guidance",
        },
        { productSkillRoot: singleLogicalRoot(root, "skills") },
      );
    expect(run().path).toBe(dir + "/writing-style.md");
    if (source) {
      mkdirSync(join(root, dir === "skills" ? "product/parts/skills" : "skills"), {
        recursive: true,
      });
      expect(run).toThrow(/logical_root_ambiguous/);
      expect(existsSync(join(root, dir, "writing-style.md"))).toBe(false);
    }
  }
});

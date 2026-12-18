import {
  createPackSourceMappingResolver,
  type PackBuildInputMapping,
  type PackBuildInputReason,
  selectPackBuildInputs,
} from "../src/setup/pack-build-inputs.ts";

const SKILL_SOURCE_ROOT = "skills/";
const SKILL_TARGET_ROOT = "product/parts/skills/";
const GATE_ASSET_C1_NAMES = [
  "docs/governance/gate-design.md",
  "docs/process/gates.md",
  "docs/process/vmodel-contract.yaml",
] as const;
const SINGLE_ASSET_ALIASES = [
  {
    c1Name: "docs/governance/oracle-test-trace-baseline.json",
    alias: "ut-tdd-oracle-test-trace-baseline",
  },
  {
    c1Name: "docs/governance/bun-debt-allowlist.json",
    alias: "ut-tdd-bun-debt-allowlist",
  },
] as const;
const VModelCatalog = "docs/governance/vmodel-document-catalog.md";
const VModelTemplateRoot = "docs/templates/vmodel/";

function sourceReasons(reasons: readonly PackBuildInputReason[]): never {
  throw new Error(
    reasons
      .map((reason) => ("path" in reason ? `${reason.code}: ${reason.path}` : reason.code))
      .join("\n"),
  );
}

function skillRelativeNames(treePaths: readonly string[]): string[] {
  const names = new Set<string>();
  for (const path of treePaths) {
    const normalized = path.replaceAll("\\", "/");
    const root = normalized.startsWith(SKILL_SOURCE_ROOT)
      ? SKILL_SOURCE_ROOT
      : normalized.startsWith(SKILL_TARGET_ROOT)
        ? SKILL_TARGET_ROOT
        : null;
    if (root && /\.(md|ya?ml)$/i.test(normalized)) names.add(normalized.slice(root.length));
  }
  if (names.size === 0) throw new Error("pack_build_input_missing: skills/");
  return [...names].sort();
}

function buildAliasEntries(
  mappings: readonly PackBuildInputMapping[],
  skillNames: readonly string[],
): [string, string][] {
  const sourceByC1Name = new Map(mappings.map(({ c1Name, sourcePath }) => [c1Name, sourcePath]));
  const entries: [string, string][] = [
    ...skillNames.map((name): [string, string] => [
      `ut-tdd-skills/${name}`,
      sourceByC1Name.get(`${SKILL_SOURCE_ROOT}${name}`) as string,
    ]),
    ...GATE_ASSET_C1_NAMES.map((c1Name): [string, string] => [
      `ut-tdd-gate-assets/${c1Name}`,
      sourceByC1Name.get(c1Name) as string,
    ]),
    ...SINGLE_ASSET_ALIASES.map(({ c1Name, alias }): [string, string] => [
      alias,
      sourceByC1Name.get(c1Name) as string,
    ]),
    ...mappings.flatMap(({ c1Name, sourcePath }) => {
      if (c1Name === VModelCatalog)
        return [["ut-tdd-vmodel-document-catalog", sourcePath] as [string, string]];
      if (c1Name.startsWith(VModelTemplateRoot))
        return [
          [`ut-tdd-vmodel-templates/${c1Name.slice(VModelTemplateRoot.length)}`, sourcePath] as [
            string,
            string,
          ],
        ];
      return [];
    }),
  ];
  return entries;
}

/** Resolve stable C1 consumer aliases through the shared source-placement resolver. */
export function buildNodeAliasSources(treePaths: readonly string[]): Record<string, string> {
  const skills = skillRelativeNames(treePaths);
  const selected = selectPackBuildInputs(treePaths);
  if (!selected.ok) sourceReasons(selected.reasons);

  const otherC1Names = [
    ...GATE_ASSET_C1_NAMES,
    ...SINGLE_ASSET_ALIASES.map(({ c1Name }) => c1Name),
    ...skills.map((name) => `${SKILL_SOURCE_ROOT}${name}`),
  ];
  const mappings = createPackSourceMappingResolver({ treePaths }).resolve([
    ...selected.mappings.map(({ c1Name }) => c1Name),
    ...otherC1Names,
  ]);
  if (!mappings.ok) sourceReasons(mappings.reasons);

  return Object.fromEntries(buildAliasEntries(mappings.mappings, skills));
}

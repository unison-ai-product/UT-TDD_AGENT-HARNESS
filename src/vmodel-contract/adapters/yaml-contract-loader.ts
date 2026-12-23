import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { resolveGateAssetOverride } from "../../shared/dual-root-docs.ts";
import { isHarnessSourceCheckout } from "../../git/harness-source-checkout.ts";
import { logicalName } from "../../shared/logical-scan.ts";
import { TARGET_PLACEMENT_ROWS } from "../../schema/file-placement-table.ts";
import {
  type CompiledRightArmRegistry,
  compileRightArmContract,
} from "../application/contract-compiler.ts";
import { finalizeRegistry } from "../application/contract-compiler-core.ts";

export const VMODEL_CONTRACT_PATH = "docs/process/vmodel-contract.yaml";

const SOURCE_LAYER_BY_ROLE: Readonly<Record<string, number>> = {
  l8_discrepancy_gate: 7,
  integration_verification: 8,
  system_verification: 9,
  ux_validation: 10,
  trace_and_uat_review: 11,
  deploy_and_acceptance: 12,
  production_observation: 13,
  operational_and_value_verification: 14,
};

/** Convert a bundled target path to its old-consumer logical name using the authoritative placement table. */
function consumerLogicalArtifact(path: string, role: string): string {
  const sourceLayer = SOURCE_LAYER_BY_ROLE[role];
  for (const row of TARGET_PLACEMENT_ROWS) {
    if (!path.startsWith(row.target)) continue;
    if (row.form === "path") {
      if (row.source !== null) return logicalName(`${row.source}${path.slice(row.target.length)}`);
      continue;
    }
    if (sourceLayer !== row.fromLayer) continue;
    const rest = path.slice(row.target.length);
    const targetPrefix = `L${row.toLayer}-`;
    if (!rest.startsWith(targetPrefix)) continue;
    return logicalName(`${row.sourceDir}L${row.fromLayer}-${rest.slice(targetPrefix.length)}`);
  }
  return logicalName(path);
}

function resolveConsumerGovernancePaths(
  repoRoot: string,
  raw: Record<string, unknown>,
  compiled: CompiledRightArmRegistry,
): CompiledRightArmRegistry {
  if (isHarnessSourceCheckout(repoRoot)) return compiled;
  const layers = raw.layers;
  if (!Array.isArray(layers)) return compiled;
  const layerById = new Map(
    layers.filter((value): value is Record<string, unknown> =>
      typeof value === "object" && value !== null && !Array.isArray(value),
    ).map((value) => [value.layer, value]),
  );
  const obligations = compiled.obligations.map((obligation) => {
    const source = layerById.get(obligation.layer);
    const role = source && typeof source.role === "string" ? source.role : "";
    const mapped = {
      ...obligation,
      governanceArtifact: consumerLogicalArtifact(obligation.governanceArtifact, role),
    };
    const legacy = source?.legacy_obligations;
    if (!Array.isArray(legacy) || !obligation.legacyObligations) return mapped;
    return {
      ...mapped,
      legacyObligations: obligation.legacyObligations.map((entry, index) => {
        const rawLegacy = legacy[index];
        const legacyRole =
          typeof rawLegacy === "object" && rawLegacy !== null && "source_layer" in rawLegacy
            ? `trace_and_uat_review`
            : "";
        return {
          ...entry,
          governanceArtifact: consumerLogicalArtifact(entry.governanceArtifact, legacyRole),
        };
      }),
    };
  });
  return finalizeRegistry(raw, obligations, compiled.pairExceptions);
}

export function loadCompiledRightArmRegistry(
  repoRoot = process.cwd(),
  sourceText?: string,
): CompiledRightArmRegistry {
  const path = () =>
    resolveGateAssetOverride(repoRoot, VMODEL_CONTRACT_PATH) ?? VMODEL_CONTRACT_PATH;
  const source = sourceText ?? readFileSync(resolve(repoRoot, path()), "utf8");
  const raw = YAML.parse(source);
  const compiled = compileRightArmContract(raw);
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? resolveConsumerGovernancePaths(repoRoot, raw as Record<string, unknown>, compiled)
    : compiled;
}

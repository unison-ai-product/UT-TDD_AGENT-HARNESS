import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import YAML from "yaml";
import { resolveGateAssetOverride } from "../../shared/dual-root-docs.ts";
import {
  type CompiledRightArmRegistry,
  compileRightArmContract,
} from "../application/contract-compiler.ts";

export const VMODEL_CONTRACT_PATH = "docs/process/vmodel-contract.yaml";

export function loadCompiledRightArmRegistry(
  repoRoot = process.cwd(),
  sourceText?: string,
): CompiledRightArmRegistry {
  const path = () =>
    resolveGateAssetOverride(repoRoot, VMODEL_CONTRACT_PATH) ?? VMODEL_CONTRACT_PATH;
  const source = sourceText ?? readFileSync(resolve(repoRoot, path()), "utf8");
  return compileRightArmContract(YAML.parse(source));
}

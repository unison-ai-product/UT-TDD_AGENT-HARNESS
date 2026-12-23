import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export type Layer = Record<string, unknown>;
export type Contract = {
  schema_version: string;
  layers: Layer[];
  forward_workflow: {
    pair_reciprocity_exceptions: string[];
    pair_reciprocity_exception_contracts: Layer[];
  };
};

/** Frozen v1 input stays available after the live authoring contract cuts over to v2. */
export function v1(): Contract {
  const fixturePath = join(
    dirname(fileURLToPath(import.meta.url)),
    "../fixtures/vmodel-contract-v1.yaml",
  );
  return YAML.parse(readFileSync(fixturePath, "utf8")) as Contract;
}

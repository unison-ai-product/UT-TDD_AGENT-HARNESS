import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export type OracleBaselineAssetRead =
  | { ok: true; value: string | null }
  | { ok: false; reason: "authority_read_failed" };

/** 実行中の code が属する tree (source checkout か Pack) の baseline を読む。 */
export function readOracleBaselineAsset(assetRoot: string, path: string): OracleBaselineAssetRead {
  try {
    return { ok: true, value: readFileSync(resolve(assetRoot, path), "utf8") };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return { ok: true, value: null };
    return { ok: false, reason: "authority_read_failed" };
  }
}

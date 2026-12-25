import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { REVIEW_VERDICT_FILE_ENV } from "../../../src/feedback/review-verdict-contract.ts";

export type SpawnResult = { status: number | null; signal: null; error?: Error };
export interface SpawnCall {
  args: readonly string[];
  input?: unknown;
  env?: NodeJS.ProcessEnv;
}

// 正しい reviewer の代役: verdict file に VERDICT: PASS だけを書く。封筒と投影 (receipt の発行) は CLI が行う。
export const passingReviewer = (call: SpawnCall): SpawnResult => {
  const verdictFile = call.env?.[REVIEW_VERDICT_FILE_ENV];
  if (!verdictFile) return { status: 1, signal: null };
  mkdirSync(dirname(verdictFile), { recursive: true });
  writeFileSync(verdictFile, "VERDICT: PASS\n", "utf8");
  return { status: 0, signal: null };
};

import { readFileSync } from "node:fs";

// #2583 A: 共有 fixture の先行 build は Pack consumer test を実行する run だけが払う。
// 単一 file / 絞り込み run / consumer test を含まない run では npm ci と sealed build を起動しない。
const PACK_FIXTURE_IMPORT =
  /pack-consumer-runtime|consumer-worktree-runtime|consumer-runtime-update-fixture|shared-clean-pack/;

export function usesSharedPackFixture(testFilePath: string): boolean {
  try {
    return PACK_FIXTURE_IMPORT.test(readFileSync(testFilePath, "utf8"));
  } catch {
    return false;
  }
}

export function needsSharedFixturePrebuild(testFilePaths: readonly string[]): boolean {
  return testFilePaths.some(usesSharedPackFixture);
}

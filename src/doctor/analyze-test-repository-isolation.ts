import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { LintResult } from "../lint/lint-result.ts";
import { inspectSource } from "./test-repository-isolation-scan.ts";

// 生きた repo を直接読む禁止だけを検査する。読み取りの mode と件数は source から分かるので、台帳を持たない (#3088 C-04)。
export function analyzeTestRepositoryIsolation(input: {
  files: Array<{ path: string; source: string }>;
}): LintResult {
  let classified = 0;
  const violations: string[] = [];
  for (const file of input.files) {
    const path = file.path.replaceAll("\\", "/");
    const inspected = inspectSource(path, file.source);
    if (inspected.forbidden) violations.push(`forbidden-live-root-source:${path}`);
    if (inspected.unclassified > 0) violations.push(`unclassified-read:${path}`);
    if (inspected.modeCalls.head_snapshot + inspected.modeCalls.isolated_fixture > 0) classified++;
  }
  // P5: 何も分類できない入力は空の緑にしない。
  if (input.files.length > 0 && classified === 0) violations.push("no-classified-file");
  return violations.length === 0
    ? {
        ok: true,
        messages: [`test-repository-isolation - OK (classified=${classified}, live_runtime=0)`],
      }
    : {
        ok: false,
        messages: violations.map(
          (violation) => `test-repository-isolation - violation: ${violation}`,
        ),
      };
}

function testFiles(root: string): Array<{ path: string; source: string }> {
  // #2237: 新配置の dev/tests を優先し、無ければ旧配置の tests を走査する。
  const movedRoot = join(root, "dev", "tests");
  const testsRoot = existsSync(movedRoot) ? movedRoot : join(root, "tests");
  const pending = [testsRoot];
  const files: Array<{ path: string; source: string }> = [];
  while (pending.length > 0) {
    const directory = pending.pop();
    if (!directory) break;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile() && entry.name.endsWith(".ts")) {
        files.push({
          path: relative(root, path).replaceAll("\\", "/"),
          source: readFileSync(path, "utf8"),
        });
      }
    }
  }
  return files;
}

export function checkTestRepositoryIsolation(repoRoot: string): LintResult {
  try {
    return analyzeTestRepositoryIsolation({ files: testFiles(repoRoot) });
  } catch {
    return {
      ok: false,
      messages: ["test-repository-isolation - violation: scan-error"],
    };
  }
}

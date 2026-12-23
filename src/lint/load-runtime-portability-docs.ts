import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isHarnessSourceCheckout } from "../git/hooks-path.ts";
import { toLogicalPath } from "../shared/logical-roots.ts";
import { listScopeFiles, logicalName } from "../shared/logical-scan.ts";
import type { RuntimePortabilityDoc } from "./runtime-portability.ts";
import { normalizePath } from "./shared.ts";

/**
 * git が無い環境 (zip / tarball 配布、`.git` 不在) 用の filesystem fallback。
 * git ls-files と同じ走査面 (root の3ファイル + src/.claude/hooks/scripts 配下) を列挙する。
 * 既知 prefix のみ降下するので node_modules / dist / .git を走査しない。
 */
function walkRuntimeFiles(repoRoot: string): string[] {
  return [
    "package.json",
    "tsconfig.json",
    "package-lock.json",
    ...["src", ".claude/hooks", "scripts"].flatMap((scope) => listScopeFiles(repoRoot, scope, /./)),
  ];
}

export function loadRuntimePortabilityDocs(
  repoRoot: string = process.cwd(),
): RuntimePortabilityDoc[] {
  let files: string[] = [];
  try {
    files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
      cwd: repoRoot,
      encoding: "utf8",
    })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    // git 不在/失敗時は filesystem を直接走査する (検査面を package.json/tsconfig.json だけに
    // 縮退させない = 配布物でも src/scripts/hooks を被覆する)。
    files = walkRuntimeFiles(repoRoot);
  }
  const harness = isHarnessSourceCheckout(repoRoot);
  const scanned = ["src/", ".claude/hooks/", "scripts/", "tests/"].map(logicalName);
  const docs = files
    .map(normalizePath)
    .map((path) => ({ path, logical: toLogicalPath(path, harness) }))
    .filter(
      ({ path, logical }) =>
        path === "package.json" ||
        path === "tsconfig.json" ||
        path === "package-lock.json" ||
        scanned.some((prefix) => logical.startsWith(prefix)),
    )
    .filter(({ path }) => !path.startsWith("src/web/") || path.endsWith(".gitkeep"))
    .filter(({ path }) => existsSync(join(repoRoot, path)));
  // 本体で scripts が 0 件なら、移動で対象が消えたことを合格にしない。
  const scripts = logicalName("scripts/");
  if (harness && !docs.some(({ logical }) => logical.startsWith(scripts)))
    throw new Error(`logical_root_empty: ${scripts}`);
  return docs
    .map(({ path, logical }) => ({
      path,
      ...(logical === path ? {} : { logicalPath: logical }),
      text: readFileSync(join(repoRoot, path), "utf8"),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

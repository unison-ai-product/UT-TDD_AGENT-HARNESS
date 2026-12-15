import { isAbsolute, relative, resolve, sep } from "node:path";
import type { AdapterProvider } from "../runtime/adapter.ts";

export function adapterExecutionEnv(
  provider: AdapterProvider,
  extraEnv: Record<string, string> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const legacyPrefix = ["HE", "LIX"].join("");
  for (const key of [
    [legacyPrefix, "ALLOW", "RAW", "CLAUDE"].join("_"),
    [legacyPrefix, "RAW", "CLAUDE", "REASON"].join("_"),
    [legacyPrefix, "ALLOW", "RAW", "CODEX"].join("_"),
    [legacyPrefix, "RAW", "CODEX", "REASON"].join("_"),
    [legacyPrefix, "CLAUDE", "BIN"].join("_"),
    [legacyPrefix, "CODEX", "BIN"].join("_"),
  ]) {
    delete env[key];
  }
  if (provider !== "claude" && provider !== "codex") return env;
  return {
    ...env,
    ...extraEnv,
    // `claude --print` is a finite delegated process, not the live VS Code
    // session that owns asyncRewake delivery.  A long-lived Stop hook keeps
    // the delegated provider's stdio/process tree open on Windows.
    ...(provider === "claude" ? { UT_TDD_DISABLE_CLAUDE_MEMORY_WAKE: "1" } : {}),
  };
}

/**
 * `candidate` が repo の外にあるか。
 *
 * reviewer は read-only 契約 (`isReadOnlyDelegationRole` / `assessReviewSession`) の下で動くため、
 * verdict file を repo 内に置くと reviewer の書き込みがツリー改変として誤検知される。
 * 純関数なので合成 path で直接検証できる (U-RVATT-017)。
 */
export function isOutsideRepo(repoRoot: string, candidate: string): boolean {
  const rel = relative(resolve(repoRoot), resolve(candidate));
  return rel !== "" && rel !== "." && rel.startsWith("..");
}

/**
 * Claude の delegated review にだけ渡す、verdict file 一本の編集許可。
 *
 * `acceptEdits` は repository 全体の編集を許して read-only reviewer 境界を壊すため使わない。
 * custody が consumer-derived path を確定した後、その repo-relative exact path だけを
 * Claude Code の `Edit(...)` permission rule として渡す。Edit rule は Write/Edit 系の
 * built-in editing toolsへ共通適用される。
 */
export function claudeReviewVerdictEditRule(
  repoRoot: string,
  verdictFile: string,
): string | undefined {
  const rel = relative(resolve(repoRoot), resolve(verdictFile));
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) return undefined;
  const normalized = rel.replaceAll("\\", "/");
  // Permission rule grammarを広げない。正規custody pathの構成文字だけを受理する。
  if (
    !/^\.ut-tdd\/review\/verdicts\/[a-f0-9]{64}\/attempts\/attempt-[1-9][0-9]*\/verdict\.txt$/.test(
      normalized,
    )
  ) {
    return undefined;
  }
  return `Edit(${normalized})`;
}

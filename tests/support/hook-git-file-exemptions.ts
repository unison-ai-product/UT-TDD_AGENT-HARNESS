export interface HookGitSite {
  path: string;
  line: number;
}

export interface HookGitFileExemption {
  path: string;
  keepActiveLines: readonly number[];
  reason: string;
  issue: number;
}

const reason = "HGIT-006 の shim の記録に現れない、hook の実行経路の外";
const issue = 2079;
// A mixed file keeps its observed calls active even while its other direct Git calls are exempt.
const outsideHookPaths: ReadonlyArray<[string, readonly number[]]> = [
  ["src/audit/branches.ts", []],
  ["src/cli.ts", [296, 475]],
  ["src/cli/distribution-privacy.ts", []],
  ["src/cli/distribution.ts", []],
  ["src/disposition/adapters/git-authoring-provenance.ts", []],
  ["src/disposition/adapters/tracked-target-registry.ts", []],
  ["src/feedback/baseline-conflict.ts", []],
  ["src/feedback/baseline-preview.ts", []],
  ["src/feedback/repository-root.ts", []],
  ["src/feedback/review-merge-gate.ts", []],
  ["src/feedback/review-verdict-custody.ts", []],
  ["src/gate/pair-retirement.ts", []],
  ["src/git/default-branch.ts", []],
  ["src/github/change-lane.ts", []],
  ["src/github/git-diff.ts", []],
  ["src/github/guard-commit-range.ts", []],
  ["src/lint/branch-kind.ts", []],
  ["src/lint/bun-final-retirement.ts", []],
  ["src/lint/bun-permanent-ban.ts", []],
  ["src/lint/change-impact.ts", [219]],
  ["src/lint/code-size-inputs.ts", []],
  ["src/lint/doc-split-inputs.ts", []],
  ["src/lint/memory-sync.ts", []],
  ["src/lint/privacy-scan-inputs.ts", []],
  ["src/lint/runtime-portability.ts", []],
  ["src/lint/tracked-canonical.ts", []],
  ["src/memory/service.ts", []],
  ["src/runtime/node-bootstrap.ts", []],
  ["src/runtime/worktree-topology-collector.ts", []],
  ["src/setup/consumer-worktree-runtime.ts", []],
  ["src/setup/pack-c2-manifest.ts", []],
  ["src/setup/project-identity-bootstrap.ts", []],
  ["src/setup/release-artifact-resolver.ts", []],
];

export const hookGitFileExemptions: readonly HookGitFileExemption[] = outsideHookPaths.map(
  ([path, keepActiveLines]) => ({ path, keepActiveLines, reason, issue }),
);

export function isExemptHookGitSite(site: HookGitSite, exemption: HookGitFileExemption): boolean {
  return site.path === exemption.path && !exemption.keepActiveLines.includes(site.line);
}

export function compareHookGitExemptions(
  observations: readonly { site: HookGitSite | null }[],
  exemptions: readonly HookGitFileExemption[] = hookGitFileExemptions,
): Array<{ site: HookGitSite | null; reason: string }> {
  const findings: Array<{ site: HookGitSite | null; reason: string }> = [];
  for (const { site } of observations) {
    if (!site) {
      findings.push({ site, reason: "Git shim invocation has no attributed source site" });
      continue;
    }
    const exemption = exemptions.find((entry) => isExemptHookGitSite(site, entry));
    if (exemption) {
      findings.push({
        site,
        reason: `Git shim observed a file-exempt launch (issue #${exemption.issue})`,
      });
    }
  }
  return findings;
}

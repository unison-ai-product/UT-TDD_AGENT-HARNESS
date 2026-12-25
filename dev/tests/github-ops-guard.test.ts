import { describe, expect, it } from "vitest";
import {
  buildReleasePublicationPlan,
  evaluateGithubOpsGuard,
  normalizeBranchRef,
} from "../../src/github/ops-guard.ts";
import { releaseArtifactFileNames } from "../../src/setup/distribution.ts";

describe("github ops guard", () => {
  it("blocks poc branches from merging directly to main", () => {
    const result = evaluateGithubOpsGuard({
      headRef: "poc/try-runtime",
      baseRef: "main",
    });

    expect(result.ok).toBe(false);
    expect(result.findings).toContainEqual(expect.objectContaining({ code: "poc-no-main-merge" }));
  });

  it("normalizes local and GitHub branch refs before branch-type decisions", () => {
    expect(normalizeBranchRef("refs/heads/poc/try-runtime")).toBe("poc/try-runtime");
    expect(normalizeBranchRef("refs/remotes/origin/hotfix/prod-regression")).toBe(
      "hotfix/prod-regression",
    );
    expect(normalizeBranchRef("remotes/origin/poc/try-runtime")).toBe("poc/try-runtime");
    expect(normalizeBranchRef("origin/feature/github-ops")).toBe("feature/github-ops");

    const poc = evaluateGithubOpsGuard({
      headRef: "remotes/origin/poc/try-runtime",
      baseRef: "refs/heads/main",
    });
    expect(poc.branchType).toBe("poc");
    expect(poc.findings).toContainEqual(expect.objectContaining({ code: "poc-no-main-merge" }));

    const hotfix = evaluateGithubOpsGuard({
      headRef: "refs/remotes/origin/hotfix/prod-regression",
      baseRef: "origin/main",
      prTitle: "fix: patch production regression",
      prBody: "## Summary\nPatch only.",
    });
    expect(hotfix.branchType).toBe("hotfix");
    expect(hotfix.findings).toContainEqual(
      expect.objectContaining({ code: "hotfix-postmortem-missing" }),
    );
  });

  it("requires postmortem evidence for hotfix branches to main", () => {
    const blocked = evaluateGithubOpsGuard({
      headRef: "hotfix/prod-regression",
      baseRef: "main",
      prTitle: "fix: patch production regression",
      prBody: "## Summary\nPatch only.",
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.findings).toContainEqual(
      expect.objectContaining({ code: "hotfix-postmortem-missing" }),
    );

    const allowed = evaluateGithubOpsGuard({
      headRef: "hotfix/prod-regression",
      baseRef: "main",
      prTitle: "fix: patch production regression",
      prBody: "## Postmortem\nRoot cause and recovery route are documented.",
    });
    expect(allowed.ok).toBe(true);
  });

  it.each([
    "fix(CI): repair the runner",
    "fix(a,b): two scopes",
    "fix(review/custody): keep the receipt",
    'Revert "feat: add thing"',
    "Bump vitest from 1 to 2",
  ])("Issue #3088 A07: accepts the PR title %j", (prTitle) => {
    expect(evaluateGithubOpsGuard({ headRef: "fix/x", baseRef: "main", prTitle }).ok).toBe(true);
  });

  it.each([
    "bad title",
    "Merge pull request from feature/x",
    "fix:no space",
    "Feat: upper type",
  ])("U-CICONS-007: rejects the PR title %j", (prTitle) => {
    const result = evaluateGithubOpsGuard({ headRef: "fix/x", baseRef: "main", prTitle });
    expect(result.findings).toEqual([
      expect.objectContaining({ code: "commitlint-invalid", evidence: prTitle }),
    ]);
  });

  it("renders a non-destructive release publication plan", () => {
    const plan = buildReleasePublicationPlan({
      tag: "v0.1.0",
      repo: "unison-ai-product/UT-TDD_AGENT-HARNESS-Pack",
    });

    expect(plan.ok).toBe(true);
    expect(plan.externalPublishRequiresApproval).toBe(true);
    expect(plan.packageAssets).toEqual([
      ".ut-tdd/release/v0.1.0.tar.gz",
      ".ut-tdd/release/v0.1.0.tar.gz.sha256",
      ".ut-tdd/release/v0.1.0.ut-tdd.mjs",
      ".ut-tdd/release/v0.1.0.consumer-runtime.json",
      ".ut-tdd/release/v0.1.0.consumer.sha256",
    ]);
    expect(plan.commands).toContain("node src/cli.ts distribution package --tag v0.1.0");
    expect(plan.commands.join("\n")).not.toContain("bun ");
    expect(plan.commands.join("\n")).not.toContain(".sig");
    expect(plan.commands).toEqual(
      expect.arrayContaining([
        expect.stringContaining("git tag -a v0.1.0"),
        expect.stringContaining("gh release create v0.1.0"),
      ]),
    );
    const publish = plan.commands.find((command) => command.startsWith("gh release create"));
    expect(publish).toBe(
      'gh release create v0.1.0 .ut-tdd/release/v0.1.0.tar.gz .ut-tdd/release/v0.1.0.tar.gz.sha256 .ut-tdd/release/v0.1.0.ut-tdd.mjs .ut-tdd/release/v0.1.0.consumer-runtime.json .ut-tdd/release/v0.1.0.consumer.sha256 --repo unison-ai-product/UT-TDD_AGENT-HARNESS-Pack --verify-tag --notes "UT-TDD Pack consumer runtime v0.1.0"',
    );
  });

  it("uses the same sanitized asset stem as distribution package", () => {
    const names = releaseArtifactFileNames("v0.1.0+build.1");
    const plan = buildReleasePublicationPlan({
      tag: "v0.1.0+build.1",
      repo: "unison-ai-product/UT-TDD_AGENT-HARNESS-Pack",
    });

    expect(plan.packageAssets).toEqual(
      [
        names.tarball,
        names.checksum,
        names.compiledEsm,
        names.consumerRuntime,
        names.consumerChecksum,
      ].map((name) => `.ut-tdd/release/${name}`),
    );
    expect(plan.commands).toContain("node src/cli.ts distribution package --tag v0.1.0+build.1");
    expect(plan.commands.join("\n")).not.toContain(".sig");
  });
});

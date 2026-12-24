import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateGithubOpsGuard } from "../../src/github/ops-guard.ts";

const HOOK = join(process.cwd(), "dev/scripts/git-hooks/commit-msg");

const ACCEPTED_SUBJECTS = [
  "feat: add x",
  "feat!: drop y",
  "fix(CI): retry the job",
  "fix(a,b): align both",
  "fix(review/custody): keep the head",
  "docs(設計): 節を足す",
  "build(deps): bump lodash from 4.17.20 to 4.17.21",
  `docs: ${"長".repeat(201)}`,
  "Merge branch 'main' into feature/x",
  'Revert "feat: add x"',
  "fixup! feat: add x",
  "squash! feat: add x",
  "amend! feat: add x",
];

const REJECTED_SUBJECTS = [
  "Bump lodash from 4.17.20 to 4.17.21",
  "wip",
  "initial import",
  "merge: main を取り込む",
  "Feat: capitalised type",
  "fix(): empty scope",
  "fix(CI) missing colon",
  "Revert the last change",
  "fixup: not a git prefix",
];

function hookAccepts(subject: string): boolean {
  const dir = mkdtempSync(join(tmpdir(), "ut-tdd-commit-convention-"));
  try {
    const file = join(dir, "COMMIT_EDITMSG");
    writeFileSync(file, `${subject}\n`, "utf8");
    const run = spawnSync("bash", [HOOK, file], { encoding: "utf8" });
    // 0 = 通す、1 = 規約違反。それ以外 (起動失敗など) を「拒否」と読み違えない。
    expect([0, 1], run.stderr).toContain(run.status);
    return run.status === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function guard(input: { prTitle?: string; commitSubjects?: string[] }) {
  return evaluateGithubOpsGuard({ headRef: "feature/x", baseRef: "main", ...input });
}

describe("commit 題の規約は commit-msg hook と CI で同じ (B10)", () => {
  it("U-CICONS-020: the guard and the commit-msg hook agree on every subject", () => {
    for (const [subjects, accepted] of [
      [ACCEPTED_SUBJECTS, true],
      [REJECTED_SUBJECTS, false],
    ] as const) {
      for (const subject of subjects) {
        expect(guard({ commitSubjects: [subject] }).ok, `CI: ${subject}`).toBe(accepted);
        expect(hookAccepts(subject), `hook: ${subject}`).toBe(accepted);
      }
    }
  }, 60_000);

  it("U-CICONS-021: a PR title may be a Revert but not another git-generated message", () => {
    for (const prTitle of ['Revert "feat: add x"', "fix(CI): retry the job", "docs(設計): 節"]) {
      expect(guard({ prTitle }).ok, prTitle).toBe(true);
    }
    for (const prTitle of [
      "Bump lodash from 4.17.20 to 4.17.21",
      "Merge branch 'main' into feature/x",
      "fixup! feat: add x",
      "squash! feat: add x",
      "amend! feat: add x",
    ]) {
      expect(guard({ prTitle }).findings, prTitle).toEqual([
        expect.objectContaining({
          code: "commitlint-invalid",
          severity: "error",
          evidence: prTitle,
        }),
      ]);
    }
  });
});

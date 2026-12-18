import "../src/runtime/windows-hide.ts";
import { runGh } from "../src/github/gh-command.ts";
import { SystemGitCommandPort } from "../src/github/git-diff.ts";
import { runPolicyStageACommand } from "../src/github/policy-guard-cli.ts";

// harness-check-pr-discipline の step 入口 (issue #2556 段 A)。
// 認証は job に自動で渡る GITHUB_TOKEN だけ (GH_TOKEN 経由、secret は読まない)。
const repository = process.env.GITHUB_REPOSITORY;
const status = repository
  ? {
      // 同じ head の最新の harness-policy state (新しい順の先頭)。#2840: review PASS 後の再実行で pending に戻さない。
      async latestState(sha, context) {
        const out = await runGh([
          "api",
          `repos/${repository}/commits/${sha}/statuses`,
          "--jq",
          `[.[] | select(.context == "${context}")][0].state // ""`,
        ]);
        return out.trim() === "" ? null : out.trim();
      },
      async post({ sha, state, description, context }) {
        await runGh([
          "api",
          "--method",
          "POST",
          `repos/${repository}/statuses/${sha}`,
          "-f",
          `state=${state}`,
          "-f",
          `context=${context}`,
          "-f",
          `description=${description}`,
        ]);
      },
    }
  : null;

process.exitCode = await runPolicyStageACommand(process.argv.slice(2), {
  git: new SystemGitCommandPort(process.cwd()),
  write: (line) => process.stdout.write(`${line}\n`),
  status,
});

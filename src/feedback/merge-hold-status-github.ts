import { execFileSync } from "node:child_process";
import { GH_COMMAND_TIMEOUT_MS, ghCommandEnv } from "../github/gh-command.ts";
import { readGhHoldFacts } from "./merge-hold-github.ts";
import {
  type CommitStatusEntry,
  collectPaged,
  type HoldActionPorts,
  type HoldStatusPorts,
  type OpenPrEntry,
} from "./merge-hold-status.ts";

function gh(args: string[]): string {
  return execFileSync("gh", args, {
    encoding: "utf8",
    timeout: GH_COMMAND_TIMEOUT_MS,
    env: ghCommandEnv(process.env),
    maxBuffer: 16 * 1024 * 1024,
  });
}

export function createGhHoldPorts(): HoldStatusPorts &
  HoldActionPorts & { listOpenPullRequests: (page: number) => OpenPrEntry[] } {
  return {
    viewPullRequest: (pr) =>
      JSON.parse(gh(["pr", "view", String(pr), "--json", "headRefOid,state"])),
    readHoldFacts: (pr) => readGhHoldFacts(pr, execFileSync as never),
    // 新しい順。対象 context の最新を見落とさないよう、ページ送りで全件を読む。
    listCommitStatuses: (sha): CommitStatusEntry[] =>
      collectPaged<CommitStatusEntry>(
        (page) =>
          JSON.parse(
            gh(["api", `repos/{owner}/{repo}/commits/${sha}/statuses?per_page=100&page=${page}`]),
          ),
        100,
      ),
    listOpenPullRequestsWithHead: (sha) =>
      collectPaged<{ number: number; head?: { sha?: string } }>(
        (page) =>
          JSON.parse(
            gh(["api", `repos/{owner}/{repo}/pulls?state=open&per_page=100&page=${page}`]),
          ),
        100,
      )
        .filter((entry) => entry.head?.sha === sha)
        .map((entry) => entry.number),
    createCommitStatus: ({ sha, context, state, description }) => {
      gh([
        "api",
        `repos/{owner}/{repo}/statuses/${sha}`,
        "-f",
        `state=${state}`,
        "-f",
        `context=${context}`,
        "-f",
        `description=${description}`,
      ]);
    },
    listOpenPullRequests: (page) =>
      JSON.parse(gh(["api", `repos/{owner}/{repo}/pulls?state=open&per_page=100&page=${page}`])),
    addLabel: (pr, label) => void gh(["pr", "edit", String(pr), "--add-label", label]),
    removeLabel: (pr, label) => void gh(["pr", "edit", String(pr), "--remove-label", label]),
    disableAutoMerge: (pr) => void gh(["pr", "merge", String(pr), "--disable-auto"]),
    commentPullRequest: (pr, body) => void gh(["pr", "comment", String(pr), "--body", body]),
  };
}

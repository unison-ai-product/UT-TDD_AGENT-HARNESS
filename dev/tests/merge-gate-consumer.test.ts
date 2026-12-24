import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBaselineConflictWithPreview } from "../../src/feedback/baseline-conflict.ts";
import { evaluateCiState } from "../../src/feedback/merge-gate-ci.ts";
import { readMergeGateConfig } from "../../src/feedback/merge-gate-config.ts";
import { createGhPrMergePorts, runPrMerge } from "../../src/feedback/review-merge-gate.ts";
import { CODE_SIZE_BASELINE_PATH } from "../../src/lint/code-size.ts";
import { commitAll, initGitRepo, runGit } from "./support/merge-gate-consumer-git.ts";
import { now, openGhView, ports, seedReview } from "./support/review-merge-gate-fixture.ts";

const check = (name: string, conclusion: unknown) => ({ __typename: "CheckRun", name, conclusion });
const CONFIG = "ut-tdd.merge-gate.json";
const configText = (requiredChecks: unknown, extra = {}) =>
  JSON.stringify({ requiredChecks, ...extra });

interface Remote {
  /** gh repo view が返す既定ブランチ名。null は gh の失敗。 */
  branch?: string | null;
  /** 既定ブランチの先端の設定の本文。null はファイル無し。 */
  config?: string | null;
  /** 失敗させる git の副命令。 */
  failing?: string;
}

/** gh と git を注入する。設定の本文は fetch の後の `origin/<既定ブランチ>` だけが返す。 */
function fakeExec(rollup: unknown[], remote: Remote) {
  const { branch = "main", config = null, failing } = remote;
  const calls: string[][] = [];
  let fetched = false;
  const exec = ((command: string, args: string[]) => {
    const words = command === "git" ? args.slice(2) : args;
    calls.push([command, ...words]);
    if (words[0] === failing) throw new Error(`${failing} failed`);
    if (command === "gh") {
      if (words[0] === "repo") {
        if (branch === null) throw new Error("gh repo view failed");
        return JSON.stringify({ defaultBranchRef: { name: branch } });
      }
      return words[1] === "view"
        ? JSON.stringify({ ...openGhView, statusCheckRollup: rollup })
        : "";
    }
    if (words[0] === "fetch") fetched = true;
    if (words[0] === "ls-tree") return config === null ? "" : `${CONFIG}\n`;
    if (words[0] === "show") {
      const current = fetched && words[1] === `origin/${branch}:${CONFIG}`;
      return current ? (config ?? "") : configText(["test"]);
    }
    return "";
  }) as never;
  return { exec, calls };
}

function mergeWith(rollup: unknown[], remote: Remote = {}) {
  const root = mkdtempSync(join(tmpdir(), "ut-tdd-mgcons-"));
  const { exec, calls } = fakeExec(rollup, remote);
  const gh = createGhPrMergePorts({ execFileSync: exec });
  try {
    seedReview(root, "PASS");
    writeFileSync(join(root, CONFIG), configText(["docs"]));
    const { getPullRequest, mergePullRequest, readGateConfig } = gh;
    const result = runPrMerge({
      repoRoot: root,
      pr: 465,
      now: () => now,
      ports: { ...ports(), getPullRequest, mergePullRequest, readGateConfig },
    });
    const merges = calls.filter((call) => call[0] === "gh" && call[2] === "merge").length;
    return { result, reasons: result.reason.split(","), calls, merges };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const green = check("build", "SUCCESS");

describe("merge gate の CI 状態 (L6 merge-gate-consumer §2)", () => {
  it("CANDIDATE-U-MGCONS-001: 設定なしの rollup を 5 つの状態に分ける", () => {
    expect(evaluateCiState([])).toBe("not_run");
    expect(evaluateCiState([green, check("test", "SUCCESS")])).toBe("green");
    expect(evaluateCiState([green, check("test", "FAILURE")])).toBe("failed");
    expect(evaluateCiState([green, check("test", "")])).toBe("pending");
    expect(evaluateCiState([check("test", "SKIPPED")])).toBe("skipped");
    expect(evaluateCiState([green, check("test", "NEUTRAL")])).toBe("skipped");
  });

  it.each([
    ["failed", [check("build", "FAILURE")]],
    ["pending", [check("build", "")]],
    ["not_run", []],
    ["skipped", [check("build", "SKIPPED")]],
  ])("CANDIDATE-U-MGCONS-002: %s は専用の理由で deny し merge しない", (state, rollup) => {
    const { reasons, merges } = mergeWith(rollup);
    expect(reasons.filter((reason) => reason.startsWith("ci_"))).toEqual([`ci_${state}`]);
    expect(merges).toBe(0);
  });

  it("CANDIDATE-U-MGCONS-002: green は ci の理由を出さず merge する", () => {
    expect(mergeWith([green])).toMatchObject({ result: { reason: "merge_ready" }, merges: 1 });
  });

  it("CANDIDATE-U-MGCONS-003: failed > pending > skipped の順で 1 つを返す", () => {
    const [failed, pending, skipped] = ["FAILURE", "", "SKIPPED"].map((c, i) => check(`c${i}`, c));
    expect(evaluateCiState([skipped, pending, failed])).toBe("failed");
    expect(evaluateCiState([green, skipped, pending])).toBe("pending");
  });

  it("CANDIDATE-U-MGCONS-004: conclusion が SUCCESS なら status を見ない", () => {
    expect(evaluateCiState([{ ...green, status: "IN_PROGRESS" }])).toBe("green");
    expect(evaluateCiState([null])).toBe("failed");
    const status = { __typename: "StatusContext", context: "deploy" };
    expect(evaluateCiState([{ ...status, state: "SUCCESS" }])).toBe("green");
    expect(evaluateCiState([{ ...status, state: "PENDING" }])).toBe("pending");
    expect(evaluateCiState([{ ...status, state: "ERROR" }])).toBe("failed");
  });
});

describe("必須 check の設定 (L6 merge-gate-consumer §3)", () => {
  it("CANDIDATE-U-MGCONS-005: 必須でない check の失敗・skip・実行中は無視する", () => {
    for (const conclusion of ["FAILURE", "SKIPPED", "NEUTRAL", ""]) {
      const run = mergeWith([green, check("extra", conclusion)], { config: configText(["build"]) });
      expect(run).toMatchObject({ result: { reason: "merge_ready" }, merges: 1 });
    }
  });

  it.each([
    ["006: 必須の一部が無い", [green], "ci_not_run"],
    ["007: 必須が SKIPPED", [green, check("test", "SKIPPED")], "ci_skipped"],
    ["005: 必須が FAILURE", [green, check("test", "FAILURE")], "ci_failed"],
    ["005: 必須が実行中", [green, check("test", "")], "ci_pending"],
  ])("CANDIDATE-U-MGCONS-%s なら deny する", (_name, rollup, reason) => {
    const { reasons, merges } = mergeWith(rollup, { config: configText(["build", "test"]) });
    expect(reasons).toContain(reason);
    expect(merges).toBe(0);
  });

  it.each([
    ["壊れた JSON", "{"],
    ["null", "null"],
    ["空配列", configText([])],
    ["string 以外", configText(["build", 1])],
    ["空の名前", configText([" "])],
    ["余分な key", configText(["build"], { skipped: "pass" })],
  ])("CANDIDATE-U-MGCONS-008: %s は merge_gate_config_invalid で deny する", (_name, config) => {
    const { result, merges } = mergeWith([green], { config });
    expect(result.reason).toMatch(/^merge_gate_config_invalid/);
    expect(merges).toBe(0);
  });

  it("CANDIDATE-U-MGCONS-013: fetch 後の既定ブランチの先端だけを読む", () => {
    const rollup = [green, check("test", "FAILURE")];
    const { result, calls } = mergeWith(rollup, { branch: "trunk", config: configText(["build"]) });
    expect(result.reason).toBe("merge_ready");
    expect(calls.filter(([command]) => command === "git").map((call) => call.slice(1))).toEqual([
      ["check-ref-format", "--branch", "trunk"],
      ["fetch", "-q", "origin", "+refs/heads/trunk:refs/remotes/origin/trunk"],
      ["ls-tree", "--name-only", "origin/trunk", "--", CONFIG],
      ["show", `origin/trunk:${CONFIG}`],
    ]);
  });

  it.each([
    ["gh repo view", { branch: null }],
    ["既定ブランチ名が空", { branch: "" }],
    ["check-ref-format", { failing: "check-ref-format" }],
    ["fetch", { failing: "fetch" }],
    ["ls-tree", { failing: "ls-tree" }],
    ["show", { failing: "show", config: configText(["build"]) }],
  ])("CANDIDATE-U-MGCONS-011/014: %s の失敗は設定なしにせず deny する", (_name, remote) => {
    const { result, merges } = mergeWith([green], remote);
    expect(result.reason).toMatch(/^merge_gate_config_invalid/);
    expect(merges).toBe(0);
  });
});

describe("baseline conflict の既定ブランチと適用外 (L6 merge-gate-consumer §5)", () => {
  /** 既定ブランチが trunk の origin と、main が無い clone。PR と trunk が同じ対象を変える。 */
  function withTrunk(baseline: boolean, body: (work: string, head: string) => void) {
    const base = mkdtempSync(join(tmpdir(), "ut-tdd-mgcons-trunk-"));
    try {
      const origin = join(base, "origin");
      const work = join(base, "work");
      const write = (dir: string, path: string, text: string) => {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
      };
      initGitRepo(origin, "trunk");
      write(origin, "src/a.ts", "export const a = 1;\n");
      if (baseline) write(origin, CODE_SIZE_BASELINE_PATH, "{}\n");
      commitAll(origin, "base");
      runGit(base, "clone", "-q", origin, work);
      runGit(work, "switch", "-q", "-c", "feature");
      write(work, "src/a.ts", "export const a = 2;\n");
      commitAll(work, "pr");
      write(origin, "src/a.ts", "export const a = 3;\n");
      commitAll(origin, "trunk advances");
      body(work, runGit(work, "rev-parse", "HEAD"));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }

  it("CANDIDATE-U-MGCONS-010: 取得した既定ブランチと比べて競合を見つける", () => {
    withTrunk(true, (work, head) => {
      const found = checkBaselineConflictWithPreview(work, head, { defaultBranch: "trunk" });
      expect(found.reason).toBe("baseline_conflict:code-size=src/a.ts");
      expect(checkBaselineConflictWithPreview(work, head).reason).toMatch(
        /^baseline_conflict_unknown/,
      );
    });
  }, 60_000);

  it("CANDIDATE-U-MGCONS-012: baseline が 1 つも無い repo は判定せず、印を返す", () => {
    withTrunk(false, (work, head) => {
      expect(checkBaselineConflictWithPreview(work, head, { defaultBranch: "trunk" })).toEqual({
        reason: null,
        preview: null,
        notApplicable: true,
      });
    });
  }, 60_000);

  it("CANDIDATE-U-MGCONS-012: PR の checkout が baseline を消していても、既定ブランチにあれば判定する", () => {
    withTrunk(true, (work) => {
      runGit(work, "rm", "-q", CODE_SIZE_BASELINE_PATH);
      commitAll(work, "drop the baseline");
      const head = runGit(work, "rev-parse", "HEAD");
      const found = checkBaselineConflictWithPreview(work, head, { defaultBranch: "trunk" });
      expect(found.reason).toBe("baseline_conflict:code-size=src/a.ts");
      expect(found.notApplicable).toBeUndefined();
    });
  }, 60_000);

  it("CANDIDATE-U-MGCONS-010: 設定の reader は gh の既定ブランチ名を返す", () => {
    const { exec } = fakeExec([], { branch: "develop" });
    expect(readMergeGateConfig("/repo", exec)).toEqual({
      defaultBranch: "develop",
      mergeMethod: "merge",
      requiredChecks: null,
    });
  });
});

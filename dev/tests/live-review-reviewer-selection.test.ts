import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Command } from "commander";
import { describe, expect, it, vi } from "vitest";
import { registerDelegationCommands } from "../../src/cli/delegation.ts";
import {
  consumeLiveReview,
  type LiveReviewCanonicalRequest,
} from "../../src/feedback/live-review-projection.ts";
import { reviewerAdmissionDenial } from "../../src/feedback/review-admission-check.ts";
import { issueReviewRequest } from "../../src/feedback/review-attestation.ts";
import type { ClaudeReviewInboxEntry } from "../../src/runtime/claude-memory-wake.ts";
import { CODEX_MODEL_SERIES_NAMES } from "../../src/shared/codex-model-series.ts";
import { MODEL_IDS } from "../../src/team/model-policy.ts";
import { useFakeProviderBins, withReviewHome } from "./support/review-home-fixture.ts";

// 契約: dev/docs/design/harness/L6-function-design/blind-review-packet.md §4.3.1 (Issue #2480)
// oracle: dev/docs/test-design/harness/L7-unit/L7-blind-review-packet-test-design.md

vi.mock("../../src/runtime/detect.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/runtime/detect.ts")>();
  return {
    ...actual,
    detectMode: () => ({
      mode: "hybrid" as const,
      claude: true,
      codex: true,
      currentRuntime: "codex" as const,
      availableRuntimes: ["claude", "codex"],
      missingRuntimes: [],
    }),
  };
});

const { fable, opus } = MODEL_IDS.claude;
const { frontier: sol, luna } = MODEL_IDS.codex;
type Family = "codex" | "claude";
const request = (authorModel: string, authorFamily: Family): LiveReviewCanonicalRequest => ({
  memoryId: "memory:blpkt-live",
  pr: 302,
  exactHead: "c".repeat(40),
  reviewRevision: "review-blpkt-1",
  authorFamily,
  authorModel,
  requestedAt: "2026-12-10T00:00:00.000Z",
});

function consumeWith(
  authorModel: string,
  runReview: ReturnType<typeof vi.fn>,
  authorFamily: Family = "codex",
) {
  const root = mkdtempSync(join(tmpdir(), "blpkt-live-"));
  try {
    const memoryPath = join(root, ".ut-tdd", "memory", "feedback-blpkt.md");
    mkdirSync(join(root, ".ut-tdd", "memory"), { recursive: true });
    writeFileSync(memoryPath, "task", "utf8");
    const req = request(authorModel, authorFamily);
    const issued = issueReviewRequest({ repoRoot: root, request: req });
    if (!issued.ok) throw new Error(issued.reason);
    const envelope: ClaudeReviewInboxEntry = {
      schemaVersion: "ut-tdd.claude-inbox/v3",
      purpose: "review",
      id: "memory:blpkt-live:review",
      memoryId: req.memoryId,
      body: "prose",
      originRuntime: "codex",
      operationId: "review-blpkt",
      targetWorkspaceId: "a".repeat(64),
      createdAt: "2026-12-10T00:00:00.000Z",
      requestDigest: issued.digest,
      requestPath: relative(root, issued.path),
      memoryPath: relative(root, memoryPath),
      pr: req.pr,
      exactHead: req.exactHead,
      reviewRevision: req.reviewRevision,
      authorFamily: req.authorFamily,
    };
    return consumeLiveReview({
      repoRoot: root,
      envelope,
      ports: {
        providerAvailable: () => true,
        resolveTaskFile: () => memoryPath,
        runReview: runReview as never,
        publishReceipt: vi.fn(),
      },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// 実際の委譲 CLI (provider=claude, runtime=codex) へ blind-reviewer の入口を通し、拒否・spawn・request 作成を観測する。
function delegate(
  extra: string[],
  authorFamily: Family = "codex",
): {
  stderr: string;
  exitCode?: number;
  spawns: number;
  made: boolean;
} {
  const root = mkdtempSync(join(tmpdir(), "blpkt-cli-"));
  execFileSync("git", ["init", "-q"], { cwd: root, windowsHide: true });
  withReviewHome(root);
  useFakeProviderBins();
  const program = new Command();
  program.exitOverride();
  program.configureOutput({ writeErr: () => {}, writeOut: () => {} });
  let spawns = 0;
  registerDelegationCommands(program, {
    gitHead: () => "c".repeat(7),
    resolveTaskText: (opts) => opts.task ?? null,
    runSessionStartSideEffects: () => {},
    taskFileOptionDescription: "read task text from file",
    writeHandoverWarnings: () => {},
    now: () => "2026-12-10T00:00:00.000Z",
    spawnSync: () => {
      spawns += 1;
      return { status: 0, signal: null } as never;
    },
  });
  const stderr: string[] = [];
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
  const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
  const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const previous = process.exitCode;
  process.exitCode = undefined;
  let exitCode: number | undefined;
  let made = false;
  try {
    program.parse([
      "node",
      "ut-tdd",
      "claude",
      "--role",
      "blind-reviewer",
      "--task",
      "probe",
      "--execute",
      "--review-pr",
      "302",
      "--review-head",
      "c".repeat(40),
      "--review-revision",
      "r1",
      "--review-author-family",
      authorFamily,
      ...extra,
    ]);
  } catch (error) {
    stderr.push(String((error as Error).message));
  } finally {
    exitCode = process.exitCode as number | undefined;
    process.exitCode = previous;
    cwd.mockRestore();
    err.mockRestore();
    out.mockRestore();
    made = existsSync(join(root, ".ut-tdd", "review", "requests"));
    rmSync(root, { recursive: true, force: true });
  }
  return { stderr: stderr.join(""), exitCode, spawns, made };
}

describe("live review reviewer selection (CANDIDATE-U-BLPKT-010..015)", () => {
  it("CANDIDATE-U-BLPKT-010: consume は request の authorModel を渡し、固定値を渡さない", () => {
    const runReview = vi.fn(() => ({ ok: false as const, reason: "stop" }));
    consumeWith(sol, runReview);
    const args = (runReview.mock.calls[0] as unknown as [{ args: string[] }])[0].args;
    expect(args).toContain(`--review-author-model=${sol}`);
    expect(args).not.toContain(`--review-author-model=${luna}`);
  });

  it("CANDIDATE-U-BLPKT-011: author の model に依らず、反対 family の review の model を --model で渡す", () => {
    const authors: Array<[Family, readonly string[], string, string]> = [
      ["codex", [...CODEX_MODEL_SERIES_NAMES, "gpt-6.3-astra"], "claude", opus],
      ["claude", Object.values(MODEL_IDS.claude), "codex", sol],
    ];
    for (const [family, models, provider, reviewerModel] of authors) {
      for (const authorModel of models) {
        const runReview = vi.fn(() => ({ ok: false as const, reason: "stop" }));
        expect(consumeWith(authorModel, runReview, family), authorModel).toEqual({
          ok: false,
          reason: "stop",
        });
        const call = (
          runReview.mock.calls[0] as unknown as [{ provider: string; args: string[] }]
        )[0];
        expect(call.provider, authorModel).toBe(provider);
        expect(call.args, authorModel).toContain(`--model=${reviewerModel}`);
      }
    }
  });

  it("CANDIDATE-U-BLPKT-013: authorModel が authorFamily の model でない入口は拒否する", () => {
    const base = { authorFamily: "codex" as const, provider: "claude" as const, model: fable };
    expect(reviewerAdmissionDenial({ ...base, authorModel: opus })).toBe(
      "review_author_model_family_mismatch",
    );
    expect(reviewerAdmissionDenial({ ...base, authorModel: "toString" })).toBe(
      "review_author_model_unknown",
    );
  });

  it("CANDIDATE-U-BLPKT-014: 同じ family の reviewer は、どの model の組でも拒否する", () => {
    const families: Array<[Family, readonly string[], readonly string[]]> = [
      ["codex", CODEX_MODEL_SERIES_NAMES, [sol, "astra"]],
      ["claude", Object.values(MODEL_IDS.claude), [opus, fable]],
    ];
    for (const [family, authors, reviewers] of families) {
      for (const authorModel of authors) {
        for (const model of reviewers) {
          expect(
            reviewerAdmissionDenial({ authorFamily: family, provider: family, model, authorModel }),
            `${authorModel} -> ${model}`,
          ).toBe("same_family_reviewer_denied");
        }
      }
    }
  });

  it("CANDIDATE-U-BLPKT-015: 選定した model が失敗しても別の model で再実行せず失敗を返す", () => {
    const failure = { ok: false as const, reason: "reviewer_usage_limit" };
    const runReview = vi.fn(() => failure);
    expect(consumeWith(sol, runReview)).toEqual(failure);
    expect(runReview).toHaveBeenCalledTimes(1);
    const args = (runReview.mock.calls[0] as unknown as [{ args: string[] }])[0].args;
    expect(args).toContain(`--model=${opus}`);
  });

  it("CANDIDATE-U-BLPKT-012: 委譲 CLI は Astra 著・Sol 著の review を opus で起動する", () => {
    for (const authorModel of ["astra", "gpt-6.3-astra", sol]) {
      const result = delegate(["--review-author-model", authorModel, "--model", opus]);
      expect(result.stderr, authorModel).not.toContain("reviewer_tier_below_author");
      expect(result.spawns, authorModel).toBe(1);
      expect(result.made, authorModel).toBe(true);
    }
  });

  it("CANDIDATE-U-BLPKT-012: 委譲 CLI は authorModel 不在・未知・同じ family を拒否し、spawn も request 作成もしない", () => {
    const cases: Array<[string[], string, Family]> = [
      [["--model", fable], "review_author_model_required", "codex"],
      [
        ["--review-author-model", "toString", "--model", fable],
        "review_author_model_unknown",
        "codex",
      ],
      [["--review-author-model", opus, "--model", fable], "same_family_reviewer_denied", "claude"],
    ];
    for (const [extra, reason, authorFamily] of cases) {
      const result = delegate(extra, authorFamily);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(reason);
      expect(result.spawns).toBe(0);
      expect(result.made).toBe(false);
    }
  });
});

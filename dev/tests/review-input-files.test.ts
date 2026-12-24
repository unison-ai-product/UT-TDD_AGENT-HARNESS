// 依頼の file を壊さず、壊れた file を読み飛ばさないこと (#3088 A15)。
// oracle: dev/docs/test-design/harness/L7-unit/L7-review-verdict-rejection-recovery-test-design.md (CANDIDATE-U-RVREJ-022〜024)
import { execFileSync } from "node:child_process";
import type * as nodeFs from "node:fs";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  issueReviewRequest,
  projectReviewVerdict,
  type ReviewAttestationRequest,
} from "../../src/feedback/review-attestation.ts";
import { evaluateMergeGate, loadReviewInputs } from "../../src/feedback/review-merge-gate.ts";
import { findSplitReviewRequest } from "../../src/feedback/review-request-split.ts";
import { beginReviewAttempt } from "../../src/feedback/review-verdict-custody.ts";
import { okAttestation } from "./support/review-attestation-namespaces.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const torn = vi.hoisted(() => ({ armed: false }));

/** 依頼の保存先への書き込みだけを、半分書いたところで失敗させる。 */
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof nodeFs>();
  const write = ((path, data, options) => {
    if (!torn.armed || !/[\\/]review[\\/]requests[\\/]/.test(String(path))) {
      return actual.writeFileSync(path, data, options);
    }
    const text = String(data);
    actual.writeFileSync(path, text.slice(0, text.length / 2), options);
    throw new Error("ENOSPC: simulated");
  }) as typeof nodeFs.writeFileSync;
  return { ...actual, writeFileSync: write, default: { ...actual, writeFileSync: write } };
});

const HEAD = "a".repeat(40);
const PR = 3088;
const roots: string[] = [];
const REQUEST: ReviewAttestationRequest = {
  memoryId: "memory:input-files",
  pr: PR,
  exactHead: HEAD,
  reviewRevision: "r1",
  authorFamily: "codex",
  requestedAt: "2026-12-24T00:00:00.000Z",
};

// 実 git を起動するので、混んだ PC では既定の 5 秒に収まらない。
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => {
  torn.armed = false;
  for (const root of roots.splice(0)) removeTestTree(root);
});

function newRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "ut-review-input-"));
  roots.push(root);
  // custody の audit は git common dir に置かれる。
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  return root;
}

function issue(root: string, requestedAt = REQUEST.requestedAt) {
  const issued = issueReviewRequest({
    repoRoot: root,
    request: { ...REQUEST, requestedAt },
    strict: true,
  });
  if (!issued.ok) throw new Error(issued.reason);
  return issued;
}

/** 依頼から receipt まで通す。 */
function review(root: string, verdict: "PASS" | "FLAG"): string {
  const { request, digest } = issue(root);
  const model = "claude-opus-5-5";
  const started = beginReviewAttempt({ repoRoot: root, request, provider: "claude", model });
  if (!started.ok) throw new Error(started.reason);
  writeFileSync(
    started.path,
    [
      "schema_version: ut-tdd.review-verdict/v1",
      `request_digest: ${digest}`,
      `attempt: ${started.attempt}`,
      `pr: ${PR}`,
      `exact_head: ${HEAD}`,
      `review_revision: ${request.reviewRevision}`,
      "reviewer_provider: claude",
      `reviewer_model: ${model}`,
      `invocation_nonce: ${request.invocationNonce}`,
      "",
      `VERDICT: ${verdict}`,
      ...(verdict === "FLAG" ? ["FINDING[correctness]: broken"] : []),
    ].join("\n"),
  );
  const projected = projectReviewVerdict({
    repoRoot: root,
    request,
    attestation: {
      provider: "claude",
      model,
      pr: PR,
      head: HEAD,
      reviewRevision: request.reviewRevision,
      startedAt: "2026-12-24T00:30:00.000Z",
      completedAt: "2026-12-24T01:00:00.000Z",
      ...okAttestation(0, "reviewer"),
      attempt: started.attempt,
      invocationNonce: request.invocationNonce,
    },
    verdictFile: started.path,
  });
  if (!projected.ok) throw new Error(projected.reason);
  return projected.path;
}

function gate(root: string) {
  return evaluateMergeGate({
    ...loadReviewInputs(root),
    pr: PR,
    now: "2026-12-24T09:00:00.000Z",
    facts: {
      pr: PR,
      headSha: HEAD,
      evaluatedHeadSha: HEAD,
      state: "OPEN",
      checksGreen: true,
      isDraft: false,
      mergeable: "MERGEABLE",
    },
  });
}

/** 壊れた file を `.ut-tdd/review` の外へ退避する (拒否文が示す直し方の 1 歩目)。 */
function setAside(root: string, path: string): void {
  renameSync(path, join(root, "set-aside.json"));
}

describe("依頼と receipt の file", () => {
  it("CANDIDATE-U-RVREJ-022: 書き込みが途中で失敗しても、保存済みの依頼は壊れない", () => {
    const root = newRoot();
    const { path } = issue(root);
    const before = readFileSync(path, "utf8");
    torn.armed = true;
    expect(() => issue(root, "2026-12-24T02:00:00.000Z")).toThrow("ENOSPC");
    torn.armed = false;
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(readdirSync(join(root, ".ut-tdd", "review", "requests"))).toHaveLength(1);
    expect(loadReviewInputs(root).requests).toHaveLength(1);
  });

  it.each([
    "requests",
    "receipts",
  ] as const)("CANDIDATE-U-RVREJ-023: 壊れた %s は読み飛ばさず、場所と直し方を示して拒否する", (category) => {
    const root = newRoot();
    review(root, "PASS");
    expect(gate(root).ok).toBe(true);
    const directory = join(root, ".ut-tdd", "review", category);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "broken.json"), '{"pr": 30');
    let message = "";
    try {
      gate(root);
    } catch (error) {
      message = (error as Error).message;
    }
    // Windows の CI は一時 directory を短い名前で返すので、path は末尾で比べる。
    const place = join(".ut-tdd", "review", category, "broken.json");
    expect(message).toContain("review_input_unreadable:");
    expect(message).toContain(place);
    expect(message).toContain("直し方");
    if (category === "receipts") return;
    const split = findSplitReviewRequest({
      repoRoot: root,
      request: { memoryId: "memory:other", pr: 1, exactHead: HEAD },
    });
    expect(split).toEqual({ ok: false, reason: expect.stringContaining(place) });
  });

  it("CANDIDATE-U-RVREJ-024: 壊れた依頼は退避と出し直しで同じ名前に戻る", () => {
    const root = newRoot();
    const { path } = issue(root);
    writeFileSync(path, "{");
    setAside(root, path);
    expect(existsSync(path)).toBe(false);
    expect(issue(root, "2026-12-24T03:00:00.000Z").path).toBe(path);
    expect(gate(root).reasons).toContain("pending_request_for_head");
  });

  it("CANDIDATE-U-RVREJ-024: 壊れた FLAG の receipt を退避しても FLAG は消えない", () => {
    const root = newRoot();
    const receipt = review(root, "FLAG");
    writeFileSync(receipt, "{");
    setAside(root, receipt);
    expect(gate(root)).toMatchObject({ ok: false });
    expect(gate(root).reasons.join()).toContain("flagged");
  });
});

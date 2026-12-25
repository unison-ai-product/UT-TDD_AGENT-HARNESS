import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deriveEvidenceTier } from "../../src/feedback/merge-evidence-tier.ts";
import { reviewerAdmissionDenial } from "../../src/feedback/review-admission-check.ts";
import {
  canonicalReviewRevision,
  reviewIdentityObject,
} from "../../src/feedback/review-identity.ts";
import { loadReviewInputs } from "../../src/feedback/review-merge-gate.ts";
import { readReviewCustodyAudit } from "../../src/feedback/review-verdict-custody.ts";
import { familyOfCommit, ownerFamily } from "../../src/github/design-freeze-owner.ts";
import { resolveReviewerSession } from "../../src/runtime/reviewer-session.ts";
import {
  isIndependentReviewer,
  isReviewAuthorship,
  parseReviewAuthorship,
  type ReviewFamily,
  reviewerCandidates,
} from "../../src/shared/review-family.ts";
import { isReviewFloorModel } from "../../src/team/model-policy.ts";
import { prepareReviewFixtureRoot } from "./support/delegation-record-fixture.ts";
import {
  ANTIGRAVITY_ID,
  cleanupGuiReviewRoots,
  dispatch,
  expectUntouched,
  gate,
  home,
  issue,
  openSession,
  PASS,
  prepareGuiReviewRoot,
  submit,
  writeAntigravitySession,
} from "./support/gui-review-fixture.ts";

// 契約: dev/docs/design/harness/L6-function-design/review-family-antigravity.md (Issue #2274)
// oracle: dev/docs/test-design/harness/L7-unit/L7-review-family-antigravity-test-design.md

const NEON = "gemini-4-neon-high";

afterEach(cleanupGuiReviewRoots);

/** Antigravity の設定と知識の保存先がある home と repo。 */
function fixture(models: readonly (string | undefined)[] = [NEON]): string {
  const root = prepareGuiReviewRoot((dir) => prepareReviewFixtureRoot(dir, "fixture/ag-family"));
  mkdirSync(join(home(), ".gemini", "antigravity", "knowledge"), { recursive: true });
  writeAntigravitySession(models);
  openSession("antigravity");
  return root;
}

describe("review family と Antigravity の GUI lane (Issue #2274)", () => {
  it("CANDIDATE-U-AGFAM-001: 審査者は著者のどの family とも違う", () => {
    const allowed = (author: string) =>
      reviewerCandidates(parseReviewAuthorship(author) ?? {}).join(",");
    expect(allowed("codex")).toBe("claude,gemini");
    expect(allowed("claude")).toBe("codex,gemini");
    expect(allowed("gemini")).toBe("claude,codex");
    expect(allowed("claude,codex")).toBe("gemini");
    expect(allowed("gemini,codex")).toBe("claude");
    expect(allowed("codex,claude,gemini")).toBe("");
    expect(isIndependentReviewer({ authorFamily: "claude" }, "mistral")).toBe(false);
    expect(isIndependentReviewer({ authorFamily: "mistral" }, "claude")).toBe(false);
  });

  it("CANDIDATE-U-AGFAM-002: 著者の宣言は正規形だけを受け、推測しない", () => {
    expect(parseReviewAuthorship("claude")).toEqual({ authorFamily: "claude" });
    expect(parseReviewAuthorship("claude,gemini,codex")).toEqual({
      authorFamily: "claude",
      coAuthorFamilies: ["codex", "gemini"],
    });
    for (const text of ["", "claude,", "claude,claude", "claude, codex", "antigravity"])
      expect(parseReviewAuthorship(text), text).toBeNull();
    for (const coAuthorFamilies of [[], ["claude"], ["gemini", "codex"], ["mistral"], "codex"])
      expect(isReviewAuthorship({ authorFamily: "claude", coAuthorFamilies })).toBe(false);
  });

  it("CANDIDATE-U-AGFAM-003: 共著の無い依頼の identity は変わらず、共著は identity に入る", () => {
    const base = {
      memoryId: "memory:ag",
      pr: 1,
      exactHead: "a".repeat(40),
      reviewRevision: "r1",
      authorFamily: "codex",
    } as const;
    expect(canonicalReviewRevision(base)).toBe(
      "rv1-79ba02e637a6c9d269fbc5976c934c651a3afd9d74505c26c2f960caa48f6661",
    );
    expect(reviewIdentityObject(base).schemaVersion).toBe("review-request/v1");
    expect(reviewIdentityObject({ ...base, authorModel: "sol" }).schemaVersion).toBe(
      "review-request/v2",
    );
    const mixed = { ...base, coAuthorFamilies: ["claude"] as const };
    expect(reviewIdentityObject(mixed)).toMatchObject({
      schemaVersion: "review-request/v3",
      coAuthorFamilies: ["claude"],
    });
    expect(canonicalReviewRevision(mixed)).not.toBe(canonicalReviewRevision(base));
  });

  it("CANDIDATE-U-AGFAM-004: Gemini の下限は planner の系列で、未知の系列は通さない", () => {
    for (const model of ["gemini-4-neon", "gemini-4-carbon", "gemini-4-argon", "neon"])
      expect(isReviewFloorModel("gemini", model), model).toBe(true);
    for (const model of [
      "gemini-helium",
      "gemini-4-hydrogen",
      "gemini-4-hydrogen-tiered",
      "gemini-3.5-flash-lite",
      "gemini-9-neon-lite",
      "opus",
      "toString",
    ])
      expect(isReviewFloorModel("gemini", model), model).toBe(false);
    expect(isReviewFloorModel("claude", "gemini-4-neon")).toBe(false);
  });

  it.each([
    [[NEON], { provider: "gemini", model: "gemini-4-neon" }],
    [["gemini-helium-high", NEON], { provider: "gemini", model: "gemini-4-neon" }],
    [["claude-opus-5-5-high"], { provider: "claude", model: "claude-opus-5-5" }],
    [["gpt-6.1-sol-high"], { provider: "codex", model: "gpt-6.1-sol" }],
    [["claude-opus-5-5-high", NEON], { reason: "reviewer_session_family_mixed" }],
    [["mystery-1", NEON], { reason: "reviewer_session_family_unknown" }],
    [[undefined, NEON], { reason: "reviewer_session_model_missing" }],
    [[NEON, undefined], { reason: "reviewer_session_model_missing" }],
    [[], { reason: "reviewer_session_model_missing" }],
  ] as const)("CANDIDATE-U-AGFAM-005: 会話の model %j から family を導く", (models, expected) => {
    fixture(models);
    expect(resolveReviewerSession({ env: process.env, homeDir: home() })).toEqual(
      "reason" in expected
        ? { ok: false, ...expected }
        : { ok: true, runtime: "antigravity", sessionId: ANTIGRAVITY_ID, ...expected },
    );
  });

  it("CANDIDATE-U-AGFAM-006: 会話を 1 つに決められなければ拒否する", () => {
    fixture();
    const resolve = (env: Record<string, string | undefined>) =>
      resolveReviewerSession({ env, homeDir: home() });
    const id = { ANTIGRAVITY_CONVERSATION_ID: ANTIGRAVITY_ID };
    for (const other of [{ CLAUDECODE: "1" }, { CODEX_THREAD_ID: "x" }])
      expect(resolve({ ...id, ...other })).toEqual({
        ok: false,
        reason: "reviewer_session_ambiguous",
      });
    for (const missing of ["00000000-0000-4000-8000-000000000000", `../brain/${ANTIGRAVITY_ID}`])
      expect(resolve({ ANTIGRAVITY_CONVERSATION_ID: missing })).toEqual({
        ok: false,
        reason: "reviewer_session_record_missing",
      });
  });

  it.each([
    "claude",
    "codex",
  ] as const)("CANDIDATE-U-AGFAM-007: %s 著の PR を Antigravity の会話が 1 回の審査で合流可能にする", async (author) => {
    const root = fixture();
    issue(root, author);
    const result = await submit(root, PASS);
    expect(result.code, result.stderr).toBe(0);
    expect(loadReviewInputs(root).receipts).toMatchObject([
      { reviewerFamily: "gemini", verdict: "PASS" },
    ]);
    expect(readReviewCustodyAudit(root)).toMatchObject([
      { kind: "attempt_completed", provider: "gemini", model: "gemini-4-neon" },
    ]);
    expect(gate(root)).toMatchObject({
      ok: true,
      authorizedEntry: { authorFamily: author, reviewerFamily: "gemini" },
    });
  });

  it.each([
    "claude",
    "codex",
  ] as const)("CANDIDATE-U-AGFAM-008: Gemini 著の PR を %s のセッションが審査できる", async (reviewer) => {
    const root = fixture();
    issue(root, "gemini");
    openSession(reviewer);
    const result = await submit(root, PASS);
    expect(result.code, result.stderr).toBe(0);
    expect(gate(root)).toMatchObject({
      ok: true,
      authorizedEntry: { authorFamily: "gemini", reviewerFamily: reviewer },
    });
  });

  it.each([
    ["gemini", [NEON], "same_family_reviewer_denied"],
    ["claude", ["claude-opus-5-5-high"], "same_family_reviewer_denied"],
    ["claude", ["gemini-4-hydrogen-high"], "reviewer_model_below_floor"],
    ["codex", ["claude-sonnet-5-5"], "reviewer_model_below_floor"],
    ["codex", [undefined], "reviewer_session_model_missing"],
    ["gemini", ["claude-opus-5-5-high"], "review_memory_namespace_shared"],
  ] as const)("CANDIDATE-U-AGFAM-009: %s 著を %j の会話は審査に数えない", async (author, models, reason) => {
    const root = fixture(models);
    issue(root, author);
    const result = await submit(root, PASS);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(reason);
    expectUntouched(root);
  });

  it("CANDIDATE-U-AGFAM-010: 共著の PR は、書いていない family だけが審査できる", async () => {
    const root = fixture();
    issue(root, "claude", { coAuthorFamilies: ["codex"] });
    for (const author of ["claude", "codex"] as const) {
      openSession(author);
      expect((await submit(root, PASS)).stderr).toContain("same_family_reviewer_denied");
    }
    expectUntouched(root);
    openSession("antigravity");
    const result = await submit(root, PASS);
    expect(result.code, result.stderr).toBe(0);
    expect(gate(root)).toMatchObject({ ok: true, authorizedEntry: { reviewerFamily: "gemini" } });
  });

  it("CANDIDATE-U-AGFAM-011: 止まった family 宛ての依頼を、作り直さずに Antigravity が引き取る", async () => {
    const root = fixture();
    const dispatched = await dispatch(root, "claude");
    expect(dispatched.stdout).toContain("run in the Codex session");
    expect((await submit(root, PASS)).code).toBe(0);
    expect(gate(root).ok).toBe(true);
  });

  it("CANDIDATE-U-AGFAM-012: 共著の依頼は Antigravity の会話で打つ command を示す", async () => {
    const root = fixture();
    const dispatched = await dispatch(root, "claude,codex");
    expect(dispatched.code, dispatched.stderr).toBe(0);
    expect(dispatched.stdout).toMatch(/run in the Antigravity session: ut-tdd review submit /);
    expect((await dispatch(root, "claude,bogus")).stderr).toContain("unknown_author_family");
  });

  it("CANDIDATE-U-AGFAM-013: 入口・tier・freeze の family が同じ 3 値を使う", () => {
    const denial = (authorFamily: ReviewFamily, provider: ReviewFamily, model: string) =>
      reviewerAdmissionDenial({ authorFamily, provider, model });
    expect(denial("claude", "gemini", "gemini-4-neon")).toBeUndefined();
    expect(denial("gemini", "claude", "opus")).toBeUndefined();
    expect(denial("gemini", "gemini", "gemini-4-neon")).toBe("same_family_reviewer_denied");
    expect(deriveEvidenceTier({ authorFamily: "claude", reviewerFamily: "gemini" })).toBe(
      "cross_agent",
    );
    const commit = (name: string) => familyOfCommit(`docs: x\n\nCo-Authored-By: ${name} <a@b.c>`);
    expect(commit("Gemini 4 Neon")).toBe("gemini");
    expect(commit("Claude Opus 5.5")).toBe("claude");
    expect(commit("Antigravity")).toBe("unknown");
    expect(ownerFamily("PM (gemini)")).toBe("gemini");
  });
});

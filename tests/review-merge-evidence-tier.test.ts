import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkEvidenceMark, deriveEvidenceTier } from "../src/feedback/merge-evidence-tier.ts";
import { type GhPrMergePorts, runPrMerge } from "../src/feedback/review-merge-gate.ts";
import {
  now,
  ports,
  receipt,
  writeRequest,
  writeVerdict,
} from "./support/review-merge-gate-fixture.ts";

describe("W3a: merge receipt の evidence tier (Issue #2473, AC-067 (b))", () => {
  type Family = "claude" | "codex";
  function mergeWith(input: {
    authorFamily: Family;
    reviewerFamily: Family;
    admission: { author: string | null; admitter: string | null };
    mergeThrows?: boolean;
  }) {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-rvmg-tier-"));
    try {
      writeRequest(root, {
        file: "request.json",
        memoryId: "review:465:head:1",
        reviewRevision: "review-r1",
        authorFamily: input.authorFamily,
      });
      writeVerdict(root, {
        file: "receipt.json",
        memoryId: "review:465:head:1",
        reviewRevision: "review-r1",
        verdict: "PASS",
        reviewerFamily: input.reviewerFamily,
      });
      let merged = 0;
      const base = ports({
        merge: () => {
          merged++;
          if (input.mergeThrows) throw new Error("gh merge refused");
        },
      });
      const result = runPrMerge({
        repoRoot: root,
        pr: 465,
        now: () => now,
        ports: {
          ...base,
          readAdmission: () => input.admission,
        } as GhPrMergePorts,
      });
      const logName = readdirSync(join(root, ".ut-tdd", "logs")).find((n) => n.endsWith(".jsonl"));
      const lines = readFileSync(join(root, ".ut-tdd", "logs", logName ?? ""), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      return {
        result,
        merged,
        written: receipt(root) as Record<string, unknown>,
        intent: lines.find((line) => line.receiptKind === "merge_intent"),
      };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  // trace: UTV4-AC-067 (b) 異族の reviewer による merge は tier cross_agent を記録して成功する (正常系)。
  it("CANDIDATE-U-RVMG-TIER-001: author と reviewer が異族なら evidenceTier cross_agent を記録する", () => {
    const { result, written } = mergeWith({
      authorFamily: "claude",
      reviewerFamily: "codex",
      admission: { author: "alice", admitter: "bob" },
    });
    expect(result).toMatchObject({ ok: true, decision: "merge" });
    expect(written).toMatchObject({
      receiptKind: "merge_result",
      evidenceTier: "cross_agent",
      selfAdmission: false,
    });
  });

  // trace: UTV4-AC-067 (b) 同族 (AI blind lane 代替) の tier と印を純粋関数で検証する。
  // 同族 reviewer の merge 自体は既存の same_family_reviewer deny で拒否され続けるため、end-to-end の成功は主張しない。
  it("CANDIDATE-U-RVMG-TIER-002: 同族なら deriveEvidenceTier は intra_runtime_subagent を返し、印 true は通過する", () => {
    expect(deriveEvidenceTier({ authorFamily: "claude", reviewerFamily: "claude" })).toBe(
      "intra_runtime_subagent",
    );
    expect(deriveEvidenceTier({ authorFamily: "codex", reviewerFamily: "codex" })).toBe(
      "intra_runtime_subagent",
    );
    expect(checkEvidenceMark("intra_runtime_subagent", { selfAdmission: true })).toBeNull();
  });

  // trace: UTV4-AC-067 (b) 族は大文字小文字を区別しない (L6 §2)。
  it("CANDIDATE-U-RVMG-TIER-006: 大文字小文字が混在しても tier は同じ値になる", () => {
    expect(deriveEvidenceTier({ authorFamily: "Claude", reviewerFamily: "CODEX" })).toBe(
      "cross_agent",
    );
    expect(deriveEvidenceTier({ authorFamily: "cOdEx", reviewerFamily: "claude" })).toBe(
      "cross_agent",
    );
    expect(deriveEvidenceTier({ authorFamily: "Claude", reviewerFamily: "CLAUDE" })).toBe(
      "intra_runtime_subagent",
    );
    expect(deriveEvidenceTier({ authorFamily: "CODEX", reviewerFamily: "codex" })).toBe(
      "intra_runtime_subagent",
    );
    expect(deriveEvidenceTier({ authorFamily: "Claude", reviewerFamily: "Gemini" })).toBeNull();
  });

  // trace: UTV4-AC-067 (b) tier を導出できない review は通さない (fail-closed, negative)。
  it("CANDIDATE-U-RVMG-TIER-003: 族を判別できない entry は tier null で、記録が無ければ merge は実行されない", () => {
    const unresolved = [
      { authorFamily: "claude" },
      { authorFamily: "claude", reviewerFamily: "gemini" },
      { reviewerFamily: "codex" },
    ] as unknown as Array<{ authorFamily: Family; reviewerFamily?: Family }>;
    for (const entry of unresolved) {
      expect(deriveEvidenceTier(entry)).toBeNull();
    }
    expect(checkEvidenceMark(null, { selfAdmission: true })).toBe("evidence_tier_unresolved");
  });

  // trace: UTV4-AC-067 (b) 参加人数 1 で AI blind lane が代えたのに印を記録しない merge は deny する (negative)。
  it("CANDIDATE-U-RVMG-TIER-004: intra_runtime_subagent で印が boolean でなければ deny する (negative)", () => {
    expect(checkEvidenceMark("intra_runtime_subagent", { selfAdmission: "unknown" })).toBe(
      "self_admission_mark_missing",
    );
    expect(checkEvidenceMark("intra_runtime_subagent", { selfAdmission: true })).toBeNull();
    expect(checkEvidenceMark("cross_agent", { selfAdmission: "unknown" })).toBeNull();
  });

  // trace: UTV4-AC-067 (b) attempt が失敗した merge_failed の receipt も tier を持つ。intent receipt は tier を持たない。
  it("CANDIDATE-U-RVMG-TIER-005: merge_failed の receipt も evidenceTier を持つ", () => {
    const { result, merged, written, intent } = mergeWith({
      authorFamily: "claude",
      reviewerFamily: "codex",
      admission: { author: "alice", admitter: "bob" },
      mergeThrows: true,
    });
    expect(merged).toBe(1);
    expect(result).toMatchObject({ ok: false, decision: "merge_failed" });
    expect(written).toMatchObject({
      receiptKind: "merge_result",
      decision: "merge_failed",
      evidenceTier: "cross_agent",
    });
    expect(intent).toBeDefined();
    expect(intent).not.toHaveProperty("evidenceTier");
  });
});

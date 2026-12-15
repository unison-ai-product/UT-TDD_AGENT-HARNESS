/**
 * 受入の証跡 (test のみ。src は変えていない):
 * - UTV4-AC-023: 実在する doctor check (`checkRuntimePortability`) を 1 件失敗させ、
 *   集計 (`buildDoctorResult`) が失敗を返し、先行する成功では相殺されないことを確かめる。
 * - UTV4-AC-056 (a): 選好軸の項目をポリシー文書の deny 条件へ昇格する変更は、
 *   出どころが発注者の言葉の引用である PO の指示 record なしには拒否される。
 *   依拠する oracle: CANDIDATE-U-HPG-001 / 003 / 004 (tests/policy-guard-stage-a.test.ts)。
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildDoctorResult } from "../src/doctor/result.ts";
import { checkRuntimePortability } from "../src/doctor/rule-quality.ts";
import type { GitChange } from "../src/github/git-diff.ts";
import {
  checkPolicyStageA,
  type PoInstructionRecord,
  type PolicyGuardConfig,
  type ProvenancePort,
} from "../src/github/policy-guard.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("UTV4-AC-023: 実 doctor check の失敗は先行する成功で相殺されない", () => {
  it("実 check runtime-portability の失敗が集計の ok=false と violation 行に残る", () => {
    const badRoot = mkdtempSync(join(tmpdir(), "ac023-"));
    try {
      writeFileSync(join(badRoot, "package.json"), JSON.stringify({ name: "x", type: "module" }));
      const earlierGreen = checkRuntimePortability(REPO_ROOT);
      const realFailure = checkRuntimePortability(badRoot);
      expect(earlierGreen.ok).toBe(true);
      expect(realFailure.ok).toBe(false);

      for (const checks of [
        [earlierGreen, realFailure],
        [realFailure, earlierGreen],
      ]) {
        const result = buildDoctorResult({ leadingMessages: [], checks });
        expect(result.ok).toBe(false);
        expect(result.messages.some((m) => m.includes("runtime-portability - violation"))).toBe(
          true,
        );
      }
    } finally {
      rmSync(badRoot, { recursive: true, force: true });
    }
  });
});

describe("UTV4-AC-056 (a): 選好の項目は PO record なしに deny 条件へ昇格できない", () => {
  const CONFIG: PolicyGuardConfig = { policyPath: "docs/design/policy.md", idPrefix: "PP" };
  const HEAD = "a".repeat(40);
  const changes: GitChange[] = [{ kind: "modified", path: CONFIG.policyPath }];
  let portCalls = 0;
  const acceptingPort: ProvenancePort = {
    verify: () => {
      portCalls += 1;
      return { ok: true };
    },
  };
  const stage = (poRecord: PoInstructionRecord | null) =>
    checkPolicyStageA({
      config: CONFIG,
      changes,
      prNumber: 7,
      headSha: HEAD,
      poRecord,
      provenance: acceptingPort,
      baselines: [],
    });

  it("record が無い、または出どころが発注者の引用でない (引用なし) 昇格は failure で、port も呼ばれない", () => {
    portCalls = 0;
    const missing = stage(null);
    const interpreted = stage({
      origin: "agent_interpretation",
      quote: "",
      target: { pr: 7, headSha: HEAD },
    });
    expect(missing.state).toBe("failure");
    expect(missing.findings[0]?.code).toBe("po_record_missing");
    expect(interpreted.state).toBe("failure");
    expect(interpreted.findings[0]?.code).toBe("po_record_origin_not_orderer");
    expect(portCalls).toBe(0);
  });

  it("発注者の引用を名指しする record なら昇格の検査は進む (拒否は record の欠落が原因と切り分ける)", () => {
    const accepted = stage({
      origin: "orderer_quote",
      quote: "この方針を deny 条件にする",
      target: { pr: 7, headSha: HEAD },
    });
    expect(accepted.findings).toEqual([]);
    expect(accepted.state).toBe("pending");
  });
});

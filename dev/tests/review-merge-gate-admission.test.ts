import type { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createGhPrMergePorts,
  type GhPrMergePorts,
  runPrMerge,
} from "../../src/feedback/review-merge-gate.ts";
import { now, ports, receipt, seedReview } from "./support/review-merge-gate-fixture.ts";

describe("W3a: merge receipt の admitter と自己 admission の印 (Issue #2473)", () => {
  type Admission = { author: string | null; admitter: string | null };
  function mergeWith(admission: Admission | "throw" | undefined) {
    const root = mkdtempSync(join(tmpdir(), "ut-tdd-rvmg-adm-"));
    try {
      seedReview(root, "PASS");
      let merged = 0;
      const { readAdmission: _drop, ...base } = ports({ merge: () => void merged++ });
      const withAdmission =
        admission === undefined
          ? base
          : {
              ...base,
              readAdmission: () => {
                if (admission === "throw") throw new Error("gh offline");
                return admission;
              },
            };
      const result = runPrMerge({
        repoRoot: root,
        pr: 465,
        now: () => now,
        ports: withAdmission as GhPrMergePorts,
      });
      return { result, written: receipt(root) as Record<string, unknown>, merged };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  // trace: UTV4-AC-066 (e) 1 人運用の self-admission は印付きで記録される。単一アカウントでも merge は成功する (正常系)。
  it("CANDIDATE-U-RVMG-ADM-001: author = admitter でも merge は成功し selfAdmission:true を記録する", () => {
    const { result, written } = mergeWith({
      author: "unison-ai-product",
      admitter: "unison-ai-product",
    });
    expect(result).toMatchObject({ ok: true, decision: "merge" });
    expect(written).toMatchObject({
      receiptKind: "merge_result",
      decision: "merge",
      admitter: "unison-ai-product",
      selfAdmission: true,
    });
  });

  // trace: UTV4-AC-066 (a) admit を author 以外が行ったことを記録で区別できる。
  it("CANDIDATE-U-RVMG-ADM-002: author ≠ admitter なら selfAdmission:false で記録する", () => {
    const { result, written } = mergeWith({ author: "alice", admitter: "bob" });
    expect(result.ok).toBe(true);
    expect(written).toMatchObject({ admitter: "bob", selfAdmission: false });
  });

  it("CANDIDATE-U-RVMG-ADM-003: author / admitter を確認できなければ、確認できないことを記録して merge する", () => {
    const unresolved: Array<Admission | "throw" | undefined> = [
      undefined,
      { author: null, admitter: "bob" },
      { author: "alice", admitter: null },
      { author: null, admitter: null },
      "throw",
    ];
    for (const admission of unresolved) {
      const { result, written, merged } = mergeWith(admission);
      expect(result).toMatchObject({ ok: true, decision: "merge" });
      expect(merged).toBe(1);
      expect(written).toMatchObject({ receiptKind: "merge_result", selfAdmission: "unknown" });
    }
  });

  it("CANDIDATE-U-RVMG-ADM-005: gh port は author と admitter を gh から読む (取得失敗は null)", () => {
    const calls: string[][] = [];
    const exec = ((_cmd: string, args: string[]) => {
      calls.push(args);
      if (args[0] === "api") return "unison-ai-product\n";
      return JSON.stringify({ author: { login: "unison-ai-product" } });
    }) as unknown as typeof execFileSync;
    const identity = createGhPrMergePorts({ execFileSync: exec }).readAdmission?.(465);
    expect(identity).toEqual({ author: "unison-ai-product", admitter: "unison-ai-product" });
    expect(calls).toEqual([
      ["pr", "view", "465", "--json", "author"],
      ["api", "user", "--jq", ".login"],
    ]);
    const failing = (() => {
      throw new Error("offline");
    }) as unknown as typeof execFileSync;
    expect(createGhPrMergePorts({ execFileSync: failing }).readAdmission?.(465)).toEqual({
      author: null,
      admitter: null,
    });
  });

  // UTV4-AC-067(b) (evidence tier の記録) はこのテストの対象外。merge 証跡に ReviewKind が束縛されていないため未カバー。
  it("CANDIDATE-U-RVMG-ADM-006: 1 人運用では自己 admission の印が receipt に true で記録される", () => {
    const { written } = mergeWith({ author: "unison-ai-product", admitter: "unison-ai-product" });
    expect(written.selfAdmission).toBe(true);
  });
});

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { routeDelegation } from "../src/cli/codex-launch.ts";
import { buildAdapterPlan } from "../src/runtime/adapter.ts";
import { computeCodexCostUsd } from "../src/state-db/token-tracker.ts";
import { deriveAuthorModel, writeDelegationRecord } from "../src/team/delegation-record.ts";
import { LIST_A, memoryPorts, refreshedOutput } from "./support/codex-model-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const delegation = { provider: "codex", role: "blind-reviewer", task: "t" } as const;

const deriveFrom = (models: readonly string[]) => {
  const root = mkdtempSync(join(tmpdir(), "ut-cxser-author-"));
  const head = "a".repeat(40);
  for (const model of models) {
    writeDelegationRecord({
      repoRoot: root,
      provider: "codex",
      role: "se",
      model,
      reviewLane: false,
      headAtStart: head,
      headAtEnd: head,
      startedAt: "2026-12-22T00:00:00.000Z",
      completedAt: "2026-12-22T00:01:00.000Z",
      exitCode: 0,
    });
  }
  const result = deriveAuthorModel({ repoRoot: root, authorFamily: "codex", exactHead: head });
  removeTestTree(root);
  return result;
};

describe("U-CXSER: 解決した ID の使い回しと記録 (#2939)", () => {
  it("CANDIDATE-U-CXSER-011: execute の 1 要求は 1 回だけ解決し、引数と audit が同じ ID になる", () => {
    const ports = memoryPorts({
      outputs: [
        refreshedOutput(LIST_A),
        refreshedOutput([...LIST_A, { slug: "gpt-7-sol", visibility: "list" }]),
      ],
    });
    const launch = routeDelegation({ ...delegation, execute: true, codexModelPorts: ports });
    const id = "gpt-6.2-sol";
    expect(ports.calls.fetch).toBe(1);
    expect([launch?.routing.model, launch?.resolvedModel]).toEqual([id, id]);
    expect(launch?.auditLines.join("\n")).toContain(`model=${id} `);
    const plan = buildAdapterPlan(
      {
        ...delegation,
        model: launch?.routing.model,
        resolvedModel: launch?.resolvedModel,
        execute: true,
      },
      "codex-only",
    );
    expect(plan.args).toContain(id);
    expect(plan.model).toBe(id);
  });

  it("CANDIDATE-U-CXSER-013: dry-run は取得の port を呼ばず、系列名と未解決を出す", () => {
    const ports = memoryPorts({ outputs: [refreshedOutput(LIST_A)] });
    const launch = routeDelegation({ ...delegation, execute: false, codexModelPorts: ports });
    expect(ports.calls.fetch).toBe(0);
    expect(launch?.routing.model).toBe("sol");
    expect(launch?.auditLines).toContain("codex_model_resolution: series=sol unresolved");
  });

  it("CANDIDATE-U-CXSER-016: 世代の違いは最新を著者とし、系列の違いは曖昧で止める", () => {
    expect(deriveFrom(["gpt-6.1-sol", "gpt-6.2-sol"])).toEqual({ ok: true, model: "gpt-6.2-sol" });
    expect(deriveFrom(["gpt-6.2-sol", "gpt-6-luna"])).toEqual({
      ok: false,
      reason: "review_author_model_record_ambiguous",
    });
  });

  it("CANDIDATE-U-CXSER-019: 価格表に無い世代へ、同じ系列の単価を流用しない", () => {
    const usage = { inputTokens: 1000, outputTokens: 1000, cachedInputTokens: 0 };
    expect(computeCodexCostUsd({ model: "gpt-6.1-sol", ...usage })).not.toBeNull();
    expect(computeCodexCostUsd({ model: "gpt-6.2-sol", ...usage })).toBeNull();
  });
});

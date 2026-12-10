import { describe, expect, it } from "vitest";
import {
  attachImpactBlock,
  evaluateChangeClosure,
  parseImpactBlock,
  renderImpactBlock,
} from "../src/change/change-unit.ts";
import type { TraceImpactNode, TraceImpactResult } from "../src/trace/impact.ts";

function node(id: string, kind = "design", layer = "L6"): TraceImpactNode {
  return {
    spec_id: id,
    spec_kind: kind,
    layer,
    sub_doc: "function-spec",
    owner_path: `docs/${id}.md`,
    title: id,
  };
}

const result: TraceImpactResult = {
  ok: true,
  root: node("REQ-1", "requirement", "L1"),
  upstream: [node("BR-1", "business", "L0")],
  downstream: [node("DES-1"), node("TST-1", "unit-oracle", "L7")],
  tests: [node("TST-1", "unit-oracle", "L7")],
  edges: [],
  findings: [],
};

describe("change unit impact (CANDIDATE-U-CHGUNIT)", () => {
  it("CANDIDATE-U-CHGUNIT-001 renders a deduplicated pending list and keeps the outer body", () => {
    const block = renderImpactBlock(result);
    const lines = block.split("\n").filter((l) => l.startsWith("- [ ]"));
    expect(lines).toHaveLength(4);
    const body = "# 要件変更\n\n本文\n";
    const next = attachImpactBlock(body, block);
    expect(next.startsWith(body)).toBe(true);
    expect(next.replace(block, "")).toBe(`${body}\n`);
  });

  it("CANDIDATE-U-CHGUNIT-002 keeps handled states on re-attach and keeps one block", () => {
    const first = attachImpactBlock("head\n", renderImpactBlock(result));
    const edited = first
      .replace("- [ ] REQ-1", "- [x] REQ-1")
      .replace(
        "- [ ] BR-1 | business | L0 | upstream | docs/BR-1.md",
        "- [-] BR-1 | business | L0 | upstream | docs/BR-1.md | 対象外: 影響なし",
      );
    const again = attachImpactBlock(
      edited,
      renderImpactBlock(result, parseImpactBlock(edited) as never),
    );
    const parsed = parseImpactBlock(again);
    expect(typeof parsed).toBe("object");
    const items = (parsed as { items: { specId: string; state: string; reason: string }[] }).items;
    expect(items.find((i) => i.specId === "REQ-1")?.state).toBe("done");
    expect(items.find((i) => i.specId === "BR-1")).toMatchObject({
      state: "waived",
      reason: "影響なし",
    });
    expect(items.find((i) => i.specId === "DES-1")?.state).toBe("pending");
    expect(again.split("ut-tdd:change-impact root=").length - 1).toBe(1);
  });

  it("CANDIDATE-U-CHGUNIT-004 rejects a missing, empty or malformed block", () => {
    expect(evaluateChangeClosure("no block").findings[0]?.code).toBe("no-impact-block");
    const empty = "<!-- ut-tdd:change-impact root=A -->\n<!-- /ut-tdd:change-impact -->";
    expect(evaluateChangeClosure(empty)).toMatchObject({ ok: false });
    expect(evaluateChangeClosure(empty).findings[0]?.code).toBe("empty-impact-list");
    const open = "<!-- ut-tdd:change-impact root=A -->\n- [x] A | k | L6 | root | p";
    expect(evaluateChangeClosure(open).findings[0]?.code).toBe("malformed-block");
    const two = `${renderImpactBlock(result)}\n${renderImpactBlock(result)}`;
    expect(evaluateChangeClosure(two).findings[0]?.code).toBe("malformed-block");
  });

  it("CANDIDATE-U-CHGUNIT-005 rejects pending items and waivers without a reason", () => {
    const body = attachImpactBlock("", renderImpactBlock(result)).replace(/- \[ \]/g, "- [x]");
    expect(evaluateChangeClosure(body).ok).toBe(true);
    const oneLeft = body.replace("- [x] DES-1", "- [ ] DES-1");
    const v = evaluateChangeClosure(oneLeft);
    expect(v.ok).toBe(false);
    expect(v.findings).toEqual([{ code: "pending-impact", specId: "DES-1" }]);
    const noReason = body.replace("- [x] DES-1", "- [-] DES-1");
    expect(evaluateChangeClosure(noReason).findings).toEqual([
      { code: "waiver-without-reason", specId: "DES-1" },
    ]);
  });

  it("CANDIDATE-U-CHGUNIT-006 passes when every item is done or waived with a reason", () => {
    const all = attachImpactBlock("", renderImpactBlock(result)).replace(/- \[ \]/g, "- [x]");
    const waived = all.replace(
      "- [x] DES-1 | design | L6 | downstream | docs/DES-1.md",
      "- [-] DES-1 | design | L6 | downstream | docs/DES-1.md | 対象外: 文言のみ",
    );
    expect(evaluateChangeClosure(waived)).toEqual({ ok: true, findings: [] });
  });
});

describe("change unit attach precondition (CANDIDATE-U-CHGUNIT-003)", () => {
  it("CANDIDATE-U-CHGUNIT-003 attach has no material when the root spec id is absent", async () => {
    const { openHarnessDb } = await import("../src/state-db/index.ts");
    const { migrate } = await import("../src/state-db/migration.ts");
    const { analyzeTraceImpact } = await import("../src/trace/impact.ts");
    const db = openHarnessDb(":memory:");
    try {
      migrate(db);
      expect(analyzeTraceImpact(db, "NOPE-1").ok).toBe(false);
    } finally {
      db.close();
    }
  });
});

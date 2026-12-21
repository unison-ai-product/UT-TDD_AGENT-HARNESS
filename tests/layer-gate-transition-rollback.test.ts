import { describe, expect, it } from "vitest";
import { evaluateRollbackReadiness } from "../src/vmodel-contract/application/rollback-readiness.ts";

// layer-gate-transition L7 の CANDIDATE-U-LGTRANS-005 (rollback 前提の検査) を、純関数の境界で検査する。

const MOVES = [
  { from: "docs/a/x.md", to: "dev/docs/a/x.md", kind: "file" as const },
  { from: "docs/b/y.md", to: "dev/docs/b/y.md", kind: "file" as const },
];
const T0 = new Map([
  ["docs/a/x.md", "oid-x"],
  ["docs/b/y.md", "oid-y"],
]);
const POST = new Map([
  ["dev/docs/a/x.md", "oid-x"],
  ["dev/docs/b/y.md", "oid-y"],
]);

describe("layer-gate-transition rollback readiness", () => {
  it("CANDIDATE-U-LGTRANS-005: restores every original path when T0 and the move table are intact", () => {
    const result = evaluateRollbackReadiness({ moves: MOVES, t0: T0, post: POST });
    expect(result.ready).toBe(true);
    expect(result.restored).toEqual([
      { from: "docs/a/x.md", to: "dev/docs/a/x.md" },
      { from: "docs/b/y.md", to: "dev/docs/b/y.md" },
    ]);
    expect(result.reasons).toEqual([]);
  });

  it("CANDIDATE-U-LGTRANS-005: a destination missing before rollback makes rollback not ready", () => {
    const post = new Map([["dev/docs/a/x.md", "oid-x"]]);
    const result = evaluateRollbackReadiness({ moves: MOVES, t0: T0, post });
    expect(result.ready).toBe(false);
    expect(result.restored).toEqual([]);
    expect(result.reasons).toContain("move destination missing after switch: dev/docs/b/y.md");
  });

  it("CANDIDATE-U-LGTRANS-005: changed bytes at a destination make rollback not ready", () => {
    const post = new Map([
      ["dev/docs/a/x.md", "oid-x"],
      ["dev/docs/b/y.md", "oid-changed"],
    ]);
    const result = evaluateRollbackReadiness({ moves: MOVES, t0: T0, post });
    expect(result.ready).toBe(false);
    expect(result.reasons).toEqual(["bytes changed for dev/docs/b/y.md (T0 docs/b/y.md)"]);
  });

  it("CANDIDATE-U-LGTRANS-005: an ambiguous reverse lookup makes rollback not ready", () => {
    const moves = [...MOVES, { from: "docs/a/x.md", to: "dev/docs/c/x.md", kind: "file" as const }];
    const post = new Map([...POST, ["dev/docs/c/x.md", "oid-x"]]);
    const result = evaluateRollbackReadiness({ moves, t0: T0, post });
    expect(result.ready).toBe(false);
    expect(result.reasons).toContain("reverse lookup is not unique for source docs/a/x.md");
  });

  it("CANDIDATE-U-LGTRANS-005: no independent manifest is required, only the move table and tree oids", () => {
    const result = evaluateRollbackReadiness({ moves: [], t0: T0, post: POST });
    expect(result).toEqual({ ready: true, restored: [], reasons: [] });
  });
});

import { describe, expect, it } from "vitest";
import {
  checkRestructureGate,
  countingCodemod,
  fixturePin,
} from "./support/design-protection-restructure-fixture.ts";

describe("issue #2344 U-DPROT-033 U-DPROT-046 restructure move Red oracles", () => {
  it("U-DPROT-033(a): pin=null は通常の拒否を保って移動評価へ進まない", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [
        { kind: "modified", path: "src/a.ts" },
        { kind: "modified", path: "docs/design/harness/x.md" },
        {
          kind: "renamed",
          from: "docs/test-design/harness/y.md",
          path: "test-design/harness/y.md",
        },
      ],
      null,
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: false,
      classification: "implementation",
      violations: expect.arrayContaining([
        expect.objectContaining({ code: "protected-modified", path: "docs/design/harness/x.md" }),
        expect.objectContaining({
          code: "protected-renamed",
          from: "docs/test-design/harness/y.md",
          path: "test-design/harness/y.md",
        }),
      ]),
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-033(b): 非実装 PR は pin があっても移動評価へ進まない", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [{ kind: "modified", path: "docs/design/harness/readme.md" }],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "non-implementation",
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-033(c): 違反の無い実装 PR は移動評価へ進まない", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [{ kind: "modified", path: "src/a.ts" }],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "implementation",
      violations: [],
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-046(a): hook と保護文書だけの変更は非実装 PR のまま", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [
        { kind: "modified", path: ".claude/hooks/work-guard.ts" },
        { kind: "modified", path: "docs/design/harness/x.md" },
      ],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "non-implementation",
      restructure: { evaluated: false, reasons: [] },
    });
  });

  it("U-DPROT-046(b): workflow と保護文書だけの変更は非実装 PR のまま", {
    fails: true,
  }, async () => {
    const calls = { count: 0 };
    const result = await checkRestructureGate(
      [
        { kind: "modified", path: ".github/workflows/harness-check.yml" },
        { kind: "modified", path: "docs/test-design/harness/y.md" },
      ],
      fixturePin(),
      countingCodemod(calls),
    );

    expect(calls.count).toBe(0);
    expect(result).toMatchObject({
      ok: true,
      classification: "non-implementation",
      restructure: { evaluated: false, reasons: [] },
    });
  });
});

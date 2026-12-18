import { describe, expect, it } from "vitest";
import { vitestMockCandidates } from "../src/restructure/reference-candidates.ts";

describe("independent Vitest mock lifecycle scan", () => {
  const moves = [
    { from: "src/old.ts", to: "dev/src/old.ts", kind: "file" as const },
    { from: "tests/design-root.test.ts", to: "dev/tests/nested/design-root.test.ts", kind: "file" as const },
  ];

  it("finds direct lifecycle literals, excludes syntax lookalikes, and reports UTF-8 byte spans", () => {
    const source = [
      "// 日本語 prefix",
      `vi.mock('../src/old.ts', () => ({}));`,
      `vi.doMock ( "../src/old.ts" );`,
      `vi.unmock( '../src/old.ts' )`,
      `vi.doUnmock( '../src/old.ts', factory )`,
      `vi.mocked('../src/old.ts');`,
      `vi.doUnMock('../src/old.ts');`,
      `vi.mock(packageName);`,
      `vi.mock('../src/old.ts' + '.bak');`,
      `vi.mock(import('../src/old.ts'));`,
      `const text = "vi.mock('../src/old.ts')"; // vi.unmock('../src/old.ts')`,
      "const template = `vi.doMock('../src/old.ts')`;",
    ].join("\n");
    const file = "tests/design-root.test.ts";
    const files = new Set([file, "src/old.ts"]);
    const hits = vitestMockCandidates(source, file, moves, files, new Set(["tests", "src"]));
    expect(hits).toHaveLength(4);
    for (const hit of hits) {
      expect(source.slice(hit.start, hit.end)).toBe("../src/old.ts");
    }
  });

  it("does not flag a relative specifier whose old and new relative target are identical", () => {
    const stableMoves = [
      { from: "src/old.ts", to: "dev/src/old.ts", kind: "file" as const },
      { from: "tests/design-root.test.ts", to: "dev/tests/design-root.test.ts", kind: "file" as const },
    ];
    const source = `vi.mock('../src/old.ts')`;
    const file = "tests/design-root.test.ts";
    const hits = vitestMockCandidates(source, file, stableMoves, new Set([file, "src/old.ts"]), new Set(["tests", "src"]));
    expect(hits).toHaveLength(1);
    expect(hits[0]?.resolvedPath).toBe("src/old.ts");
  });

  it("finds a moved relative target when the source file stays in place", () => {
    const source = `vi.doUnmock('../src/old.ts')`;
    const file = "tests/design-root.test.ts";
    const hits = vitestMockCandidates(source, file, moves, new Set([file, "src/old.ts", "dev/src/old.ts"]), new Set(["tests", "src", "dev/src"]));
    expect(hits).toHaveLength(1);
    expect(source.slice(hits[0]!.start, hits[0]!.end)).toBe("../src/old.ts");
  });
});

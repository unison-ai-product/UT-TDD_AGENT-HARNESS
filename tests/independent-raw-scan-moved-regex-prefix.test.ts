import { describe, expect, it } from "vitest";
import { scanOldPaths } from "../src/restructure/independent-raw-scan.ts";

describe("scanOldPaths moved regex prefix", () => {
  it("ignores only an exact regex-form prefix derived from the move table", () => {
    const moves = [
      { from: "tests", to: "dev/tests", kind: "dir" },
      { from: "scripts", to: "dev/scripts", kind: "dir" },
    ] as const;
    const cases = [
      { move: moves[0], value: String.raw`dev[\\/]tests/a.test.ts` },
      { move: moves[1], value: String.raw`dev[\\/]scripts/run.ts` },
      { move: moves[1], value: String.raw`dev[\\/]scripts/build.ts` },
    ] as const;

    for (const { move, value } of cases) {
      expect(scanOldPaths(Buffer.from(value), [move])).toEqual([]);
    }
    expect(scanOldPaths(Buffer.from(`${"test"}s/a.test.ts`), [moves[0]])).toHaveLength(1);
    expect(scanOldPaths(Buffer.from(`${"script"}s/run.ts`), [moves[1]])).toHaveLength(1);
    expect(scanOldPaths(Buffer.from(String.raw`xdev[\\/]scripts/run.ts`), [moves[1]])).toHaveLength(
      1,
    );
    expect(scanOldPaths(Buffer.from(String.raw`dev[\\/]other/run.ts`), moves)).toHaveLength(0);
    expect(
      scanOldPaths(Buffer.from(String.raw`dev[\\/]scripts/run.ts`), [
        { from: "scripts", to: "elsewhere/scripts", kind: "dir" },
      ]),
    ).toHaveLength(1);
  });
});

import { describe, expect, it } from "vitest";
import { checkHMoveDoctorNaming } from "../src/restructure/hmove-doctor-check-runner.ts";
import type { IsolatedDoctorPort } from "../src/restructure/isolated-doctor-port.ts";

const file = {
  path: "docs/test-design/harness/L9-old/L10-system-test-design.md",
  content: "---\nexecuted_at_layer: L9\n---\n",
};
const move = {
  from: "docs/test-design/harness/L9-old",
  to: "dev/docs/test-design/harness/L10-system",
  kind: "dir" as const,
};
const layers = { target: new Set(["L10"]), targetCoverage: new Set(["L10"]) };
const namingAndUncovered = [
  "test-design-naming - violation: L10-system-test-design.md: layer mismatch; tdn.layer_uncovered:L10",
];

function fakePort(base: string[], head: string[]): IsolatedDoctorPort {
  let call = 0;
  return {
    async run({ commit }) {
      const messages = commit === "a".repeat(40) ? base : head;
      call += 1;
      return {
        ok: true,
        run: {
          checkout: { path: `C:/tmp/checkout-${call}`, commit, treeOid: "b".repeat(40) },
          ok: messages.length === 0,
          exitCode: messages.length === 0 ? 0 : 1,
          rawMessages: messages,
        },
      };
    },
  };
}

describe("H_move doctor check runner wiring", () => {
  it("derives D independently and compares base/head adapted doctor output", async () => {
    const result = await checkHMoveDoctorNaming({
      port: fakePort([], namingAndUncovered),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(result.ok).toBe(true);
  });

  it("rejects extra findings and unparseable output instead of trusting caller assertions", async () => {
    const extra = await checkHMoveDoctorNaming({
      port: fakePort([], [...namingAndUncovered, "pair-freeze - violation: missing ref"]),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(extra.ok).toBe(false);
    const malformed = await checkHMoveDoctorNaming({
      port: fakePort([], ["unstructured output"]),
      repoRoot: "C:/repo",
      baseCommit: "a".repeat(40),
      headCommit: "c".repeat(40),
      phase: "H_move",
      t0Files: [file],
      moves: [move],
      layers,
    });
    expect(malformed).toMatchObject({ ok: false, code: "unparseable_doctor_output" });
  });
});

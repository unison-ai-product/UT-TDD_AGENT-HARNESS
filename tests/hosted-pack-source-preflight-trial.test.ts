import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  calibrateSentinel,
  fixture,
  type Mutation,
  trial,
} from "./support/hosted-pack-source-preflight-trial.ts";
import {
  type PreflightResult,
  readSourcePreflightWorkflow,
} from "./support/hosted-pack-source-preflight-workflow.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

type Ready = Extract<PreflightResult, { kind: "ready" }>;
const snapshot = headSnapshotRoot();
const push = readSourcePreflightWorkflow(snapshot, "push");
const dispatch = readSourcePreflightWorkflow(snapshot, "workflow_dispatch");
const missing = push.kind === "missing-template";
const supported = process.platform !== "win32";

function run(step: Ready, mutation: Mutation) {
  const root = mkdtempSync(join(tmpdir(), "hpr024-step-"));
  const scratch = mkdtempSync(join(tmpdir(), "hpr024-runner-"));
  try {
    const { c1, c2, sourceSha, suppliedSha } = fixture(root, scratch, step, mutation);
    return { ...trial(root, scratch, step, c1, c2), c1, sourceSha, suppliedSha };
  } finally {
    removeTestTree(root);
    removeTestTree(scratch);
  }
}

describe("bounded Git step trial calibration (POSIX Bash)", () => {
  it.skipIf(!supported)(
    "executes a real Git read and propagates positive and negative exits",
    () => {
      const step: Ready = {
        kind: "ready",
        event: "push",
        shell: "bash",
        jobId: "fixture",
        stepIndex: 0,
        packCheckoutPath: "pack",
        sourceCheckoutPath: "source",
        c1Expression: `\${{ needs.fixture.outputs.c1 }}`,
        env: { C1: `\${{ needs.fixture.outputs.c1 }}`, PACK: `\${{ github.workspace }}/pack` },
        body: `value=$(git -C "$PACK" diff-tree --no-patch --always --root '--format=format:%(trailers:key=Source-Commit,only,separator=%x00)' "$C1")\n[[ "$value" == 'Source-Commit: '* ]] || { printf 'missing trailer\\n' >&2; exit 1; }\nprintf 'receipt=ok\\n' >> "$GITHUB_OUTPUT"`,
      };
      const positive = run(step, "valid");
      expect(positive.status).toBe(0);
      expect(positive.trace).toContain("diff-tree");
      expect(positive.output).toBe("receipt=ok\n");
      const negative = run(step, "missing");
      expect(negative.status).not.toBe(0);
      expect(negative.trace).toContain("diff-tree");
      expect(negative.stderr).toContain("missing trailer");
      expect(negative.output).toBe("");
      expect(() => run({ ...step, body: "node forbidden.js" }, "valid")).toThrow(
        /forbidden process invoked/,
      );
      expect(() => run({ ...step, body: "node forbidden.js || true" }, "valid")).toThrow(
        /forbidden process invoked/,
      );
      expect(() => run({ ...step, body: 'git -C "$PACK" status || true' }, "valid")).toThrow(
        /Git wrapper rejected/,
      );
      expect(() => run({ ...step, body: "source ./forbidden.sh" }, "valid")).toThrow(
        /unsupported shell construct/,
      );
      const root = mkdtempSync(join(tmpdir(), "hpr024-sentinel-"));
      const scratch = mkdtempSync(join(tmpdir(), "hpr024-sentinel-runner-"));
      try {
        const { sentinel } = fixture(root, scratch, step, "valid");
        calibrateSentinel(sentinel, scratch);
      } finally {
        removeTestTree(root);
        removeTestTree(scratch);
      }
    },
  );
});

describe("CANDIDATE-U-HPR-024 actual workflow step", () => {
  it("has valid topology whenever the workflow and step exist", () => {
    expect(push.kind, push.kind === "ready" ? "" : push.detail).not.toBe("invalid-workflow");
    expect(dispatch.kind, dispatch.kind === "ready" ? "" : dispatch.detail).not.toBe(
      "invalid-workflow",
    );
    expect(push.kind, "preflight step missing from existing template").not.toBe("missing-step");
    expect(dispatch.kind, "preflight step missing from existing template").not.toBe("missing-step");
    expect(dispatch.kind).toBe(push.kind);
    if (push.kind === "ready" && dispatch.kind === "ready") expect(dispatch.body).toBe(push.body);
  });

  for (const [event, result] of [
    ["push", push],
    ["workflow_dispatch", dispatch],
  ] as const) {
    describe.skipIf(missing || !supported)(event, () => {
      it.each([
        "valid",
        "missing",
        "duplicate",
        "duplicate-empty",
        "empty",
        "nonhex",
        "uppercase",
        "short",
        "missing-object",
        "wrong-object",
        "other-head",
      ] satisfies Mutation[])("handles %s", (mutation) => {
        if (result.kind !== "ready") throw new Error(`unexpected topology: ${result.kind}`);
        const actual = run(result, mutation);
        expect(actual.trace).toContain("diff-tree");
        expect(actual.trace).toContain(actual.c1);
        if (mutation === "valid") {
          expect(actual.status, actual.stderr).toBe(0);
          expect(actual.trace).toContain("cat-file");
          expect(actual.trace).toContain("rev-parse");
          expect(actual.trace).toContain(actual.sourceSha);
          expect(actual.evidence).toContain(actual.c1);
          expect(actual.evidence).toContain(actual.sourceSha);
        } else {
          expect(actual.status, `accepted ${mutation}: ${actual.stdout}`).not.toBe(0);
          expect(
            (actual.stdout + actual.stderr).trim(),
            "denial must include a diagnostic",
          ).not.toBe("");
          expect(actual.evidence).toContain(actual.c1);
          expect(actual.evidence).toMatch(/reason|error|fail|invalid|reject|missing|mismatch/i);
          if (["missing-object", "wrong-object", "other-head"].includes(mutation)) {
            expect(actual.evidence).toContain(actual.suppliedSha);
          }
        }
      });
    });
  }
});

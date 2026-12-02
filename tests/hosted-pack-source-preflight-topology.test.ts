import { describe, expect, it } from "vitest";
import { inspectSourcePreflightWorkflow } from "./support/hosted-pack-source-preflight-workflow.ts";

// Synthetic controls exercise extraction only; the contract tests read the committed template.
const workflow = `
on:
  push: { tags: ["v*-canary.*"] }
  workflow_dispatch: {}
jobs:
  review:
    outputs: { pack_c1_sha: "\${{ steps.pin.outputs.c1 }}", source_sha: "\${{ steps.pin.outputs.source }}" }
    steps: [{ id: pin, run: "git rev-parse HEAD" }]
  verify:
    needs: review
    steps:
      - uses: actions/checkout@v4
        with: { path: pack }
      - uses: actions/checkout@v4
        with: { repository: unison-ai-product/UT-TDD_AGENT-HARNESS, path: source, ref: "\${{ needs.review.outputs.source_sha }}" }
      - shell: bash
        env: { PACK_C1: "\${{ needs.review.outputs.pack_c1_sha }}" }
        run: |
          git -C pack diff-tree --format='%(trailers:key=Source-Commit)' "$PACK_C1"
          git -C source cat-file -t "$SOURCE_SHA"
          git -C source rev-parse --verify HEAD
  build:
    needs: verify
    steps:
      - run: node source/scripts/hosted-pack-build.mjs --input input.json
  publish:
    needs: build
    permissions: { contents: write }
    steps: [{ run: gh release create tag }]
`;

describe("preflight topology extraction controls", () => {
  it.each(["push", "workflow_dispatch"] as const)("extracts the inline step for %s", (event) => {
    const result = inspectSourcePreflightWorkflow(workflow, event);
    expect(result).toMatchObject({
      kind: "ready",
      event,
      packCheckoutPath: "pack",
      sourceCheckoutPath: "source",
      c1Expression: `\${{ needs.review.outputs.pack_c1_sha }}`,
    });
  });
  it("passes a deleted Git comparison through to the physical mutation test", () => {
    const broken = workflow.replace("git -C source cat-file", "true # cat-file");
    expect(inspectSourcePreflightWorkflow(broken, "push").kind).toBe("ready");
  });
  it.each([
    workflow.replace("trailers:key=Source-Commit", "trailers:key=Other"),
    workflow.replace("    needs: verify", "    needs: absent"),
    workflow.replace("      - shell: bash", "      - if: false\n        shell: bash"),
    workflow.replace(
      "          git -C source cat-file",
      "          node malicious.mjs\n          git -C source cat-file",
    ),
    workflow.replace("    needs: build", "    needs: absent"),
    workflow.replace("pack_c1_sha:", "wrong_sha:"),
    workflow.replace("needs.review.outputs.source_sha", "needs.absent.outputs.source_sha"),
  ])("rejects missing, off-path or unsafe gates", (mutated) => {
    expect(inspectSourcePreflightWorkflow(mutated, "push").kind).not.toBe("ready");
  });
});

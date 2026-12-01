import { mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { removeTestTree } from "./support/temp-tree.ts";

const tag = "v0.2.0-canary.11";
const legacyTag = "v0.2.0-canary.7";
const head = "a".repeat(40);
const digest = `sha256:${"b".repeat(64)}`;
const runnerPath = "../scripts/pack-canary-acceptance.mjs";
const { main, canaryAssetsForTag } = (await import(runnerPath)) as {
  main(args: string[], deps: { spawnSync: () => { status: number; stdout: string } }): unknown;
  canaryAssetsForTag(tag: string): string[];
};

function runVerify(requestedTag: string, installedTag = tag) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "ut-pack-published-verify-"));
  try {
    const consumer = join(root, "consumer");
    const source = join(root, "removed-source");
    const release = join(root, "removed-release");
    const evidencePath = join(root, "install-evidence.json");
    mkdirSync(consumer);
    writeFileSync(
      evidencePath,
      JSON.stringify({
        schema_version: "ut-tdd.pack-canary-acceptance/v1",
        phase: "installed-awaiting-clean-restart",
        setup_exit_code: 0,
        tag: installedTag,
        release_url: `https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS-Pack/releases/tag/${installedTag}`,
        source_publish_comment_url:
          installedTag === legacyTag
            ? "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/946#issuecomment-6077458038"
            : "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/928#issuecomment-123",
        publish_record_sha256: digest,
        asset_sha256: Object.fromEntries(
          canaryAssetsForTag(installedTag).map((name) => [name, digest]),
        ),
        consumer_anchor_digest: digest,
        consumer_root: consumer,
        release_directory: release,
        consumer_head: head,
      }),
    );
    const spawnSync = vi.fn(() => ({ status: 0, stdout: `${head}\n` }));
    let reason: string | undefined;
    try {
      main(
        [
          "--phase",
          "verify",
          "--tag",
          requestedTag,
          "--consumer-root",
          consumer,
          "--alternate-cwd",
          root,
          "--removed-path",
          source,
          "--removed-path",
          release,
          "--evidence",
          evidencePath,
        ],
        { spawnSync },
      );
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      reason = error.message;
    }
    return { consumer, reason, spawnSync, entries: readdirSync(consumer) };
  } finally {
    removeTestTree(root);
  }
}

describe("AT-DIST-003 published tag continuity in clean-restart verification", () => {
  it("admits the legacy canary.7 evidence through the same fixture", () => {
    const { consumer, reason, spawnSync } = runVerify(legacyTag, legacyTag);
    expect(reason).toBe("consumer-local-wrapper-missing");
    expect(spawnSync).toHaveBeenCalledExactlyOnceWith(
      "git",
      ["rev-parse", "HEAD"],
      expect.objectContaining({ cwd: consumer }),
    );
  });

  it.fails("accepts matching new-tag install evidence at the verification boundary", () => {
    const { consumer, reason, spawnSync } = runVerify(tag);
    // Stop after evidence admission and the Git HEAD check. This fixture has no installed runtime.
    expect(reason).toBe("consumer-local-wrapper-missing");
    expect(spawnSync).toHaveBeenCalledExactlyOnceWith(
      "git",
      ["rev-parse", "HEAD"],
      expect.objectContaining({ cwd: consumer }),
    );
  });

  it.fails("refuses the same evidence under a different exact published canary tag", () => {
    const { reason, spawnSync, entries } = runVerify("v0.2.0-canary.12");
    expect(reason).toBe("install-evidence-not-verifiable");
    expect(spawnSync).not.toHaveBeenCalled();
    expect(entries).toEqual([]);
  });
});

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { removeTestTree } from "./support/temp-tree.ts";

const tag = "v0.2.0-canary.11";
const releasePrefix =
  "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS-Pack/releases/tag/";
const sourcePrefix =
  "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/928#issuecomment-";
const legacyTag = "v0.2.0-canary.7";
const legacyCommentUrl =
  "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/946#issuecomment-6077458038";
const runnerPath = "../scripts/pack-canary-acceptance.mjs";
const { main, canaryAssetsForTag } = (await import(runnerPath)) as {
  main(argv: string[], deps: Record<string, unknown>): unknown;
  canaryAssetsForTag(tag: string): string[];
};

const sha = (value: string | Buffer) =>
  `sha256:${createHash("sha256").update(value).digest("hex")}`;

function candidateFixture(
  overrides: {
    commentUrl?: string;
    missingAsset?: string;
    tamperLocalAsset?: string;
    recordTag?: string;
  } = {},
) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "ut-pack-published-provenance-"));
  const releaseDirectory = join(root, "release");
  const consumerRoot = join(root, "consumer");
  mkdirSync(releaseDirectory);
  mkdirSync(consumerRoot);
  const names = canaryAssetsForTag(tag);
  const recordTag = overrides.recordTag ?? tag;
  const recordNames = canaryAssetsForTag(recordTag);
  const bytes = Object.fromEntries(names.map((name) => [name, Buffer.from(`official:${name}`)]));
  const callerBytes =
    recordTag === tag
      ? bytes
      : Object.fromEntries(recordNames.map((name) => [name, Buffer.from(`caller-only:${name}`)]));
  const pair = (value: Buffer) => ({ producer_sha256: sha(value), independent_sha256: sha(value) });
  const commentUrl = overrides.commentUrl ?? `${sourcePrefix}928000001`;
  const record = {
    tag: recordTag,
    release_url: `${releasePrefix}${recordTag}`,
    c1_commit: "a".repeat(40),
    c2_commit: "b".repeat(40),
    recorded_by: "offline collector fixture",
    recorded_at: "2026-12-01T00:00:00.000Z",
    assets: Object.fromEntries(recordNames.map((name) => [name, pair(callerBytes[name])])),
    consumer_anchor_digest: pair(callerBytes[recordNames[4]]),
  };
  const recordPath = join(root, "record.json");
  const evidencePath = join(root, "evidence.json");
  writeFileSync(recordPath, JSON.stringify(record));
  for (const name of recordNames) {
    const local = Buffer.from(callerBytes[name]);
    if (overrides.tamperLocalAsset === name) local[local.length - 1] ^= 1;
    writeFileSync(join(releaseDirectory, name), local);
  }
  const release = {
    id: 92811,
    tag_name: tag,
    draft: false,
    prerelease: true,
    published_at: "2026-12-01T00:00:00.000Z",
    html_url: `${releasePrefix}${tag}`,
    body: `Public release\n\npublish-record: ${commentUrl}\n`,
    assets: names.map((name, index) => ({
      id: 9281100 + index,
      name,
      digest: sha(bytes[name]),
      browser_download_url: `https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS-Pack/releases/download/${tag}/${name}`,
    })),
  };
  const comment = {
    id: Number(commentUrl.slice(commentUrl.lastIndexOf("-") + 1)),
    html_url: commentUrl,
    issue_url: "https://api.github.com/repos/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/928",
    body: JSON.stringify(record),
  };
  const readPublishedAsset = vi.fn((assetId: number) => {
    if (
      overrides.missingAsset &&
      release.assets.find((asset) => asset.name === overrides.missingAsset)?.id === assetId
    )
      throw new Error("offline-fixture-asset-unavailable");
    const index = assetId - 9281100;
    return bytes[names[index]];
  });
  const installerCalls: string[][] = [];
  const events: string[] = [];
  const expectedAnchor = sha(bytes[names[4]]);
  const spawnSync = vi.fn((_binary: string, args: string[]) => {
    if (args.includes("setup")) {
      const anchorIndex = args.indexOf("--expected-consumer-digest");
      if (args[anchorIndex + 1] === expectedAnchor) {
        installerCalls.push(args);
        events.push("candidate-installer");
        return { status: 1, stdout: "", stderr: "fixture stops after installer admission" };
      }
      return { status: 1, stdout: "", stderr: "consumer_runtime_anchor_mismatch" };
    }
    return { status: 0, stdout: "", stderr: "" };
  });
  const deps = {
    readPublishedRelease: vi.fn((_requestedTag: string) => {
      events.push("release");
      return release;
    }),
    readPublishedAsset: vi.fn((assetId: number) => {
      events.push(`asset:${assetId}`);
      return readPublishedAsset(assetId);
    }),
    readPublishComment: vi.fn((_url: string) => {
      events.push("comment");
      return comment;
    }),
    spawnSync,
  };
  const argv = [
    "--phase",
    "install",
    "--tag",
    recordTag,
    "--record",
    recordPath,
    "--comment-url",
    commentUrl,
    "--release-dir",
    releaseDirectory,
    "--consumer-root",
    consumerRoot,
    "--evidence",
    evidencePath,
  ];
  return {
    root,
    names,
    bytes,
    record,
    release,
    comment,
    recordPath,
    evidencePath,
    releaseDirectory,
    consumerRoot,
    argv,
    deps,
    installerCalls,
    readPublishedAsset,
    events,
  };
}

function invoke(input: ReturnType<typeof candidateFixture>, change?: (argv: string[]) => void) {
  const argv = [...input.argv];
  change?.(argv);
  let reason: string | undefined;
  try {
    main(argv, input.deps);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    reason = error.message;
  }
  return { reason, entries: readdirSync(input.consumerRoot) };
}

describe("AT-DIST-003 published provenance collector", () => {
  it("fixture control maps official release metadata, asset IDs, record pairs, and exact tag", () => {
    const input = candidateFixture();
    try {
      expect(input.release.tag_name).toBe(tag);
      expect(input.release.html_url).toBe(`${releasePrefix}${tag}`);
      expect(input.release.assets.map((asset) => asset.name)).toEqual(input.names);
      expect(input.release.assets.map((asset) => asset.id)).toEqual([
        9281100, 9281101, 9281102, 9281103, 9281104,
      ]);
      expect(input.comment.html_url).toBe(`${sourcePrefix}928000001`);
      expect(input.comment.body).toContain(`"tag":"${tag}"`);
      expect(Object.keys(input.record.assets)).toEqual(input.names);
      for (const asset of input.release.assets) {
        expect(asset.digest).toBe(sha(input.bytes[asset.name]));
        expect(input.record.assets[asset.name]).toEqual({
          producer_sha256: asset.digest,
          independent_sha256: asset.digest,
        });
      }
      expect(input.record.consumer_anchor_digest).toEqual({
        producer_sha256: sha(input.bytes[input.names[4]]),
        independent_sha256: sha(input.bytes[input.names[4]]),
      });
      expect(input.readPublishedAsset).not.toHaveBeenCalled();
    } finally {
      removeTestTree(input.root);
    }
  });

  it.fails("accepts the exact published release and reaches the installer only after all five official downloads", () => {
    const input = candidateFixture();
    try {
      invoke(input);
      expect(input.deps.readPublishedRelease).toHaveBeenCalledExactlyOnceWith(tag);
      expect(input.readPublishedAsset).toHaveBeenCalledTimes(5);
      expect(input.deps.readPublishComment).toHaveBeenCalledExactlyOnceWith(input.comment.html_url);
      expect(input.installerCalls).toHaveLength(1);
      expect(input.installerCalls[0]).toContain(join(input.releaseDirectory, `${tag}.ut-tdd.mjs`));
      const installer = input.events.indexOf("candidate-installer");
      expect(installer).toBeGreaterThan(input.events.lastIndexOf("comment"));
      for (const { id } of input.release.assets) {
        expect(installer).toBeGreaterThan(input.events.lastIndexOf(`asset:${id}`));
      }
    } finally {
      removeTestTree(input.root);
    }
  });

  it.fails("rejects caller JSON self-consistent with a fake tag that has no matching public provenance", () => {
    const input = candidateFixture({ recordTag: "v0.2.0-canary.99" });
    try {
      const result = invoke(input);
      expect(result.reason).toBe("publish-record-tag-not-exact");
      expect(input.deps.spawnSync).not.toHaveBeenCalled();
      expect(result.entries).toEqual([]);
    } finally {
      removeTestTree(input.root);
    }
  });

  it.fails("rejects a different source issue comment URL while official release assets remain valid", () => {
    const input = candidateFixture();
    try {
      const result = invoke(input, (argv) => {
        argv[argv.indexOf("--comment-url") + 1] = input.comment.html_url.replace(
          "/issues/928#",
          "/issues/929#",
        );
      });
      expect(result.reason).toBe("publish-record-source-mismatch");
      expect(input.deps.spawnSync).not.toHaveBeenCalled();
      expect(result.entries).toEqual([]);
    } finally {
      removeTestTree(input.root);
    }
  });

  it.fails("rejects a tampered local asset against the independently downloaded official bytes", () => {
    const input = candidateFixture({ tamperLocalAsset: `${tag}.ut-tdd.mjs` });
    try {
      const result = invoke(input);
      expect(result.reason).toBe("publish-release-asset-digest-mismatch");
      const asset = input.release.assets.find(({ name }) => name === `${tag}.ut-tdd.mjs`);
      expect(asset).toBeDefined();
      expect(input.readPublishedAsset).toHaveBeenCalledWith(asset?.id);
      expect(input.deps.spawnSync).not.toHaveBeenCalled();
      expect(result.entries).toEqual([]);
    } finally {
      removeTestTree(input.root);
    }
  });

  it.fails("rejects an unavailable official asset digest before installer or consumer writes", () => {
    const input = candidateFixture({ missingAsset: `${tag}.consumer-runtime.json` });
    try {
      const result = invoke(input);
      expect(result.reason).toBe("publish-release-asset-digest-unavailable");
      expect(input.deps.spawnSync).not.toHaveBeenCalled();
      expect(result.entries).toEqual([]);
    } finally {
      removeTestTree(input.root);
    }
  });

  it("preserves the historical canary.7 comment identity and maps its table fields to the record shape", () => {
    const body = [
      "## publish 記録: v0.2.0-canary.7 (PLAN-L7-531 §3.4 の様式)",
      "- tag: `v0.2.0-canary.7` (exact)",
      `- Release: ${releasePrefix}${legacyTag}`,
      "- C1 (artifactSourceCommit): `ee693cc78b2000c3a91ec72d7e851a2a9fa2501f`",
      "- C2 (release commit、tag が指す先): `97384dd706095f166bd6396d7691a97f62a2a389`",
      "- 記録者: Claude control lane (Opus) / 記録日時: 2026-10-09T08:37:38Z",
      "| 値 | producer stdout 値 | 独立再計算値 | 一致 |",
      "|---|---|---|---|",
      `| ${legacyTag}.tar.gz | sha256:52d30abd4a0c86ce0ffea63b061525a0555c5dc368110e62ac05016df23fda52 | sha256:52d30abd4a0c86ce0ffea63b061525a0555c5dc368110e62ac05016df23fda52 | ✓ |`,
      `| ${legacyTag}.tar.gz.sha256 | sha256:51ac74566b1f9565e9c4582dd4c8c443b5d666365e7a8e15fe96c94c56f59801 | sha256:51ac74566b1f9565e9c4582dd4c8c443b5d666365e7a8e15fe96c94c56f59801 | ✓ |`,
      `| ${legacyTag}.ut-tdd.mjs | sha256:1a7822cac14d698a2e1c68412bfda811035f6aa27b13cbed53cee4beece7d97a | sha256:1a7822cac14d698a2e1c68412bfda811035f6aa27b13cbed53cee4beece7d97a | ✓ |`,
      `| ${legacyTag}.consumer-runtime.json | sha256:cc2000474f30b4e779b23447627483060886f5309f7d3c999219c5fac6c324e7 | sha256:cc2000474f30b4e779b23447627483060886f5309f7d3c999219c5fac6c324e7 | ✓ |`,
      `| ${legacyTag}.consumer.sha256 | sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019 | sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019 | ✓ |`,
      "| consumer_anchor_digest | sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019 | sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019 | ✓ |",
    ].join("\n");
    const tagFromComment = body.match(/^- tag: `([^`]+)` \(exact\)$/m)?.[1];
    const releaseUrl = body.match(/^- Release: (\S+)$/m)?.[1];
    const c1 = body.match(/^- C1 \(artifactSourceCommit\): `([a-f0-9]{40})`$/m)?.[1];
    const c2 = body.match(/^- C2 \(release commit、tag が指す先\): `([a-f0-9]{40})`$/m)?.[1];
    const recording = body.match(/^- 記録者: (.+) \/ 記録日時: ([^\s]+)$/m);
    const fields = Object.fromEntries(
      [
        ...body.matchAll(
          /^\| ([^|]+) \| (sha256:[a-f0-9]{64}) \| (sha256:[a-f0-9]{64}) \| ✓ \|$/gm,
        ),
      ].map((match) => [
        match[1].trim(),
        { producer_sha256: match[2], independent_sha256: match[3] },
      ]),
    );
    const assetNames = canaryAssetsForTag(legacyTag);
    const mappedRecord = {
      tag: tagFromComment,
      release_url: releaseUrl,
      c1_commit: c1,
      c2_commit: c2,
      recorded_by: recording?.[1],
      recorded_at: recording?.[2],
      assets: Object.fromEntries(assetNames.map((name) => [name, fields[name]])),
      consumer_anchor_digest: fields.consumer_anchor_digest,
    };
    expect(legacyCommentUrl).toBe(
      "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS/issues/946#issuecomment-6077458038",
    );
    expect(body).toContain(`- tag: \`${legacyTag}\` (exact)`);
    expect(body).toContain(`- Release: ${releasePrefix}${legacyTag}`);
    expect(mappedRecord).toMatchObject({
      tag: legacyTag,
      release_url: `${releasePrefix}${legacyTag}`,
      c1_commit: "ee693cc78b2000c3a91ec72d7e851a2a9fa2501f",
      c2_commit: "97384dd706095f166bd6396d7691a97f62a2a389",
      recorded_by: "Claude control lane (Opus)",
      recorded_at: "2026-10-09T08:37:38Z",
    });
    expect(Object.keys(mappedRecord.assets)).toEqual(assetNames);
    expect(fields[`${legacyTag}.tar.gz`]).toEqual({
      producer_sha256: "sha256:52d30abd4a0c86ce0ffea63b061525a0555c5dc368110e62ac05016df23fda52",
      independent_sha256: "sha256:52d30abd4a0c86ce0ffea63b061525a0555c5dc368110e62ac05016df23fda52",
    });
    expect(fields.consumer_anchor_digest).toEqual({
      producer_sha256: "sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019",
      independent_sha256: "sha256:bb00b13e38d5ac978f8e65e8091fa578aa1de4a3e981f67032c79bd54e8cd019",
    });
    expect(Object.keys(fields)).toHaveLength(6);
  });
});

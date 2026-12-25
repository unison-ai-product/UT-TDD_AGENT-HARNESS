import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import * as setupApi from "../../src/setup/index.ts";
import {
  createRuntimeUpdateFixture,
  type RuntimeFixture,
  removeRuntimeUpdateFixtureTree,
} from "./support/consumer-runtime-update-fixture.ts";
import { createRuntimeUpdateOracleRunner } from "./support/consumer-runtime-update-red-helper.ts";
import { describe, heavyAfterAll, heavyBeforeAll } from "./support/hook-bounds.ts";

let fixture: RuntimeFixture;

function invokeReleaseSetup(releaseFixture: RuntimeFixture, consumerRoot: string) {
  const modulePath = join(
    releaseFixture.releaseDir,
    setupApi.releaseArtifactFileNames(releaseFixture.tag).compiledEsm,
  );
  return spawnSync(
    process.execPath,
    [
      modulePath,
      "setup",
      "--solo",
      "--consumer-runtime-release",
      releaseFixture.releaseDir,
      "--expected-consumer-digest",
      releaseFixture.anchor,
    ],
    {
      cwd: consumerRoot,
      encoding: "utf8",
      windowsHide: true,
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
      env: {
        ...process.env,
        CI: "true",
        CLAUDE_PROJECT_DIR: "",
        UT_TDD_PROJECT_DIR: "",
        UT_TDD_SKIP_UPDATE_CHECK: "1",
      },
    },
  );
}

function addHistoryFormatV2(bytes: Uint8Array): Buffer {
  let source = Buffer.from(bytes).toString("utf8");
  const replaceUnique = (name: string, before: string, after: string) => {
    const count = source.split(before).length - 1;
    expect(count, `candidate compiled ESM ${name} marker count`).toBe(1);
    source = source.replace(before, after);
  };
  replaceUnique(
    "history writer",
    "operation_kind: operationKind,\n    identity_digest: identityDigest,",
    "operation_kind: operationKind,\n    history_format_version: 2,\n    identity_digest: identityDigest,",
  );
  const parserPattern =
    /Object\.keys\(parsed\)\.sort\(\)\.join\([^)]*\)\s*!==\s*(required\d*)\.slice\(\)\.sort\(\)\.join\([^)]*\)/g;
  const parserMatches = [...source.matchAll(parserPattern)];
  expect(parserMatches.length, "candidate compiled ESM history parser marker count").toBe(1);
  const requiredVariable = parserMatches[0]?.[1];
  if (!requiredVariable) throw new Error("candidate history parser variable is missing");
  source = source.replace(
    parserPattern,
    `${requiredVariable}.some((key) => !(key in parsed)) || Object.keys(parsed).some((key) => !${requiredVariable}.includes(key) && key !== "history_format_version") || (Object.hasOwn(parsed, "history_format_version") && parsed.history_format_version !== 2)`,
  );
  replaceUnique(
    "launcher history digest projection",
    "operation_kind: record.operation_kind,\n      prior_bundle_digest: record.prior_bundle_digest,",
    "operation_kind: record.operation_kind,\n      ...(record.history_format_version === 2 ? { history_format_version: 2 } : {}),\n      prior_bundle_digest: record.prior_bundle_digest,",
  );
  replaceUnique(
    "launcher history tip digest projection",
    "operation_kind: history.operation_kind, prior_bundle_digest: history.prior_bundle_digest,",
    "operation_kind: history.operation_kind, ...(history.history_format_version === 2 ? { history_format_version: 2 } : {}), prior_bundle_digest: history.prior_bundle_digest,",
  );
  return Buffer.from(source, "utf8");
}

describe("consumer runtime launcher update", () => {
  heavyBeforeAll(["pack", 300_000], async () => {
    fixture = await createRuntimeUpdateFixture();
  });
  heavyAfterAll(["teardown", 120_000], () => {
    if (fixture) removeRuntimeUpdateFixtureTree(fixture.root);
  });

  const runOracle = createRuntimeUpdateOracleRunner(
    () => fixture,
    (releaseFixture, { consumerRoot }) =>
      setupApi.installConsumerRuntimeRelease({
        releaseDirectory: releaseFixture.releaseDir,
        expectedConsumerDigest: releaseFixture.anchor,
        consumerRoot,
        tag: releaseFixture.tag,
        executingModulePath: join(
          releaseFixture.releaseDir,
          setupApi.releaseArtifactFileNames(releaseFixture.tag).compiledEsm,
        ),
        runtimeOnly: true,
      }),
  );

  it("U-RTUPD-008: a release that changes the history format updates the launcher with the pointer", async () => {
    let priorLauncher = Buffer.alloc(0);
    await runOracle({
      updateCompiledBytes: addHistoryFormatV2,
      installUpdate: async (releaseFixture, { consumerRoot }) => {
        const result = invokeReleaseSetup(releaseFixture, consumerRoot);
        if (result.status !== 0) throw new Error(`${result.stdout}\n${result.stderr}`);
        return { status: "installed" };
      },
      beforeUpdate: ({ consumerRoot }) => {
        priorLauncher = readFileSync(join(consumerRoot, ".ut-tdd", "bin", "ut-tdd.mjs"));
      },
      afterUpdate: ({ consumerRoot }) => {
        const launcher = join(consumerRoot, ".ut-tdd", "bin", "ut-tdd.mjs");
        expect(readFileSync(launcher)).not.toEqual(priorLauncher);
        const status = spawnSync(process.execPath, [launcher, "status", "--json"], {
          cwd: consumerRoot,
          encoding: "utf8",
          windowsHide: true,
          env: { ...process.env, CI: "true" },
        });
        expect(status.status, status.stderr).toBe(0);
      },
    });
  }, 120_000);
});

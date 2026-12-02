/** Independent calibration of the test-only Node filesystem trace. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createE4Observation,
  disposeE4Observation,
  guardTraceNodeOptions,
} from "./support/e4-guard-observation.ts";

function tracing(root: string) {
  const log = join(root, "fs-trace.jsonl");
  return {
    log,
    env: { NODE_OPTIONS: guardTraceNodeOptions(), UT_E4_FS_TRACE: log },
  };
}
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^(UT_TDD_|UT_E4_|NODE_OPTIONS$)/i.test(key)),
);

describe("E4 filesystem trace controls", () => {
  it("calibrates the filesystem tracer on a temporary create and removal", () => {
    const observation = createE4Observation();
    try {
      const trace = tracing(observation.root);
      const probe = join(observation.root, "probe");
      const script = [
        "const fs = require('node:fs');",
        "const target = process.argv[1];",
        "fs.writeFileSync(target, 'x');",
        "fs.readFileSync(target);",
        "const expected = fs.realpathSync.native(target);",
        "fs.realpath.native(target, (error, actual) => {",
        "  if (error) throw error;",
        "  if (actual !== expected) throw new Error('native realpath result mismatch');",
        "  fs.unlinkSync(target);",
        "});",
      ].join("\n");
      const child = spawnSync(process.execPath, ["-e", script, probe], {
        env: { ...cleanEnv, ...trace.env, UT_E4_FS_WATCH_ROOT: observation.root },
        encoding: "utf8",
        windowsHide: true,
        timeout: 60000,
      });
      expect(child.error).toBeUndefined();
      expect(child.status, child.stderr).toBe(0);
      const entries = readFileSync(trace.log, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { op: string; paths: string[] });
      expect(entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ op: "preload" }),
          expect.objectContaining({ op: "writeFileSync", paths: expect.arrayContaining([probe]) }),
          expect.objectContaining({ op: "readFileSync", paths: expect.arrayContaining([probe]) }),
          expect.objectContaining({
            op: "realpathSync.native",
            paths: expect.arrayContaining([probe]),
          }),
          expect.objectContaining({
            op: "realpath.native",
            paths: expect.arrayContaining([probe]),
          }),
          expect.objectContaining({ op: "unlinkSync", paths: expect.arrayContaining([probe]) }),
        ]),
      );
    } finally {
      disposeE4Observation(observation);
    }
  }, 120000);

  it.each(["wx", "w"] as const)("calibrates collision detection for %s creation", (flag) => {
    const observation = createE4Observation();
    try {
      const trace = tracing(observation.root);
      const target = join(observation.hooks, "chosen.json");
      const sentinel = "e4-collision-calibration";
      const child = spawnSync(
        process.execPath,
        [
          "-e",
          "const fs=require('node:fs');try{fs.writeFileSync(process.argv[1],'overwritten',{flag:process.argv[2]})}catch(e){if(e.code!=='EEXIST')throw e}",
          target,
          flag,
        ],
        {
          env: {
            ...cleanEnv,
            ...trace.env,
            UT_E4_COLLISION_ROOT: observation.hooks,
            UT_E4_COLLISION_SENTINEL: sentinel,
          },
          encoding: "utf8",
          timeout: 60000,
          windowsHide: true,
        },
      );
      expect(child.error).toBeUndefined();
      expect(child.status, child.stderr).toBe(0);
      const events = readFileSync(trace.log, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { op: string; paths: string[] });
      expect(events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            op: "collision-injected",
            paths: expect.arrayContaining([target]),
          }),
          expect.objectContaining({ op: "writeFileSync", paths: expect.arrayContaining([target]) }),
        ]),
      );
      expect(readFileSync(target, "utf8")).toBe(flag === "wx" ? sentinel : "overwritten");
    } finally {
      disposeE4Observation(observation);
    }
  }, 120000);
});

// #2125 r1 FLAG: 初回の祖先補完 (L6 §8.2 の 1) と gh 失敗の受理範囲 (L6 §8.2 の 2)。
import { beforeEach, describe, expect, it, vi } from "vitest";

const execMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync: execMock,
}));

import { createGhGraphqlRunner, fetchRoadmapNextInput } from "../src/roadmap/next-fetch.ts";
import {
  cliRoadmap,
  type FakeRepo,
  fakeGraphql,
  freeAll,
  NOW,
  STAGE_PARENTS,
} from "./support/roadmap-next-inputs-fake.ts";

describe("fetchRoadmapNextInput の初回の祖先補完", () => {
  it("取得済み Issue の未取得 parent (CLOSED) を初回から足し、工程への所属を導く", async () => {
    const repo: FakeRepo = {
      issues: [
        ...STAGE_PARENTS,
        { number: 880, state: "CLOSED", parent: 900 },
        { number: 301, parent: 880, labels: ["lane:claude"] },
      ],
    };
    const fetched = await fetchRoadmapNextInput(
      {
        graphql: fakeGraphql(repo, []),
        roadmap: cliRoadmap() as never,
        clock: () => NOW,
        startCheck: freeAll,
        runCommand: () => ({ exit: 1 }),
        stalls: () => null,
      },
      10_000,
    );
    expect(fetched.input.issues.map((i) => i.number)).toContain(880);
    expect(fetched.input.members.S01).toContain(301);
  });
});

describe("createGhGraphqlRunner の失敗の受理範囲", () => {
  beforeEach(() => execMock.mockReset());
  const notFound = JSON.stringify({ data: {}, errors: [{ type: "NOT_FOUND" }] });
  const failWith = (extra: Record<string, unknown>) => {
    execMock.mockImplementation(() => {
      throw Object.assign(new Error("gh failed"), { stdout: notFound, ...extra });
    });
  };
  it("非 0 終了の NOT_FOUND 応答だけを受理する", () => {
    failWith({ status: 1, signal: null });
    expect(createGhGraphqlRunner(".")("q", {}, 1000)).toEqual(JSON.parse(notFound));
  });
  it.each([
    ["ETIMEDOUT", { code: "ETIMEDOUT", status: null, signal: "SIGTERM" }],
    ["SIGTERM", { status: null, signal: "SIGTERM" }],
    ["status = null", { status: null, signal: null }],
  ])("%s の例外は stdout が JSON でも再 throw する", (_label, extra) => {
    failWith(extra);
    expect(() => createGhGraphqlRunner(".")("q", {}, 1000)).toThrow("gh failed");
  });
});

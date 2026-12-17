import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  laneFromEnv,
  type RoadmapNextChild,
  runSessionStartRoadmapNext,
  SESSION_START_ROADMAP_NEXT_TIMEOUT_MS,
  spawnRoadmapNext,
} from "../src/cli/roadmap-next.ts";
import {
  cleanupFakeGh,
  fakeGhBin,
  INVALID_LINE,
  makeProject,
} from "./support/roadmap-next-red-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const OK: RoadmapNextChild = { status: 0, stdout: "next: #1 lane=claude\n", stderr: "" };

function run(laneEnv: string | undefined, roadmapNext: (lane: string) => RoadmapNextChild) {
  const out: string[] = [];
  const err: string[] = [];
  runSessionStartRoadmapNext({
    laneEnv,
    roadmapNext,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
  });
  return { out: out.join(""), err: err.join("") };
}

const dirs: string[] = [];
afterAll(() => {
  cleanupFakeGh();
  for (const d of dirs) removeTestTree(d);
});

describe("#2097 session start の roadmap next 配線 (L6 §8.4)", () => {
  it("CANDIDATE-U-RMNEXT-026: lane の解釈は / の前だけで、control / claude / codex 以外は undefined", () => {
    expect(laneFromEnv("claude/worker")).toBe("claude");
    expect(laneFromEnv("control")).toBe("control");
    expect(laneFromEnv("pack/x")).toBeUndefined();
    expect(laneFromEnv(undefined)).toBeUndefined();
    expect(SESSION_START_ROADMAP_NEXT_TIMEOUT_MS).toBe(10_000);
  });

  it("CANDIDATE-U-RMNEXT-026: 成功時は結果を出し、lane を渡して 1 回だけ呼ぶ", () => {
    const next = vi.fn(() => OK);
    const r = run("claude/worker", next);
    expect(next).toHaveBeenCalledExactlyOnceWith("claude");
    expect(r).toEqual({ out: OK.stdout, err: "" });
  });

  it.each([
    1, 2, 3,
  ])("CANDIDATE-U-RMNEXT-026: 終了コード %i でも例外を投げず skipped を 1 行出す", (code) => {
    const r = run("codex", () => ({ status: code, stdout: "x\n", stderr: "w\n" }));
    expect(r.out).toBe("x\n");
    expect(r.err).toBe(`w\nroadmap next: skipped (exit ${code})\n`);
  });

  it("CANDIDATE-U-RMNEXT-026: 例外・timeout でも続行し skipped を 1 行出す", () => {
    const thrown = run("claude", () => {
      throw new Error("boom");
    });
    expect(thrown.err).toBe("roadmap next: skipped (boom)\n");
    const timedOut = run("claude", () => ({
      status: null,
      stdout: "",
      stderr: "",
      error: "timeout",
    }));
    expect(timedOut.err).toBe("roadmap next: skipped (timeout)\n");
  });

  it("CANDIDATE-U-RMNEXT-026: UT_TDD_LANE が未設定または lane でないときは呼ばない", () => {
    const next = vi.fn(() => OK);
    expect(run(undefined, next)).toEqual({ out: "", err: "" });
    expect(run("pack/x", next)).toEqual({ out: "", err: "" });
    expect(next).not.toHaveBeenCalled();
  });

  it("CANDIDATE-U-RMNEXT-026: 既定の子 process が 10 秒を超えて終わらないとき、10 秒で打ち切って skipped (timeout) にし session start は続行する", () => {
    const { dir } = makeProject();
    dirs.push(dir);
    const slow = join(dir, "slow.cjs");
    writeFileSync(slow, "setTimeout(() => {}, 60000);\n");
    const out: string[] = [];
    const err: string[] = [];
    const started = Date.now();
    runSessionStartRoadmapNext({
      laneEnv: "claude/worker",
      roadmapNext: (lane) => spawnRoadmapNext(dir, lane, slow),
      stdout: (t) => out.push(t),
      stderr: (t) => err.push(t),
    });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(SESSION_START_ROADMAP_NEXT_TIMEOUT_MS - 500);
    expect(elapsed).toBeLessThan(SESSION_START_ROADMAP_NEXT_TIMEOUT_MS + 15_000);
    expect(err.join("")).toBe("roadmap next: skipped (timeout)\n");
    expect(out.join("")).toBe("");
  }, 60_000);

  it("CANDIDATE-U-RMNEXT-026: 実の session start は roadmap next が非 0 でも終了コード 0 で続行し、digest -> roadmap -> session-log の順に出す (隔離 fixture)", () => {
    const { dir, ghLog } = makeProject();
    dirs.push(dir);
    // 作業ツリーの snapshot / roadmap.json に依存しないよう、project root を一時 git repo に隔離する。
    // roadmap.json が無いので roadmap next は exit 3 (invalid) を返し、session start は skipped で続行する。
    const git = (...args: string[]) =>
      spawnSync("git", ["-c", "core.autocrlf=false", "-C", dir, ...args], {
        encoding: "utf8",
        windowsHide: true,
      });
    expect(git("init", "-q").status).toBe(0);
    writeFileSync(
      join(dir, "ut-tdd.project.json"),
      '{\n  "schema_version": "ut-tdd.project/v1",\n  "repository_identity": "unison-ai-product/UT-TDD_AGENT-HARNESS"\n}\n',
    );
    expect(git("add", "ut-tdd.project.json").status).toBe(0);
    expect(
      git(
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.invalid",
        "commit",
        "-q",
        "-m",
        "identity",
      ).status,
    ).toBe(0);
    expect(
      git(
        "remote",
        "add",
        "origin",
        "https://github.com/unison-ai-product/UT-TDD_AGENT-HARNESS.git",
      ).status,
    ).toBe(0);
    const cli = join(process.cwd(), "src", "cli.ts");
    const start = (lane: string) =>
      spawnSync(process.execPath, [cli, "session", "start", "--session", "t2097"], {
        cwd: dir,
        encoding: "utf8",
        timeout: 120_000,
        windowsHide: true,
        env: {
          ...process.env,
          PATH: `${fakeGhBin()}${delimiter}${process.env.PATH ?? ""}`,
          GH_LOG: ghLog,
          CLAUDE_PROJECT_DIR: dir,
          UT_TDD_PROJECT_DIR: dir,
          UT_TDD_LANE: lane,
        },
      });
    const withLane = start("claude/worker");
    expect(withLane.status).toBe(0);
    const digestAt = withLane.stdout.indexOf("session-start digest");
    const roadmapAt = withLane.stdout.indexOf(INVALID_LINE);
    const logAt = withLane.stdout.indexOf("session-log: start t2097");
    expect(digestAt).toBeGreaterThan(-1);
    expect(roadmapAt).toBeGreaterThan(digestAt);
    expect(logAt).toBeGreaterThan(roadmapAt);
    expect(withLane.stderr).toContain("roadmap next: skipped (exit 3)");
    const noLane = start("pack/x");
    expect(noLane.status).toBe(0);
    expect(noLane.stdout).toContain("session-log: start t2097");
    expect(noLane.stdout).not.toContain(INVALID_LINE);
    expect(noLane.stderr).not.toContain("roadmap next: skipped");
  }, 300_000);
});

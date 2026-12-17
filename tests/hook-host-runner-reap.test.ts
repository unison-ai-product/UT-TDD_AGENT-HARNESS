/**
 * issue #2752: 時間切れの root の子孫の回収 (CANDIDATE-U-HFACC-013、016 の「子 process が残らない」)。
 * 契約: docs/design/harness/L6-function-design/human-free-acceptance.md §6 (時間切れは process tree ごと終了)。
 *
 * taskkill は tree を列挙してから終了させる。負荷時は、列挙の後に (まだ生きていた) wrapper が孫を起動し、
 * 孫が孤児として残る (#2752 の再現)。この競合の発生そのものは負荷に依存するので、ここでは
 * (1) 子孫の判定を合成の一覧で決定的に検査し、(2) 競合が残す状態 (終了済みの親と、その親を
 * ParentProcessId に持つ生きた孤児) を Windows で作って回収を検査し、(3) 列挙の失敗が fail-close になることを見る。
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  newDescendants,
  type ProcessRow,
  reapProcessTree,
  startProcessLister,
} from "../src/acceptance/hook-host-runner.ts";
import { isAlive } from "./support/human-free-acceptance-fixtures.ts";

const CASE_MS = 60000;
const SINCE = 1_000_000;
const ROOT = 100;
const RUNNER = 50;
// 起動されると、detached の孫を 1 つ起動してその pid を argv[2] に書き、自分は待ち続ける。
const PARENT = `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });
child.unref();
writeFileSync(process.argv[2], String(child.pid));
setInterval(() => {}, 1000);
`;

const row = (pid: number, ppid: number, createdMs = SINCE + pid): ProcessRow => ({
  pid,
  ppid,
  createdMs,
});

const dirs: string[] = [];
const pids: number[] = [];

afterEach(() => {
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid);
    } catch {
      // 既に終了している。
    }
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function startParent(): Promise<{ parent: ChildProcess; grandchild: number }> {
  const dir = mkdtempSync(join(tmpdir(), "hfacc-reap-"));
  dirs.push(dir);
  writeFileSync(join(dir, "parent.mjs"), PARENT);
  const pidFile = join(dir, "grandchild.pid");
  const parent = spawn(process.execPath, [join(dir, "parent.mjs"), pidFile], { stdio: "ignore" });
  pids.push(parent.pid as number);
  for (let i = 0; i < 1500 && !existsSync(pidFile); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const grandchild = Number(readFileSync(pidFile, "utf8").trim());
  pids.push(grandchild);
  return { parent, grandchild };
}

describe("Issue #2752: 子孫の判定 (合成の一覧)", () => {
  it("root から ParentProcessId でたどれる子と孫を、一覧の順に依らず返す", () => {
    const rows = [row(300, 200), row(200, ROOT), row(ROOT, RUNNER)];
    expect(newDescendants(rows, new Set([ROOT]), SINCE).sort()).toEqual([200, 300]);
  });

  it("root の親と兄弟は含めない", () => {
    const rows = [row(RUNNER, 1, SINCE - 5000), row(ROOT, RUNNER), row(101, RUNNER), row(102, 101)];
    expect(newDescendants(rows, new Set([ROOT]), SINCE)).toEqual([]);
  });

  it("hook の起動より前に作られた process (pid の再利用) とその子は含めない", () => {
    const rows = [row(200, ROOT, SINCE - 1), row(201, 200), row(202, ROOT)];
    expect(newDescendants(rows, new Set([ROOT]), SINCE)).toEqual([202]);
  });

  it("回収済みの pid は返さず、その子だけを返す", () => {
    const rows = [row(200, ROOT), row(300, 200)];
    expect(newDescendants(rows, new Set([ROOT, 200]), SINCE)).toEqual([300]);
  });
});

describe("Issue #2752: 列挙の失敗は fail-close", () => {
  it("一覧を取る shell が無い (ENOENT) と、一覧も回収も reject する", async () => {
    const lister = startProcessLister("ut-tdd-no-such-shell-2752");
    try {
      await expect(lister.list()).rejects.toMatchObject({ code: "ENOENT" });
      await expect(reapProcessTree(2 ** 30, Date.now(), lister)).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      lister.close();
    }
  });
});

if (process.platform === "win32") {
  describe("Issue #2752: Windows で孤児を回収する", () => {
    it(
      "終了済みの親を持つ孤児を回収し、親が対象でない process は終了させない",
      async () => {
        const started = Date.now();
        const target = await startParent();
        const bystander = await startParent();
        const lister = startProcessLister();
        try {
          // 親だけを終了させる。taskkill の列挙に入らなかった孫と同じく、孤児が残る (対照)。
          target.parent.kill();
          await new Promise((resolve) => target.parent.once("exit", resolve));
          expect(isAlive(target.grandchild)).toBe(true);
          await reapProcessTree(target.parent.pid as number, started, lister);
          expect(isAlive(target.grandchild)).toBe(false);
          expect(isAlive(bystander.parent.pid as number)).toBe(true);
          expect(isAlive(bystander.grandchild)).toBe(true);
        } finally {
          lister.close();
        }
      },
      CASE_MS,
    );
  });
}

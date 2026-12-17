/**
 * issue #2752: taskkill /T が取りこぼした子孫の回収 (CANDIDATE-U-HFACC-013、016 の「子 process が残らない」)。
 * 契約: docs/design/harness/L6-function-design/human-free-acceptance.md §6 (時間切れは process tree ごと終了)。
 *
 * taskkill は tree を列挙してから終了させる。負荷時は、列挙の後に (まだ生きていた) wrapper が孫を起動し、
 * 孫が孤児として残る (#2752 の再現)。この競合の発生そのものは負荷に依存するので、ここでは競合が残す状態
 * (終了済みの親と、その親を ParentProcessId に持つ生きた孤児) を決定的に作り、回収を検査する。
 * 対照として、回収の前に孤児が生きていることを確かめる。Windows の oracle である (POSIX は process group)。
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { killProcessTree, reapDescendants } from "../src/acceptance/hook-host-runner.ts";
import { isAlive } from "./support/human-free-acceptance-fixtures.ts";

const CASE_MS = 60000;
const IDLE = "setInterval(() => {}, 1000)";
// 起動されると、detached の孫を 1 つ起動してその pid を argv[2] に書き、自分は待ち続ける。
const PARENT = `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const child = spawn(process.execPath, ["-e", ${JSON.stringify(IDLE)}], { stdio: "ignore", detached: true });
child.unref();
writeFileSync(process.argv[2], String(child.pid));
setInterval(() => {}, 1000);
`;
// 自分の pid を argv[2] に書いて待ち続ける。
const SELF = `require("node:fs").writeFileSync(process.argv[2], String(process.pid)); ${IDLE}`;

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

function workDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "hfacc-reap-"));
  dirs.push(dir);
  writeFileSync(join(dir, "parent.mjs"), PARENT);
  writeFileSync(join(dir, "self.cjs"), SELF);
  return dir;
}

async function waitForPid(file: string): Promise<number> {
  for (let i = 0; i < 1500 && !existsSync(file); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const pid = Number(readFileSync(file, "utf8").trim());
  pids.push(pid);
  return pid;
}

function exited(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) resolve();
    else child.once("exit", () => resolve());
  });
}

describe("Issue #2752: taskkill が取りこぼした子孫の回収", () => {
  if (process.platform === "win32") {
    it(
      "killProcessTree は、taskkill が終了させた子孫の pid を返す",
      async () => {
        const dir = workDir();
        const pidFile = join(dir, "self.pid");
        const self = join(dir, "self.cjs").replaceAll("\\", "/");
        const command = `node ${JSON.stringify(self)} ${JSON.stringify(pidFile.replaceAll("\\", "/"))}`;
        const root = spawn(command, { shell: true, stdio: "ignore", windowsHide: true });
        const inner = await waitForPid(pidFile);
        const killed = killProcessTree(root.pid as number);
        await exited(root);
        expect(killed).toContain(root.pid);
        expect(killed).toContain(inner);
        expect(isAlive(inner)).toBe(false);
      },
      CASE_MS,
    );

    it(
      "終了済みの親を持つ孤児を回収し、親が対象でない process は終了させない",
      async () => {
        const started = Date.now();
        const dir = workDir();
        const orphanFile = join(dir, "orphan.pid");
        const parent = spawn(process.execPath, [join(dir, "parent.mjs"), orphanFile], {
          stdio: "ignore",
        });
        const orphan = await waitForPid(orphanFile);
        const bystanderFile = join(dir, "bystander.pid");
        const bystander = spawn(process.execPath, [join(dir, "parent.mjs"), bystanderFile], {
          stdio: "ignore",
        });
        const bystanderChild = await waitForPid(bystanderFile);
        pids.push(bystander.pid as number);
        // 親だけを終了させる。taskkill の列挙に入らなかった孫と同じく、孤児が残る (対照)。
        process.kill(parent.pid as number);
        await exited(parent);
        expect(isAlive(orphan)).toBe(true);
        await reapDescendants([parent.pid as number], started);
        expect(isAlive(orphan)).toBe(false);
        expect(isAlive(bystander.pid as number)).toBe(true);
        expect(isAlive(bystanderChild)).toBe(true);
      },
      CASE_MS,
    );
  }

  if (process.platform !== "win32") {
    it("POSIX では何もしない (process group の終了が受け持つ)", async () => {
      await expect(reapDescendants([process.pid], Date.now())).resolves.toBeUndefined();
      expect(isAlive(process.pid)).toBe(true);
    });
  }
});

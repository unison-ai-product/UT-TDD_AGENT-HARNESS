/**
 * 残ったプロセスの回収 (reap、issue #1459) の Red (片付け・記録・port・CLI)。
 * 契約: docs/design/harness/L6-function-design/process-reap.md、
 * 対の oracle は docs/test-design/harness/L7-process-reap-test-design.md (§3)。
 *
 * 対象 module はこの契約 PR では存在しない。各テストの中の動的 import の失敗が `it.fails` を
 * 通すのは、個々の規則が Red である証拠ではない (test design §1)。実装 PR は oracle ごとに
 * mutation probe を取ってから `it.fails` を `it` に戻す。
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type ApplyDeps,
  afterKill,
  applyInput,
  baseProcs,
  FILE,
  fakeDeps,
  HOSTS,
  loadApply,
  loadCli,
  loadPort,
  loadRegistry,
  okRead,
  orphanTable,
  type Proc,
  proc,
  REPO,
  type RegistryIo,
  type RegistryRead,
  type Table,
  type TerminateResult,
  withoutOwner,
} from "./support/process-reap-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

describe("process reap — 片付け (fake port)", () => {
  it.fails("U-REAP-020 POSIX では停止しない", async () => {
    const { applyReap } = await loadApply();
    const { deps, log } = fakeDeps([orphanTable], [okRead()]);
    const result = applyReap(applyInput("linux"), deps);
    expect(log.calls.filter((c) => c.startsWith("terminate:"))).toEqual([]);
    expect(log.removed).toEqual([]);
    expect(result.kind).toBe("done");
    if (result.kind === "done") {
      expect(result.applied[0]?.outcome).toBe("skipped");
      expect(result.applied[0]?.reason).toBe("platform_unproven");
    }
  });

  it.fails("U-REAP-021 意図を監査に書けなければ止めない。書けるときは停止より前に書く", async () => {
    const { applyReap } = await loadApply();
    const failing = fakeDeps([orphanTable, afterKill], [okRead()], {
      appendAudit: (line) => line.phase !== "intent",
    });
    applyReap(applyInput(), failing.deps);
    expect(failing.log.calls.filter((c) => c.startsWith("terminate:"))).toEqual([]);
    expect(failing.log.removed).toEqual([]);
    const ok = fakeDeps([orphanTable, afterKill], [okRead()]);
    applyReap(applyInput(), ok.deps);
    const intentAt = ok.log.calls.indexOf("audit:intent");
    const firstKill = ok.log.calls.findIndex((c) => c.startsWith("terminate:"));
    expect(intentAt).toBeGreaterThanOrEqual(0);
    expect(intentAt).toBeLessThan(firstKill);
  });

  it.fails("U-REAP-022 lock が取れなければ何もしない", async () => {
    const { applyReap } = await loadApply();
    const { deps, log } = fakeDeps([orphanTable], [okRead()], { acquireLock: () => "busy" });
    expect(applyReap(applyInput(), deps)).toEqual({ kind: "busy" });
    expect(log.calls.some((c) => /^(terminate|remove|audit):/.test(c))).toBe(false);
  });

  it.fails("U-REAP-023 停止の失敗・生存・観測失敗では記録を残す", async () => {
    const { applyReap } = await loadApply();
    const cases: { tables: Table[]; terminate?: TerminateResult }[] = [
      { tables: [orphanTable, afterKill], terminate: "identity_mismatch" },
      { tables: [orphanTable, afterKill], terminate: "failed" },
      { tables: [orphanTable, orphanTable] },
      { tables: [orphanTable, { kind: "query_failed", reason: "x" }] },
    ];
    for (const c of cases) {
      const { deps, log } = fakeDeps(
        c.tables,
        [okRead()],
        c.terminate ? { terminateIfIdentity: () => c.terminate as TerminateResult } : {},
      );
      const result = applyReap(applyInput(), deps);
      expect(log.removed).toEqual([]);
      expect(result.kind === "done" && result.applied[0]?.outcome).toBe("partial");
    }
  });

  it.fails("U-REAP-024 全員の死を確かめたら記録を消す。停止は葉から、計画は取り直した表で", async () => {
    const { applyReap } = await loadApply();
    const { deps, log } = fakeDeps([orphanTable, afterKill], [okRead()]);
    const result = applyReap(applyInput(), deps);
    expect(log.calls.filter((c) => c.startsWith("terminate:"))).toEqual([
      "terminate:50",
      "terminate:40",
      "terminate:30",
    ]);
    expect(log.removed).toEqual([FILE]);
    expect(result.kind === "done" && result.applied[0]?.outcome).toBe("reaped");
    // 取り直した表で owner が生きていれば止めない (古い計画を使わない)。
    const alive = fakeDeps([{ kind: "ok", processes: baseProcs() }], [okRead()]);
    applyReap(applyInput(), alive.deps);
    expect(alive.log.calls.filter((c) => c.startsWith("terminate:"))).toEqual([]);
  });

  it.fails("U-REAP-025 ended は archive の後に消し、invalid は消さない", async () => {
    const { applyReap } = await loadApply();
    const endedTable: Table = { kind: "ok", processes: baseProcs().filter((p) => p.pid !== 30) };
    const reads: RegistryRead[] = [
      okRead(),
      { file: "junk.json", result: { kind: "invalid", reason: "x" } },
    ];
    const ok = fakeDeps([endedTable], reads);
    applyReap(applyInput(), ok.deps);
    expect(ok.log.removed).toEqual([FILE]);
    expect(ok.log.calls.indexOf("audit:archive")).toBeLessThan(
      ok.log.calls.indexOf(`remove:${FILE}`),
    );
    const failing = fakeDeps([endedTable], reads, { appendAudit: () => false });
    applyReap(applyInput(), failing.deps);
    expect(failing.log.removed).toEqual([]);
  });

  it.fails("U-REAP-026 報告モードは副作用を起こさない", async () => {
    const { runReapCommand } = await loadCli();
    const reads: RegistryRead[] = [
      okRead(),
      { file: "junk.json", result: { kind: "invalid", reason: "x" } },
    ];
    const { deps, log } = fakeDeps([orphanTable], reads);
    const out: string[] = [];
    const code = runReapCommand(
      { apply: false, json: true },
      {
        ...deps,
        platform: "win32",
        repoPaths: [REPO],
        listStaleSlots: () => [],
        write: (t) => out.push(t),
      },
    );
    expect(code).toBe(0);
    expect(log.calls.some((c) => /^(terminate|remove|audit):|^lock$/.test(c))).toBe(false);
  });

  it.fails("U-REAP-027 registerProcess は一時ファイルから rename し、自分の記録だけを消す", async () => {
    const { registerProcess } = await loadRegistry();
    const dir = mkdtempSync(join(tmpdir(), "ut-tdd-reap-registry-"));
    try {
      const calls: string[] = [];
      const io: RegistryIo = {
        mkdir: (p) => fs.mkdirSync(p, { recursive: true }),
        writeFile: (p, d) => {
          calls.push(`write:${p}`);
          fs.writeFileSync(p, d);
        },
        rename: (a, b) => {
          calls.push(`rename:${a}->${b}`);
          fs.renameSync(a, b);
        },
        unlink: (p) => fs.unlinkSync(p),
      };
      fs.writeFileSync(join(dir, "other.json"), "{}");
      const result = registerProcess(
        {
          kind: "snapshot-runner",
          process: { pid: 30, startToken: "t30" },
          owner: { pid: 20, startToken: "t20" },
          worktree: REPO,
          registryDir: dir,
        },
        io,
      );
      expect(result.kind).toBe("registered");
      if (result.kind !== "registered") return;
      const final = join(dir, `${result.entryId}.json`);
      expect(calls[0]?.startsWith("write:")).toBe(true);
      expect(calls[0]).not.toBe(`write:${final}`);
      expect(calls[1]).toBe(`rename:${calls[0]?.slice("write:".length)}->${final}`);
      expect(JSON.parse(readFileSync(final, "utf8")).entryId).toBe(result.entryId);
      result.unregister();
      expect(() => result.unregister()).not.toThrow();
      expect(readdirSync(dir)).toEqual(["other.json"]);
      const failing = registerProcess(
        {
          kind: "snapshot-runner",
          process: { pid: 30, startToken: "t30" },
          owner: { pid: 20, startToken: "t20" },
          worktree: REPO,
          registryDir: dir,
        },
        {
          ...io,
          writeFile: () => {
            throw new Error("disk full");
          },
        },
      );
      expect(failing.kind).toBe("unavailable");
    } finally {
      removeTestTree(dir);
    }
  });

  it.fails("U-REAP-029 CLI の JSON の区分と終了コード", async () => {
    const { runReapCommand } = await loadCli();
    const run = (apply: boolean, deps: ApplyDeps) => {
      const out: string[] = [];
      const code = runReapCommand(
        { apply, json: true },
        {
          ...deps,
          platform: "win32",
          repoPaths: [REPO],
          listStaleSlots: () => [{ slot_id: "s" }],
          write: (t) => out.push(t),
        },
      );
      return { code, json: JSON.parse(out.join("")) as Record<string, unknown> };
    };
    const procs = [...withoutOwner(), proc(70, 999, 700)];
    const report = run(false, fakeDeps([{ kind: "ok", processes: procs }], [okRead()]).deps);
    expect(report.code).toBe(0);
    expect(Object.keys(report.json)).toEqual(
      expect.arrayContaining(["registered", "suspects", "staleSlots"]),
    );
    expect(
      run(true, fakeDeps([orphanTable], [okRead()], { acquireLock: () => "busy" }).deps).code,
    ).toBe(2);
    expect(run(true, fakeDeps([orphanTable, orphanTable], [okRead()]).deps).code).toBe(1);
    expect(run(true, fakeDeps([orphanTable, afterKill], [okRead()]).deps).code).toBe(0);
  });
});

describe.runIf(process.platform === "win32")("process reap — Windows の実プロセス", () => {
  it.fails("U-REAP-028 照合した 1 プロセスだけを止める", async () => {
    const { observeProcessTable, terminateIfIdentity } = await loadPort();
    const children = [0, 1, 2].map(() =>
      spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      }),
    );
    try {
      const table = observeProcessTable();
      expect(table.kind).toBe("ok");
      if (table.kind !== "ok") return;
      const rows = children.map((c) => table.processes.find((p) => p.pid === c.pid) as Proc);
      const [a, b, c] = rows as [Proc, Proc, Proc];
      expect(terminateIfIdentity(a, HOSTS)).toBe("terminated");
      expect(terminateIfIdentity({ pid: b.pid, startToken: "wrong" }, HOSTS)).toBe(
        "identity_mismatch",
      );
      expect(terminateIfIdentity(c, [...HOSTS, c.image])).toBe("protected");
      const after = observeProcessTable();
      expect(after.kind).toBe("ok");
      if (after.kind !== "ok") return;
      const alive = new Set(after.processes.map((p) => p.pid));
      expect(alive.has(a.pid)).toBe(false);
      expect(alive.has(b.pid)).toBe(true);
      expect(alive.has(c.pid)).toBe(true);
    } finally {
      for (const child of children) {
        try {
          if (child.pid) process.kill(child.pid);
        } catch {
          // 既に止まっている
        }
      }
    }
  }, 30_000);
});

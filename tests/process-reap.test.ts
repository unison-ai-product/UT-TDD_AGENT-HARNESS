/**
 * 残ったプロセスの回収 (reap、issue #1459) の Red。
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
import { removeTestTree } from "./support/temp-tree.ts";

interface Identity {
  pid: number;
  startToken: string | null;
}
interface Proc extends Identity {
  ppid: number;
  startOrder: number | null;
  image: string;
  commandLine: string | null;
}
type Table = { kind: "ok"; processes: Proc[] } | { kind: "query_failed"; reason: string };
interface Entry {
  schema: 1;
  entryId: string;
  kind: "snapshot-runner";
  process: { pid: number; startToken: string };
  owner: { pid: number; startToken: string };
  worktree: string;
  createdAt: string;
}
type ReadResult = { kind: "ok"; entry: Entry } | { kind: "invalid"; reason: string };
interface RegistryRead {
  file: string;
  result: ReadResult;
}
interface Registered {
  file: string;
  entryId: string | null;
  kind: string | null;
  status: string;
  reason: string | null;
  victims: Identity[];
}
interface Plan {
  registered: Registered[];
  suspects: { pid: number; matchedPath: string }[];
}
interface PlanInput {
  entries: RegistryRead[];
  table: Table;
  self: { pid: number };
  repoPaths: string[];
  hostImages: string[];
  suspectImages: string[];
}
interface ReapApi {
  parseRegistryEntry(text: string): ReadResult;
  classifyLiveness(recorded: Identity, table: Table): "alive" | "dead" | "unknown";
  planReap(input: PlanInput): Plan;
}
type TerminateResult = "terminated" | "absent" | "identity_mismatch" | "protected" | "failed";
interface ApplyDeps {
  observeTable(): Table;
  readRegistry(): RegistryRead[];
  terminateIfIdentity(target: Identity, hostImages: string[]): TerminateResult;
  appendAudit(line: Record<string, unknown>): boolean;
  removeEntry(file: string): boolean;
  acquireLock(): "acquired" | "busy";
  releaseLock(): void;
  now(): string;
  selfPid: number;
}
type ApplyResult =
  | { kind: "busy" }
  | {
      kind: "done";
      plan: Plan;
      applied: {
        entryId: string;
        outcome: "reaped" | "partial" | "skipped" | "archived";
        reason: string | null;
        results: { pid: number; result: TerminateResult }[];
      }[];
    };
interface ApplyApi {
  applyReap(
    input: {
      platform: NodeJS.Platform;
      repoPaths: string[];
      hostImages: string[];
      suspectImages: string[];
    },
    deps: ApplyDeps,
  ): ApplyResult;
}
interface RegistryIo {
  mkdir(path: string): void;
  writeFile(path: string, data: string): void;
  rename(from: string, to: string): void;
  unlink(path: string): void;
}
interface RegistryApi {
  registerProcess(
    input: {
      kind: "snapshot-runner";
      process: Identity;
      owner: Identity;
      worktree: string;
      registryDir: string;
    },
    io?: RegistryIo,
  ):
    | { kind: "registered"; entryId: string; unregister(): void }
    | { kind: "unavailable"; reason: string };
}
interface PortApi {
  observeProcessTable(): Table;
  terminateIfIdentity(target: Identity, hostImages: string[]): TerminateResult;
}
interface CliDeps extends ApplyDeps {
  platform: NodeJS.Platform;
  repoPaths: string[];
  listStaleSlots(): unknown[];
  write(text: string): void;
}
interface CliApi {
  runReapCommand(options: { apply: boolean; json: boolean }, deps: CliDeps): number;
}

const reapPath = "../src/runtime/process-reap.ts";
const applyPath = "../src/runtime/process-reap-apply.ts";
const registryPath = "../src/runtime/process-registry.ts";
const portPath = "../src/runtime/process-port.ts";
const cliPath = "../src/cli/reap.ts";
const loadReap = async () => (await import(/* @vite-ignore */ reapPath)) as ReapApi;
const loadApply = async () => (await import(/* @vite-ignore */ applyPath)) as ApplyApi;
const loadRegistry = async () => (await import(/* @vite-ignore */ registryPath)) as RegistryApi;
const loadPort = async () => (await import(/* @vite-ignore */ portPath)) as PortApi;
const loadCli = async () => (await import(/* @vite-ignore */ cliPath)) as CliApi;

const REPO = "C:/dev/repo";
const HOSTS = ["claude.exe", "codex.exe", "Code.exe"];
const SUSPECTS = ["node.exe", "npm.cmd", "bash.exe", "sh.exe"];
const ENTRY_ID = "0b5c3a52-7d1e-4a51-9a3e-2f6f1c1d9e01";
const FILE = `${ENTRY_ID}.json`;

function proc(pid: number, ppid: number, startOrder: number | null, image = "node.exe"): Proc {
  return {
    pid,
    ppid,
    startOrder,
    image,
    startToken: `t${pid}-${startOrder}`,
    commandLine: `node ${REPO}/scripts/x.ts`,
  };
}

/** 基準の fixture (test design §2)。 */
function baseProcs(): Proc[] {
  return [
    proc(10, 1, 100, "codex.exe"),
    proc(20, 10, 200),
    proc(30, 20, 300),
    proc(40, 30, 400),
    proc(50, 40, 500),
    proc(90, 10, 900),
  ];
}
function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    schema: 1,
    entryId: ENTRY_ID,
    kind: "snapshot-runner",
    process: { pid: 30, startToken: "t30-300" },
    owner: { pid: 20, startToken: "t20-200" },
    worktree: REPO,
    createdAt: "2026-12-02T00:00:00.000Z",
    ...overrides,
  };
}
function okRead(e: Entry = entry(), file = FILE): RegistryRead {
  return { file, result: { kind: "ok", entry: e } };
}
function input(processes: Proc[], entries: RegistryRead[] = [okRead()]): PlanInput {
  return {
    entries,
    table: { kind: "ok", processes },
    self: { pid: 90 },
    repoPaths: [REPO],
    hostImages: HOSTS,
    suspectImages: SUSPECTS,
  };
}
function withoutOwner(): Proc[] {
  return baseProcs().filter((p) => p.pid !== 20);
}
function replace(procs: Proc[], next: Proc): Proc[] {
  return [...procs.filter((p) => p.pid !== next.pid), next];
}
function only(plan: Plan): Registered {
  expect(plan.registered).toHaveLength(1);
  return plan.registered[0] as Registered;
}
const pids = (ids: Identity[]) => ids.map((i) => i.pid);

describe("process reap — 判定 (純関数)", () => {
  it.fails("U-REAP-001 parseRegistryEntry は正しい記録だけを ok にする", async () => {
    const { parseRegistryEntry } = await loadReap();
    expect(parseRegistryEntry(JSON.stringify(entry())).kind).toBe("ok");
    const broken = [
      "{not json",
      JSON.stringify({ ...entry(), schema: 2 }),
      JSON.stringify(entry({ process: { pid: 30, startToken: "" } })),
      JSON.stringify(entry({ owner: { pid: 0, startToken: "t" } })),
      JSON.stringify({ ...entry(), kind: "doctor" }),
    ];
    for (const text of broken) {
      const result = parseRegistryEntry(text);
      expect(result.kind).toBe("invalid");
      if (result.kind === "invalid") expect(result.reason.length).toBeGreaterThan(0);
    }
  });

  it.fails("U-REAP-002 表が取れないときは unknown と invalid だけを返す", async () => {
    const { planReap } = await loadReap();
    const plan = planReap({
      ...input(baseProcs(), [
        okRead(),
        { file: "b.json", result: { kind: "invalid", reason: "x" } },
      ]),
      table: { kind: "query_failed", reason: "timeout" },
    });
    const byFile = new Map(plan.registered.map((r) => [r.file, r]));
    expect(byFile.get(FILE)?.status).toBe("unknown");
    expect(byFile.get(FILE)?.reason).toBe("query_failed");
    expect(byFile.get("b.json")?.status).toBe("invalid");
    expect(plan.registered.every((r) => r.victims.length === 0)).toBe(true);
    expect(plan.suspects).toEqual([]);
  });

  it.fails("U-REAP-003 記録の process が死んでいれば ended で victims は空", async () => {
    const { planReap } = await loadReap();
    const absent = only(planReap(input(baseProcs().filter((p) => p.pid !== 30))));
    expect(absent.status).toBe("ended");
    expect(absent.victims).toEqual([]);
    const reused = only(
      planReap(input(replace(baseProcs(), { ...proc(30, 20, 300), startToken: "other" }))),
    );
    expect(reused.status).toBe("ended");
    expect(reused.victims).toEqual([]);
  });

  it.fails("U-REAP-004 owner が生きていれば running", async () => {
    const { planReap } = await loadReap();
    const r = only(planReap(input(baseProcs())));
    expect(r.status).toBe("running");
    expect(r.victims).toEqual([]);
  });

  it.fails("U-REAP-005 startToken の null は unknown に倒す", async () => {
    const { planReap } = await loadReap();
    const ownerNull = only(
      planReap(input(replace(baseProcs(), { ...proc(20, 10, 200), startToken: null }))),
    );
    expect(ownerNull.status).toBe("unknown");
    expect(ownerNull.reason).toBe("owner_unknown");
    const processNull = only(
      planReap(input(replace(baseProcs(), { ...proc(30, 20, 300), startToken: null }))),
    );
    expect(processNull.status).toBe("unknown");
    expect(processNull.reason).toBe("process_unknown");
  });

  it.fails("U-REAP-006 owner が死に host 祖先が無ければ orphan、victims は葉から順", async () => {
    const { planReap } = await loadReap();
    const r = only(planReap(input(withoutOwner())));
    expect(r.status).toBe("orphan");
    expect(pids(r.victims)).toEqual([50, 40, 30]);
    expect(r.victims.map((v) => v.startToken)).toEqual(["t50-500", "t40-400", "t30-300"]);
  });

  it.fails("U-REAP-007 owner の pid が再利用されていれば owner は死んでいる", async () => {
    const { planReap } = await loadReap();
    const r = only(planReap(input(replace(baseProcs(), proc(20, 10, 350)))));
    expect(r.status).toBe("orphan");
    expect(pids(r.victims)).toEqual([50, 40, 30]);
  });

  it.fails("U-REAP-008 生きている host 祖先があれば running (host_ancestor)", async () => {
    const { planReap } = await loadReap();
    const procs = replace([...withoutOwner(), proc(11, 1, 150, "claude.exe")], proc(30, 11, 300));
    const r = only(planReap(input(procs)));
    expect(r.status).toBe("running");
    expect(r.reason).toBe("host_ancestor");
  });

  it.fails("U-REAP-009 process より後に始まった host は祖先ではない", async () => {
    const { planReap } = await loadReap();
    const r = only(planReap(input(replace(baseProcs(), proc(20, 1, 350, "claude.exe")))));
    expect(r.status).toBe("orphan");
  });

  it.fails("U-REAP-010 親の候補の順序が不明なら tree_unknown", async () => {
    const { planReap } = await loadReap();
    const procs = replace(baseProcs(), { ...proc(20, 10, null), startToken: "reused" });
    const r = only(planReap(input(procs)));
    expect(r.status).toBe("unknown");
    expect(r.reason).toBe("tree_unknown");
    expect(r.victims).toEqual([]);
  });

  it.fails("U-REAP-011 子の順序が不明なら tree_unknown", async () => {
    const { planReap } = await loadReap();
    const procs = replace(withoutOwner(), { ...proc(40, 30, null), startToken: "t40" });
    const r = only(planReap(input(procs)));
    expect(r.status).toBe("unknown");
    expect(r.reason).toBe("tree_unknown");
  });

  it.fails("U-REAP-012 process より前に始まった ppid 一致の行は子孫ではない", async () => {
    const { planReap } = await loadReap();
    const r = only(planReap(input([...withoutOwner(), proc(60, 30, 250)])));
    expect(r.status).toBe("orphan");
    expect(pids(r.victims)).not.toContain(60);
  });

  it.fails("U-REAP-013 木の中に host があれば protected", async () => {
    const { planReap } = await loadReap();
    const r = only(planReap(input(replace(withoutOwner(), proc(40, 30, 400, "codex.exe")))));
    expect(r.status).toBe("protected");
    expect(r.victims).toEqual([]);
  });

  it.fails("U-REAP-014 self とその祖先を止めない", async () => {
    const { planReap } = await loadReap();
    const selfUnder = only(planReap(input(replace(withoutOwner(), proc(90, 40, 900)))));
    expect(selfUnder.status).toBe("protected");
    const selfUnknown = only(
      planReap(input(replace(withoutOwner(), proc(10, 1, null, "codex.exe")))),
    );
    expect(selfUnknown.status).toBe("protected");
    expect(selfUnknown.victims).toEqual([]);
  });

  it.fails("U-REAP-015 invalid の記録は判定に使わない", async () => {
    const { planReap } = await loadReap();
    const plan = planReap(
      input(withoutOwner(), [
        { file: "not-a-uuid.json", result: { kind: "invalid", reason: "name" } },
      ]),
    );
    const r = only(plan);
    expect(r.status).toBe("invalid");
    expect(r.victims).toEqual([]);
  });

  it.fails("U-REAP-016 親の鎖の循環は tree_unknown", async () => {
    const { planReap } = await loadReap();
    const procs = [
      ...withoutOwner(),
      { ...proc(20, 21, 250), startToken: "reused" },
      proc(21, 20, 250),
    ];
    const r = only(planReap(input(procs)));
    expect(r.status).toBe("unknown");
    expect(r.reason).toBe("tree_unknown");
  });

  it.fails("U-REAP-017 記録に無い候補は条件を全て満たすものだけを報告する", async () => {
    const { planReap } = await loadReap();
    const a = { ...proc(70, 999, 700), commandLine: "node C:\\DEV\\Repo\\scripts\\run.ts" };
    const b = proc(71, 10, 710);
    const c = { ...proc(72, 999, 720, "chrome.exe") };
    const f = { ...proc(73, 999, 730), commandLine: null };
    const procs = [...withoutOwner(), a, b, c, f];
    const plan = planReap(input(procs));
    expect(plan.suspects.map((s) => s.pid)).toEqual([70]);
    // (d) self の祖先 (10) と (e) 記録の victims (30/40/50) は候補にならない。
    expect(plan.suspects.map((s) => s.pid)).not.toContain(30);
  });

  it.fails("U-REAP-018 入力の順に依らず同じ出力を返す", async () => {
    const { planReap } = await loadReap();
    const other = entry({ entryId: "1b5c3a52-7d1e-4a51-9a3e-2f6f1c1d9e02" });
    const reads = [okRead(), okRead(other, `${other.entryId}.json`)];
    const procs = [...withoutOwner(), { ...proc(70, 999, 700) }, { ...proc(71, 999, 710) }];
    const first = planReap(input(procs, reads));
    const second = planReap(input([...procs].reverse(), [...reads].reverse()));
    expect(second).toEqual(first);
    expect(first.registered.map((r) => r.file)).toEqual(
      [...first.registered.map((r) => r.file)].sort(),
    );
  });

  it.fails("U-REAP-019 classifyLiveness の 6 通り", async () => {
    const { classifyLiveness } = await loadReap();
    const table: Table = {
      kind: "ok",
      processes: [proc(30, 20, 300), { ...proc(31, 20, 310), startToken: null }],
    };
    expect(
      classifyLiveness({ pid: 30, startToken: "t30-300" }, { kind: "query_failed", reason: "x" }),
    ).toBe("unknown");
    expect(classifyLiveness({ pid: 99, startToken: "t" }, table)).toBe("dead");
    expect(classifyLiveness({ pid: 30, startToken: "t30-300" }, table)).toBe("alive");
    expect(classifyLiveness({ pid: 30, startToken: "other" }, table)).toBe("dead");
    expect(classifyLiveness({ pid: 30, startToken: null }, table)).toBe("unknown");
    expect(classifyLiveness({ pid: 31, startToken: "t31" }, table)).toBe("unknown");
  });
});

interface FakeLog {
  calls: string[];
  audit: Record<string, unknown>[];
  removed: string[];
}
function fakeDeps(
  tables: Table[],
  reads: RegistryRead[],
  overrides: Partial<ApplyDeps> = {},
): { deps: ApplyDeps; log: FakeLog } {
  const log: FakeLog = { calls: [], audit: [], removed: [] };
  let index = 0;
  const deps: ApplyDeps = {
    observeTable: () => {
      log.calls.push("observeTable");
      const table = tables[Math.min(index, tables.length - 1)] as Table;
      index++;
      return table;
    },
    readRegistry: () => {
      log.calls.push("readRegistry");
      return reads;
    },
    terminateIfIdentity: (target) => {
      log.calls.push(`terminate:${target.pid}`);
      return "terminated";
    },
    appendAudit: (line) => {
      log.calls.push(`audit:${String(line.phase)}`);
      log.audit.push(line);
      return true;
    },
    removeEntry: (file) => {
      log.calls.push(`remove:${file}`);
      log.removed.push(file);
      return true;
    },
    acquireLock: () => {
      log.calls.push("lock");
      return "acquired";
    },
    releaseLock: () => {
      log.calls.push("unlock");
    },
    now: () => "2026-12-02T00:00:00.000Z",
    selfPid: 90,
    ...overrides,
  };
  return { deps, log };
}
const orphanTable: Table = { kind: "ok", processes: withoutOwner() };
const afterKill: Table = {
  kind: "ok",
  processes: withoutOwner().filter((p) => ![30, 40, 50].includes(p.pid)),
};
const applyInput = (platform: NodeJS.Platform = "win32") => ({
  platform,
  repoPaths: [REPO],
  hostImages: HOSTS,
  suspectImages: SUSPECTS,
});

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

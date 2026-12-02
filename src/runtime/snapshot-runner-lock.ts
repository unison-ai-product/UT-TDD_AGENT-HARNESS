// snapshot runner の同時実行の排他 (issue #1665)。
// 契約: docs/design/harness/L6-function-design/snapshot-runner-lock.md と
// snapshot-runner-lock-protocol.md (以下「手順書」)。
// 判定は純関数が持ち、ファイル操作と process の観測は deps で注入する。
// 世代ファイル (gen-<g>.json) と released-<g> は作った後に消さず、rename も書き換えもしない (I2)。

import { randomUUID } from "node:crypto";
import { join } from "node:path";

export interface ProcessIdentity {
  pid: number;
  startToken: string | null;
}
export type ProcessObservation = ProcessIdentity | null | "query_failed";
export type Presence = true | false | "unknown";
export interface SnapshotLockRecord {
  schema: 1;
  lockId: string;
  runner: { pid: number; startToken: string };
  repoRoot: string;
  queuedAt: string;
  generation: number | null;
  acquiredAt: string | null;
}
export type SnapshotLockRead =
  | { kind: "text"; text: string }
  | { kind: "error"; code: string | null };
export type SnapshotLockReadResult =
  | { kind: "ok"; record: SnapshotLockRecord }
  | { kind: "absent" }
  | { kind: "unavailable"; reason: string };
export type ClaimState = "live" | "stale";
export interface SnapshotLockStepInput {
  self: { lockId: string; queuedAt: string };
  current: { generation: number; state: "free" | "live" | "stale" } | null;
  waiters: { lockId: string; queuedAt: string; state: ClaimState }[];
  waitedMs: number;
  maxWaitMs: number;
}
export type SnapshotLockStep =
  | { action: "attempt"; generation: number }
  | { action: "wait" }
  | { action: "give_up" };
export type SnapshotLockMode = "skip_ci" | "nested" | "acquire";
export type SnapshotLockAcquisition =
  | { kind: "acquired"; lockId: string; generation: number; release: () => void }
  | { kind: "nested"; generation: number }
  | { kind: "skipped_ci" }
  | { kind: "busy"; holder: SnapshotLockRecord | null; waitedMs: number; lockDir: string }
  | { kind: "unavailable"; reason: string; lockDir: string };
export interface SnapshotLockModeInput {
  env: { CI?: string; UT_TDD_SNAPSHOT_LOCK_TOKEN?: string };
  current: { record: SnapshotLockRecord; released: boolean } | null;
  currentPresence: Presence | null;
}

export interface SnapshotLockIo {
  mkdir(path: string): void;
  writeFile(path: string, data: string): void;
  rename(from: string, to: string): void;
  link(existing: string, created: string): void;
  readFile(path: string): string;
  readdir(path: string): string[];
  unlink(path: string): void;
}
export interface SnapshotLockDeps {
  io: SnapshotLockIo;
  presence(pid: number): Presence;
  observeIdentity(pid: number): ProcessObservation;
  now(): number;
  sleep(ms: number): void;
  write(line: string): void;
  resolveMode(input: SnapshotLockModeInput): SnapshotLockMode;
  interpretRead(read: SnapshotLockRead): SnapshotLockReadResult;
  classify(
    record: SnapshotLockRecord,
    presence: Presence,
    observed: ProcessObservation | "not_observed",
  ): ClaimState;
  decide(input: SnapshotLockStepInput): SnapshotLockStep;
}
export interface SnapshotLockOptions {
  tmpRoot: string;
  repoRoot: string;
  env: { CI?: string; UT_TDD_SNAPSHOT_LOCK_TOKEN?: string };
  maxWaitMs: number;
  /** 自分の pid。省略時は process.pid。 */
  pid?: number;
}

export const SNAPSHOT_LOCK_DIR_NAME = "ut-tdd-snapshot-runner-lock";
export const SNAPSHOT_LOCK_POLL_MS = 2_000;
export const SNAPSHOT_LOCK_NOTICE_MS = 60_000;
export const SNAPSHOT_LOCK_IDENTITY_PROBE_MS = 300_000;

// ---- 純関数 (I9) ----

export function resolveSnapshotLockMode(input: SnapshotLockModeInput): SnapshotLockMode {
  if (input.env.CI === "true") return "skip_ci";
  const token = input.env.UT_TDD_SNAPSHOT_LOCK_TOKEN;
  const current = input.current;
  if (
    token &&
    current !== null &&
    current.record.lockId === token &&
    !current.released &&
    input.currentPresence !== false
  )
    return "nested";
  return "acquire";
}

export function parseSnapshotLockWaitMs(
  raw: string | undefined,
): { ok: true; ms: number } | { ok: false; message: string } {
  if (raw === undefined || raw === "") return { ok: true, ms: 0 };
  if (/^[0-9]+$/.test(raw)) {
    const ms = Number(raw);
    if (Number.isSafeInteger(ms)) return { ok: true, ms };
  }
  return {
    ok: false,
    message: `UT_TDD_SNAPSHOT_LOCK_WAIT_MS must be a non-negative decimal integer in milliseconds (got ${JSON.stringify(raw)})`,
  };
}

export function presenceFromKill(errorCode: string | null): Presence {
  if (errorCode === null || errorCode === "EPERM") return true;
  if (errorCode === "ESRCH") return false;
  return "unknown";
}

export function snapshotLockDir(tmpRoot: string): string {
  return join(tmpRoot, SNAPSHOT_LOCK_DIR_NAME);
}

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

export function interpretSnapshotLockRead(read: SnapshotLockRead): SnapshotLockReadResult {
  if (read.kind === "error") {
    if (read.code === "ENOENT") return { kind: "absent" };
    return { kind: "unavailable", reason: read.code ?? "UNKNOWN" };
  }
  let value: unknown;
  try {
    value = JSON.parse(read.text);
  } catch {
    return { kind: "unavailable", reason: "malformed" };
  }
  if (typeof value !== "object" || value === null)
    return { kind: "unavailable", reason: "malformed" };
  const record = value as Record<string, unknown>;
  const runner = record.runner as Record<string, unknown> | null | undefined;
  if (
    record.schema !== 1 ||
    !isNonEmptyString(record.lockId) ||
    typeof runner !== "object" ||
    runner === null ||
    typeof runner.pid !== "number" ||
    !Number.isInteger(runner.pid) ||
    runner.pid <= 0 ||
    !isNonEmptyString(runner.startToken)
  )
    return { kind: "unavailable", reason: "malformed" };
  return { kind: "ok", record: value as SnapshotLockRecord };
}

export function classifySnapshotLockClaim(
  record: SnapshotLockRecord,
  presence: Presence,
  observed: ProcessObservation | "not_observed",
): ClaimState {
  if (presence === false) return "stale"; // K1
  if (observed === null) return "stale"; // K2
  if (
    typeof observed === "object" &&
    typeof observed.startToken === "string" &&
    observed.startToken !== record.runner.startToken
  )
    return "stale"; // K3
  return "live"; // K4
}

type QueueEntry = { lockId: string; queuedAt: string };

const arrivalOrder = (a: QueueEntry, b: QueueEntry): number => {
  const at = Date.parse(a.queuedAt);
  const bt = Date.parse(b.queuedAt);
  if (at !== bt) return at < bt ? -1 : 1;
  if (a.lockId === b.lockId) return 0;
  return a.lockId < b.lockId ? -1 : 1;
};

export function decideSnapshotLockStep(input: SnapshotLockStepInput): SnapshotLockStep {
  const head = [input.self, ...input.waiters.filter((waiter) => waiter.state === "live")].sort(
    arrivalOrder,
  )[0];
  const attemptable = input.current === null || input.current.state !== "live";
  if (attemptable && head?.lockId === input.self.lockId)
    return {
      action: "attempt",
      generation: input.current === null ? 1 : input.current.generation + 1,
    };
  if (input.waitedMs >= input.maxWaitMs) return { action: "give_up" };
  return { action: "wait" };
}

export function identityProbeDue(lastProbeMs: number | null, nowMs: number): boolean {
  return lastProbeMs === null || nowMs - lastProbeMs >= SNAPSHOT_LOCK_IDENTITY_PROBE_MS;
}

export function snapshotStageEnv(
  env: NodeJS.ProcessEnv,
  acquisition: SnapshotLockAcquisition,
): NodeJS.ProcessEnv {
  if (acquisition.kind !== "acquired") return { ...env };
  return { ...env, UT_TDD_SNAPSHOT_LOCK_TOKEN: acquisition.lockId };
}

// ---- 取得と解放の手順 (手順書 §2) ----

const errorCode = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
};

type WalkResult =
  | {
      kind: "ok";
      /** 0 は世代なし。 */
      generation: number;
      record: SnapshotLockRecord | null;
      released: boolean;
    }
  | { kind: "unavailable"; reason: string };

export function acquireSnapshotLock(
  options: SnapshotLockOptions,
  deps: SnapshotLockDeps,
): SnapshotLockAcquisition {
  const lockDir = snapshotLockDir(options.tmpRoot);
  const { io } = deps;
  const at = (name: string): string => join(lockDir, name);
  const unavailable = (reason: string): SnapshotLockAcquisition => ({
    kind: "unavailable",
    reason,
    lockDir,
  });

  if (deps.resolveMode({ env: options.env, current: null, currentPresence: null }) === "skip_ci") {
    deps.write("snapshot-lock: skipped reason=ci");
    return { kind: "skipped_ci" };
  }

  const read = (path: string): SnapshotLockReadResult => {
    let text: string;
    try {
      text = io.readFile(path);
    } catch (error) {
      return deps.interpretRead({ kind: "error", code: errorCode(error) });
    }
    return deps.interpretRead({ kind: "text", text });
  };

  // 同じ取得の中で在ると確かめた最大の番号 (手順書 §2.1 の既知の番号)。
  let known = 0;

  const hintStart = (): number | { reason: string } => {
    let hint: number;
    try {
      const text = io.readFile(at("hint")).trim();
      if (!/^[0-9]+$/.test(text)) return 1;
      hint = Number(text);
    } catch {
      return 1; // hint は助言。読めなければ gen-1 から (手順書 §3.3)。
    }
    if (!Number.isSafeInteger(hint) || hint < 1) return 1;
    const probe = read(at(`gen-${hint}.json`));
    if (probe.kind === "ok") return hint;
    if (probe.kind === "absent") return 1;
    return { reason: probe.reason };
  };

  const walk = (): WalkResult => {
    let start = known;
    if (start === 0) {
      const fromHint = hintStart();
      if (typeof fromHint !== "number") return { kind: "unavailable", reason: fromHint.reason };
      start = fromHint;
    }
    let record: SnapshotLockRecord | null = null;
    let generation = 0;
    for (let n = start; ; n += 1) {
      const result = read(at(`gen-${n}.json`));
      if (result.kind === "unavailable") return result;
      if (result.kind === "absent") {
        if (n <= known) return { kind: "unavailable", reason: "generation_missing" };
        break;
      }
      record = result.record;
      generation = n;
      if (n > known) known = n;
    }
    if (generation === 0) return { kind: "ok", generation: 0, record: null, released: false };
    try {
      io.readFile(at(`released-${generation}`));
      return { kind: "ok", generation, record, released: true };
    } catch (error) {
      const code = errorCode(error);
      if (code === "ENOENT") return { kind: "ok", generation, record, released: false };
      return { kind: "unavailable", reason: code ?? "UNKNOWN" };
    }
  };
  const holderOf = (walked: WalkResult): SnapshotLockRecord | null =>
    walked.kind === "ok" && walked.generation > 0 && !walked.released ? walked.record : null;

  let current = walk();
  if (current.kind === "unavailable") return unavailable(current.reason);
  {
    const holder = holderOf(current);
    const mode = deps.resolveMode({
      env: options.env,
      current: holder === null ? null : { record: holder, released: false },
      currentPresence: holder === null ? null : deps.presence(holder.runner.pid),
    });
    if (mode === "skip_ci") {
      deps.write("snapshot-lock: skipped reason=ci");
      return { kind: "skipped_ci" };
    }
    if (mode === "nested") {
      deps.write(
        `snapshot-lock: nested generation=${current.generation} holder_pid=${holder?.runner.pid ?? ""}`,
      );
      return { kind: "nested", generation: current.generation };
    }
  }

  // 手順 1: 自分の identity (I4)。
  const selfPid = options.pid ?? process.pid;
  const self = deps.observeIdentity(selfPid);
  if (self === null || self === "query_failed" || !isNonEmptyString(self.startToken))
    return unavailable("identity_unavailable");
  const selfToken = self.startToken;

  const lockId = randomUUID();
  const startedMs = deps.now();
  const queuedAt = new Date(startedMs).toISOString();
  const tmpPath = at(join("tmp", `${lockId}.json`));
  const queuePath = at(join("queue", `${lockId}.json`));
  const recordOf = (generation: number | null): SnapshotLockRecord => ({
    schema: 1,
    lockId,
    runner: { pid: selfPid, startToken: selfToken },
    repoRoot: options.repoRoot,
    queuedAt,
    generation,
    acquiredAt: generation === null ? null : new Date(deps.now()).toISOString(),
  });
  const ignore = (action: () => void): void => {
    try {
      action();
    } catch {
      // 判定に使わない片付け (手順書 §3.3)。
    }
  };

  try {
    io.mkdir(lockDir);
    io.mkdir(at("queue"));
    io.mkdir(at("tmp"));
  } catch (error) {
    return unavailable(errorCode(error) ?? "UNKNOWN");
  }

  // 手順 2: 待つ場合は queue entry を公開する。
  let published = false;
  const finish = (result: SnapshotLockAcquisition): SnapshotLockAcquisition => {
    if (published) ignore(() => io.unlink(queuePath));
    return result;
  };
  if (options.maxWaitMs > 0) {
    try {
      io.writeFile(tmpPath, JSON.stringify(recordOf(null)));
      io.rename(tmpPath, queuePath);
      published = true;
    } catch (error) {
      ignore(() => io.unlink(tmpPath));
      return unavailable(errorCode(error) ?? "UNKNOWN");
    }
  }

  const lastProbe = new Map<string, number>();
  const classifyRecord = (record: SnapshotLockRecord): ClaimState => {
    const presence = deps.presence(record.runner.pid);
    const nowMs = deps.now();
    let observed: ProcessObservation | "not_observed" = "not_observed";
    if (presence !== false && identityProbeDue(lastProbe.get(record.lockId) ?? null, nowMs)) {
      observed = deps.observeIdentity(record.runner.pid);
      lastProbe.set(record.lockId, nowMs);
    }
    return deps.classify(record, presence, observed);
  };
  const positionOf = (waiters: readonly QueueEntry[]): string => {
    const queue = [{ lockId, queuedAt }, ...waiters].sort(arrivalOrder);
    return `${queue.findIndex((entry) => entry.lockId === lockId) + 1}/${queue.length}`;
  };

  let announced = false;
  let nextNotice = SNAPSHOT_LOCK_NOTICE_MS;
  for (let first = true; ; first = false) {
    if (!first) {
      current = walk();
      if (current.kind === "unavailable") return finish(unavailable(current.reason));
    }
    const holder = holderOf(current);
    const state: SnapshotLockStepInput["current"] =
      current.generation === 0
        ? null
        : {
            generation: current.generation,
            state: holder === null ? "free" : classifyRecord(holder),
          };

    // 待っている者 (手順書 §3.1 の右の列、本体 §6)。
    let names: string[];
    try {
      names = io.readdir(at("queue"));
    } catch (error) {
      return finish(unavailable(errorCode(error) ?? "UNKNOWN"));
    }
    const waiters: SnapshotLockStepInput["waiters"] = [];
    for (const name of names) {
      if (!name.endsWith(".json") || name === `${lockId}.json`) continue;
      const path = at(join("queue", name));
      const result = read(path);
      if (result.kind === "absent") continue;
      if (result.kind === "unavailable") return finish(unavailable(result.reason));
      if (classifyRecord(result.record) === "stale") {
        ignore(() => io.unlink(path));
        continue;
      }
      waiters.push({
        lockId: result.record.lockId,
        queuedAt: result.record.queuedAt,
        state: "live",
      });
    }

    const waitedMs = deps.now() - startedMs;
    const step = deps.decide({
      self: { lockId, queuedAt },
      current: state,
      waiters,
      waitedMs,
      maxWaitMs: options.maxWaitMs,
    });

    if (step.action === "attempt") {
      const generation = step.generation;
      try {
        io.writeFile(tmpPath, JSON.stringify(recordOf(generation)));
      } catch (error) {
        ignore(() => io.unlink(tmpPath));
        return finish(unavailable(errorCode(error) ?? "UNKNOWN"));
      }
      let linkError: unknown = null;
      try {
        io.link(tmpPath, at(`gen-${generation}.json`));
      } catch (error) {
        linkError = error ?? new Error("link failed");
      }
      ignore(() => io.unlink(tmpPath));
      if (linkError !== null) {
        const code = errorCode(linkError);
        if (code !== "EEXIST") return finish(unavailable(code ?? "UNKNOWN"));
        // 他者が先に作った番号。読まずに先の番号を試さず、その番号から walk を続ける (I3)。
        if (generation > known) known = generation;
        continue;
      }
      // 手順 5: holder になったら自分の queue entry を消し、hint を書く (どちらも失敗しても続ける)。
      if (published) ignore(() => io.unlink(queuePath));
      published = false;
      const hintTmp = at(join("tmp", `${lockId}.hint`));
      ignore(() => {
        io.writeFile(hintTmp, String(generation));
        io.rename(hintTmp, at("hint"));
      });
      deps.write(
        `snapshot-lock: acquired generation=${generation} waited_ms=${deps.now() - startedMs} lock=${lockDir}`,
      );
      return {
        kind: "acquired",
        lockId,
        generation,
        release: () => releaseSnapshotLock(lockDir, lockId, generation, deps),
      };
    }

    if (step.action === "give_up") return finish({ kind: "busy", holder, waitedMs, lockDir });

    if (!announced) {
      announced = true;
      deps.write(
        `snapshot-lock: waiting position=${positionOf(waiters)} holder_pid=${holder?.runner.pid ?? ""} lock=${lockDir}`,
      );
    }
    deps.sleep(SNAPSHOT_LOCK_POLL_MS);
    const waitedAfter = deps.now() - startedMs;
    if (waitedAfter >= nextNotice) {
      deps.write(
        `snapshot-lock: still-waiting waited_ms=${waitedAfter} position=${positionOf(waiters)}`,
      );
      while (nextNotice <= waitedAfter) nextNotice += SNAPSHOT_LOCK_NOTICE_MS;
    }
  }
}

function releaseSnapshotLock(
  lockDir: string,
  lockId: string,
  generation: number,
  deps: SnapshotLockDeps,
): void {
  const { io } = deps;
  const tmp = join(lockDir, "tmp", `${lockId}.released`);
  let failure: string | null = null;
  try {
    io.writeFile(tmp, "");
    try {
      io.link(tmp, join(lockDir, `released-${generation}`));
    } catch (error) {
      const code = errorCode(error);
      if (code !== "EEXIST") failure = code ?? "UNKNOWN";
    }
  } catch (error) {
    failure = errorCode(error) ?? "UNKNOWN";
  }
  try {
    io.unlink(tmp);
  } catch {
    // tmp の片付けの失敗は無視する。
  }
  if (failure !== null)
    deps.write(
      `snapshot-lock: release-failed reason=${failure} generation=${generation} lock=${lockDir}`,
    );
}

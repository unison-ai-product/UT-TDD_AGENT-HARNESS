// snapshot runner の同時実行の排他 (issue #1665) の公開の入口。
// 契約: docs/design/harness/L6-function-design/snapshot-runner-lock.md と
// snapshot-runner-lock-protocol.md (以下「手順書」)。
// 判定は純関数が持ち (I9)、ファイル操作と process の観測は deps で注入する。
// 型と定数は snapshot-runner-lock-model.ts、lock dir の読み書きは snapshot-runner-lock-store.ts にある。

import { randomUUID } from "node:crypto";
import {
  arrivalOrder,
  type ClaimState,
  isNonEmptyString,
  type Presence,
  type ProcessObservation,
  type QueueEntry,
  SNAPSHOT_LOCK_NOTICE_MS,
  SNAPSHOT_LOCK_POLL_MS,
  type SnapshotLockAcquisition,
  type SnapshotLockDeps,
  type SnapshotLockMode,
  type SnapshotLockModeInput,
  type SnapshotLockOptions,
  type SnapshotLockRead,
  type SnapshotLockReadResult,
  type SnapshotLockRecord,
  type SnapshotLockStep,
  type SnapshotLockStepInput,
} from "./snapshot-runner-lock-model.ts";
import { SnapshotLockStore, type WalkResult } from "./snapshot-runner-lock-store.ts";

export type {
  ClaimState,
  Presence,
  ProcessIdentity,
  ProcessObservation,
  SnapshotLockAcquisition,
  SnapshotLockDeps,
  SnapshotLockIo,
  SnapshotLockMode,
  SnapshotLockModeInput,
  SnapshotLockOptions,
  SnapshotLockRead,
  SnapshotLockReadResult,
  SnapshotLockRecord,
  SnapshotLockStep,
  SnapshotLockStepInput,
} from "./snapshot-runner-lock-model.ts";
export {
  identityProbeDue,
  SNAPSHOT_LOCK_DIR_NAME,
  SNAPSHOT_LOCK_IDENTITY_PROBE_MS,
  SNAPSHOT_LOCK_NOTICE_MS,
  SNAPSHOT_LOCK_POLL_MS,
  snapshotLockDir,
} from "./snapshot-runner-lock-model.ts";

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

export function snapshotStageEnv(
  env: NodeJS.ProcessEnv,
  acquisition: SnapshotLockAcquisition,
): NodeJS.ProcessEnv {
  if (acquisition.kind !== "acquired") return { ...env };
  return { ...env, UT_TDD_SNAPSHOT_LOCK_TOKEN: acquisition.lockId };
}

// ---- 取得と解放の手順 (手順書 §2) ----

const holderOf = (walked: WalkResult): SnapshotLockRecord | null =>
  walked.kind === "ok" && walked.generation > 0 && !walked.released ? walked.record : null;

/** 現在の世代を読んだ後の mode の判定 (本体 §8)。lock dir に書かず、identity の port を呼ばない (I5)。 */
function resolveAfterRead(
  current: Extract<WalkResult, { kind: "ok" }>,
  options: SnapshotLockOptions,
  deps: SnapshotLockDeps,
): SnapshotLockAcquisition | null {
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
  return null;
}

function positionOf(self: QueueEntry, waiters: readonly QueueEntry[]): string {
  const queue = [self, ...waiters].sort(arrivalOrder);
  return `${queue.findIndex((entry) => entry.lockId === self.lockId) + 1}/${queue.length}`;
}

/** 手順 1: 自分の identity (I4)。startToken が文字列で得られなければ null (何も書かない)。 */
function selfClaim(options: SnapshotLockOptions, deps: SnapshotLockDeps) {
  const selfPid = options.pid ?? process.pid;
  const identity = deps.observeIdentity(selfPid);
  if (identity === null || identity === "query_failed" || !isNonEmptyString(identity.startToken))
    return null;
  const startToken = identity.startToken;
  const startedMs = deps.now();
  const self: QueueEntry = { lockId: randomUUID(), queuedAt: new Date(startedMs).toISOString() };
  const recordOf = <G extends number | null>(generation: G) => ({
    schema: 1 as const,
    lockId: self.lockId,
    runner: { pid: selfPid, startToken },
    repoRoot: options.repoRoot,
    queuedAt: self.queuedAt,
    generation,
    acquiredAt: generation === null ? null : new Date(deps.now()).toISOString(),
  });
  return { self, startedMs, recordOf };
}

export function acquireSnapshotLock(
  options: SnapshotLockOptions,
  deps: SnapshotLockDeps,
): SnapshotLockAcquisition {
  const store = new SnapshotLockStore(options.tmpRoot, deps);
  const lockDir = store.lockDir;
  const unavailable = (reason: string): SnapshotLockAcquisition => ({
    kind: "unavailable",
    reason,
    lockDir,
  });
  if (deps.resolveMode({ env: options.env, current: null, currentPresence: null }) === "skip_ci") {
    deps.write("snapshot-lock: skipped reason=ci");
    return { kind: "skipped_ci" };
  }
  let current = store.walk();
  if (current.kind === "unavailable") return unavailable(current.reason);
  const early = resolveAfterRead(current, options, deps);
  if (early !== null) return early;

  const claim = selfClaim(options, deps);
  if (claim === null) return unavailable("identity_unavailable");
  const { self, startedMs, recordOf } = claim;
  const prepared = store.prepare();
  if (!prepared.ok) return unavailable(prepared.reason);

  // 手順 2: 待つ場合は queue entry を公開する。
  let queuePath: string | null = null;
  if (options.maxWaitMs > 0) {
    const published = store.publishQueue(recordOf(null));
    if (!published.ok) return unavailable(published.reason);
    queuePath = published.value;
  }
  const dropQueue = (): void => {
    const path = queuePath;
    queuePath = null;
    if (path !== null) store.ignore(() => deps.io.unlink(path));
  };
  const finish = (result: SnapshotLockAcquisition): SnapshotLockAcquisition => {
    dropQueue();
    return result;
  };

  let announced = false;
  let nextNotice = SNAPSHOT_LOCK_NOTICE_MS;
  for (let first = true; ; first = false) {
    if (!first) current = store.walk();
    if (current.kind === "unavailable") return finish(unavailable(current.reason));
    const holder = holderOf(current);
    const state: SnapshotLockStepInput["current"] =
      current.generation === 0
        ? null
        : {
            generation: current.generation,
            state: holder === null ? "free" : store.classify(holder),
          };
    const waiters = store.waiters(self.lockId);
    if (!waiters.ok) return finish(unavailable(waiters.reason));
    const waitedMs = deps.now() - startedMs;
    const step = deps.decide({
      self,
      current: state,
      waiters: waiters.value,
      waitedMs,
      maxWaitMs: options.maxWaitMs,
    });

    if (step.action === "attempt") {
      const attempted = store.attempt(recordOf(step.generation));
      if (attempted.kind === "unavailable") return finish(unavailable(attempted.reason));
      if (attempted.kind === "taken") {
        // 他者が先に作った番号。読まずに先の番号を試さず、その番号から walk を続ける (I3)。
        store.markTaken(step.generation);
        continue;
      }
      // 手順 5: holder になったら自分の queue entry を消し、hint を書く (どちらも失敗しても続ける)。
      dropQueue();
      const generation = step.generation;
      store.writeHint(self.lockId, generation);
      deps.write(
        `snapshot-lock: acquired generation=${generation} waited_ms=${deps.now() - startedMs} lock=${lockDir}`,
      );
      return {
        kind: "acquired",
        lockId: self.lockId,
        generation,
        release: () => store.release({ lockId: self.lockId, generation }),
      };
    }
    if (step.action === "give_up") return finish({ kind: "busy", holder, waitedMs, lockDir });

    if (!announced) {
      announced = true;
      deps.write(
        `snapshot-lock: waiting position=${positionOf(self, waiters.value)} holder_pid=${holder?.runner.pid ?? ""} lock=${lockDir}`,
      );
    }
    deps.sleep(SNAPSHOT_LOCK_POLL_MS);
    const waitedAfter = deps.now() - startedMs;
    if (waitedAfter >= nextNotice) {
      deps.write(
        `snapshot-lock: still-waiting waited_ms=${waitedAfter} position=${positionOf(self, waiters.value)}`,
      );
      while (nextNotice <= waitedAfter) nextNotice += SNAPSHOT_LOCK_NOTICE_MS;
    }
  }
}

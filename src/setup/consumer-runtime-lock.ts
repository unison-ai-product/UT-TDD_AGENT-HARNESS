import { chmodSync, existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  acquireDirectoryLock,
  DirectoryLockBusyError,
  releaseDirectoryLock,
} from "../shared/directory-lock.ts";
import { readPointer, removeRuntimeCandidate } from "./consumer-runtime-filesystem.ts";

const LOCK_BUSY = "consumer_runtime_lock_busy";

/** runtime へ何も書く前の失敗。写しへ戻すと、並んで完了した別の setup の file を消す。 */
export class ConsumerRuntimeUntouchedError extends Error {}

export function isConsumerRuntimeUntouched(error: unknown): boolean {
  return (
    error instanceof Error &&
    [error, error.cause].some((value) => value instanceof ConsumerRuntimeUntouchedError)
  );
}

/** `afterAcquire` が失敗したら、呼び出し側は lock を持ったと知らないまま終わるので、ここで外す。 */
export function acquireConsumerRuntimeLock(path: string, afterAcquire: () => void): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    acquireDirectoryLock(path);
  } catch (error) {
    const reason =
      error instanceof DirectoryLockBusyError
        ? `${LOCK_BUSY}: ${error.message}`
        : "consumer_runtime_permission";
    throw new ConsumerRuntimeUntouchedError(reason, { cause: error });
  }
  try {
    afterAcquire();
  } catch (error) {
    const cleanupError = releaseConsumerRuntimeLock(path);
    if (cleanupError !== undefined)
      throw new AggregateError([error, cleanupError], "consumer_runtime_indeterminate");
    throw error;
  }
}

/** 2 回まで消す。残ったときだけ、その原因を返す。 */
export function releaseConsumerRuntimeLock(
  path: string,
  removeLock: (path: string) => void = releaseDirectoryLock,
): unknown {
  let cleanupError: unknown;
  for (let attempt = 0; attempt < 2 && existsSync(path); attempt += 1) {
    try {
      removeLock(path);
    } catch (error) {
      cleanupError = error;
    }
  }
  if (!existsSync(path)) return undefined;
  return cleanupError ?? new Error("consumer_runtime_lock_cleanup_incomplete");
}

/**
 * 強制終了した同じ操作の残骸を片付ける。lock を持っている間だけ呼ぶ。
 * pointer が指していない書きかけと一時 file だけを消し、公開済みの bundle には触れない。
 */
export function clearInterruptedRuntimeOperation(input: {
  readonly identity: {
    readonly runtime_root: string;
    readonly generation_id: string;
    readonly operation_id: string;
  };
  readonly stagePath: string;
  readonly bundlePath: string;
  readonly pointerPath: string;
  readonly pointerTempPath: string;
  readonly ensureContained: (root: string, path: string) => void;
}): void {
  const { runtime_root: root, generation_id, operation_id } = input.identity;
  const schemaTempPath = join(root, "record-schema", `.${generation_id}-${operation_id}.tmp`);
  const pointer = readPointer(input.pointerPath);
  const activeBundle = pointer?.bytes.includes(JSON.stringify(input.bundlePath)) === true;
  for (const path of activeBundle ? [input.stagePath] : [input.stagePath, input.bundlePath]) {
    if (!lstatSync(path, { throwIfNoEntry: false })) continue;
    input.ensureContained(root, path);
    removeRuntimeCandidate(path);
  }
  for (const path of [input.pointerTempPath, schemaTempPath]) {
    if (!lstatSync(path, { throwIfNoEntry: false })) continue;
    input.ensureContained(root, path);
    rmSync(path);
  }
  // Windows の置き換えは、直前に旧 pointer を書き込み可能にする。そこで落ちると mode が戻らない。
  if (pointer && pointer.mode !== 0o444) chmodSync(input.pointerPath, 0o444);
}

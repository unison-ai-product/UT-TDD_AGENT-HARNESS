import { join } from "node:path";
import {
  acquireDirectoryLock,
  DirectoryLockBusyError,
  releaseDirectoryLock,
} from "../shared/directory-lock.ts";

const WAIT_LIMIT_MS = 2_000;
const RETRY_MS = 10;

/** Windows は、消えかけの directory への操作を権限の error で返す。 */
const TRANSIENT_CODES = new Set(["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"]);

function isRetryable(error: unknown): boolean {
  if (error instanceof DirectoryLockBusyError) return true;
  return TRANSIENT_CODES.has((error as NodeJS.ErrnoException | undefined)?.code ?? "");
}

function retryUntilDeadline(operation: () => void): void {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  for (;;) {
    try {
      operation();
      return;
    } catch (error) {
      if (!isRetryable(error) || Date.now() >= deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RETRY_MS);
    }
  }
}

/** 受信の登録を root ごとに 1 つずつ行う。順番が来なければ `run` を呼ばず `busy` を返す。 */
export function withClaudeWakeActivationLock<T>(root: string, run: () => T, busy: T): T {
  const path = join(root, "activation.lock");
  try {
    retryUntilDeadline(() => acquireDirectoryLock(path));
  } catch (error) {
    if (error instanceof DirectoryLockBusyError) return busy;
    throw error;
  }
  try {
    return run();
  } finally {
    retryUntilDeadline(() => releaseDirectoryLock(path));
  }
}

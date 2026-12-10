import type { MakeDirectoryOptions } from "node:fs";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  statSync,
} from "node:fs";

export const WIN32_TOLERATED_DIRECTORY_FSYNC_CODES = ["EPERM"] as const;

export interface DirectoryFsyncDeps {
  readonly platform: NodeJS.Platform;
  readonly open?: typeof openSync;
  readonly fsync?: typeof fsyncSync;
  readonly close?: typeof closeSync;
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

export function fsyncDirectory(
  path: string,
  deps: DirectoryFsyncDeps = { platform: process.platform },
  purpose: "publish" | "delete" = "publish",
): void {
  const open = deps.open ?? openSync;
  const fsync = deps.fsync ?? fsyncSync;
  const close = deps.close ?? closeSync;
  const fd = open(path, "r");
  try {
    fsync(fd);
  } catch (error) {
    if (
      purpose !== "publish" ||
      deps.platform !== "win32" ||
      !WIN32_TOLERATED_DIRECTORY_FSYNC_CODES.includes(errorCode(error) as "EPERM")
    )
      throw error;
  } finally {
    close(fd);
  }
}

export function fsyncRenamedFile(
  path: string,
  deps: DirectoryFsyncDeps = { platform: process.platform },
): void {
  if (deps.platform !== "win32") return;
  const fd = (deps.open ?? openSync)(path, "r+");
  try {
    (deps.fsync ?? fsyncSync)(fd);
  } finally {
    (deps.close ?? closeSync)(fd);
  }
}

export function ensureDir(path: string, options?: MakeDirectoryOptions): void {
  try {
    mkdirSync(path, options);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== "EEXIST") throw err;
    if (!existsSync(path)) throw err;
    if (!statSync(path).isDirectory()) throw err;
  }
}

export function pathExistsNoFollow(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

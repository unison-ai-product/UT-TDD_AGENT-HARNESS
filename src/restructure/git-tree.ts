import { spawnSync } from "node:child_process";

/** 再編ツール (#2196) が使う git の読み取り・書き込みの最小 helper。失敗は例外にする (fail-close)。 */
export function git(cwd: string, args: readonly string[], input?: Buffer | string): Buffer {
  const result = spawnSync(
    "git",
    ["-c", "core.autocrlf=false", "-c", "core.quotepath=false", ...args],
    {
      cwd,
      input,
      windowsHide: true,
      maxBuffer: 1024 * 1024 * 1024,
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed (${result.status}): ${result.stderr.toString("utf8").trim()}`,
    );
  }
  return result.stdout;
}

export function gitText(cwd: string, args: readonly string[]): string {
  return git(cwd, args).toString("utf8").trim();
}

/** `<commit>:<path>` の object 種別。存在しなければ null。 */
export function objectType(cwd: string, commit: string, path: string): "blob" | "tree" | null {
  const result = spawnSync("git", ["cat-file", "-t", `${commit}:${path}`], {
    cwd,
    windowsHide: true,
  });
  if (result.status !== 0) return null;
  const type = result.stdout.toString("utf8").trim();
  return type === "blob" || type === "tree" ? type : null;
}

export function commitExists(cwd: string, commit: string): boolean {
  const result = spawnSync("git", ["cat-file", "-e", `${commit}^{commit}`], {
    cwd,
    windowsHide: true,
  });
  return result.status === 0;
}

/** commit の tracked file を path 順で列挙する (submodule の gitlink は除く)。symlink は mode で区別する。 */
export function listTreeFiles(cwd: string, commit: string): { path: string; symlink: boolean }[] {
  const out = git(cwd, ["ls-tree", "-r", "-z", "--full-tree", commit]).toString("utf8");
  const files: { path: string; symlink: boolean }[] = [];
  for (const record of out.split("\0")) {
    if (!record) continue;
    const tab = record.indexOf("\t");
    const [mode, type] = record.slice(0, tab).split(" ");
    if (type === "blob") files.push({ path: record.slice(tab + 1), symlink: mode === "120000" });
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** `git cat-file --batch` で commit 上の blob をまとめて読む。 */
export function readBlobs(
  cwd: string,
  commit: string,
  paths: readonly string[],
): Map<string, Buffer> {
  const blobs = new Map<string, Buffer>();
  if (paths.length === 0) return blobs;
  const out = git(
    cwd,
    ["cat-file", "--batch"],
    `${paths.map((path) => `${commit}:${path}`).join("\n")}\n`,
  );
  let offset = 0;
  for (const path of paths) {
    const headerEnd = out.indexOf(10, offset);
    const header = out.subarray(offset, headerEnd).toString("utf8");
    const match = /^[0-9a-f]+ blob (\d+)$/.exec(header);
    if (!match) throw new Error(`cannot read blob ${commit}:${path}: ${header}`);
    const size = Number(match[1]);
    blobs.set(path, out.subarray(headerEnd + 1, headerEnd + 1 + size));
    offset = headerEnd + 1 + size + 1;
  }
  return blobs;
}

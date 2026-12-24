import { chmodSync, existsSync, lstatSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { removeTestTree } from "./temp-tree.ts";

function assertFixtureTree(root: string): void {
  const visit = (path: string): void => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      // Do not follow a symlink/junction while checking our owned tree. `rmSync` unlinks it as
      // an entry; it never recursively traverses the target.
      if (lstatSync(child).isSymbolicLink()) continue;
      if (entry.isDirectory()) visit(child);
    }
  };
  visit(root);
}

function makeFixtureDirectoriesWritable(root: string): void {
  if (process.platform === "win32") return;
  const visit = (path: string): void => {
    const info = lstatSync(path);
    if (info.isSymbolicLink() || !info.isDirectory()) return;
    chmodSync(path, info.mode | 0o700);
    for (const entry of readdirSync(path, { withFileTypes: true }))
      if (entry.isDirectory()) visit(join(path, entry.name));
  };
  visit(root);
}

export function removeCanaryFixtureTree(root: string): void {
  const target = resolve(root);
  const relativeRoot = relative(resolve(tmpdir()), target);
  if (
    !relativeRoot ||
    relativeRoot === ".." ||
    relativeRoot.startsWith(`..${sep}`) ||
    dirname(relativeRoot) !== "." ||
    !basename(relativeRoot).startsWith("ut-tdd-packcanary-pr1-")
  )
    throw new Error("canary fixture cleanup target is outside its owned temporary root");
  assertFixtureTree(target);
  makeFixtureDirectoriesWritable(target);
  removeTestTree(target);
}

export function removeCanaryFixtureChild(root: string, child: string): void {
  const base = resolve(root);
  const target = resolve(child);
  if (dirname(target) !== base) throw new Error("canary cleanup child escapes its test root");
  if (existsSync(target)) {
    assertFixtureTree(target);
    makeFixtureDirectoriesWritable(target);
    removeTestTree(target);
  }
}

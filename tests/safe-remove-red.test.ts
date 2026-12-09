import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

// #661: 再帰削除が junction / symlink を辿ってリンク先を消す事故の再発防止 (Red)。
// src/runtime/safe-remove.ts は実装 PR で追加する。それまで module 不在で失敗する (it.fails)。
interface LinkOps {
  lstatIsLink: (path: string) => boolean;
  unlinkLink: (path: string) => void;
  listChildren: (path: string) => string[];
}
type Detach = (target: string, ops?: LinkOps) => void;

async function loadDetach(): Promise<Detach> {
  const executionRoot = process.env.UT_TDD_TEST_EXECUTION_ROOT;
  if (!executionRoot) throw new Error("The test execution snapshot is required");
  const path = join(executionRoot, "src", "runtime", "safe-remove.ts");
  if (!existsSync(path)) throw new Error("safe-remove module is absent");
  const mod = (await import(pathToFileURL(path).href)) as { detachLinksBeforeRemove: Detach };
  return mod.detachLinksBeforeRemove;
}

const created: string[] = [];
afterEach(() => {
  for (const d of created.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fixture(): { victim: string; dir: string; sentinel: string } {
  const victim = mkdtempSync(join(tmpdir(), "ut-safeRm-victim-"));
  const dir = mkdtempSync(join(tmpdir(), "ut-safeRm-dir-"));
  created.push(dir, victim);
  const sentinel = join(victim, "keep.txt");
  writeFileSync(sentinel, "keep");
  writeFileSync(join(dir, "own.txt"), "own");
  return { victim, dir, sentinel };
}

describe("detachLinksBeforeRemove (Red)", () => {
  it.fails("U-SAFERM-001 直下の node_modules junction だけを外し、リンク先は残す", async () => {
    const detach = await loadDetach();
    const { victim, dir, sentinel } = fixture();
    const link = join(dir, "node_modules");
    symlinkSync(victim, link, "junction");
    detach(dir);
    // detach 直後 (再帰削除の前) にリンク自体が外れ、リンク先と中身が残っていること。
    // ここで検査しないと、直下リンクを外さない変異体でも後続の rmSync がリンクだけを消して通ってしまう。
    expect(() => lstatSync(link)).toThrow(/ENOENT/);
    expect(existsSync(sentinel)).toBe(true);
    expect(existsSync(join(dir, "own.txt"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(sentinel)).toBe(true);
  });

  it.fails("U-SAFERM-002 対象そのものがリンクなら、リンクだけを外す", async () => {
    const detach = await loadDetach();
    const { victim, sentinel } = fixture();
    const link = join(tmpdir(), `ut-safeRm-link-${process.pid}`);
    created.push(link);
    symlinkSync(victim, link, "junction");
    detach(link);
    expect(existsSync(link)).toBe(false);
    expect(existsSync(sentinel)).toBe(true);
  });

  it.fails("U-SAFERM-003 通常ディレクトリの実体と無い対象には何もしない", async () => {
    const detach = await loadDetach();
    const { dir } = fixture();
    mkdirSync(join(dir, "node_modules"));
    detach(dir);
    expect(existsSync(join(dir, "node_modules"))).toBe(true);
    expect(() => detach(join(dir, "missing"))).not.toThrow();
  });

  it.fails("U-SAFERM-004 リンクを外せないときは例外で拒否する", async () => {
    const detach = await loadDetach();
    const ops: LinkOps = {
      lstatIsLink: () => true,
      unlinkLink: () => {
        throw new Error("EPERM");
      },
      listChildren: () => [],
    };
    expect(() => detach("x", ops)).toThrow(/safe_remove_unlink_failed/);
  });

  it.fails("U-SAFERM-005 外した後もリンクが残るなら例外で拒否する", async () => {
    const detach = await loadDetach();
    const ops: LinkOps = { lstatIsLink: () => true, unlinkLink: () => {}, listChildren: () => [] };
    expect(() => detach("x", ops)).toThrow(/safe_remove_link_remains/);
  });

  it.fails("U-SAFERM-006 子の列挙に失敗したら (ENOTDIR 以外) 例外で拒否する", async () => {
    const detach = await loadDetach();
    const ops: LinkOps = {
      lstatIsLink: () => false,
      unlinkLink: () => {},
      listChildren: () => {
        throw Object.assign(new Error("denied"), { code: "EACCES" });
      },
    };
    expect(() => detach("x", ops)).toThrow(/safe_remove_inspect_failed/);
    const notDir: LinkOps = {
      ...ops,
      listChildren: () => {
        throw Object.assign(new Error("nd"), { code: "ENOTDIR" });
      },
    };
    expect(() => detach("x", notDir)).not.toThrow();
  });
});

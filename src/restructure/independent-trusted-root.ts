import { realpathSync } from "node:fs";
import { gitText, sha256Hex } from "./independent-check-inputs.ts";

export interface RootBinding {
  ok: boolean;
  /** 区切りを `/` に正規化した canonical root。 */
  canonical?: string;
  /** canonical root の UTF-8 bytes の SHA-256。絶対 path 自体は証跡に出さない。 */
  digest?: string;
}

function canonicalize(path: string): string {
  const realpath = process.platform === "win32" ? realpathSync.native : realpathSync;
  const slashed = realpath(path).replaceAll("\\", "/");
  return slashed.length > 1 && !/^[A-Za-z]:\/$/.test(slashed)
    ? slashed.replace(/\/+$/, "")
    : slashed;
}

/**
 * trusted root が exact head の checkout であることを `git -C <root>` で確かめる。
 * toplevel・HEAD commit・HEAD tree のどれかが入力と違えば ok=false (絶対 path は正規化しない)。
 */
export function bindTrustedRoot(path: string, head: string, headTree: string): RootBinding {
  try {
    const top = gitText(path, ["rev-parse", "--show-toplevel"]);
    if (!top) return { ok: false };
    const canonical = canonicalize(top);
    const digest = sha256Hex(canonical);
    const commit = gitText(path, ["rev-parse", "HEAD"]);
    const tree = gitText(path, ["rev-parse", "HEAD^{tree}"]);
    const ok = canonicalize(path) === canonical && commit === head && tree === headTree;
    return { ok, canonical, digest };
  } catch {
    return { ok: false };
  }
}

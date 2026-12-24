import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isHarnessSourceCheckout } from "../git/hooks-path.ts";
import { dualRootDirs, listDualRootDocPaths, placedDocId } from "../shared/dual-root-docs.ts";
import { logicalDocPath, logicalName } from "../shared/logical-scan.ts";
import { pathAtCommit } from "../shared/path-at-commit.ts";
import { boundedGit, mergeBaseCommit, showAtCommit } from "./bounded-git.ts";
import { checkDesignDocOwners, countOwners, type DesignDocOwnerDoc } from "./design-doc-owner.ts";

export const DESIGN_DOC_OWNER_BASELINE_PATH = "dev/docs/governance/design-doc-owner-baseline.json";
const ROOTS = ["docs/design", "docs/test-design"] as const;

/** 旧配置と #2237 の新配置 (dev/docs/...) の両 root を読む。文書 ID で重複を除く。 */
export function loadDesignDocOwnerDocs(repoRoot: string): DesignDocOwnerDoc[] {
  const paths = listDualRootDocPaths(repoRoot, ROOTS, /\.md$/);
  return paths.sort().map((path) => ({ path, text: readFileSync(join(repoRoot, path), "utf8") }));
}

export function loadDesignDocOwnerBaseline(repoRoot: string): string[] {
  return parseBaseline(
    readFileSync(join(repoRoot, logicalDocPath(repoRoot, DESIGN_DOC_OWNER_BASELINE_PATH)), "utf8"),
  );
}

function parseBaseline(text: string): string[] {
  const raw = JSON.parse(text);
  if (!Array.isArray(raw?.grandfathered)) throw new Error("grandfathered must be an array");
  return raw.grandfathered.map(String);
}

/** 比較元の commit での一覧の path。導入先は論理名だけ、本体は移動の前後のどちらでも引く。 */
function baselinePathAt(repoRoot: string, commit: string): string {
  const name = logicalName(DESIGN_DOC_OWNER_BASELINE_PATH);
  if (!isHarnessSourceCheckout(repoRoot)) return name;
  const git = (args: readonly string[]): string => {
    const out = boundedGit(repoRoot, args, "ls_tree_owner_baseline");
    if (out === null) throw new Error("previous baseline unreadable");
    return out;
  };
  return pathAtCommit(git, commit, name) ?? name;
}

export interface DesignDocOwnerBase {
  previous: string[] | null;
  baseTreeDocs: string[];
  /** 一覧にある文書のうち、merge-base で既に owner があったもの (変わった文書だけを読む)。 */
  ownedAtBase?: string[];
}

/** merge-base から変わった一覧の文書のうち、merge-base で owner があったもの。読めなければ throw。 */
function loadOwnedAtBase(repoRoot: string, commit: string, listed: readonly string[]): string[] {
  const roots = ROOTS.flatMap((root) => dualRootDirs(root));
  const output = boundedGit(
    repoRoot,
    ["diff", "--no-renames", "--name-only", "-z", commit, "--", ...roots],
    "diff_owner",
  );
  if (output === null) throw new Error("changed design docs unreadable");
  const ids = new Set(listed.map(placedDocId));
  return output.split("\0").filter((path) => {
    if (path === "" || !ids.has(placedDocId(path))) return false;
    const text = showAtCommit(repoRoot, commit, path);
    if (text === null) throw new Error("base design doc unreadable");
    return text !== "absent" && countOwners(text).count > 0;
  });
}

/** 比較元の一覧 (導入 PR は null) と merge-base の tree の設計文書。読めなければ throw (fail-close)。 */
export function loadDesignDocOwnerBase(repoRoot: string): DesignDocOwnerBase {
  const commit = mergeBaseCommit(repoRoot);
  if (commit === null) throw new Error("merge-base unresolved");
  const text = showAtCommit(repoRoot, commit, baselinePathAt(repoRoot, commit));
  if (text === null) throw new Error("previous baseline unreadable");
  const tree = boundedGit(
    repoRoot,
    ["ls-tree", "-r", "--name-only", commit, "--", ...ROOTS.flatMap((root) => dualRootDirs(root))],
    "ls_tree_owner",
  );
  if (tree === null) throw new Error("merge-base tree unreadable");
  const baseTreeDocs = tree.split("\n").filter((p) => p.endsWith(".md"));
  const previous = text === "absent" ? null : parseBaseline(text);
  return { previous, baseTreeDocs, ownedAtBase: loadOwnedAtBase(repoRoot, commit, previous ?? []) };
}

export function checkDesignDocOwnerRepo(
  repoRoot: string,
  loadBase: (root: string) => DesignDocOwnerBase = loadDesignDocOwnerBase,
): { messages: string[]; ok: boolean } {
  let grandfathered: string[];
  try {
    grandfathered = loadDesignDocOwnerBaseline(repoRoot);
  } catch {
    return { messages: ["design-doc-owner - violation: baseline could not be read"], ok: false };
  }
  let base: DesignDocOwnerBase;
  try {
    base = loadBase(repoRoot);
  } catch {
    return {
      messages: ["design-doc-owner - violation: previous baseline could not be read"],
      ok: false,
    };
  }
  try {
    const r = checkDesignDocOwners({
      docs: loadDesignDocOwnerDocs(repoRoot),
      config: {
        grandfathered,
        previousGrandfathered: base.previous,
        baseTreeDocs: base.baseTreeDocs,
        ownedAtBase: base.ownedAtBase,
      },
    });
    if (r.ok) return { messages: ["design-doc-owner - ok: owner は 1 名 (猶予を除く)"], ok: true };
    return {
      messages: r.findings.map((f) => `design-doc-owner - violation: ${f.code} ${f.path}`),
      ok: false,
    };
  } catch {
    return { messages: ["design-doc-owner - violation: design docs could not be read"], ok: false };
  }
}

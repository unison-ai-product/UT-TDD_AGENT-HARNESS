import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkDesignDocOwners, type DesignDocOwnerDoc } from "./design-doc-owner.ts";
import { mergeBaseCommit, showAtCommit } from "./doc-split-inputs.ts";

export const DESIGN_DOC_OWNER_BASELINE_PATH = "docs/governance/design-doc-owner-baseline.json";
const ROOTS = ["docs/design", "docs/test-design"] as const;

function collect(repoRoot: string, rel: string, out: string[]): void {
  for (const e of readdirSync(join(repoRoot, rel), { withFileTypes: true })) {
    const child = `${rel}/${e.name}`;
    if (e.isDirectory()) collect(repoRoot, child, out);
    else if (e.name.endsWith(".md")) out.push(child);
  }
}

export function loadDesignDocOwnerDocs(repoRoot: string): DesignDocOwnerDoc[] {
  const paths: string[] = [];
  for (const root of ROOTS) if (existsSync(join(repoRoot, root))) collect(repoRoot, root, paths);
  return paths.sort().map((path) => ({ path, text: readFileSync(join(repoRoot, path), "utf8") }));
}

export function loadDesignDocOwnerBaseline(repoRoot: string): string[] {
  return parseBaseline(readFileSync(join(repoRoot, DESIGN_DOC_OWNER_BASELINE_PATH), "utf8"));
}

function parseBaseline(text: string): string[] {
  const raw = JSON.parse(text);
  if (!Array.isArray(raw?.grandfathered)) throw new Error("grandfathered must be an array");
  return raw.grandfathered.map(String);
}

/** 比較元の一覧。導入 PR (file が無い) は null、読めなければ throw (fail-close)。 */
export function loadPreviousDesignDocOwnerBaseline(repoRoot: string): string[] | null {
  const commit = mergeBaseCommit(repoRoot);
  if (commit === null) throw new Error("merge-base unresolved");
  const text = showAtCommit(repoRoot, commit, DESIGN_DOC_OWNER_BASELINE_PATH);
  if (text === null) throw new Error("previous baseline unreadable");
  return text === "absent" ? null : parseBaseline(text);
}

export function checkDesignDocOwnerRepo(
  repoRoot: string,
  loadPrevious: (root: string) => string[] | null = loadPreviousDesignDocOwnerBaseline,
): { messages: string[]; ok: boolean } {
  let grandfathered: string[];
  try {
    grandfathered = loadDesignDocOwnerBaseline(repoRoot);
  } catch {
    return { messages: ["design-doc-owner - violation: baseline could not be read"], ok: false };
  }
  let previousGrandfathered: string[] | null;
  try {
    previousGrandfathered = loadPrevious(repoRoot);
  } catch {
    return {
      messages: ["design-doc-owner - violation: previous baseline could not be read"],
      ok: false,
    };
  }
  try {
    const r = checkDesignDocOwners({
      docs: loadDesignDocOwnerDocs(repoRoot),
      config: { grandfathered, previousGrandfathered },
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

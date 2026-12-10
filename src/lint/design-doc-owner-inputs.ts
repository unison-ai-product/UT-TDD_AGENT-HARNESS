import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkDesignDocOwners,
  DEFAULT_EXEMPT_LAYERS,
  type DesignDocOwnerDoc,
} from "./design-doc-owner.ts";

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
  const raw = JSON.parse(readFileSync(join(repoRoot, DESIGN_DOC_OWNER_BASELINE_PATH), "utf8"));
  if (!Array.isArray(raw?.grandfathered)) throw new Error("grandfathered must be an array");
  return raw.grandfathered.map(String);
}

export function checkDesignDocOwnerRepo(repoRoot: string): { messages: string[]; ok: boolean } {
  let grandfathered: string[];
  try {
    grandfathered = loadDesignDocOwnerBaseline(repoRoot);
  } catch {
    return { messages: ["design-doc-owner - violation: baseline could not be read"], ok: false };
  }
  try {
    const r = checkDesignDocOwners({
      docs: loadDesignDocOwnerDocs(repoRoot),
      config: { exemptLayers: DEFAULT_EXEMPT_LAYERS, grandfathered },
    });
    if (r.ok)
      return { messages: ["design-doc-owner - ok: owner は 1 名 (対象外・猶予を除く)"], ok: true };
    return {
      messages: r.findings.map((f) => `design-doc-owner - violation: ${f.code} ${f.path}`),
      ok: false,
    };
  } catch {
    return { messages: ["design-doc-owner - violation: design docs could not be read"], ok: false };
  }
}

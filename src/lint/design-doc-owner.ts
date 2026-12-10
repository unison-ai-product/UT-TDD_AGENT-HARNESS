import { parse as parseYaml } from "yaml";

/** U-DOWN: 設計文書の frontmatter `owner:` を数える lint (純関数)。 */
export type DesignDocOwnerCode =
  | "down.owner_missing"
  | "down.owner_multiple"
  | "down.frontmatter_unreadable"
  | "down.baseline_stale";

export interface DesignDocOwnerFinding {
  path: string;
  code: DesignDocOwnerCode;
}

export interface DesignDocOwnerDoc {
  path: string;
  text: string;
}

export interface DesignDocOwnerConfig {
  /** 対象外の層 (凍結中の L0〜L4)。 */
  exemptLayers: readonly string[];
  /** owner が無いことを許す導入時点の既存文書 (縮小のみ)。 */
  grandfathered: readonly string[];
}

export interface DesignDocOwnerResult {
  ok: boolean;
  findings: DesignDocOwnerFinding[];
}

export const DEFAULT_EXEMPT_LAYERS = ["L0", "L1", "L2", "L3", "L4"] as const;

export interface OwnerCount {
  count: number;
  unreadable: boolean;
}

function frontmatterOf(text: string): string | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  return m ? (m[1] ?? "") : null;
}

function namesIn(value: unknown): number {
  if (Array.isArray(value)) return value.filter((v) => String(v).trim() !== "").length;
  if (value === null || value === undefined) return 0;
  const withoutParens = String(value).replace(/\([^)]*\)|（[^）]*）/g, "");
  return withoutParens.split(/\s*(?:\/|,|、|\+|&|\band\b)\s*/).filter((s) => s.trim() !== "")
    .length;
}

export function countOwners(text: string): OwnerCount {
  const fm = frontmatterOf(text);
  if (fm === null) return { count: 0, unreadable: false };
  try {
    const data = parseYaml(fm) as Record<string, unknown> | null;
    if (data === null || typeof data !== "object") return { count: 0, unreadable: false };
    return { count: namesIn(data.owner), unreadable: false };
  } catch {
    return { count: 0, unreadable: true };
  }
}

function layerOf(doc: DesignDocOwnerDoc): string | null {
  const dir = /\/(L\d+)-[^/]*\//.exec(doc.path);
  if (dir) return dir[1] ?? null;
  const fm = frontmatterOf(doc.text);
  const m = fm ? /^layer:\s*(L\d+)\s*$/m.exec(fm) : null;
  return m ? (m[1] ?? null) : null;
}

function fmLayer(doc: DesignDocOwnerDoc): string | null {
  const fm = frontmatterOf(doc.text);
  const m = fm ? /^layer:\s*(L\d+)\s*$/m.exec(fm) : null;
  return m ? (m[1] ?? null) : null;
}

function isExempt(doc: DesignDocOwnerDoc, exempt: readonly string[]): boolean {
  const dirLayer = layerOf(doc);
  const layer = fmLayer(doc);
  return (
    (dirLayer !== null && exempt.includes(dirLayer)) || (layer !== null && exempt.includes(layer))
  );
}

export function checkDesignDocOwners(input: {
  docs: readonly DesignDocOwnerDoc[];
  config: DesignDocOwnerConfig;
}): DesignDocOwnerResult {
  const findings: DesignDocOwnerFinding[] = [];
  const grandfathered = new Set(input.config.grandfathered);
  for (const doc of input.docs) {
    if (isExempt(doc, input.config.exemptLayers)) continue;
    const { count, unreadable } = countOwners(doc.text);
    if (unreadable) findings.push({ path: doc.path, code: "down.frontmatter_unreadable" });
    else if (count >= 2) findings.push({ path: doc.path, code: "down.owner_multiple" });
    else if (count === 0 && !grandfathered.has(doc.path))
      findings.push({ path: doc.path, code: "down.owner_missing" });
    else if (count === 1 && grandfathered.has(doc.path))
      findings.push({ path: doc.path, code: "down.baseline_stale" });
  }
  findings.sort((a, b) => a.path.localeCompare(b.path) || a.code.localeCompare(b.code));
  return { ok: findings.length === 0, findings };
}

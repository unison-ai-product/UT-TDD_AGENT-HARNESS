import { TextDecoder } from "node:util";
import YAML from "yaml";
import { listTreeFiles, readBlobs } from "../restructure/git-tree.ts";
import { checkLayerRegistry } from "../vmodel-contract/application/layer-registry.ts";
import { type Ac082VocabularyResult, findOldLayerVocabulary } from "./ac082-vocabulary.ts";

/**
 * AC-082 transition audit for #2419. Vocabulary is derived from the committed
 * vmodel registry so the audit is pinned to the same exact tree as its content.
 */
export interface Ac082TrackedFile {
  path: string;
  content: string;
}

export interface Ac082LegacyTerm {
  id: string;
  text: string;
}

export interface Ac082Reference {
  path: string;
  termId: string;
  line: number;
}

export interface Ac082Finding {
  code: string;
  actual?: number;
}

export interface Ac082Scan {
  vmodelTemplatePaths: string[];
  l6TemplatePaths: string[];
  findings: Ac082Finding[];
  currentReferences: Ac082Reference[];
  srcReferences: Ac082Reference[];
  oldVocabulary?: Ac082VocabularyResult;
}

// Provisional old source pairs from TPR-031–034. This table is intentionally
// data-only so #2412 can replace vocabulary/boundaries without changing scan flow.
export const PROVISIONAL_AC082_LEGACY_TERMS: readonly Ac082LegacyTerm[] = [
  { id: "tpr-031-old-l8-integration", text: "L8 結合" },
  { id: "tpr-032-old-l9-comprehensive", text: "L9 総合" },
  { id: "tpr-033-old-l10-ux", text: "L10 UX" },
  { id: "tpr-034-old-l11-uat", text: "L11 UAT" },
];

const V_MODEL_PREFIX = "docs/templates/vmodel/";
const L6_TEMPLATE_PATHS = new Set([
  "docs/templates/design/L6-function-spec-template.md",
  "docs/templates/vmodel/L6-function-spec.md",
  "product/parts/templates/design/L6-function-spec-template.md",
  "product/parts/templates/design/L6-function-spec.md",
]);
const MIGRATION_EVIDENCE_PREFIX = "docs/governance/candidates/v4-roadmap/migration/";

function isCurrentScope(path: string): boolean {
  return (
    (path.startsWith("product/") || path.startsWith("dev/")) &&
    !path.startsWith("dev/docs/archive/") &&
    !path.startsWith(MIGRATION_EVIDENCE_PREFIX)
  );
}

function referencesInFile(
  path: string,
  content: string,
  terms: readonly Ac082LegacyTerm[],
): Ac082Reference[] {
  const references: Ac082Reference[] = [];
  const lines = content.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    for (const term of terms) {
      if (term.text.length > 0 && lines[lineIndex].includes(term.text)) {
        references.push({ path, termId: term.id, line: lineIndex + 1 });
      }
    }
  }
  return references;
}

/** Analyze tracked-tree content; callers must supply only paths from git's tracked set. */
export function analyzeAc082(input: {
  trackedFiles: readonly Ac082TrackedFile[];
  legacyTerms?: readonly Ac082LegacyTerm[];
}): Ac082Scan {
  const paths = input.trackedFiles.map(({ path }) => path).sort();
  const vmodelTemplatePaths = paths.filter((path) => path.startsWith(V_MODEL_PREFIX));
  const l6TemplatePaths = paths.filter((path) => L6_TEMPLATE_PATHS.has(path));
  const currentReferences: Ac082Reference[] = [];
  const srcReferences: Ac082Reference[] = [];
  const terms = input.legacyTerms ?? PROVISIONAL_AC082_LEGACY_TERMS;

  for (const file of [...input.trackedFiles].sort((a, b) => a.path.localeCompare(b.path))) {
    if (isCurrentScope(file.path)) {
      currentReferences.push(...referencesInFile(file.path, file.content, terms));
    } else if (file.path.startsWith("src/")) {
      srcReferences.push(...referencesInFile(file.path, file.content, terms));
    }
  }

  const findings: Ac082Finding[] = [];
  if (vmodelTemplatePaths.length > 0) {
    findings.push({ code: "ac082.vmodel_templates_remaining", actual: vmodelTemplatePaths.length });
  }
  if (l6TemplatePaths.length !== 1) {
    findings.push({ code: "ac082.l6_template_count", actual: l6TemplatePaths.length });
  }
  if (currentReferences.length > 0) {
    findings.push({ code: "ac082.legacy_references", actual: currentReferences.length });
  }
  return { vmodelTemplatePaths, l6TemplatePaths, findings, currentReferences, srcReferences };
}
/** Read exactly one committed Git tree. Working-tree and index contents are ignored. */
export function analyzeAc082Commit(
  repoRoot: string,
  commit: string,
  options: {
    pathAliases?: readonly { from: string; to: string }[];
    transitional?: readonly (string | { path: string })[];
  } = {},
): Ac082Scan & {
  commit: string;
  binarySkippedPaths: string[];
} {
  const tree = listTreeFiles(repoRoot, commit);
  const blobs = readBlobs(repoRoot, tree);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const binarySkippedPaths: string[] = [];
  const trackedFiles: Ac082TrackedFile[] = tree
    .filter((entry) => entry.type === "blob")
    .map((entry) => {
      const bytes = blobs.get(entry.oid);
      if (!bytes) throw new Error(`git tree blob missing: ${entry.oid}`);
      if (bytes.includes(0)) {
        binarySkippedPaths.push(entry.path);
        return { path: entry.path, content: "" };
      }
      try {
        return { path: entry.path, content: decoder.decode(bytes) };
      } catch {
        binarySkippedPaths.push(entry.path);
        return { path: entry.path, content: "" };
      }
    });
  const paths = new Map(trackedFiles.map((file) => [file.path, file.content]));
  const registryText =
    paths.get("dev/docs/process/vmodel-layer-registry.yaml") ??
    paths.get("docs/process/vmodel-layer-registry.yaml");
  const contractText =
    paths.get("dev/docs/process/vmodel-contract.yaml") ??
    paths.get("docs/process/vmodel-contract.yaml");
  let oldVocabulary: Ac082VocabularyResult;
  if (registryText === undefined || contractText === undefined) {
    oldVocabulary = {
      ok: false,
      code: "vocabulary_invalid",
      detail: ["committed layer registry or contract is missing"],
    };
  } else {
    try {
      const registry: unknown = YAML.parse(registryText);
      const contract: unknown = YAML.parse(contractText);
      const checked = checkLayerRegistry({ registry, contract });
      if (!checked.ok) {
        oldVocabulary = { ok: false, code: "vocabulary_invalid", detail: checked.findings };
      } else {
        oldVocabulary = findOldLayerVocabulary({
          registry: registry as Parameters<typeof findOldLayerVocabulary>[0]["registry"],
          pathAliases: options.pathAliases,
          transitional: options.transitional,
          files: trackedFiles.map(({ path, content }) => ({ path, text: content })),
        });
      }
    } catch (error) {
      oldVocabulary = {
        ok: false,
        code: "vocabulary_invalid",
        detail: [error instanceof Error ? error.message : String(error)],
      };
    }
  }
  const scan = analyzeAc082({ trackedFiles, legacyTerms: [] });
  if (!oldVocabulary.ok) {
    scan.findings.push({ code: "ac082.vocabulary_invalid" });
  } else if (oldVocabulary.violations.length > 0) {
    scan.findings.push({
      code: "ac082.legacy_references",
      actual: oldVocabulary.violations.length,
    });
  }
  return { ...scan, oldVocabulary, commit, binarySkippedPaths };
}

import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { dualRootDirs } from "../shared/dual-root-docs.ts";
import { readRegularFileSync } from "../shared/fs.ts";

export interface DesignLanguageDoc {
  path: string;
  text: string;
}

export interface DesignLanguageViolation {
  path: string;
  line: number;
  excerpt: string;
  reason: "english-prose";
}

export interface DesignLanguageResult {
  checked: number;
  violations: DesignLanguageViolation[];
  ok: boolean;
}

// docs/design・docs/governance は旧配置と #2237 の新配置 (dev/docs/...) の両 root を読む。docs/adr は移動しない。
const DESIGN_LANGUAGE_ROOTS = [
  "docs/adr",
  ...dualRootDirs("docs/design"),
  ...dualRootDirs("docs/governance"),
] as const;

const JAPANESE_PATTERN = /[\u3040-\u30ff\u3400-\u9fff]/;
const JAPANESE_CHARS = /[\u3040-\u30ff\u3400-\u9fff]/g;
/** 段落の文字のうち日本語がこの割合に届かなければ、日本語がほとんど無いとみなす。 */
const MIN_JAPANESE_RATIO = 0.1;
const ENGLISH_WORD_PATTERN = /\b[A-Za-z][A-Za-z'-]{2,}\b/g;
const INLINE_CODE_PATTERN = /`[^`]*`/g;
const URL_PATTERN = /https?:\/\/\S+/g;
const HTML_COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

const TECHNICAL_WORD_ALLOWLIST = new Set([
  "ADR",
  "API",
  "ASCII",
  "Bun",
  "CI",
  "CLI",
  "Codex",
  "Claude",
  "DB",
  "DDD",
  "DoD",
  "FR",
  "GWT",
  "ID",
  "JSON",
  "LTS",
  "MCP",
  "PLAN",
  "PO",
  "PR",
  "README",
  "SSoT",
  "SQL",
  "TDD",
  "TS",
  "UI",
  "URL",
  "UT",
  "VRT",
  "YAML",
]);

function normalizeRel(path: string): string {
  return path.replace(/\\/g, "/");
}

function walkMarkdown(absDir: string, repoRoot: string, acc: DesignLanguageDoc[]): void {
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    const abs = join(absDir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdown(abs, repoRoot, acc);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const file = readRegularFileSync(abs);
    if (file.kind !== "file") continue;
    acc.push({ path: normalizeRel(relative(repoRoot, abs)), text: file.bytes.toString("utf8") });
  }
}

export function loadDesignLanguageDocs(repoRoot: string = process.cwd()): DesignLanguageDoc[] {
  const docs: DesignLanguageDoc[] = [];
  for (const rel of DESIGN_LANGUAGE_ROOTS) {
    const abs = join(repoRoot, rel);
    if (existsSync(abs)) walkMarkdown(abs, repoRoot, docs);
  }
  return docs.sort((a, b) => a.path.localeCompare(b.path));
}

function stripNonProse(line: string): string {
  return line
    .replace(HTML_COMMENT_PATTERN, " ")
    .replace(INLINE_CODE_PATTERN, " ")
    .replace(URL_PATTERN, " ")
    .replace(/\[[^\]]+\]\([^)]+\)/g, " ")
    .replace(/[`*_~>|#:[\](),.;/\\{}=+-]/g, " ");
}

function countEnglishWords(line: string): number {
  const words = stripNonProse(line).match(ENGLISH_WORD_PATTERN) ?? [];
  return words.filter((word) => !TECHNICAL_WORD_ALLOWLIST.has(word)).length;
}

function isFrontmatterLine(line: string, inFrontmatter: boolean): boolean {
  if (line.trim() === "---") return true;
  if (!inFrontmatter) return false;
  return /^[A-Za-z0-9_-]+:/.test(line.trim()) || /^\s+-\s+/.test(line);
}

function isMarkdownIdentifierRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return false;
  const cells = trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
  return cells.length > 0 && cells.every((cell) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(cell));
}

function shouldIgnoreLine(line: string, inFrontmatter: boolean): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) return true;
  if (isFrontmatterLine(line, inFrontmatter)) return true;
  if (/^[-|: ]+$/.test(trimmed)) return true;
  if (/^```/.test(trimmed)) return true;
  if (/^<!--/.test(trimmed)) return true;
  if (isMarkdownIdentifierRow(trimmed)) return true;
  return false;
}

type Paragraph = { line: number; text: string }[];

/** 本文の段落。空行・見出し・code fence で区切る。見出し自体は判定しない (#3088 C-28)。 */
function paragraphs(text: string): Paragraph[] {
  const found: Paragraph[] = [];
  let current: Paragraph | null = null;
  let inCode = false;
  let inFrontmatter = false;
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (index === 0 && trimmed === "---") {
      inFrontmatter = true;
      return;
    }
    if (inFrontmatter && trimmed === "---") {
      inFrontmatter = false;
      return;
    }
    const fence = /^```/.test(trimmed);
    if (fence) inCode = !inCode;
    if (fence || trimmed === "" || /^#{1,6}\s+/.test(trimmed)) {
      current = null;
      return;
    }
    if (inCode || shouldIgnoreLine(line, inFrontmatter)) return;
    if (current === null) {
      current = [];
      found.push(current);
    }
    current.push({ line: index + 1, text: trimmed });
  });
  return found;
}

function lacksJapanese(paragraph: Paragraph): boolean {
  const prose = paragraph.map(({ text }) => stripNonProse(text)).join(" ");
  const japanese = prose.match(JAPANESE_CHARS)?.length ?? 0;
  const latin = prose.match(/[A-Za-z]/g)?.length ?? 0;
  return japanese < (japanese + latin) * MIN_JAPANESE_RATIO;
}

export function analyzeDesignLanguage(docs: DesignLanguageDoc[]): DesignLanguageResult {
  const violations: DesignLanguageViolation[] = [];
  for (const doc of docs) {
    for (const paragraph of paragraphs(doc.text)) {
      // 日本語の無い行に英単語が 4 語以上並び、段落全体にも日本語がほとんど無いときだけ止める。
      const english = paragraph.find(
        ({ text }) => !JAPANESE_PATTERN.test(text) && countEnglishWords(text) >= 4,
      );
      if (!english || !lacksJapanese(paragraph)) continue;
      violations.push({
        path: doc.path,
        line: english.line,
        excerpt: english.text.slice(0, 120),
        reason: "english-prose",
      });
    }
  }
  return { checked: docs.length, violations, ok: violations.length === 0 };
}

export function designLanguageMessages(result: DesignLanguageResult): string[] {
  if (result.ok) {
    return [`design-language - OK (design/governance/ADR docs ${result.checked}, english prose 0)`];
  }
  const sample = result.violations
    .slice(0, 8)
    .map((v) => `${v.path}:${v.line}:${v.reason}`)
    .join(", ");
  return [
    `design-language - violation: english prose ${result.violations.length}件 (${sample})。設計系 doc は日本語 prose を正本とし、英語は識別子/開発用語に限る`,
  ];
}

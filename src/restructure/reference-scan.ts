import { posix } from "node:path";
import { TextDecoder } from "node:util";
import { listTreeFiles, readBlobs, type TreeEntry } from "./git-tree.ts";

export interface MoveEntry {
  from: string;
  to: string;
  kind: "file" | "dir";
}

export type ReferenceKind =
  | "excluded_pinned"
  | "excluded_foreign_repo"
  | "relative"
  | "path"
  | "segment_split"
  | "ambiguous"
  | "tail_distinctive"
  | "tail_generic"
  | "blocked_link"
  | "blocked_binary"
  | "excluded";
const REFERENCE_KINDS: readonly ReferenceKind[] = [
  "excluded_pinned",
  "excluded_foreign_repo",
  "relative",
  "path",
  "segment_split",
  "ambiguous",
  "tail_distinctive",
  "tail_generic",
  "blocked_link",
  "blocked_binary",
  "excluded",
];

export type ReferenceContext = "runtime" | "mention" | "other";

export interface ReferenceHit {
  file: string;
  blob: string;
  offset: number;
  /** Exclusive UTF-8 byte offset. */
  end: number;
  line: number;
  column: number;
  kind: ReferenceKind;
  from: string;
  text: string;
  context: ReferenceContext;
  resolvedPath?: string;
  exclusion?: string;
}

export type FileDisposition =
  | "rewrite"
  | "excluded"
  | "blocked_link"
  | "blocked_binary"
  | "non_text"
  | "gitlink";

export interface FileSummary {
  file: string;
  blob: string;
  mode: string;
  disposition: FileDisposition;
  exclusion?: string;
  candidates: number;
  hits: number;
}

export interface ReferenceScan {
  base_commit: string;
  hits: ReferenceHit[];
  fileSummaries: FileSummary[];
  summary: Record<string, number>;
}

interface Candidate {
  start: number;
  end: number;
  move: MoveEntry;
  kind: ReferenceKind;
  text: string;
  resolvedPath?: string;
  exclusion?: string;
}

interface LineData {
  text: string;
  bytes: Buffer;
  offset: number;
  number: number;
}

const EXCLUSIONS = [
  ["docs/archive/", "archive"],
  ["docs/governance/candidates/v4-roadmap/migration/", "migration_evidence"],
  [".ut-tdd/", "runtime_state"],
  ["docs/handover/", "handover"],
  ["docs/migration/", "migration"],
] as const;
const OUR_GITHUB_REPO = "unison-ai-product/ut-tdd_agent-harness";
const PATH_CHAR = /^[A-Za-z0-9_.-]$/;
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const RELATIVE_SUFFIXES = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  "/index.ts",
  "/index.tsx",
  "/index.js",
];

function byteCompare(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

function pathIsSameOrUnder(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function mapMovedPath(path: string, moves: readonly MoveEntry[]): string | undefined {
  const move = moves.find((item) => pathIsSameOrUnder(path, item.from));
  if (!move) return undefined;
  return move.kind === "file" ? move.to : `${move.to}${path.slice(move.from.length)}`;
}

function exclusionFor(path: string): string | undefined {
  return EXCLUSIONS.find(([root]) => path.startsWith(root))?.[1];
}

function lineEntries(bytes: Buffer): LineData[] {
  const lines: LineData[] = [];
  let start = 0;
  let number = 1;
  for (let cursor = 0; cursor <= bytes.length; cursor += 1) {
    if (cursor !== bytes.length && bytes[cursor] !== 10) continue;
    const lineBytes = bytes.subarray(start, cursor);
    lines.push({ text: TEXT_DECODER.decode(lineBytes), bytes: lineBytes, offset: start, number });
    start = cursor + 1;
    number += 1;
  }
  return lines;
}

export function classifyReferenceContext(file: string, line: string): ReferenceContext {
  if (
    file.startsWith("docs/") ||
    file.endsWith(".md") ||
    /^\s*(?:\/\/|\/\*|\*|<!--|#)/.test(line) ||
    /(?:^|\s)\/\//.test(line) ||
    /<!--/.test(line)
  )
    return "mention";
  if (
    file.startsWith(".github/") ||
    file.startsWith(".claude/") ||
    (/\b(?:join|resolve|normalize|readFile|stat|exists|import|require|glob)\b/.test(line) &&
      /\.(?:[cm]?tsx?)$/.test(file))
  )
    return "runtime";
  return "other";
}

function bytePathChar(value: number | undefined): boolean {
  return value !== undefined && PATH_CHAR.test(String.fromCharCode(value));
}

function toByteIndex(line: string, characterIndex: number): number {
  return Buffer.byteLength(line.slice(0, characterIndex), "utf8");
}

function moveAt(line: string, start: number, move: MoveEntry): Candidate | undefined {
  const text = move.from;
  const end = start + text.length;
  if (line.slice(start, end) !== text) return undefined;
  const before = line[start - 1];
  const after = line[end];
  if (bytePathChar(before?.charCodeAt(0)) || bytePathChar(after?.charCodeAt(0))) return undefined;
  if (after === "/" && move.kind !== "dir") return undefined;
  if (before === "/" || before === "\\" || (!text.includes("/") && after !== "/")) {
    return { start, end, move, kind: "ambiguous", text };
  }
  return { start, end, move, kind: "path", text };
}

function findAll(line: string, needle: string): number[] {
  const offsets: number[] = [];
  for (let start = line.indexOf(needle); start >= 0; start = line.indexOf(needle, start + 1))
    offsets.push(start);
  return offsets;
}

function inSpan(index: number, span: { start: number; end: number }): boolean {
  return index >= span.start && index < span.end;
}

type UrlKind = "main_repo" | "excluded_pinned" | "excluded_foreign_repo";
function urlSpans(line: string): { start: number; end: number; kind: UrlKind }[] {
  const spans: { start: number; end: number; kind: UrlKind }[] = [];
  const url =
    /https?:\/\/(?:raw\.githubusercontent\.com\/[^/\s)]+\/[^/\s)]+\/[^/\s)]+\/[^\s)]+|github\.com\/[^/\s)]+\/[^/\s)]+\/(?:blob|tree|raw|blame|commits)\/[^/\s)]+\/[^\s)]+)/gi;
  for (const match of line.matchAll(url)) {
    const value = match[0];
    const start = match.index ?? 0;
    const end = start + value.length;
    const parts = value.match(
      /^https?:\/\/(?:raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)|github\.com\/([^/]+)\/([^/]+)\/(?:blob|tree|raw|blame|commits)\/([^/]+))/i,
    );
    if (!parts) continue;
    const owner = parts[1] ?? parts[4];
    const repo = parts[2] ?? parts[5];
    const ref = parts[3] ?? parts[6];
    if (`${owner}/${repo}`.toLocaleLowerCase("en-US") !== OUR_GITHUB_REPO) {
      spans.push({ start, end, kind: "excluded_foreign_repo" });
    } else if (ref.toLowerCase() !== "main") {
      spans.push({ start, end, kind: "excluded_pinned" });
    } else {
      spans.push({ start, end, kind: "main_repo" });
    }
  }
  const historic = /\bgit\s+(?:show|cat-file\s+-p)\s+([^\s:]+):([^\s)]+)/g;
  for (const match of line.matchAll(historic)) {
    const index = match.index ?? 0;
    const refStart = index + match[0].indexOf(match[2]);
    spans.push({ start: refStart, end: refStart + match[2].length, kind: "excluded_pinned" });
  }
  return spans;
}

function relativeCandidates(
  line: string,
  file: string,
  moves: readonly MoveEntry[],
  files: ReadonlySet<string>,
  dirs: ReadonlySet<string>,
): Candidate[] {
  const candidates: Candidate[] = [];
  const patterns: RegExp[] = [];
  if (file.endsWith(".md")) {
    patterns.push(/!?\[[^\]]*\]\(\s*(<[^>]+>|[^\s)]+)/g);
    patterns.push(/^\s*\[[^\]]+\]:\s*(<[^>]+>|[^\s]+)/g);
    patterns.push(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi);
  }
  if (/\.(?:ts|tsx|js|mjs|cjs)$/.test(file)) {
    patterns.push(/\b(?:import|export)\b[^;\n]*?\bfrom\s*["']([^"']+)["']/g);
    patterns.push(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g);
    patterns.push(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g);
    patterns.push(/\bimport\s*["']([^"']+)["']/g);
  }
  const sourceMoved = mapMovedPath(file, moves) !== undefined;
  for (const pattern of patterns) {
    for (const match of line.matchAll(pattern)) {
      const captured = match[1] ?? "";
      const wrapper = captured.startsWith("<") && captured.endsWith(">") ? 1 : 0;
      const raw = wrapper ? captured.slice(1, -1) : captured;
      if (
        !raw ||
        raw.startsWith("/") ||
        raw.startsWith("#") ||
        raw.startsWith("//") ||
        /^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)
      )
        continue;
      if (/\.(?:ts|tsx|js|mjs|cjs)$/.test(file) && !raw.startsWith("./") && !raw.startsWith("../"))
        continue;
      const pathPart = raw.split(/[?#]/, 1)[0] ?? "";
      const ending = raw.slice(pathPart.length);
      const sourceIndex = (match.index ?? 0) + match[0].indexOf(captured) + wrapper;
      const resolved = posix.normalize(posix.join(posix.dirname(file), pathPart));
      const escapes = resolved === ".." || resolved.startsWith("../");
      let selected: string | undefined;
      if (!escapes) {
        selected = RELATIVE_SUFFIXES.map((suffix) => `${resolved}${suffix}`).find((candidate) =>
          files.has(candidate),
        );
        if (!selected && dirs.has(resolved)) selected = resolved;
      }
      const touchesMove = selected ? mapMovedPath(selected, moves) !== undefined : false;
      if (!sourceMoved && !touchesMove) continue;
      const owner = moves.find(
        (move) =>
          (selected && pathIsSameOrUnder(selected, move.from)) ||
          pathIsSameOrUnder(file, move.from),
      );
      if (!owner) continue;
      const pathOffset = sourceIndex + (wrapper ? 0 : 0);
      const pathBytesEnd = pathOffset + raw.length - ending.length;
      if (escapes || !selected) {
        candidates.push({
          start: pathOffset,
          end: pathBytesEnd,
          move: owner,
          kind: "ambiguous",
          text: raw.slice(0, raw.length - ending.length),
        });
      } else {
        const move = owner;
        candidates.push({
          start: pathOffset,
          end: pathBytesEnd,
          move,
          kind: "relative",
          text: raw.slice(0, raw.length - ending.length),
          resolvedPath: selected,
        });
      }
    }
  }
  return candidates;
}

function segmentCandidates(line: string, moves: readonly MoveEntry[]): Candidate[] {
  const candidates: Candidate[] = [];
  for (const move of moves) {
    const pieces = move.from.split("/");
    if (pieces.length > 1) {
      const quoted = pieces
        .map((piece) => `[\\"'\\x60]${piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\"'\\x60]`)
        .join("\\s*,\\s*");
      const pattern = new RegExp(quoted, "g");
      for (const match of line.matchAll(pattern)) {
        const start = match.index ?? 0;
        candidates.push({
          start,
          end: start + match[0].length,
          move,
          kind: "segment_split",
          text: match[0],
        });
      }
    }
    const escapedVariants = [move.from.replace(/\//g, "\\/"), move.from.replace(/\//g, "\\\\")];
    for (const text of escapedVariants) {
      for (const start of findAll(line, text)) {
        candidates.push({ start, end: start + text.length, move, kind: "segment_split", text });
      }
    }
  }
  return candidates;
}

function candidatesForLine(
  line: string,
  file: string,
  moves: readonly MoveEntry[],
  files: ReadonlySet<string>,
  dirs: ReadonlySet<string>,
): Candidate[] {
  const spans = urlSpans(line);
  const candidates: Candidate[] = [];
  const relatives = relativeCandidates(line, file, moves, files, dirs);
  candidates.push(...relatives);
  const segments = segmentCandidates(line, moves);
  candidates.push(...segments);
  for (const move of moves) {
    for (const start of findAll(line, move.from)) {
      const candidate = moveAt(line, start, move);
      if (!candidate) continue;
      const url = spans.find((span) => inSpan(start, span));
      if (url?.kind === "excluded_pinned" || url?.kind === "excluded_foreign_repo") {
        candidates.push({ ...candidate, kind: url.kind });
      } else if (url?.kind === "main_repo" && candidate.kind === "ambiguous") {
        candidates.push({ ...candidate, kind: "path" });
      } else {
        candidates.push(candidate);
      }
    }
  }
  for (const move of moves) {
    const name = posix.basename(move.from);
    for (const start of findAll(line, name)) {
      const end = start + name.length;
      if (candidates.some((item) => start < item.end && item.start < end)) continue;
      const sentencePeriod = line[end] === "." && !bytePathChar(line[end + 1]?.charCodeAt(0));
      if (
        bytePathChar(line[start - 1]?.charCodeAt(0)) ||
        (bytePathChar(line[end]?.charCodeAt(0)) && !sentencePeriod)
      )
        continue;
      candidates.push({
        start,
        end,
        move,
        kind: /^[A-Za-z]+$/.test(name) ? "tail_generic" : "tail_distinctive",
        text: name,
      });
    }
  }
  const precedence: Record<ReferenceKind, number> = {
    excluded_pinned: 0,
    excluded_foreign_repo: 1,
    relative: 2,
    path: 3,
    segment_split: 4,
    ambiguous: 5,
    tail_distinctive: 6,
    tail_generic: 7,
    blocked_link: 8,
    blocked_binary: 9,
    excluded: 10,
  };
  candidates.sort(
    (left, right) =>
      left.start - right.start ||
      precedence[left.kind] - precedence[right.kind] ||
      right.end - right.start - (left.end - left.start) ||
      byteCompare(left.move.from, right.move.from),
  );
  const accepted: Candidate[] = [];
  for (const candidate of candidates) {
    if (accepted.some((item) => candidate.start < item.end && item.start < candidate.end)) continue;
    accepted.push(candidate);
  }
  return accepted;
}

function makeHit(
  entry: TreeEntry,
  line: LineData,
  candidate: Candidate,
  context: ReferenceContext,
): ReferenceHit {
  const startByte = toByteIndex(line.text, candidate.start);
  const endByte = toByteIndex(line.text, candidate.end);
  return {
    file: entry.path,
    blob: entry.oid,
    offset: line.offset + startByte,
    end: line.offset + endByte,
    line: line.number,
    column: startByte + 1,
    kind: candidate.kind,
    from: candidate.move.from,
    text: candidate.text,
    context,
    ...(candidate.resolvedPath ? { resolvedPath: candidate.resolvedPath } : {}),
    ...(candidate.exclusion ? { exclusion: candidate.exclusion } : {}),
  };
}

function compareHits(left: ReferenceHit, right: ReferenceHit): number {
  return (
    byteCompare(left.file, right.file) ||
    left.offset - right.offset ||
    byteCompare(left.from, right.from) ||
    byteCompare(left.kind, right.kind)
  );
}

function matchingOpaqueBytes(
  entry: TreeEntry,
  blob: Buffer,
  moves: readonly MoveEntry[],
  kind: "blocked_link" | "blocked_binary",
): ReferenceHit[] {
  const hits: ReferenceHit[] = [];
  for (const move of moves) {
    const needle = Buffer.from(move.from, "utf8");
    for (
      let offset = blob.indexOf(needle);
      offset >= 0;
      offset = blob.indexOf(needle, offset + 1)
    ) {
      hits.push({
        file: entry.path,
        blob: entry.oid,
        offset,
        end: offset + needle.length,
        line: 0,
        column: 0,
        kind,
        from: move.from,
        text: move.from,
        context: "other",
      });
    }
  }
  return hits;
}

/** Scan frozen Git objects for move-related references. The worktree and Git filters are never read. */
export function scanReferences(
  repo: string,
  baseCommit: string,
  moves: readonly MoveEntry[],
): ReferenceScan {
  const entries = listTreeFiles(repo, baseCommit);
  const blobs = readBlobs(repo, entries);
  const paths = new Set(
    entries
      .filter((entry) => entry.type === "blob" && entry.mode !== "120000")
      .map((entry) => entry.path),
  );
  const dirs = new Set<string>(["."]);
  for (const path of paths) {
    const pieces = path.split("/");
    for (let index = 1; index < pieces.length; index += 1)
      dirs.add(pieces.slice(0, index).join("/"));
  }
  const hits: ReferenceHit[] = [];
  const fileSummaries: FileSummary[] = [];
  for (const entry of entries) {
    const exclusion = exclusionFor(entry.path);
    if (entry.type === "commit") {
      fileSummaries.push({
        file: entry.path,
        blob: entry.oid,
        mode: entry.mode,
        disposition: "gitlink",
        candidates: 0,
        hits: 0,
      });
      continue;
    }
    const blob = blobs.get(entry.oid);
    if (!blob) throw new Error(`Git tree blob ${entry.oid} is unavailable`);
    if (exclusion) {
      const before = hits.length;
      for (const candidate of matchingOpaqueBytes(entry, blob, moves, "blocked_binary")) {
        hits.push({ ...candidate, kind: "excluded", exclusion });
      }
      fileSummaries.push({
        file: entry.path,
        blob: entry.oid,
        mode: entry.mode,
        disposition: "excluded",
        exclusion,
        candidates: hits.length - before,
        hits: hits.length - before,
      });
      continue;
    }
    if (entry.mode === "120000") {
      const linkHits = matchingOpaqueBytes(entry, blob, moves, "blocked_link");
      hits.push(...linkHits);
      fileSummaries.push({
        file: entry.path,
        blob: entry.oid,
        mode: entry.mode,
        disposition: "blocked_link",
        candidates: linkHits.length,
        hits: linkHits.length,
      });
      continue;
    }
    if (entry.type !== "blob") continue;
    const isBinary = blob.includes(0);
    let text: string | undefined;
    if (!isBinary) {
      try {
        text = TEXT_DECODER.decode(blob);
      } catch {
        text = undefined;
      }
    }
    if (text === undefined) {
      const binaryHits = matchingOpaqueBytes(entry, blob, moves, "blocked_binary");
      hits.push(...binaryHits);
      fileSummaries.push({
        file: entry.path,
        blob: entry.oid,
        mode: entry.mode,
        disposition: binaryHits.length ? "blocked_binary" : "non_text",
        candidates: binaryHits.length,
        hits: binaryHits.length,
      });
      continue;
    }
    const before = hits.length;
    const lines = lineEntries(blob);
    for (const line of lines) {
      const context = classifyReferenceContext(entry.path, line.text);
      const candidates = candidatesForLine(line.text, entry.path, moves, paths, dirs);
      for (const candidate of candidates) hits.push(makeHit(entry, line, candidate, context));
    }
    fileSummaries.push({
      file: entry.path,
      blob: entry.oid,
      mode: entry.mode,
      disposition: "rewrite",
      candidates: hits.length - before,
      hits: hits.length - before,
    });
  }
  hits.sort(compareHits);
  const summary: Record<string, number> = Object.fromEntries(
    REFERENCE_KINDS.map((kind) => [kind, 0]),
  );
  for (const hit of hits) summary[hit.kind] = (summary[hit.kind] ?? 0) + 1;
  return { base_commit: baseCommit, hits, fileSummaries, summary };
}

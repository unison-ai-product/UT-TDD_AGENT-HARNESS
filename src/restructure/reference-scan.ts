import { posix } from "node:path";
import type { MoveEntry } from "../schema/restructure-move-table.ts";
import { listTreeFiles, readBlobs } from "./git-tree.ts";
import { isSameOrUnder, mapMovedPath } from "./move-table.ts";

/**
 * 移動表の from を参照している行を base_commit 上で列挙し、書き換え後の内容を計算する (#2196)。
 * - path: repo 相対 path の完全一致 (path 文字の境界つき)。to へ書き換える。
 * - relative: `./` `../` の相対 specifier。移動の前後で相対 path を計算し直す。
 * - ambiguous: 前が `/` の一致 (絶対 path・別 root 配下)、1 segment の from の裸の一致、
 *   解決先が base に無い相対 specifier など、機械的に決められないもの。書き換えない。
 * - unresolved: from の末尾名 (層ディレクトリ名など) だけの出現。書き換えない。
 * ambiguous と unresolved は codemod を止める (fail-close)。同じ入力なら同じ出力になる。
 */
export type ReferenceKind = "path" | "relative" | "ambiguous" | "unresolved";

export interface ReferenceHit {
  file: string;
  line: number;
  column: number;
  kind: ReferenceKind;
  from: string;
  text: string;
  replacement?: string;
}

export interface PlannedFile {
  from: string;
  to: string;
  content?: Buffer;
}

export interface ReferenceScan {
  base_commit: string;
  hits: ReferenceHit[];
  files: PlannedFile[];
}

const PATH_CHAR = /[A-Za-z0-9_.-]/;
const RELATIVE_SPECIFIER = /(["'`(<])(\.{1,2}\/[^"'`)>\s]*)/g;
const IMPLICIT_SUFFIXES = ["", ".ts", ".js", ".mjs", ".json", ".md", "/index.ts", "/index.js"];

function isPathChar(char: string | undefined): boolean {
  return char !== undefined && PATH_CHAR.test(char);
}

/** 一致の直後が path の境界か。文末の `.` (例: `docs/x.md.`) は境界とみなす。 */
function endsAtBoundary(line: string, end: number, kind: MoveEntry["kind"]): boolean {
  const next = line[end];
  if (next === "/") return kind === "dir";
  if (next === "." && !isPathChar(line[end + 1])) return true;
  return !isPathChar(next);
}

interface Span {
  start: number;
  end: number;
}

function overlaps(spans: readonly Span[], start: number, end: number): boolean {
  return spans.some((span) => start < span.end && span.start < end);
}

interface LineContext {
  file: string;
  newFile: string;
  lineNo: number;
  moves: readonly MoveEntry[];
  baseFiles: ReadonlySet<string>;
  baseDirs: ReadonlySet<string>;
}

function relativeHits(line: string, ctx: LineContext, spans: Span[]): ReferenceHit[] {
  const hits: ReferenceHit[] = [];
  for (const match of line.matchAll(RELATIVE_SPECIFIER)) {
    const spec = match[2];
    const start = (match.index ?? 0) + match[1].length;
    const pathPart = spec.replace(/[#?].*$/, "");
    const suffix = spec.slice(pathPart.length);
    const resolved = posix
      .normalize(posix.join(posix.dirname(ctx.file), pathPart))
      .replace(/\/$/, "");
    const sourceMoved = ctx.newFile !== ctx.file;
    const escapes = resolved.startsWith("../") || resolved === "..";
    // 拡張子省略 (`./foo` → `foo.ts`) は base に実在する対象へ解決してから移動写像を当てる。
    const implicit = escapes
      ? undefined
      : IMPLICIT_SUFFIXES.find((suffixCandidate) =>
          ctx.baseFiles.has(`${resolved}${suffixCandidate}`),
        );
    const exists = implicit !== undefined || ctx.baseDirs.has(resolved);
    const target = implicit ? `${resolved}${implicit}` : resolved;
    const movedTarget = escapes ? null : mapMovedPath(target, ctx.moves);
    const touchesMove =
      movedTarget !== null || (!escapes && mapMovedPath(resolved, ctx.moves) !== null);
    if (!touchesMove && !sourceMoved) continue;
    spans.push({ start, end: start + spec.length });
    const owner = ctx.moves.find((move) => isSameOrUnder(target, move.from));
    const from =
      owner?.from ?? ctx.moves.find((move) => isSameOrUnder(ctx.file, move.from))?.from ?? "";
    const hit = { file: ctx.file, line: ctx.lineNo, column: start + 1, from, text: spec };
    let newTarget = movedTarget ?? target;
    if (implicit) {
      if (!newTarget.endsWith(implicit)) newTarget = "";
      else newTarget = newTarget.slice(0, newTarget.length - implicit.length);
    }
    // repo の外・base に実在しない・拡張子が変わる参照は機械的に決められない (fail-close)。
    if (escapes || !exists || newTarget === "") {
      hits.push({ ...hit, kind: "ambiguous" });
      continue;
    }
    let next = posix.relative(posix.dirname(ctx.newFile), newTarget) || ".";
    if (!next.startsWith("../") && next !== "..") next = `./${next}`;
    if (pathPart.endsWith("/") && !next.endsWith("/")) next = `${next}/`;
    next = `${next}${suffix}`;
    if (next !== spec) hits.push({ ...hit, kind: "relative", replacement: next });
  }
  return hits;
}

function pathHits(line: string, ctx: LineContext, spans: Span[]): ReferenceHit[] {
  const hits: ReferenceHit[] = [];
  for (const move of ctx.moves) {
    const singleSegment = !move.from.includes("/");
    for (let at = line.indexOf(move.from); at >= 0; at = line.indexOf(move.from, at + 1)) {
      const end = at + move.from.length;
      if (
        overlaps(spans, at, end) ||
        isPathChar(line[at - 1]) ||
        !endsAtBoundary(line, end, move.kind)
      )
        continue;
      const base = {
        file: ctx.file,
        line: ctx.lineNo,
        column: at + 1,
        from: move.from,
        text: move.from,
      };
      spans.push({ start: at, end });
      const bare = line[end] !== "/";
      if (line[at - 1] === "/" || line[at - 1] === "\\" || (singleSegment && bare)) {
        hits.push({ ...base, kind: "ambiguous" });
      } else {
        hits.push({ ...base, kind: "path", replacement: move.to });
      }
    }
  }
  return hits;
}

function unresolvedHits(line: string, ctx: LineContext, spans: Span[]): ReferenceHit[] {
  const hits: ReferenceHit[] = [];
  for (const move of ctx.moves) {
    if (!move.from.includes("/")) continue;
    const name = posix.basename(move.from);
    for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + 1)) {
      const end = at + name.length;
      if (overlaps(spans, at, end) || isPathChar(line[at - 1]) || !endsAtBoundary(line, end, "dir"))
        continue;
      spans.push({ start: at, end });
      hits.push({
        file: ctx.file,
        line: ctx.lineNo,
        column: at + 1,
        kind: "unresolved",
        from: move.from,
        text: name,
      });
    }
  }
  return hits;
}

function rewriteLine(line: string, hits: readonly ReferenceHit[]): string {
  let out = line;
  const rewrites = hits
    .filter((hit) => hit.replacement !== undefined)
    .sort((a, b) => b.column - a.column);
  for (const hit of rewrites) {
    const start = hit.column - 1;
    out = `${out.slice(0, start)}${hit.replacement}${out.slice(start + hit.text.length)}`;
  }
  return out;
}

function compareHits(a: ReferenceHit, b: ReferenceHit): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  return a.line - b.line || a.column - b.column || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0);
}

export function scanReferences(
  repo: string,
  baseCommit: string,
  moves: readonly MoveEntry[],
): ReferenceScan {
  const entries = listTreeFiles(repo, baseCommit);
  const symlinks = new Set(entries.filter((entry) => entry.symlink).map((entry) => entry.path));
  const paths = entries.map((entry) => entry.path);
  const baseFiles = new Set(paths);
  const baseDirs = new Set(
    paths.flatMap((path) =>
      path
        .split("/")
        .slice(0, -1)
        .map((_, i, s) => s.slice(0, i + 1).join("/")),
    ),
  );
  baseDirs.add(".");
  const blobs = readBlobs(repo, baseCommit, paths);
  const hits: ReferenceHit[] = [];
  const files: PlannedFile[] = [];
  for (const file of paths) {
    const newFile = mapMovedPath(file, moves) ?? file;
    const blob = blobs.get(file) ?? Buffer.alloc(0);
    const text = blob.toString("utf8");
    // binary・非 UTF-8・symlink は内容を書き換えない (移動だけ)。
    if (symlinks.has(file) || blob.includes(0) || !Buffer.from(text, "utf8").equals(blob)) {
      files.push({ from: file, to: newFile });
      continue;
    }
    const lines = text.split("\n");
    let changed = false;
    const rewritten = lines.map((line, index) => {
      const ctx: LineContext = { file, newFile, lineNo: index + 1, moves, baseFiles, baseDirs };
      const spans: Span[] = [];
      const lineHits = [
        ...relativeHits(line, ctx, spans),
        ...pathHits(line, ctx, spans),
        ...unresolvedHits(line, ctx, spans),
      ];
      hits.push(...lineHits);
      const next = rewriteLine(line, lineHits);
      if (next !== line) changed = true;
      return next;
    });
    files.push({
      from: file,
      to: newFile,
      ...(changed ? { content: Buffer.from(rewritten.join("\n"), "utf8") } : {}),
    });
  }
  return { base_commit: baseCommit, hits: hits.sort(compareHits), files };
}

export function blockingHits(scan: ReferenceScan): ReferenceHit[] {
  return scan.hits.filter((hit) => hit.kind === "ambiguous" || hit.kind === "unresolved");
}

/** 影響範囲 script の出力 (再現可能な JSON)。 */
export function renderImpact(scan: ReferenceScan, moves: readonly MoveEntry[]) {
  const byFrom = moves.map((move) => {
    const own = scan.hits.filter((hit) => hit.from === move.from);
    const count = (kind: ReferenceKind) => own.filter((hit) => hit.kind === kind).length;
    return {
      from: move.from,
      to: move.to,
      files: new Set(own.map((hit) => hit.file)).size,
      path: count("path"),
      relative: count("relative"),
      ambiguous: count("ambiguous"),
      unresolved: count("unresolved"),
    };
  });
  return {
    base_commit: scan.base_commit,
    summary: byFrom,
    blocking: blockingHits(scan).length,
    hits: scan.hits,
  };
}

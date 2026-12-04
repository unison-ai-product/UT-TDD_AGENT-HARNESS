import { readFileSync } from "node:fs";
import {
  type MoveEntry,
  type MoveTable,
  moveTableSchema,
} from "../schema/restructure-move-table.ts";
import { commitExists, objectType } from "./git-tree.ts";

/** 移動表の検証 (#2196)。schema、from の存在、to の衝突、循環を fail-close で確かめる。 */
export interface MoveTableIssue {
  code:
    | "schema"
    | "base_commit_missing"
    | "from_missing"
    | "kind_mismatch"
    | "noop"
    | "from_overlap"
    | "to_collision"
    | "to_inside_from"
    | "cycle";
  message: string;
}

export type MoveTableValidation =
  | { ok: true; table: MoveTable; ordered: MoveEntry[] }
  | { ok: false; issues: MoveTableIssue[] };

export function readMoveTableFile(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** `path` が `base` そのもの、または `base` 配下か。 */
export function isSameOrUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/** 移動後の path。どの move の対象でもなければ null。 */
export function mapMovedPath(path: string, moves: readonly MoveEntry[]): string | null {
  for (const move of moves) {
    if (move.kind === "file" ? path === move.from : isSameOrUnder(path, move.from)) {
      return `${move.to}${path.slice(move.from.length)}`;
    }
  }
  return null;
}

function ancestors(path: string): string[] {
  const segments = path.split("/");
  return segments.slice(1).map((_, index) => segments.slice(0, index + 1).join("/"));
}

export function validateMoveTable(repo: string, raw: unknown): MoveTableValidation {
  const parsed = moveTableSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        code: "schema" as const,
        message: `${issue.path.join(".") || "<root>"}: ${issue.message}`,
      })),
    };
  }
  const table = parsed.data;
  if (!commitExists(repo, table.base_commit)) {
    return {
      ok: false,
      issues: [
        { code: "base_commit_missing", message: `base_commit ${table.base_commit} not found` },
      ],
    };
  }
  const issues: MoveTableIssue[] = [];
  const { moves } = table;
  const freed = (path: string) => moves.some((move) => isSameOrUnder(path, move.from));
  moves.forEach((move, i) => {
    const label = `moves[${i}] ${move.from} -> ${move.to}`;
    const type = objectType(repo, table.base_commit, move.from);
    if (type === null)
      issues.push({
        code: "from_missing",
        message: `${label}: from does not exist at base_commit`,
      });
    else if (type !== (move.kind === "file" ? "blob" : "tree"))
      issues.push({
        code: "kind_mismatch",
        message: `${label}: kind ${move.kind} but base_commit has a ${type}`,
      });
    if (move.from === move.to) issues.push({ code: "noop", message: `${label}: from equals to` });
    else if (isSameOrUnder(move.to, move.from))
      issues.push({ code: "to_inside_from", message: `${label}: to is inside its own from` });
    moves.forEach((other, j) => {
      if (j <= i) return;
      const pair = `moves[${i}] and moves[${j}]`;
      if (isSameOrUnder(move.from, other.from) || isSameOrUnder(other.from, move.from))
        issues.push({
          code: "from_overlap",
          message: `${pair}: from paths overlap (${move.from}, ${other.from})`,
        });
      if (isSameOrUnder(move.to, other.to) || isSameOrUnder(other.to, move.to))
        issues.push({
          code: "to_collision",
          message: `${pair}: to paths collide (${move.to}, ${other.to})`,
        });
    });
    if (objectType(repo, table.base_commit, move.to) !== null && !freed(move.to))
      issues.push({ code: "to_collision", message: `${label}: to already exists at base_commit` });
    for (const ancestor of ancestors(move.to)) {
      if (objectType(repo, table.base_commit, ancestor) === "blob" && !freed(ancestor))
        issues.push({
          code: "to_collision",
          message: `${label}: ancestor ${ancestor} is a file at base_commit`,
        });
    }
  });
  if (issues.length > 0) return { ok: false, issues };
  const ordered = orderMoves(moves);
  if (!ordered)
    return {
      ok: false,
      issues: [{ code: "cycle", message: "moves form a cycle (to waits for another from)" }],
    };
  return { ok: true, table, ordered };
}

/** to が別の move の from を解放待ちにする依存を topo 順に並べる。循環なら null。 */
function orderMoves(moves: readonly MoveEntry[]): MoveEntry[] | null {
  const waitsFor = moves.map((move, i) =>
    moves.flatMap((other, j) => (j !== i && isSameOrUnder(move.to, other.from) ? [j] : [])),
  );
  const done = new Set<number>();
  const ordered: MoveEntry[] = [];
  while (ordered.length < moves.length) {
    const next = moves.findIndex((_, i) => !done.has(i) && waitsFor[i].every((j) => done.has(j)));
    if (next < 0) return null;
    done.add(next);
    ordered.push(moves[next]);
  }
  return ordered;
}

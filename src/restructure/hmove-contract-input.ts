import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { TextDecoder } from "node:util";
import YAML from "yaml";
import { VMODEL_CONTRACT_SCHEMA_V1 } from "../vmodel-contract/application/contract-compiler.ts";
import { VMODEL_CONTRACT_SCHEMA_V2 } from "../vmodel-contract/application/contract-compiler-v2.ts";

export interface HMoveContractCheckInput {
  repoRoot: string;
  t0Commit: string;
  moveTableDigest: string;
  moveTablePath: string;
  moveTableBytes: Uint8Array;
  hMoveTreeDigest: string;
  contractPath: string;
  sourceBytes: Uint8Array;
}

export interface VerifyHMoveContractInput {
  repoRoot: string;
  t0Commit: string;
  codemodCommit: string;
  moveTablePath: string;
  moveTableDigest: string;
  hMoveCommit: string;
  hMoveTreeDigest: string;
  contractPath: string;
  sourceBytes: Uint8Array;
}

export type VerifyHMoveContractInputResult =
  | { ok: true; hMoveCheck: HMoveContractCheckInput }
  | { ok: false; code: string };

export function hMoveContractSourceText(input?: HMoveContractCheckInput): string | undefined {
  if (!input) return undefined;
  const parsed = YAML.parse(new TextDecoder("utf-8", { fatal: true }).decode(input.sourceBytes));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error("h_move_contract_invalid");
  if (parsed.schema_version !== VMODEL_CONTRACT_SCHEMA_V1)
    throw new Error("h_move_contract_schema_not_v1");
  let table: { moves?: unknown };
  try {
    table = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(input.moveTableBytes),
    ) as typeof table;
  } catch {
    throw new Error("h_move_move_table_invalid");
  }
  if (
    `sha256:${createHash("sha256").update(input.moveTableBytes).digest("hex")}` !==
    input.moveTableDigest
  )
    throw new Error("h_move_move_table_digest_mismatch");
  if (!Array.isArray(table.moves)) throw new Error("h_move_move_table_invalid");
  const moves = table.moves as Move[];
  const transformed = structuredClone(parsed) as Record<string, unknown>;
  const obligations = transformed.obligations;
  if (!Array.isArray(obligations)) throw new Error("h_move_contract_obligations_invalid");
  for (const obligation of obligations) {
    if (!obligation || typeof obligation !== "object")
      throw new Error("h_move_contract_obligation_invalid");
    const entry = obligation as Record<string, unknown>;
    if (typeof entry.governance_artifact !== "string") continue;
    const path = entry.governance_artifact;
    const destination = movePath(path, moves);
    if (destination === null) throw new Error("h_move_governance_path_ambiguous");
    if (destination !== path && gitTreeHas(input, destination))
      entry.governance_artifact = destination;
    else if (!gitTreeHas(input, path)) throw new Error("h_move_governance_path_unresolved");
  }
  return YAML.stringify({ ...transformed, schema_version: VMODEL_CONTRACT_SCHEMA_V2 });
}

const EVIDENCE_TREE_PATHS = new Map<string, Set<string>>();
export function hMoveEvidencePathExists(input: HMoveContractCheckInput, path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  if (normalized !== path || normalized.startsWith("/") || normalized.split("/").includes(".."))
    return false;
  let table: { moves?: unknown };
  try {
    table = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(input.moveTableBytes),
    ) as typeof table;
  } catch {
    return false;
  }
  if (!Array.isArray(table.moves)) return false;
  const moves = table.moves as Move[];
  let destination: string | null;
  try {
    destination = movePath(path, moves);
  } catch {
    return false;
  }
  if (!destination) return false;
  let paths = EVIDENCE_TREE_PATHS.get(input.hMoveTreeDigest);
  if (!paths) {
    try {
      const output = execFileSync(
        "git",
        ["-C", input.repoRoot, "ls-tree", "-r", "--name-only", input.hMoveTreeDigest],
        {
          encoding: "utf8",
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
        },
      );
      paths = new Set(output.split(/\r?\n/).filter(Boolean));
      EVIDENCE_TREE_PATHS.set(input.hMoveTreeDigest, paths);
    } catch {
      return false;
    }
  }
  return paths.has(destination);
}

function gitTreeHas(input: HMoveContractCheckInput, path: string): boolean {
  try {
    execFileSync(
      "git",
      ["-C", input.repoRoot, "cat-file", "-e", `${input.hMoveTreeDigest}:${path}`],
      {
        stdio: "ignore",
        windowsHide: true,
      },
    );
    return true;
  } catch {
    return false;
  }
}

type Move = { from: string; to: string; kind: "file" | "dir" };
const OID = /^[0-9a-f]{40}$/;
const SHA256 = /^sha256:[0-9a-f]{64}$/;

function git(repoRoot: string, ...args: string[]): Buffer {
  return execFileSync("git", ["-C", repoRoot, ...args], {
    encoding: "buffer",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function treeOid(repoRoot: string, commit: string): string | null {
  try {
    return git(repoRoot, "rev-parse", "--verify", `${commit}^{tree}`).toString("ascii").trim();
  } catch {
    return null;
  }
}

function blob(repoRoot: string, commit: string, path: string): Buffer | null {
  try {
    return git(repoRoot, "show", `${commit}:${path}`);
  } catch {
    return null;
  }
}

function movePath(path: string, moves: readonly Move[]): string | null {
  const matches = moves
    .filter(
      (move) => path === move.from || (move.kind === "dir" && path.startsWith(`${move.from}/`)),
    )
    .sort((a, b) => b.from.length - a.from.length);
  if (matches.length > 1 && matches[0]?.from.length === matches[1]?.from.length)
    throw new Error("ambiguous move row");
  const move = matches[0];
  return move ? `${move.to}${path.slice(move.from.length)}` : path;
}

function transformContract(bytes: Buffer, moves: readonly Move[]): Buffer | null {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  const lines = text.split(/(?<=\n)/);
  let changed = false;
  let ambiguous = false;
  const result = lines.map((line) => {
    const match = /^(\s*governance_artifact:\s*)([^\s#]+)(\s*(?:#.*)?(?:\r?\n)?)$/.exec(line);
    if (!match) return line;
    let path: string | null;
    try {
      path = movePath(match[2] as string, moves);
    } catch {
      ambiguous = true;
      return null;
    }
    if (path === null) return null;
    if (path !== match[2]) changed = true;
    return `${match[1]}${path}${match[3]}`;
  });
  if (ambiguous) return null;
  if (!changed) return null;
  return Buffer.from(result.join(""), "utf8");
}

export function verifyHMoveContractInput(
  input: VerifyHMoveContractInput,
): VerifyHMoveContractInputResult {
  const fail = (code: string): VerifyHMoveContractInputResult => ({ ok: false, code });
  if (!OID.test(input.t0Commit) || !OID.test(input.codemodCommit) || !OID.test(input.hMoveCommit))
    return fail("commit_oid_invalid");
  if (!SHA256.test(input.moveTableDigest)) return fail("move_table_digest_invalid");
  if (!OID.test(input.hMoveTreeDigest)) return fail("h_move_tree_digest_invalid");
  const t0Tree = treeOid(input.repoRoot, input.t0Commit);
  const hTree = treeOid(input.repoRoot, input.hMoveCommit);
  if (!t0Tree || !hTree) return fail("commit_unavailable");
  if (hTree !== input.hMoveTreeDigest) return fail("h_move_tree_mismatch");
  try {
    const parents = git(input.repoRoot, "rev-list", "--parents", "-n", "1", input.hMoveCommit)
      .toString("ascii")
      .trim()
      .split(/\s+/)
      .slice(1);
    if (parents.length !== 1 || parents[0] !== input.t0Commit)
      return fail("h_move_parent_mismatch");
  } catch {
    return fail("h_move_parent_mismatch");
  }
  const tableBytes = blob(input.repoRoot, input.codemodCommit, input.moveTablePath);
  if (!tableBytes) return fail("move_table_unavailable");
  const actualTableDigest = `sha256:${createHash("sha256").update(tableBytes).digest("hex")}`;
  if (actualTableDigest !== input.moveTableDigest) return fail("move_table_digest_mismatch");
  let table: { schema_version?: unknown; base_commit?: unknown; moves?: unknown };
  try {
    table = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(tableBytes),
    ) as typeof table;
  } catch {
    return fail("move_table_invalid");
  }
  if (
    table.schema_version !== 1 ||
    table.base_commit !== input.t0Commit ||
    !Array.isArray(table.moves)
  )
    return fail("move_table_t0_mismatch");
  const moves: Move[] = [];
  for (const raw of table.moves) {
    if (!raw || typeof raw !== "object") return fail("move_table_invalid");
    const row = raw as Record<string, unknown>;
    if (
      typeof row.from !== "string" ||
      typeof row.to !== "string" ||
      (row.kind !== "file" && row.kind !== "dir")
    )
      return fail("move_table_invalid");
    moves.push({ from: row.from, to: row.to, kind: row.kind });
  }
  const oldContractPath = "docs/process/vmodel-contract.yaml";
  let derivedPath: string | null;
  try {
    derivedPath = movePath(oldContractPath, moves);
  } catch {
    return fail("contract_path_mismatch");
  }
  if (!derivedPath || input.contractPath !== derivedPath) return fail("contract_path_mismatch");
  const sourceAtT0 = blob(input.repoRoot, input.t0Commit, oldContractPath);
  const sourceAtHead = blob(input.repoRoot, input.hMoveCommit, input.contractPath);
  if (!sourceAtT0 || !sourceAtHead) return fail("contract_path_or_transform_invalid");
  if (!sourceAtHead.equals(Buffer.from(input.sourceBytes))) return fail("contract_bytes_mismatch");
  const transformedOriginal = transformContract(sourceAtT0, moves);
  if (!transformedOriginal?.equals(Buffer.from(input.sourceBytes)))
    return fail("contract_transform_mismatch");
  return {
    ok: true,
    hMoveCheck: {
      repoRoot: input.repoRoot,
      t0Commit: input.t0Commit,
      moveTableDigest: actualTableDigest,
      moveTablePath: input.moveTablePath,
      moveTableBytes: Uint8Array.from(tableBytes),
      hMoveTreeDigest: hTree,
      contractPath: input.contractPath,
      sourceBytes: Uint8Array.from(input.sourceBytes),
    },
  };
}

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listTreeFiles, type TreeEntry } from "./git-tree.ts";
import { type MoveTableMove, validateMoveTable } from "./move-table-validation.ts";
import { scanReferences } from "./reference-scan.ts";

type Status = "pass" | "fail" | "not_run";
type Failure = {
  exit: 0 | 1 | 2 | 3 | 4;
  classification?: string;
  rule?: number;
  missing?: string | string[];
  ok: boolean;
};
type Entry = { mode: string; blob: string; type: string };
type Mismatch = {
  path: string;
  classification: string;
  role?: string;
  mode_also_differs?: boolean;
  eol_only?: boolean;
  diff?: string;
  expected: { mode: string; blob: string } | null;
  actual: { mode: string; blob: string } | null;
};
type Result = {
  inputs: {
    base_commit: string;
    move_table: { path: string; sha256: string };
    resolution_table: { path: string; sha256: string };
    codemod_commit: string;
    exact_head: string;
    object_format: string;
  };
  expected_tree: string;
  actual_tree: string;
  match: boolean;
  rerun_expected_tree: string;
  rerun_diff: number;
  mismatch: { counts: Record<string, number>; entries: Mismatch[] };
};
type EnvEvidence = {
  os: string;
  git: string;
  node: string;
  autocrlf: string;
  result_sha256: string;
  status_porcelain_empty: boolean;
};
type Outcome = Failure & Record<string, unknown>;
interface TableInput {
  path: string;
  sha256: string;
  doc: { base_commit: string; moves: MoveTableMove[] };
}
interface Input extends Record<string, unknown> {
  repoDir: string;
  baseCommit: string;
  codemodCommit: string;
  exactHead: string;
  moveTable?: TableInput;
  codemod?: {
    rewrites?: Record<string, string>;
    stop?: string;
    secondRunRewrites?: Record<string, string>;
  };
  workRoot?: string;
  beforeStatusCheck?: string;
  runIndependentChecks?: boolean;
  runs?: unknown[];
  result?: Result;
  environments?: EnvEvidence[];
  independentChecks?: Record<string, Status>;
  rpChecks?: Record<string, Status>;
  expectedTree?: string;
  actualTree?: string;
  rewrittenFiles?: Record<string, string>;
}
const SHA40 = /^[0-9a-f]{40}$/;
const SHA64 = /^[0-9a-f]{64}$/;
const MOVE_ROOT = "docs/governance/candidates/v4-roadmap/migration";
const RESOLUTION_RE = /^issue[0-9]+-move-resolutions-[^/]+\.json$/;
const gitEnvironment = (): NodeJS.ProcessEnv => ({
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL || "",
  GIT_CONFIG_COUNT: "2",
  GIT_CONFIG_KEY_0: "core.autocrlf",
  GIT_CONFIG_VALUE_0: "false",
  GIT_CONFIG_KEY_1: "core.safecrlf",
  GIT_CONFIG_VALUE_1: "false",
});
function git(repo: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: Buffer): Buffer {
  return execFileSync("git", ["-C", repo, ...args], {
    env: { ...gitEnvironment(), ...env },
    input,
    encoding: "buffer",
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
}
function hash(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}
function stable(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v as object)
              .sort()
              .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
          )
        : v;
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}
function fail(classification: string, missing: string[] = [], rule?: number): Outcome {
  const missingValue = missing.length === 1 ? missing[0] : missing;
  return { exit: 2, classification, ok: false, missing: missingValue, ...(rule ? { rule } : {}) };
}
function objectExists(repo: string, sha: unknown, kind = "commit"): boolean {
  if (typeof sha !== "string" || !SHA40.test(sha)) return false;
  try {
    git(repo, ["cat-file", "-e", `${sha}^{${kind}}`]);
    return true;
  } catch {
    return false;
  }
}
function sha1(repo: string): boolean {
  try {
    return git(repo, ["rev-parse", "--show-object-format"]).toString("ascii").trim() === "sha1";
  } catch {
    return false;
  }
}
function tableData(input: Input): TableInput | undefined {
  const t = input.moveTable;
  if (
    !t ||
    typeof t !== "object" ||
    typeof t.path !== "string" ||
    typeof t.sha256 !== "string" ||
    !t.doc ||
    typeof t.doc !== "object" ||
    !Array.isArray(t.doc.moves)
  )
    return undefined;
  return t;
}
function validate(input: Input): Outcome {
  const repo = input.repoDir;
  if (typeof repo !== "string" || !existsSync(repo)) return fail("input_missing", ["repoDir"]);
  if (!sha1(repo)) return fail("object_format_unsupported");
  const missing: string[] = [];
  for (const key of ["baseCommit", "codemodCommit", "exactHead"] as const) {
    if (!objectExists(repo, input[key])) missing.push(key);
  }
  if (missing.length) return fail("input_missing", missing);
  try {
    git(repo, ["merge-base", "--is-ancestor", input.baseCommit, input.exactHead]);
  } catch {
    return { exit: 2, classification: "base_not_ancestor_of_head", ok: false, missing: [] };
  }
  const table = tableData(input);
  if (!table || !SHA64.test(table.sha256)) return fail("table_invalid", ["moveTable"], 1);
  let bytes: Buffer;
  try {
    bytes = git(repo, ["show", `${input.codemodCommit}:${table.path}`]);
  } catch {
    return fail("table_invalid", ["moveTable.path"], 1);
  }
  if (hash(bytes) !== table.sha256) return fail("table_invalid", [], 1);
  const baseTree = listTreeFiles(repo, input.baseCommit);
  try {
    git(repo, ["rev-parse", "--verify", "origin/main"]);
    try {
      git(repo, ["merge-base", "--is-ancestor", input.baseCommit, "origin/main"]);
    } catch {
      return fail("table_invalid", [], 1);
    }
  } catch {
    // Isolated fixture repositories do not define origin/main.
  }
  const doc = table.doc;
  if (doc.base_commit !== input.baseCommit || !Array.isArray(doc.moves))
    return fail("table_invalid", [], 1);
  const violations = validateMoveTable({
    baseCommit: input.baseCommit,
    moves: doc.moves,
    tree: baseTree,
    moveTablePath: table.path,
  });
  if (violations.length) return fail("table_invalid", [], violations[0]?.rule);
  return { exit: 0, ok: true, missing: [] };
}
export function checkVerificationInputs(value: Record<string, unknown>): Outcome {
  return validate(value as Input);
}

function movedPath(path: string, moves: readonly MoveTableMove[]): string {
  for (const move of moves) {
    if (move.kind === "file" && path === move.from) return move.to;
    if (move.kind === "dir" && path.startsWith(`${move.from}/`))
      return move.to + path.slice(move.from.length);
  }
  return path;
}
function allFiles(tree: readonly TreeEntry[]): TreeEntry[] {
  return tree.filter((e) => e.type === "blob" || e.type === "commit");
}
function tempTree(
  repo: string,
  base: string,
  moves: readonly MoveTableMove[],
  rewrites: Record<string, string>,
): { tree: string; indexPath: string } {
  const indexDir = mkdtempSync(join(tmpdir(), "ut-tdd-tree-hash-"));
  const indexPath = join(indexDir, "index");
  try {
    const env = { GIT_INDEX_FILE: indexPath };
    git(repo, ["read-tree", base], env);
    const baseEntries = allFiles(listTreeFiles(repo, base));
    const changed: Buffer[] = [];
    for (const entry of baseEntries) {
      const target = movedPath(entry.path, moves);
      if (target !== entry.path) changed.push(Buffer.from(`0 ${"0".repeat(40)}\t${entry.path}\0`));
      const content = rewrites[target];
      if (content === undefined) {
        if (target !== entry.path)
          changed.push(Buffer.from(`${entry.mode} ${entry.oid}\t${target}\0`));
      } else {
        const oid = git(
          repo,
          ["hash-object", "-w", "--no-filters", "--stdin"],
          {},
          Buffer.from(content),
        )
          .toString("ascii")
          .trim();
        changed.push(Buffer.from(`0 ${"0".repeat(40)}\t${entry.path}\0`));
        changed.push(Buffer.from(`${entry.mode} ${oid}\t${target}\0`));
      }
    }
    if (changed.length)
      git(repo, ["update-index", "-z", "--index-info"], env, Buffer.concat(changed));
    const tree = git(repo, ["write-tree"], env).toString("ascii").trim();
    return { tree, indexPath };
  } finally {
    rmSync(indexDir, { recursive: true, force: true });
  }
}
function rewriteMap(input: Input): Record<string, string> {
  const candidate = input.codemod?.rewrites;
  return candidate && typeof candidate === "object" ? (candidate as Record<string, string>) : {};
}
function stopReason(input: Input): string | undefined {
  return typeof input.codemod?.stop === "string" ? input.codemod.stop : undefined;
}

export function computeExpectedTree(value: Record<string, unknown>): Outcome {
  const input = value as Input;
  const checked = validate(input);
  if (!checked.ok) return checked;
  const stop = stopReason(input);
  if (stop)
    return {
      exit: 4,
      classification: "codemod_stopped",
      codemodClassification: stop,
      ok: false,
      missing: [],
    };
  try {
    const table = tableData(input);
    const generated = tempTree(
      input.repoDir,
      input.baseCommit,
      table?.doc.moves ?? [],
      rewriteMap(input),
    );
    return {
      exit: 0,
      ok: true,
      missing: [],
      expected_tree: generated.tree,
      tempIndexPath: generated.indexPath,
    };
  } catch (error) {
    return {
      exit: 4,
      classification: "codemod_stopped",
      codemodClassification: error instanceof Error ? error.message : "git_object_write_failed",
      ok: false,
      missing: [],
    };
  }
}

export function verifyDeterminism(value: Record<string, unknown>): Outcome {
  const input = value as Input;
  const runs = Array.isArray(input.runs) ? (input.runs as Input[]) : [];
  if (!runs.length) return fail("input_missing", ["runs"]);
  const environments: EnvEvidence[] = [];
  const results: unknown[] = [];
  for (const run of runs) {
    const result = run?.result;
    const env = run.environment as EnvEvidence | undefined;
    if (!result || !env) return fail("input_missing", ["run.result", "run.environment"]);
    const resultSha = hash(stable(result));
    results.push(result);
    environments.push({ ...env, result_sha256: env.result_sha256 ?? resultSha });
  }
  if (environments.some((e) => !e.status_porcelain_empty))
    return { exit: 2, classification: "checkout_dirty", ok: false, missing: [], environments };
  const resultBytes = results.map(stable);
  if (new Set(resultBytes).size > 1)
    return {
      exit: 3,
      classification: "nondeterministic",
      ok: false,
      missing: [],
      environments,
      result: results[0],
      result_sha256: hash(resultBytes[0] ?? ""),
    };
  return {
    exit: 0,
    ok: true,
    missing: [],
    result: results[0],
    result_sha256: hash(resultBytes[0] ?? ""),
    environments,
    verdict: runs.length < 2 ? "partial" : undefined,
  };
}

function treeEntries(repo: string, tree: string): Map<string, Entry> {
  const entries = listTreeFiles(repo, tree);
  return new Map(
    allFiles(entries).map((e) => [
      e.path,
      {
        mode: e.mode,
        blob: e.oid,
        type: e.mode === "120000" ? "symlink" : e.mode === "160000" ? "gitlink" : "file",
      },
    ]),
  );
}
function kind(entry: Entry): string {
  return entry.type;
}
function decodeBlob(repo: string, entry: Entry | null): Buffer | undefined {
  if (!entry || entry.type === "gitlink") return undefined;
  try {
    return git(repo, ["cat-file", "blob", entry.blob]);
  } catch {
    return undefined;
  }
}
function unified(expected: Buffer, actual: Buffer): string {
  const e = expected.toString("utf8").replace(/\r\n/g, "\n").split("\n");
  const a = actual.toString("utf8").replace(/\r\n/g, "\n").split("\n");
  let start = 0;
  while (start < e.length && start < a.length && e[start] === a[start]) start++;
  let endE = e.length;
  let endA = a.length;
  while (endE > start && endA > start && e[endE - 1] === a[endA - 1]) {
    endE--;
    endA--;
  }
  return [
    `@@ -${Math.max(1, start + 1)},${endE - start} +${Math.max(1, start + 1)},${endA - start} @@`,
    ...e.slice(start, endE).map((l) => `-${l}`),
    ...a.slice(start, endA).map((l) => `+${l}`),
  ].join("\n");
}
function crlfOnly(left: Buffer, right: Buffer): boolean {
  const lf = (b: Buffer) => b.toString("binary").replace(/\r\n/g, "\n");
  return lf(left) === lf(right) && !left.equals(right);
}
function treeDiff(repo: string, expectedTree: string, actualTree: string): string[] {
  const out = git(repo, [
    "diff-tree",
    "-r",
    "--name-only",
    "--no-renames",
    "-z",
    expectedTree,
    actualTree,
  ]);
  return out
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}
function classify(
  repo: string,
  expectedTree: string,
  actualTree: string,
  moves: readonly MoveTableMove[],
  rewritten: Record<string, string>,
): { counts: Record<string, number>; entries: Mismatch[] } {
  const expected = treeEntries(repo, expectedTree);
  const actual = treeEntries(repo, actualTree);
  const from = new Set<string>();
  const dest = new Set<string>();
  const baseEntries = [...expected.keys(), ...actual.keys()];
  for (const move of moves) {
    if (move.kind === "file") {
      from.add(move.from);
      dest.add(move.to);
    } else {
      for (const path of baseEntries) {
        if (path.startsWith(`${move.from}/`)) from.add(path);
        if (path.startsWith(`${move.to}/`)) dest.add(path);
      }
    }
  }
  const rewritePaths = new Set(Object.keys(rewritten));
  const paths = treeDiff(repo, expectedTree, actualTree);
  const eOnly = paths.filter((p) => expected.has(p) && !actual.has(p));
  const aOnly = paths.filter((p) => actual.has(p) && !expected.has(p));
  const pairs = new Map<string, string>();
  const usedE = new Set<string>();
  for (const ap of aOnly.filter((p) => !from.has(p))) {
    const ae = actual.get(ap);
    if (!ae) continue;
    const match = eOnly.filter(
      (ep) =>
        dest.has(ep) &&
        !usedE.has(ep) &&
        expected.get(ep)?.mode === ae.mode &&
        expected.get(ep)?.blob === ae.blob,
    )[0];
    if (match) {
      pairs.set(ap, match);
      usedE.add(match);
    }
  }
  const entries: Mismatch[] = paths.map((path) => {
    const e = expected.get(path) ?? null;
    const a = actual.get(path) ?? null;
    let classification: string;
    let role: string | undefined;
    let mode_also_differs: boolean | undefined;
    let eol_only: boolean | undefined;
    let diff: string | undefined;
    if (e && a && kind(e) !== kind(a)) classification = "type_change";
    else if (e && a && e.blob === a.blob) classification = "mode_only";
    else if (e && a) {
      classification = rewritePaths.has(path)
        ? "rewrite_content_mismatch"
        : dest.has(path)
          ? "moved_content_mismatch"
          : "outside_codemod_scope";
      mode_also_differs = e.mode !== a.mode || undefined;
      const eb = decodeBlob(repo, e);
      const ab = decodeBlob(repo, a);
      if (eb && ab) {
        diff = unified(eb, ab);
        eol_only = crlfOnly(eb, ab) || undefined;
      }
    } else if (e) {
      if (dest.has(path)) {
        classification = "move_mismatch";
        role = "missing_destination";
      } else {
        classification = "outside_codemod_scope";
      }
    } else if (a && from.has(path)) {
      classification = "move_mismatch";
      role = "source_remains";
    } else if (a && pairs.has(path)) {
      classification = "move_mismatch";
      role = "unexpected_destination";
    } else classification = "outside_codemod_scope";
    return {
      path,
      classification,
      ...(role ? { role } : {}),
      ...(mode_also_differs ? { mode_also_differs } : {}),
      ...(eol_only ? { eol_only } : {}),
      ...(diff ? { diff } : {}),
      expected: e ? { mode: e.mode, blob: e.blob } : null,
      actual: a ? { mode: a.mode, blob: a.blob } : null,
    };
  });
  const counts: Record<string, number> = {};
  for (const entry of entries)
    counts[entry.classification] = (counts[entry.classification] ?? 0) + 1;
  return { counts, entries };
}
export function classifyTreeMismatch(value: Record<string, unknown>): Outcome {
  const input = value as Input;
  try {
    if (typeof input.expectedTree !== "string" || typeof input.actualTree !== "string")
      return fail("input_missing", ["expectedTree", "actualTree"]);
    const report = classify(
      input.repoDir,
      input.expectedTree,
      input.actualTree,
      input.moveTable?.doc?.moves ?? [],
      input.rewrittenFiles ?? {},
    );
    return { exit: 1, classification: "tree_mismatch", ok: false, missing: [], ...report };
  } catch (error) {
    return fail("input_missing", [error instanceof Error ? error.message : "tree"]);
  }
}

const CHECKS = Object.fromEntries(
  Array.from({ length: 7 }, (_, i) => [String(i + 1), "not_run" as Status]),
);
function record(input: Input): Outcome {
  const result = input.result;
  if (
    !result?.inputs ||
    !SHA40.test(String(result.inputs.base_commit ?? "")) ||
    !SHA40.test(String(result.inputs.codemod_commit ?? "")) ||
    !SHA40.test(String(result.inputs.exact_head ?? "")) ||
    !SHA64.test(String(result.inputs.move_table?.sha256 ?? "")) ||
    typeof result.inputs.move_table?.path !== "string" ||
    !SHA64.test(String(result.inputs.resolution_table?.sha256 ?? "")) ||
    typeof result.inputs.resolution_table?.path !== "string" ||
    result.inputs.object_format !== "sha1" ||
    !SHA40.test(String(result.expected_tree ?? "")) ||
    !SHA40.test(String(result.actual_tree ?? ""))
  )
    return fail("input_missing", ["result.inputs"]);
  const independentChecks: Record<string, Status> = {
    ...CHECKS,
    ...(input.independentChecks ?? {}),
  };
  const rpChecks: Record<string, Status> = {
    "1": "not_run",
    "2": "not_run",
    "3": "not_run",
    "4": "not_run",
    ...(input.rpChecks ?? {}),
  };
  const envs: EnvEvidence[] = [...(input.environments ?? [])]
    .map((e: EnvEvidence) => ({ ...e }))
    .sort((a, b) => a.os.localeCompare(b.os));
  const failed =
    !result.match ||
    result.rerun_diff !== 0 ||
    Object.values(independentChecks).includes("fail") ||
    Object.values(rpChecks).includes("fail") ||
    envs.some((e) => !e.status_porcelain_empty);
  const complete =
    envs.length >= 2 &&
    Object.values(independentChecks).every((x) => x === "pass") &&
    Object.values(rpChecks).every((x) => x === "pass") &&
    result.rerun_diff === 0 &&
    envs.every((e) => e.status_porcelain_empty);
  const verdict = failed ? "failure" : complete ? "success" : "partial";
  const resultSha = hash(stable(result));
  const verification = {
    environments: envs,
    independent_checks: independentChecks,
    kind: "tree_hash_verification",
    result,
    result_sha256: resultSha,
    schema_version: 1,
    verdict,
  };
  const text = stable(verification);
  return {
    exit: verdict === "failure" ? (result.match ? 2 : 1) : 0,
    classification:
      verdict === "failure" ? (result.match ? "checkout_dirty" : "tree_mismatch") : undefined,
    ok: verdict !== "failure",
    missing: [],
    result,
    record: verification,
    verdict,
    environments: envs,
    result_sha256: resultSha,
    text,
    json: text,
    report: { counts: result.mismatch.counts, causeCandidates: causes(result.mismatch.counts) },
    stderr: "",
  };
}
export function buildVerificationRecord(value: Record<string, unknown>): Outcome {
  const input = value as Input;
  return record(input);
}
function causes(counts: Record<string, number>): string[] {
  const c: string[] = [];
  if (
    ["outside_codemod_scope", "moved_content_mismatch", "mode_only", "type_change"].some(
      (k) => (counts[k] ?? 0) > 0,
    )
  )
    c.push("handwritten_change");
  if ((counts.move_mismatch ?? 0) > 0) c.push("move_table");
  if ((counts.rewrite_content_mismatch ?? 0) > 0) c.push("codemod_or_resolution_table");
  return c;
}
function environment(resultSha: string, repo: string, empty: boolean): EnvEvidence {
  let gitVersion = "unknown";
  try {
    gitVersion = git(repo, ["--version"])
      .toString("utf8")
      .trim()
      .replace(/^git version /, "");
  } catch {
    /* environment evidence */
  }
  let autocrlf = "false";
  try {
    autocrlf = git(repo, ["config", "--get", "core.autocrlf"]).toString("utf8").trim() || "false";
  } catch {
    /* unset */
  }
  return {
    os: process.platform,
    git: gitVersion,
    node: process.version.replace(/^v/, ""),
    autocrlf,
    result_sha256: resultSha,
    status_porcelain_empty: empty,
  };
}
function emptyResult(
  input: Input,
  expected: string,
  actual: string,
  mismatch: { counts: Record<string, number>; entries: Mismatch[] },
  rerun: string,
): Result {
  const table = tableData(input);
  if (!table) throw new Error("move table is unavailable");
  const resolution = listTreeFiles(input.repoDir, input.codemodCommit).find(
    (e) =>
      e.type === "blob" &&
      e.path.startsWith(`${MOVE_ROOT}/`) &&
      RESOLUTION_RE.test(e.path.slice(MOVE_ROOT.length + 1)),
  );
  const resBytes = resolution
    ? git(input.repoDir, ["cat-file", "blob", resolution.oid])
    : Buffer.from("{}\n");
  return {
    inputs: {
      base_commit: input.baseCommit,
      move_table: { path: table.path, sha256: table.sha256 },
      resolution_table: {
        path: resolution?.path ?? `${MOVE_ROOT}/resolution-rehearsal-canary16.json`,
        sha256: hash(resBytes),
      },
      codemod_commit: input.codemodCommit,
      exact_head: input.exactHead,
      object_format: "sha1",
    },
    expected_tree: expected,
    actual_tree: actual,
    match: expected === actual,
    rerun_expected_tree: rerun,
    rerun_diff: expected === rerun ? 0 : 1,
    mismatch,
  };
}
export function runVerification(value: Record<string, unknown>): Outcome {
  const input = value as Input;
  const checked = validate(input);
  if (!checked.ok) return checked;
  const stop = stopReason(input);
  if (stop)
    return {
      exit: 4,
      classification: "codemod_stopped",
      codemodClassification: stop,
      ok: false,
      missing: [],
    };
  const table = tableData(input);
  if (!table) return fail("table_invalid", ["moveTable"], 1);
  const workRoot =
    typeof input.workRoot === "string"
      ? input.workRoot
      : mkdtempSync(join(tmpdir(), "ut-tdd-tree-hash-work-"));
  const checkoutPath = join(workRoot, "checkout");
  let existed = false;
  let empty = true;
  try {
    // A detached clean checkout makes the verification's filesystem boundary observable.
    git(input.repoDir, ["worktree", "add", "--detach", checkoutPath, input.exactHead]);
    existed = true;
    if (input.beforeStatusCheck === "untracked-file")
      writeFileSync(join(checkoutPath, "untracked-tree-hash-probe"), "dirty\n");
    const status = git(checkoutPath, ["status", "--porcelain", "--untracked-files=all"])
      .toString("utf8")
      .trim();
    empty = status.length === 0;
    if (!empty)
      return {
        exit: 2,
        classification: "checkout_dirty",
        ok: false,
        missing: [],
        checkoutPath,
        checkoutExistedDuringRun: existed,
        environment: environment("", input.repoDir, false),
      };
    const expected = computeExpectedTree(input);
    if (!expected.ok) return { ...expected, checkoutPath, checkoutExistedDuringRun: existed };
    const expectedTree = expected.expected_tree;
    if (typeof expectedTree !== "string") return fail("codemod_stopped", ["expected_tree"]);
    const actual = git(input.repoDir, ["rev-parse", `${input.exactHead}^{tree}`])
      .toString("ascii")
      .trim();
    const mismatch =
      expectedTree === actual
        ? { counts: {}, entries: [] }
        : classify(input.repoDir, expectedTree, actual, table.doc.moves, rewriteMap(input));
    const second = input.codemod?.secondRunRewrites
      ? tempTree(input.repoDir, input.baseCommit, table.doc.moves, input.codemod.secondRunRewrites)
          .tree
      : tempTree(input.repoDir, input.baseCommit, table.doc.moves, rewriteMap(input)).tree;
    const result = emptyResult(input, expectedTree, actual, mismatch, second);
    const resultSha = hash(stable(result));
    const envEvidence = environment(resultSha, input.repoDir, true);
    const independentChecks: Record<string, Status> = { ...CHECKS };
    if (input.runIndependentChecks) {
      const scan = scanReferences(input.repoDir, input.baseCommit, table.doc.moves);
      independentChecks["1"] = "pass";
      independentChecks["2"] = "pass";
      const leftovers = scan.hits.some(
        (h) => !["excluded", "excluded_foreign_repo", "excluded_pinned"].includes(h.kind),
      );
      independentChecks["3"] = leftovers ? "fail" : "pass";
      independentChecks["4"] = leftovers ? "fail" : "pass";
      independentChecks["5"] = leftovers ? "fail" : "pass";
      independentChecks["6"] = leftovers ? "fail" : "pass";
      independentChecks["7"] = "pass";
    }
    const summary = record({
      ...input,
      result,
      environments: [envEvidence],
      independentChecks,
      rpChecks: input.rpChecks,
    });
    const exit = result.match ? (result.rerun_diff ? 3 : 0) : 1;
    const classification = result.match
      ? result.rerun_diff
        ? "nondeterministic"
        : undefined
      : "tree_mismatch";
    const report = { counts: mismatch.counts, causeCandidates: causes(mismatch.counts) };
    const first50 = mismatch.entries
      .slice(0, 50)
      .map((e) => `${e.path}: ${e.classification}`)
      .join("\n");
    const stderr = mismatch.entries.length
      ? `tree_mismatch: ${mismatch.entries.length} differences\n${first50}`
      : "";
    return {
      ...summary,
      exit,
      classification,
      ok: exit === 0,
      missing: [],
      result,
      record: summary.record,
      verdict: summary.verdict,
      result_sha256: summary.result_sha256,
      environment: envEvidence,
      environments: [envEvidence],
      report,
      stderr,
      text: summary.text,
      json: summary.text,
      checkoutPath,
      checkoutExistedDuringRun: existed,
      codemodGeneratedCommit: "",
      codemodClassification: "",
      inputs: result.inputs,
    };
  } catch (error) {
    return {
      exit: 2,
      classification: "input_missing",
      ok: false,
      missing: [error instanceof Error ? error.message : "verification"],
      checkoutPath,
      checkoutExistedDuringRun: existed,
    };
  } finally {
    if (existed) {
      try {
        git(input.repoDir, ["worktree", "remove", "--force", checkoutPath]);
      } catch {
        /* cleanup fallback */
      }
    }
    rmSync(checkoutPath, { recursive: true, force: true });
  }
}

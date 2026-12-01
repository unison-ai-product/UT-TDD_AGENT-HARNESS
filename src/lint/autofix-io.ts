/**
 * 落とす前の自動修正の I/O adapter (UTV4-FR-084 / AC-100)。
 * 契約: docs/design/harness/L6-function-design/autofix-before-fail.md (§4 処理の流れ)。
 * git は読み取りだけ (stage、commit、stash、checkout、reset をしない)。書くのは対象 file とその退避だけ。
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  type AutofixResult,
  type AutofixTools,
  classifyTarget,
  emptyResult,
  exitCodeOf,
  finalizeResult,
  hasGeneratedMarker,
  mergeResults,
  planFile,
  renderAutofixResult,
} from "./autofix.ts";

export interface AutofixOptions {
  cwd: string;
  check: boolean;
  base?: string;
  /** pre-push の stdin。無ければ `--base` か `origin/main` を起点にする。 */
  stdin?: string;
  json: boolean;
}

interface Range {
  base: string;
  target: string;
}

const ZERO_SHA = /^0+$/;
const BACKUP_NAME = /^(.+)\.autofix-orig\.([0-9a-f]{12})\.[A-Za-z0-9]+$/;
const DEFAULT_INCLUDES = ["src/**/*.ts", "tests/**/*.ts"];
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const rand = (): string => randomBytes(4).toString("hex");

function git(root: string, args: string[], input?: Buffer): Buffer | null {
  const run = spawnSync("git", args, {
    cwd: root,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    input,
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
  });
  return run.status === 0 && run.error === undefined ? run.stdout : null;
}

function gitText(root: string, args: string[]): string | null {
  return git(root, args)?.toString("utf8").trim() ?? null;
}

function failure(rule: string, subject: string, mode: AutofixResult["mode"]): AutofixResult {
  const result = emptyResult(mode);
  result.unfixable.push({ path: subject, rule });
  return finalizeResult(result);
}

/** §4 の 1。stdin (pre-push) の各行、`--base`、`origin/main` の順で範囲を決める。 */
export function resolveRanges(
  root: string,
  opts: { base?: string; stdin?: string },
): Range[] | { rule: string; subject: string } {
  const head = gitText(root, ["rev-parse", "HEAD"]);
  if (head === null) return { rule: "autofix-range-unavailable", subject: "HEAD" };
  const resolve = (ref: string): string | null =>
    gitText(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  if (opts.base !== undefined) {
    const base = resolve(opts.base);
    return base === null
      ? { rule: "autofix-range-unavailable", subject: opts.base }
      : [{ base, target: head }];
  }
  if (opts.stdin === undefined) {
    const base = resolve("origin/main");
    return base === null
      ? { rule: "autofix-range-unavailable", subject: "origin/main" }
      : [{ base, target: head }];
  }
  const ranges: Range[] = [];
  for (const line of opts.stdin.split(/\r?\n/)) {
    const [, local, , remote] = line.trim().split(/\s+/);
    if (local === undefined || ZERO_SHA.test(local)) continue;
    const base =
      remote === undefined || ZERO_SHA.test(remote)
        ? gitText(root, ["merge-base", local, "origin/main"])
        : remote;
    if (base === null || base === "")
      return { rule: "autofix-range-unavailable", subject: local.slice(0, 12) };
    ranges.push({ base, target: local });
  }
  return ranges;
}

function biomeIncludes(root: string): string[] {
  for (const name of ["biome.json", "biome.jsonc"]) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as { files?: { includes?: string[] } };
      return parsed.files?.includes ?? [];
    } catch {
      return [];
    }
  }
  return DEFAULT_INCLUDES;
}

function biomeBinary(): string | null {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require.resolve("@biomejs/biome/package.json");
    const bin = join(dirname(pkg), "bin", "biome");
    return existsSync(bin) ? bin : null;
  } catch {
    return null;
  }
}

function makeTools(root: string): AutofixTools {
  const bin = biomeBinary();
  const run = (args: string[], cwd: string, input?: string) =>
    spawnSync(process.execPath, [bin ?? "", ...args], {
      cwd,
      input,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
    });
  const stdinTool =
    (sub: string[]) =>
    (path: string, text: string): string | null => {
      if (bin === null) return null;
      const out = run([...sub, `--stdin-file-path=${path}`], root, text);
      return out.status === 0 && out.error === undefined ? out.stdout : null;
    };
  return {
    format: stdinTool(["format"]),
    safeFix: stdinTool(["check", "--write"]),
    hasDiagnostics: (path, text) => {
      if (bin === null) return null;
      const dir = mkdtempSync(join(tmpdir(), "utautofix-biome-"));
      try {
        for (const name of ["biome.json", "biome.jsonc"])
          if (existsSync(join(root, name))) copyFileSync(join(root, name), join(dir, name));
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), text);
        const out = run(["check", "--error-on-warnings", path], dir);
        return out.error !== undefined ? null : out.status !== 0;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function worktreeEol(root: string, path: string): "lf" | "crlf" {
  const out = gitText(root, ["check-attr", "eol", "--", path]);
  return out?.endsWith("eol: crlf") ? "crlf" : "lf";
}

/** `git status` の XY。無ければ clean。untracked は見ない。 */
function statusOf(root: string, path: string): string {
  const out = git(root, ["status", "--porcelain=v1", "--untracked-files=no", "--", path]);
  return out === null ? "??" : out.toString("utf8").slice(0, 2);
}

function backupsFor(root: string, path: string): string[] {
  const dir = join(root, dirname(path));
  if (!existsSync(dir)) return [];
  const prefix = `${basename(path)}.autofix-orig.`;
  return readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && BACKUP_NAME.test(name))
    .map((name) => (dirname(path) === "." ? name : `${dirname(path)}/${name}`));
}

export interface WriteHooks {
  beforeWrite?: () => void;
  afterRename?: () => void;
  afterLink?: () => void;
}

type WriteOutcome = "fixed" | "skippedChanged" | "conflict" | "failed";

/** §4 の 5。他者の編集を上書きしない書き込み。成功時は退避を残して `backup` に載せる。 */
export function writeWithBackup(
  abs: string,
  text: string,
  evalHash: string,
  eol: "lf" | "crlf",
  hooks: WriteHooks = {},
): { outcome: WriteOutcome; backup?: string } {
  const current = existsSync(abs) ? sha256(readFileSync(abs)) : "";
  if (current !== evalHash) return { outcome: "skippedChanged" };
  const id = rand();
  const tmp = `${abs}.autofix-tmp.${id}`;
  const backup = `${abs}.autofix-orig.${evalHash.slice(0, 12)}.${id}`;
  try {
    hooks.beforeWrite?.();
    writeFileSync(tmp, eol === "crlf" ? text.replaceAll("\n", "\r\n") : text);
    renameSync(abs, backup);
    hooks.afterRename?.();
  } catch {
    rmSync(tmp, { force: true });
    return { outcome: "failed" };
  }
  try {
    if (sha256(readFileSync(backup)) !== evalHash) {
      if (!existsSync(abs)) linkSync(backup, abs);
      rmSync(tmp, { force: true });
      return { outcome: "conflict", backup };
    }
    linkSync(tmp, abs);
    hooks.afterLink?.();
    unlinkSync(tmp);
    return { outcome: "fixed", backup };
  } catch {
    rmSync(tmp, { force: true });
    return { outcome: "conflict", backup };
  }
}

/** 退避の後始末。write mode では消す (hash 一致のみ)、check-only では報告だけ。 */
function settleBackups(
  root: string,
  paths: string[],
  mode: AutofixResult["mode"],
  result: AutofixResult,
  notices: string[],
): void {
  for (const path of paths) {
    for (const rel of backupsFor(root, path)) {
      const hash = BACKUP_NAME.exec(basename(rel))?.[2] ?? "";
      if (mode === "check-only") {
        notices.push(
          `autofix: 退避 ${rel} が残っている (次の write 実行で後始末される。check-only では消さない)`,
        );
      } else if (sha256(readFileSync(join(root, rel))).startsWith(hash)) {
        rmSync(join(root, rel), { force: true });
      } else {
        result.unfixable.push({ path: rel, rule: "autofix-conflict" });
      }
    }
  }
}

function evaluateRange(
  root: string,
  range: Range,
  opts: AutofixOptions,
  tools: AutofixTools,
  notices: string[],
): AutofixResult {
  const head = gitText(root, ["rev-parse", "HEAD"]);
  const mode: AutofixResult["mode"] = !opts.check && range.target === head ? "write" : "check-only";
  const result = emptyResult(mode);
  const listed = git(root, [
    "diff",
    "--name-only",
    "-z",
    "--diff-filter=ACMR",
    `${range.base}...${range.target}`,
  ]);
  if (listed === null) return failure("autofix-range-unavailable", range.base.slice(0, 12), mode);
  const paths = listed.toString("utf8").split("\0").filter(Boolean);
  settleBackups(root, paths, mode, result, notices);
  const includes = biomeIncludes(root);
  for (const path of paths) evaluateFile(root, range, path, mode, includes, tools, result);
  return finalizeResult(result);
}

function evaluateFile(
  root: string,
  range: Range,
  path: string,
  mode: AutofixResult["mode"],
  includes: string[],
  tools: AutofixTools,
  result: AutofixResult,
): void {
  const entry = gitText(root, ["ls-tree", range.target, "--", path]) ?? "";
  const blob = git(root, ["show", `${range.target}:${path}`]);
  if (blob === null) return;
  const text = blob.includes(0) ? null : decodeUtf8(blob);
  const target = classifyTarget(path, {
    biomeIncludes: includes,
    isBinary: blob.includes(0),
    isSymlink: entry.startsWith("120000"),
    generated: text !== null && hasGeneratedMarker(text),
  });
  if (!target.eligible) return;
  if (text === null) {
    result.unfixable.push({ path, rule: "readability" });
    return;
  }
  const plan = planFile(path, text, target.classes, tools);
  result.unfixable.push(...plan.unfixable);
  if (plan.fixedText === null) return;
  const entryResult = { path, classes: plan.classes };
  const abs = join(root, path);
  const eol = worktreeEol(root, path);
  const status = statusOf(root, path);
  const worktree = existsSync(abs) ? readFileSync(abs) : Buffer.alloc(0);
  const normalized = worktree.toString("utf8").replaceAll("\r\n", "\n");
  const isHead = mode === "write" || range.target === gitText(root, ["rev-parse", "HEAD"]);
  if (isHead && normalized === plan.fixedText && status[0] === " ") {
    result.pending.push(entryResult);
    return;
  }
  if (mode === "check-only") {
    result.wouldFix.push(path);
    return;
  }
  if (status.trim() !== "") {
    result.skippedDirty.push(path);
    return;
  }
  const written = writeWithBackup(abs, plan.fixedText, sha256(worktree), eol);
  if (written.outcome === "fixed") {
    result.fixed.push(entryResult);
    if (written.backup !== undefined) result.backups.push(relativeTo(root, written.backup));
  } else if (written.outcome === "skippedChanged") result.skippedChanged.push(path);
  else if (written.outcome === "conflict")
    result.unfixable.push({ path, rule: "autofix-conflict" });
  else result.unfixable.push({ path, rule: "autofix-write-failed" });
}

function relativeTo(root: string, abs: string): string {
  return abs.slice(root.length + 1).replaceAll("\\", "/");
}

function decodeUtf8(bytes: Buffer): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** CLI の本体。結果の出力と終了コードを返す (標準出力 / 標準エラーへは書かない)。 */
export function runAutofix(opts: AutofixOptions): {
  exitCode: number;
  stdout: string;
  stderr: string;
} {
  const mode: AutofixResult["mode"] = opts.check ? "check-only" : "write";
  const render = (result: AutofixResult, notices: string[] = []) => ({
    exitCode: exitCodeOf(result),
    stdout: renderAutofixResult(result, opts.json ? "json" : "text"),
    stderr: notices.map((n) => `${n}\n`).join(""),
  });
  const root = gitText(opts.cwd, ["rev-parse", "--show-toplevel"]);
  if (root === null)
    return render(failure("autofix-range-unavailable", "(not a git repository)", mode));
  const ranges = resolveRanges(root, opts);
  if (!Array.isArray(ranges)) return render(failure(ranges.rule, ranges.subject, mode));
  const tools = makeTools(root);
  const notices: string[] = [];
  const results = ranges.map((range) => evaluateRange(root, range, opts, tools, notices));
  const merged = results.length === 0 ? finalizeResult(emptyResult(mode)) : mergeResults(results);
  return render(merged, [...new Set(notices)]);
}

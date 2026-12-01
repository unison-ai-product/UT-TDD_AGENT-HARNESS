import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/**
 * FR-084 / AC-100 の Red 用 fixture。凍結済み L6 `autofix-before-fail.md` の CLI 契約
 * (`ut-tdd autofix [--check] [--base <sha>] [--json]`、終了コード 0 / 10 / 11 / 1) を、
 * temp の git repo に対する黒箱の呼び出しで確かめる。実 repo は読まない。
 */
export const AUTOFIX_SCHEMA = "autofix-result.v1";

const cliPath = join(process.cwd(), "src", "cli.ts");
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
  GIT_CONFIG_GLOBAL: "",
  GIT_CONFIG_SYSTEM: "",
};

export interface FixedEntry {
  path: string;
  classes: string[];
}
export interface AutofixResult {
  schema_version: string;
  mode: string;
  fixed: FixedEntry[];
  pending: FixedEntry[];
  backups: string[];
  wouldFix: string[];
  skippedDirty: string[];
  skippedChanged: string[];
  unfixable: { path: string; rule: string }[];
  ok: boolean;
}
export interface AutofixRun {
  status: number | null;
  stdout: string;
  stderr: string;
  result: AutofixResult;
}

export function git(dir: string, args: string[]): string {
  const run = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: gitEnv,
    windowsHide: true,
  });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr}`);
  return run.stdout;
}

export function write(dir: string, path: string, text: string): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

export function read(dir: string, path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

/** 整形済みの `src/a.ts` だけを持つ repo。`base` はその commit。 */
export function makeRepo(): { dir: string; base: string } {
  const dir = mkdtempSync(join(tmpdir(), "utautofix-"));
  git(dir, ["init", "-q", "-b", "main"]);
  write(
    dir,
    "biome.json",
    JSON.stringify({
      files: { includes: ["src/**/*.ts"] },
      formatter: { indentStyle: "space", indentWidth: 2, lineWidth: 100 },
      javascript: { formatter: { quoteStyle: "double", semicolons: "always" } },
    }),
  );
  write(dir, ".gitattributes", "* text=auto eol=lf\n");
  write(dir, "package.json", '{"name":"autofix-fixture","private":true}\n');
  write(dir, "src/a.ts", "export const a = 1;\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-q", "-m", "base"]);
  return { dir, base: git(dir, ["rev-parse", "HEAD"]).trim() };
}

/** 明示 path だけ stage して commit する。 */
export function commit(dir: string, files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) {
    write(dir, path, text);
    git(dir, ["add", path]);
  }
  git(dir, ["commit", "-q", "-m", "change"]);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}

/**
 * `ut-tdd autofix --json` を実行する。結果が契約の JSON でなければ、ここで assert の形で落とす
 * (未実装のコマンドが「何も変えなかった」ことを理由に通ってしまわないため)。
 */
export function runAutofix(dir: string, args: string[]): AutofixRun {
  const run = spawnSync("node", [cliPath, "autofix", "--json", ...args], {
    cwd: dir,
    encoding: "utf8",
    env: gitEnv,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  let parsed: AutofixResult | null = null;
  try {
    parsed = JSON.parse(run.stdout) as AutofixResult;
  } catch {
    parsed = null;
  }
  const detail = `exit=${run.status} stdout=${run.stdout.slice(0, 300)} stderr=${run.stderr.slice(0, 300)}`;
  if (parsed === null || parsed.schema_version !== AUTOFIX_SCHEMA) {
    throw new Error(`autofix did not return ${AUTOFIX_SCHEMA}: ${detail}`);
  }
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, result: parsed };
}

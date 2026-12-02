import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import type { PreflightResult } from "./hosted-pack-source-preflight-workflow.ts";
import { commit, git, initFixture } from "./hosted-pack-source-trailer-preflight.ts";

type Ready = Extract<PreflightResult, { kind: "ready" }>;
export type Mutation =
  | "valid"
  | "missing"
  | "duplicate"
  | "duplicate-empty"
  | "empty"
  | "nonhex"
  | "uppercase"
  | "short"
  | "missing-object"
  | "wrong-object"
  | "other-head";

function inside(root: string, path: string): string {
  const result = resolve(root, path);
  if (result !== root && !result.startsWith(`${root}${sep}`))
    throw new Error(`path outside fixture: ${path}`);
  return result;
}

/** Prepare Git objects without loading or executing source checkout files. */
export function fixture(
  root: string,
  scratch: string,
  step: Ready,
  mutation: Mutation,
): { c1: string; c2: string; sourceSha: string; suppliedSha: string; sentinel: string } {
  const pack = inside(root, step.packCheckoutPath);
  const source = inside(root, step.sourceCheckoutPath);
  if (pack === source || pack.startsWith(`${source}${sep}`))
    throw new Error("invalid checkout paths");
  const packTree = initFixture(pack);
  const sourceTree = initFixture(source);
  const sourceSha = commit(source, sourceTree, "source\n");
  const blobSha = git(source, ["hash-object", "-w", "--stdin"], Buffer.from("blob fixture"))
    .toString()
    .trim();
  const sentinel = join(source, "source-execution-sentinel.sh");
  writeFileSync(sentinel, `#!/bin/bash\nprintf invoked > '${join(scratch, "source-execution")}'\n`);
  chmodSync(sentinel, 0o755);
  const other = commit(source, sourceTree, "other\n", sourceSha);
  git(source, ["update-ref", "HEAD", mutation === "other-head" ? other : sourceSha]);
  const values: Record<Mutation, string> = {
    valid: `Source-Commit: ${sourceSha}`,
    missing: `Source-Commit: ${sourceSha}\nnot a trailer body line`,
    duplicate: `Source-Commit: ${sourceSha}\nSource-Commit: ${sourceSha}`,
    "duplicate-empty": `Source-Commit: ${sourceSha}\nSource-Commit:`,
    empty: "Source-Commit:",
    nonhex: `Source-Commit: ${"g".repeat(40)}`,
    uppercase: `Source-Commit: ${sourceSha.toUpperCase()}`,
    short: `Source-Commit: ${sourceSha.slice(0, 12)}`,
    "missing-object": `Source-Commit: ${"0".repeat(40)}`,
    "wrong-object": `Source-Commit: ${blobSha}`,
    "other-head": `Source-Commit: ${sourceSha}`,
  };
  const c1 = commit(pack, packTree, `fixture\n\n${values[mutation]}\n`);
  const c2 = commit(pack, packTree, "C2\n", c1);
  git(pack, ["update-ref", "HEAD", c2]);
  git(pack, ["tag", "v0.0.0-canary.1", c2]);
  if (git(pack, ["rev-list", "--parents", "-n", "1", c2]).toString().trim() !== `${c2} ${c1}`)
    throw new Error("fixture C2 parent mismatch");
  const suppliedSha =
    mutation === "missing-object"
      ? "0".repeat(40)
      : mutation === "wrong-object"
        ? blobSha
        : sourceSha;
  return { c1, c2, sourceSha, suppliedSha, sentinel };
}

function emittedFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return emittedFiles(path);
    if (!entry.isFile()) throw new Error(`unsupported evidence entry: ${path}`);
    return [readFileSync(path, "utf8")];
  });
}

export function calibrateSentinel(sentinel: string, scratch: string): void {
  const marker = join(scratch, "source-execution");
  if (existsSync(marker)) throw new Error("sentinel marker exists before calibration");
  const result = spawnSync("/bin/bash", [sentinel], {
    env: { PATH: "", HOME: scratch },
    encoding: "utf8",
  });
  if (
    result.error ||
    result.status !== 0 ||
    !existsSync(marker) ||
    readFileSync(marker, "utf8") !== "invoked"
  )
    throw new Error("source sentinel calibration failed");
}

function expand(value: string, step: Ready, root: string, c1: string): string {
  const replaced = value.replace(/\$\{\{[^}]*\}\}/g, (expression) => {
    if (expression === step.c1Expression) return c1;
    if (/^\$\{\{\s*github\.workspace\s*\}\}$/.test(expression)) return root;
    throw new Error(`unmapped workflow expression: ${expression}`);
  });
  if (replaced.includes("${{")) throw new Error("malformed expression");
  return replaced;
}

/** Execute only the reviewed extracted step with a read-only Git command wrapper. */
export function trial(
  root: string,
  scratch: string,
  step: Ready,
  c1: string,
  c2: string,
): {
  status: number;
  stdout: string;
  stderr: string;
  trace: string;
  output: string;
  evidence: string;
} {
  if (process.platform === "win32") throw new Error("bounded Bash trial requires POSIX");
  const executable = spawnSync("which", ["git"], { encoding: "utf8" });
  const actualGit = executable.stdout.trim();
  if (
    executable.status !== 0 ||
    !isAbsolute(actualGit) ||
    /['\n]/.test(actualGit) ||
    /['\n]/.test(root) ||
    /['\n]/.test(scratch)
  )
    throw new Error("cannot safely quote fixture or Git path");
  const bin = join(scratch, "trial-bin");
  mkdirSync(bin);
  const trace = join(scratch, "git-trace");
  const wrapper = join(bin, "git");
  // The wrapper admits only object reads in the two isolated fixture repositories.
  const pack = inside(root, step.packCheckoutPath);
  const source = inside(root, step.sourceCheckoutPath);
  const rejected = join(scratch, "trial-rejected");
  writeFileSync(
    wrapper,
    `#!/bin/bash
set -eu
printf '%s\n' "$*" >> '${trace}'
reject() {
  printf '%s\n' "$1" >> '${rejected}'
  exit "$1"
}
repo="$PWD"
if [ "\${1-}" = -C ]; then
  [ "$#" -ge 3 ] || reject 91
  case "$2" in
    /*) repo=$(/usr/bin/realpath -m -- "$2") ;;
    *) repo=$(/usr/bin/realpath -m -- "$PWD/$2") ;;
  esac
  shift 2
fi
case "$repo" in '${pack}'|'${source}') ;; *) reject 92 ;; esac
case "\${1-}" in diff-tree|cat-file|rev-parse) ;; *) reject 93 ;; esac
exec /usr/bin/env -i PATH=/usr/bin:/bin HOME='${root}' \
  GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null '${actualGit}' -C "$repo" "$@"
`,
  );
  chmodSync(wrapper, 0o755);
  const marker = join(scratch, "forbidden-execution");
  for (const name of ["node", "npm", "npx", "bun", "claude", "gh", "curl", "wget"]) {
    const markerCommand = join(bin, name);
    writeFileSync(
      markerCommand,
      `#!/bin/bash
printf '%s\n' '${name}' >> '${marker}'
exit 94
`,
    );
    chmodSync(markerCommand, 0o755);
  }
  const body = expand(step.body, step, root, c1);
  if (
    /\b(?:eval|exec|enable|builtin|command|trap)\b|\bPATH\s*=|`|(?:^|[;&|\n(])\s*(?:(?:source|\.)\s|\/)/m.test(
      body,
    )
  )
    throw new Error("unsupported shell construct in bounded trial");
  const cwd = inside(root, expand(step.workingDirectory ?? ".", step, root, c1));
  const output = join(scratch, "github-output");
  const summary = join(scratch, "github-summary");
  const runnerTemp = join(scratch, "runner-temp");
  mkdirSync(runnerTemp);
  writeFileSync(output, "");
  writeFileSync(summary, "");
  const env: NodeJS.ProcessEnv = {
    PATH: bin,
    HOME: root,
    LANG: "C",
    GITHUB_WORKSPACE: root,
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary,
    RUNNER_TEMP: runnerTemp,
    GITHUB_SHA: c2,
    GITHUB_REF: "refs/tags/v0.0.0-canary.1",
    GITHUB_REF_NAME: "v0.0.0-canary.1",
    GITHUB_EVENT_NAME: step.event,
  };
  for (const [key, value] of Object.entries(step.env)) {
    if (
      !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ||
      ["PATH", "HOME", "BASH_ENV", "ENV", "SHELLOPTS"].includes(key) ||
      key.startsWith("GIT_") ||
      key.startsWith("GITHUB_") ||
      key.startsWith("RUNNER_")
    )
      throw new Error(`unsafe environment key ${key}`);
    env[key] = expand(value, step, root, c1);
  }
  const result = spawnSync(
    "/bin/bash",
    ["--noprofile", "--norc", "-e", "-o", "pipefail", "-c", body],
    { cwd, env, encoding: "utf8", timeout: 5000 },
  );
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`trial terminated: ${result.signal}`);
  if (existsSync(marker))
    throw new Error(`forbidden process invoked: ${readFileSync(marker, "utf8")}`);
  if (existsSync(join(scratch, "source-execution")))
    throw new Error("source sentinel was executed");
  if (existsSync(rejected))
    throw new Error(`Git wrapper rejected the step: ${readFileSync(rejected, "utf8")}`);
  if ([91, 92, 93, 126, 127].includes(result.status))
    throw new Error(`trial infrastructure rejected the step (${result.status}): ${result.stderr}`);
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    trace: existsSync(trace) ? readFileSync(trace, "utf8") : "",
    output: readFileSync(output, "utf8"),
    evidence: [
      result.stdout,
      result.stderr,
      readFileSync(output, "utf8"),
      readFileSync(summary, "utf8"),
      ...emittedFiles(runnerTemp),
    ].join("\n"),
  };
}

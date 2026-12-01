import { execFileSync } from "node:child_process";

type GitExecOptions = NonNullable<Parameters<typeof execFileSync>[2]>;

/**
 * Run a hook's Git read using the shared, optional-lock-free child environment.
 * The argument vector must retain the repository's explicit `-C <root>` form.
 */
export function runHookReadOnlyGit(
  args: readonly string[],
  options: GitExecOptions & { encoding: BufferEncoding },
): string;
export function runHookReadOnlyGit(args: readonly string[], options?: GitExecOptions): Buffer;
export function runHookReadOnlyGit(
  args: readonly string[],
  options: GitExecOptions = {},
): string | Buffer {
  if (options.shell === true) throw new Error("Hook Git reads cannot use a shell");
  assertReadOnlyGitArgs(args);

  const inheritedEnv = options.env ?? process.env;
  const env: NodeJS.ProcessEnv = { ...inheritedEnv };
  for (const key of Object.keys(env)) {
    if (process.platform === "win32" ? key.toUpperCase() === "GIT_OPTIONAL_LOCKS" : key === "GIT_OPTIONAL_LOCKS") {
      delete env[key];
    }
  }
  env.GIT_OPTIONAL_LOCKS = "0";

  return execFileSync("git", [...args], { ...options, env });
}

function assertReadOnlyGitArgs(args: readonly string[]): void {
  if (args.some((arg) => typeof arg !== "string") || args.length < 3 || args[0] !== "-C" || !args[1]) {
    throw new Error("Hook Git reads require `-C <repository> <read-command>` arguments");
  }

  const command = args[2];
  const rest = args.slice(3);
  const valid =
    (command === "status" &&
      (same(rest, ["--porcelain"]) ||
        same(rest, ["--porcelain=v1", "-z", "--untracked-files=all"]))) ||
    (command === "diff" && same(rest, ["--cached", "--name-only"])) ||
    (command === "rev-parse" && validRevParse(rest)) ||
    (command === "log" &&
      rest.length === 2 &&
      /^-\d+$/u.test(rest[0]!) &&
      rest[1] === "--format=%h %s") ||
    (command === "show" && rest.length === 1 && /^[0-9a-f^{}]+:[^\0]+$/iu.test(rest[0]!)) ||
    (command === "ls-tree" && rest.length === 3 && /^[0-9a-f^{}]+$/iu.test(rest[0]!) && rest[1] === "--") ||
    (command === "ls-files" &&
      (same(rest, ["-z"]) || (rest.length === 3 && rest[0] === "-s" && rest[1] === "--"))) ||
    (command === "remote" && same(rest, ["get-url", "origin"]));

  if (!valid) throw new Error(`Disallowed hook Git read: ${[command, ...rest].join(" ")}`);
}

function validRevParse(args: readonly string[]): boolean {
  return (
    same(args, ["--short", "HEAD"]) ||
    same(args, ["--show-object-format"]) ||
    same(args, ["HEAD"]) ||
    same(args, ["--show-toplevel"]) ||
    same(args, ["--path-format=absolute", "--git-common-dir"]) ||
    same(args, ["--path-format=absolute", "--git-dir"]) ||
    same(args, ["--is-inside-work-tree"]) ||
    same(args, ["--abbrev-ref", "HEAD"])
  );
}

function same(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

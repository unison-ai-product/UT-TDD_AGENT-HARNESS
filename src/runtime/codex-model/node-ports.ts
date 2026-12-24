/**
 * Codex の一覧の取得 (Issue #2939)。
 * 契約: dev/docs/design/harness/L6-function-design/codex-model-series-resolution.md §4.2、
 *       dev/docs/design/harness/L6-function-design/codex-gui-lane-model-currency.md §5.3
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  buildProviderInvocation,
  newestVersioned,
  type ProviderInvocation,
  type VersionedCandidate,
} from "../adapter.ts";
import {
  type CodexModelRoute,
  codexModelRecordRoot,
  createCodexModelRecordStore,
} from "./record-store.ts";
import type { CodexModelListOutput, CodexModelPorts } from "./resolution.ts";

const LIST_ARGS = ["debug", "models"] as const;
const LIST_MAX_BUFFER = 64 * 1024 * 1024;
export const CODEX_CLI_LIST_TIMEOUT_MS = 30_000;
const EXTENSION_PREFIX = "openai.chatgpt-";
const EXTENSION_BIN_PREFIX: Partial<Record<NodeJS.Platform, string>> = {
  win32: "windows-",
  darwin: "macos-",
  linux: "linux-",
};

const homeOf = (env: NodeJS.ProcessEnv): string => env.USERPROFILE ?? env.HOME ?? homedir();

export function codexHomeOf(env: NodeJS.ProcessEnv): string {
  return env.CODEX_HOME || join(homeOf(env), ".codex");
}

function directoryNames(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

/** VS Code の拡張機能のうち、最も新しい版に同梱された `codex`。無ければ undefined。 */
export function resolveGuiCodexCommand(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const root = join(homeOf(env), ".vscode", "extensions");
  const binPrefix = EXTENSION_BIN_PREFIX[platform];
  if (binPrefix === undefined) return undefined;
  const executable = platform === "win32" ? "codex.exe" : "codex";
  const candidates: VersionedCandidate[] = directoryNames(root)
    .filter((name) => name.startsWith(EXTENSION_PREFIX))
    .flatMap((name) =>
      directoryNames(join(root, name, "bin"))
        .filter((bin) => bin.startsWith(binPrefix))
        .map((bin) => ({
          path: join(root, name, "bin", bin, executable),
          version: name.slice(EXTENSION_PREFIX.length),
        })),
    );
  return newestVersioned(candidates) ?? undefined;
}

export interface FetchCodexModelListInput {
  readonly route: CodexModelRoute;
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
}

function listInvocation(input: FetchCodexModelListInput): ProviderInvocation | undefined {
  if (input.route === "gui") {
    const command = resolveGuiCodexCommand(input.env);
    return command === undefined ? undefined : { command, args: [...LIST_ARGS] };
  }
  return buildProviderInvocation({
    provider: "codex",
    command: "codex",
    args: [...LIST_ARGS],
    opts: { env: input.env },
  });
}

/** その経路の engine で一覧を 1 回取得する。取れなければ undefined (例外を出さない)。 */
export function fetchCodexModelList(
  input: FetchCodexModelListInput,
): CodexModelListOutput | undefined {
  try {
    const invocation = listInvocation(input);
    if (!invocation) return undefined;
    const run = spawnSync(invocation.command, invocation.args, {
      encoding: "utf8",
      env: input.env,
      killSignal: "SIGKILL",
      maxBuffer: LIST_MAX_BUFFER,
      shell: invocation.shell ?? false,
      stdio: ["ignore", "pipe", "ignore"],
      timeout: input.timeoutMs,
      windowsHide: true,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments ?? false,
    });
    const endedAt = new Date();
    if (run.error || run.status !== 0) return undefined;
    const cachePath = join(codexHomeOf(input.env), "models_cache.json");
    const cacheText = existsSync(cachePath) ? readFileSync(cachePath, "utf8") : undefined;
    return { stdout: run.stdout, cacheText, endedAt };
  } catch {
    return undefined;
  }
}

/** CLI の経路の本番 port。 */
export function nodeCodexCliModelPorts(repoRoot: string): CodexModelPorts {
  const store = createCodexModelRecordStore(codexModelRecordRoot(repoRoot), "cli");
  return {
    fetchList: () =>
      fetchCodexModelList({
        route: "cli",
        env: process.env,
        timeoutMs: CODEX_CLI_LIST_TIMEOUT_MS,
      }),
    readRecord: store.read,
    writeRecord: store.write,
    now: () => new Date(),
  };
}

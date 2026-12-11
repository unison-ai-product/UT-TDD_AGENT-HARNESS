import { execFileSync } from "node:child_process";

export interface SystemCommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: Uint8Array;
  timeout?: number;
}

/** Low-level Git and Node process access for domain-neutral repository IO. */
export class SystemGitCommandPort {
  private readonly repoRoot: string;

  constructor(repoRoot: string) {
    this.repoRoot = repoRoot;
  }

  run(args: readonly string[], options: SystemCommandOptions = {}): Uint8Array {
    return execFileSync("git", ["-C", this.repoRoot, ...args], {
      encoding: "buffer",
      maxBuffer: 64 * 1024 * 1024,
      stdio: options.input ? ["pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
      windowsHide: true,
      ...(options.env ? { env: options.env } : {}),
      ...(options.input ? { input: options.input } : {}),
      ...(options.timeout ? { timeout: options.timeout } : {}),
    });
  }

  runNode(args: readonly string[], options: SystemCommandOptions = {}): Buffer {
    return execFileSync(process.execPath, [...args], {
      encoding: "buffer",
      maxBuffer: 64 * 1024 * 1024,
      stdio: options.input ? ["pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
      ...(options.cwd ? { cwd: options.cwd } : {}),
      windowsHide: true,
      ...(options.env ? { env: options.env } : {}),
      ...(options.input ? { input: options.input } : {}),
      ...(options.timeout ? { timeout: options.timeout } : {}),
    });
  }
}

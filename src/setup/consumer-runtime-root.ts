import { existsSync, realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import type { ConsumerNodeRuntimeIdentity } from "./consumer-node-runtime.ts";

export function assertSetupRuntimeRoot(
  identity: ConsumerNodeRuntimeIdentity,
  repoRoot: string,
): void {
  const expectedRoot = resolve(repoRoot);
  const expectedRuntime = resolve(expectedRoot, ".ut-tdd", "runtime");
  if (
    resolve(identity.consumer_root) !== expectedRoot ||
    resolve(identity.runtime_root) !== expectedRuntime
  )
    throw new Error("consumer_runtime_external_path");
  try {
    const rootReal = realpathSync.native(expectedRoot);
    const identityRootReal = realpathSync.native(identity.consumer_root);
    if (rootReal !== identityRootReal) throw new Error("consumer_runtime_external_path");
    if (existsSync(identity.runtime_root)) {
      const runtimeReal = realpathSync.native(identity.runtime_root);
      const rel = relative(rootReal, runtimeReal);
      if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`))
        throw new Error("consumer_runtime_external_path");
    }
  } catch (error) {
    if (error instanceof Error && error.message === "consumer_runtime_external_path") throw error;
    throw new Error("consumer_runtime_external_path");
  }
}

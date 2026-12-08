/**
 * optional adapter の検出 stub (Red 段、Issue #2276)。
 * L6 `status-optional-adapters.md` の契約形だけを持ち、判定は常に false を返す。
 */
import type { PathFs } from "./path-lookup.ts";

export interface OptionalAdapterFs extends PathFs {
  isDirectory(path: string): boolean;
}

export interface OptionalAdapterDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homeDir?: string;
  fs?: OptionalAdapterFs;
}

export interface OptionalAdapterDetection {
  detected: boolean;
  configured: boolean;
}

export function detectAntigravity(_deps: OptionalAdapterDeps = {}): OptionalAdapterDetection {
  return { detected: false, configured: false };
}

export function detectOptionalAdapters(deps: OptionalAdapterDeps = {}): {
  antigravity: OptionalAdapterDetection;
} {
  return { antigravity: detectAntigravity(deps) };
}

import type { PlacementRegistryPort } from "./placement-registry-port.ts";

/**
 * 置き場 registry の解決口 (L6 placement-guard §1)。registry の実体 `src/schema/file-placement.ts`
 * は Issue #2234 受入条件 2 の成果物で、まだ無い。それまでは `undefined` を返し、
 * guard は `registry-unavailable` で fail-open、doctor は warning を出す (L6 §2 規則 2、§3)。
 * registry が入ったら、この関数だけをその adapter に差し替える。
 */
export function resolvePlacementRegistry(): PlacementRegistryPort | undefined {
  return undefined;
}

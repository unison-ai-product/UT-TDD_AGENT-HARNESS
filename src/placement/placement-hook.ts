import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { evaluatePlacementWrites } from "./placement-guard.ts";
import type { PlacementRegistryPort } from "./placement-registry-port.ts";

export interface PlacementHookResult {
  blocked: boolean;
  message: string;
  /** hook の終了コード (deny なら 2、それ以外は fail-open で 0)。 */
  exitCode: 0 | 2;
}

/**
 * PreToolUse hook の置き場判定 (L6 placement-guard §2)。判定は純関数、ここは marker の読み取り・
 * one-shot 消費・audit 追記の I/O だけを持つ。内部エラーは fail-open。registry は呼び出し側が渡す
 * (hook は `resolvePlacementRegistry()` の結果を渡し、test は port を直接渡す。env 経由の注入口は持たない)。
 */
export function runPlacementGuard(input: {
  repoRoot: string;
  targets: readonly string[];
  sessionId: string;
  registry: PlacementRegistryPort | undefined;
}): PlacementHookResult {
  const marker = join(input.repoRoot, ".ut-tdd", "state", "placement-override");
  const audit = join(input.repoRoot, ".ut-tdd", "logs", "placement-overrides.jsonl");
  try {
    const reason = existsSync(marker) ? readFileSync(marker, "utf8") : null;
    const decision = evaluatePlacementWrites({
      targets: input.targets.map((targetPath) => ({
        targetPath,
        targetExists: existsSync(join(input.repoRoot, targetPath)),
      })),
      registry: input.registry,
      overrideReason: reason,
    });
    if (decision.reason === "override") {
      mkdirSync(dirname(audit), { recursive: true });
      appendFileSync(
        audit,
        `${JSON.stringify({
          ts: new Date().toISOString(),
          target: input.targets.join(", "),
          reason: reason?.trim(),
          sessionId: input.sessionId,
        })}\n`,
      );
      rmSync(marker, { force: true });
    }
    const blocked = decision.decision === "deny";
    return { blocked, message: decision.message, exitCode: blocked ? 2 : 0 };
  } catch {
    return { blocked: false, message: "", exitCode: 0 };
  }
}

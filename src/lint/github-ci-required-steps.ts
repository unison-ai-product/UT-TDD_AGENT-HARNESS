// harness-check の必須 step の表と、setup-node の版の参照の契約。
import { NODE_TOOLCHAIN_POLICY } from "./toolchain-pin.ts";

export const SOURCE_REQUIRED_STEPS = [
  { label: "checkout", any: ["actions/checkout (pinned)"] },
  // Issue #472 (S1-c, PLAN-L7-522): source CI の harness 実行系は node/npm route のみを
  // required step とする。setup-bun は撤去済み。tests 側の実 bun spawn は Issue #506 /
  // PR #508 で退役済みで、残存 debt は src/cli/distribution.ts の 2 件のみ
  // (Issue #134 / PLAN-L7-462 の別 exit criteria に帰属する)。
  { label: "setup-node", any: ["actions/setup-node (pinned)"] },
  { label: "frozen install", any: ["npm ci"] },
  { label: "github guard", any: ["github guard"] },
  { label: "design protection", any: ["github design-protection"] },
  { label: "typecheck", any: ["npm run typecheck"] },
  { label: "db rebuild", any: ["db rebuild"] },
  { label: "full tests", any: ["npm run test"] },
  { label: "lint", any: ["npm run lint"] },
  { label: "audit quality", any: ["audit quality"] },
  { label: "full doctor", any: ["src/cli.ts doctor"] },
] as const;

export const PACK_REQUIRED_STEPS = [
  { label: "checkout", any: ["actions/checkout (pinned)"] },
  { label: "setup-node", any: ["actions/setup-node (pinned)"] },
  { label: "frozen install", any: ["npm ci --no-audit --no-fund"] },
  { label: "typecheck", any: ["npm run typecheck"] },
  { label: "pack tests", any: ["npm run test:pack"] },
  { label: "lint", any: ["npm run lint"] },
  { label: "setup projection", any: ["node src/cli.ts setup --solo"] },
  { label: "source setup smoke doctor", any: ["node src/cli.ts doctor --setup-smoke"] },
  { label: "setup smoke doctor", any: ["node .ut-tdd/bin/ut-tdd.mjs doctor --setup-smoke"] },
] as const;

/**
 * setup-node の版の参照 (Issue #1873)。source と Pack は `.node-version` だけを読み、consumer template は
 * 配り先に `.node-version` が無いので審査済みの版の literal を持つ。source runtime は step の完全一致が見る。
 */
export function nodeVersionReferenceProblems(
  steps: readonly { uses?: string; with?: Record<string, unknown> }[],
  consumer: boolean,
): string[] {
  const expected = consumer ? NODE_TOOLCHAIN_POLICY.nodeVersion : ".node-version";
  return steps
    .filter((step) => step.uses?.startsWith("actions/setup-node@"))
    .flatMap((step) => {
      const literal = step.with?.["node-version"];
      const file = step.with?.["node-version-file"];
      const [value, other] = consumer ? [literal, file] : [file, literal];
      if (value === expected && other === undefined) return [];
      return [
        `setup-node must read ${expected} (node-version=${literal ?? "none"}, node-version-file=${file ?? "none"})`,
      ];
    });
}

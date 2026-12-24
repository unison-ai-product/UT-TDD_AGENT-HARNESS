import type { MergeGateConfig } from "../../../src/feedback/merge-gate-config.ts";
import type { HoldFacts } from "../../../src/feedback/merge-hold.ts";
import type { MergeGateFacts } from "../../../src/feedback/review-merge-gate.ts";

/** hold ラベルが一切無い事実 (#2477)。pr merge の fake ports が必須の readHoldFacts に使う。 */
export const noHoldFacts = (): HoldFacts => ({
  prLabels: [],
  issues: [],
  unreadable: [],
  labelsReadable: true,
});

/** open で checks green の PR の観測。 */
export function openPrFacts(pr: number, head: string): MergeGateFacts {
  return {
    pr,
    headSha: head,
    evaluatedHeadSha: head,
    state: "OPEN",
    checksGreen: true,
    isDraft: false,
    mergeable: "MERGEABLE",
  };
}

/** PoC admission の対象外 (poc ラベルも poc/* head も無い) PR の事実 (#2470)。pr merge の fake ports が必須の readPocAdmissionFacts に使う。 */
export const noPocFacts = () => ({
  headRef: "feat/x",
  baseRef: "main",
  ledgerText: "[]",
  ledgerAbsent: false,
  linkedIssues: [] as {
    number: number;
    state: "open" | "closed";
    labels: string[];
    body: string;
  }[],
});

/** 対象外 (policy 文書・設計書に触れない) PR の事実 (#2556)。pr merge の fake ports が必須の readPolicyFacts に使う。 */
export const noPolicyFacts = () => ({ changedPaths: [] as string[], statuses: [] });

/** 導入先の設定が無い PR の gate 設定 (#1526)。gh の port を差し替える試験が、対象でない設定の読み取りを外すのに使う。 */
export const noGateConfig = (): MergeGateConfig => ({
  defaultBranch: "main",
  mergeMethod: "merge",
  requiredChecks: null,
});

/** hold / policy / PoC admission の 3 つの必須 port を「対象外」で束ねる (pr merge の fake ports に展開する)。 */
export const noGuardFacts = {
  readHoldFacts: noHoldFacts,
  readPolicyFacts: noPolicyFacts,
  readPocAdmissionFacts: noPocFacts,
};

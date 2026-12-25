import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { logicalDocFile } from "../shared/logical-scan.ts";
import {
  analyzeForwardFreezeContracts,
  analyzePairFreeze,
  analyzeRefactorQaReleaseContracts,
  analyzeVerificationGroups,
  forwardFreezeContractMessages,
  loadPairDocs,
  loadRefactorQaReleaseContractInput,
  refactorQaReleaseContractMessages,
  verificationGroupMessages,
  verificationGroupsOk,
} from "../vmodel/lint.ts";

export function checkVerificationGroupsResult(repoRoot: string): {
  messages: string[];
  ok: boolean;
} {
  try {
    if (!statSync(repoRoot).isDirectory()) throw new Error("repo root is not a directory");
    const docs = loadPairDocs(repoRoot);
    const { orphans } = analyzePairFreeze(docs);
    const groups = analyzeVerificationGroups(docs, orphans);
    return { messages: verificationGroupMessages(groups), ok: verificationGroupsOk(groups) };
  } catch {
    return {
      messages: ["verification - violation: verification group lint could not run"],
      ok: false,
    };
  }
}

export function checkVerificationGroups(repoRoot: string): string[] {
  return checkVerificationGroupsResult(repoRoot).messages;
}

export function checkForwardFreezeContractsResult(repoRoot: string): {
  messages: string[];
  ok: boolean;
} {
  try {
    const result = analyzeForwardFreezeContracts(loadPairDocs(repoRoot));
    return { messages: forwardFreezeContractMessages(result), ok: result.ok };
  } catch {
    return {
      messages: [
        "forward-freeze-contracts - violation: forward freeze contract lint could not run",
      ],
      ok: false,
    };
  }
}

export function checkRefactorQaReleaseContractsResult(repoRoot: string): {
  messages: string[];
  ok: boolean;
} {
  try {
    const result = analyzeRefactorQaReleaseContracts(loadRefactorQaReleaseContractInput(repoRoot));
    return { messages: refactorQaReleaseContractMessages(result), ok: result.ok };
  } catch {
    return {
      messages: [
        "refactor-qa-release-contracts - violation: refactor/QA release contract lint could not run",
      ],
      ok: false,
    };
  }
}

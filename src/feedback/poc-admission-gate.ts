/**
 * `runPrMerge` の PoC admission (issue #2470、L6 poc-merge-admission.md §6)。
 * port が無い・throw する・判定が deny のとき reason を返す。「分からない」を対象外にしない。
 */
import {
  evaluatePocMergeAdmission,
  type PocAdmissionFacts,
} from "../github/poc-merge-admission.ts";

export function pocAdmissionReasons(
  readFacts: ((pr: number) => PocAdmissionFacts) | undefined,
  pr: number,
): string[] {
  if (readFacts === undefined) return ["poc_admission_unavailable:port_missing"];
  try {
    return evaluatePocMergeAdmission(readFacts(pr)).reasons;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return [`poc_admission_unavailable:${detail}`];
  }
}

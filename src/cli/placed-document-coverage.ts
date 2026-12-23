import { resolveLogicalRootDoc } from "../shared/dual-root-docs.ts";
import {
  type ClassifyTaskInput,
  classifyProposalDocumentCoverage,
  type ProposalDocumentCoverage,
} from "../task/classify.ts";

/**
 * 必要文書の一覧の path を、読む人が開ける実際の置き場にして返す (#2868)。分類の表は論理名を持つので、
 * 本体の checkout では移動の前後のうち実在するほうへ解決する。導入先と、どちらにも無い文書はそのまま。
 */
export function placedDocumentCoverage(
  input: ClassifyTaskInput,
  repoRoot: string = process.cwd(),
): ProposalDocumentCoverage {
  const coverage = classifyProposalDocumentCoverage(input);
  const place = <T extends { path: string }>(docs: readonly T[]): T[] =>
    docs.map((doc) => ({ ...doc, path: resolveLogicalRootDoc(repoRoot, doc.path) }));
  return {
    ...coverage,
    required_design_docs: place(coverage.required_design_docs),
    required_test_docs: place(coverage.required_test_docs),
  };
}

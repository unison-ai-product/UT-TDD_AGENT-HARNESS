/** AC-111 (c): Issue 参照の lint (純関数)。Red 段階の骨格で、実装は Green の PR で入れる。 */
export type IssueRefRule =
  | "issue-ref-bare"
  | "issue-ref-baseline-stale"
  | "issue-ref-baseline-grew";

export interface IssueRefFinding {
  rule: IssueRefRule;
  subject: string;
  line: number;
}

export interface IssueRefDoc {
  path: string;
  text: string;
}

export interface IssueRefConfig {
  /** `#N` だけの形を猶予する既存文書の path (縮小のみ)。 */
  grandfathered: readonly string[];
  /** 比較元の猶予一覧。null は導入 PR (増加の検査をしない)。 */
  previousGrandfathered: readonly string[] | null;
}

export function checkIssueRefs(_input: {
  docs: readonly IssueRefDoc[];
  config: IssueRefConfig;
}): IssueRefFinding[] {
  throw new Error("checkIssueRefs: not implemented (Red)");
}

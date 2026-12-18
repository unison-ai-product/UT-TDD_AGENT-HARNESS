/**
 * AC-111 (c): `#N` だけの Issue 参照を拒否する lint (純関数)。
 * 契約は docs/design/harness/L6-function-design/forward-compat-reservation.md §6。
 * file・process・時刻に触れず、入力を書き換えず、例外を投げない。
 */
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

const FENCE = /^\s*(```|~~~)/;
const INLINE_CODE = /`[^`\n]*`/g;
const URL = /https?:\/\/\S+/g;
const ISSUE_REF = /#(\d+)(?![0-9A-Za-z_])/g;
const QUALIFIER = /[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const blank = (s: string): string => s.replace(/[^\n]/g, " ");

/** 数えない場所 (fenced code、inline code、URL) を同じ長さの空白に置き換える。行番号と列は保つ。 */
function maskLines(text: string): string[] {
  let inFence = false;
  return text.split(/\r?\n/).map((line) => {
    if (FENCE.test(line)) {
      inFence = !inFence;
      return blank(line);
    }
    if (inFence) return blank(line);
    return line.replace(INLINE_CODE, blank).replace(URL, blank);
  });
}

function bareRefsIn(doc: IssueRefDoc): IssueRefFinding[] {
  const findings: IssueRefFinding[] = [];
  maskLines(doc.text).forEach((line, index) => {
    for (const match of line.matchAll(ISSUE_REF)) {
      const at = match.index ?? 0;
      if (at > 0 && line[at - 1] === "(") continue; // anchor: [x](#section)
      if (QUALIFIER.test(line.slice(0, at))) continue; // owner/repo#N は正
      findings.push({ rule: "issue-ref-bare", subject: doc.path, line: index + 1 });
    }
  });
  return findings;
}

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function checkIssueRefs(input: {
  docs: readonly IssueRefDoc[];
  config: IssueRefConfig;
}): IssueRefFinding[] {
  const { docs, config } = input;
  const grandfathered = new Set(config.grandfathered);
  const findings: IssueRefFinding[] = [];

  for (const doc of docs) {
    const bare = bareRefsIn(doc);
    if (!grandfathered.has(doc.path)) {
      findings.push(...bare);
    } else if (bare.length === 0) {
      findings.push({ rule: "issue-ref-baseline-stale", subject: doc.path, line: 0 });
    }
  }

  if (config.previousGrandfathered !== null) {
    const previous = new Set(config.previousGrandfathered);
    for (const path of config.grandfathered) {
      if (!previous.has(path)) {
        findings.push({ rule: "issue-ref-baseline-grew", subject: path, line: 0 });
      }
    }
  }

  return findings.sort(
    (a, b) => byCodePoint(a.subject, b.subject) || a.line - b.line || byCodePoint(a.rule, b.rule),
  );
}

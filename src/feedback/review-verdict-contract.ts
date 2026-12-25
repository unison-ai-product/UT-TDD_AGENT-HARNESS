import { existsSync, lstatSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { type ReviewCustodyRequest, reviewIdentityDigest } from "./review-identity.ts";
import { isReviewDigest } from "./review-receipt-match.ts";

export type ReviewVerdictName = "PASS" | "PASS-WEAK" | "FLAG";
export type RefactorJudgement =
  | "commit-ok"
  | "none-ok"
  | "not-applicable"
  | "commit-tests-changed"
  | "none-rejected";

const REFACTOR_JUDGEMENTS: readonly RefactorJudgement[] = [
  "commit-ok",
  "none-ok",
  "not-applicable",
  "commit-tests-changed",
  "none-rejected",
];

export function isRefactorJudgement(value: unknown): value is RefactorJudgement {
  return typeof value === "string" && REFACTOR_JUDGEMENTS.includes(value as RefactorJudgement);
}

export interface VerdictExtraction {
  verdict: ReviewVerdictName;
  /** correctness の finding だけ。preference は blocking に数えず、ここへ入れない。 */
  blockingFindings: string[];
  refactorJudgement?: RefactorJudgement;
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; reasons: string[] };

/** reviewer が verdict file を書くための単一の環境変数名。 */
export const REVIEW_VERDICT_FILE_ENV = "UT_TDD_REVIEW_VERDICT_FILE";

const EXAMPLE_START = "<!-- review-output-example:start -->";
const EXAMPLE_END = "<!-- review-output-example:end -->";
const VERDICTS: readonly ReviewVerdictName[] = ["PASS", "PASS-WEAK", "FLAG"];

/**
 * 模範出力ブロック内の各行に付ける退避 indent。
 *
 * **これは飾りではなく blocking bug の対策である。** 委譲した task text は provider の
 * captured log へ**行頭のまま verbatim に echo される** (2026-07-31 実測: 委譲ログに
 * `^# タスク: ...` / `^## 実装 1: ...` が行頭一致で現れる)。したがって模範出力を行頭
 * `VERDICT: FLAG` で書くと、reviewer が `PASS` を返したログに
 * 「echo された FLAG」と「実判定の PASS」の 2 値が並び、`verdict_ambiguous` で
 * **PASS だけが恒久 fail-close する** (FLAG は同値なので通る) という非対称な破壊が起きる。
 *
 * indent された行は `extractVerdict` の候補にならない (行頭のみを候補とする) ので、
 * echo されても無害になる。`reviewOutputContractExample` が抽出時に dedent するため、
 * contract と parser の round-trip は維持される (U-RVCON-017 / 019 が回帰フェンス)。
 */
const EXAMPLE_INDENT = "    ";

/**
 * reviewer に注入する、構造化 verdict の出力契約。
 *
 * `verdictFilePath` を渡すと、書き出し先を**literal absolute path として本文へ埋め込む**。
 * env 変数名だけを渡す形は、子 runtime が環境変数を参照できない構成 (Claude Code の
 * permission 設定が `env` / `printenv` / `echo $VAR` を拒否する等) で履行不能になり、
 * verdict は stdout に出ているのに verdict file が 0 件 → receipt 0 件 → wrapper deny という
 * 恒久 fail が起きる (2026-08-14 実測: PR #319 の self-bootstrap で delegated Claude が
 * `VERDICT: PASS` を返しながら path を解決できず `reviewer_execution_failed`)。
 * env 名も併記して従来経路との互換を保つ。
 */
export function reviewOutputContract(verdictFilePath?: string, role?: string): string {
  // blind 系 role だけ反証の記録を求める。他の role の契約は 1 byte も変えない (L6 blind-review-packet.md §4.2)。
  const blind = isBlindReviewRole(role);
  const destination = verdictFilePath
    ? `同じ verdict ブロックを次の path にも書いてください: ${verdictFilePath} (環境変数 ${REVIEW_VERDICT_FILE_ENV} と同値です。環境変数を読めない場合はこの path をそのまま使ってください)。`
    : `同じ verdict ブロックを ${REVIEW_VERDICT_FILE_ENV} が指す path にも書いてください。`;
  return [
    "レビュー完了時は、行頭の verdict 行を必ず 1 件出力してください。再掲する場合も値を一致させてください。",
    "使用できる verdict は `VERDICT: PASS`、`VERDICT: PASS-WEAK`、`VERDICT: FLAG` の 3 種だけです。",
    "finding は行頭に型付きで 1 行ずつ出力してください。型は `FINDING[correctness]:` (正しさ・契約・安全性の欠陥。blocking) と `FINDING[preference]:` (好み・命名・書き方の提案。blocking に数えない) の 2 種だけです。型を書かない finding は、FLAG では correctness、PASS と PASS-WEAK では preference として数えます。",
    "FLAG の場合は、`FINDING[correctness]:` を 1 件以上出力してください。",
    "PASS または PASS-WEAK の場合は `FINDING[correctness]:` を出力しないでください (`FINDING[preference]:` は出力してよい)。",
    "最終の行頭 `VERDICT:` を出力した後に、行頭で `REFACTOR:` を 1 件出力してください。値は `commit-ok`、`none-ok`、`not-applicable`、`commit-tests-changed`、`none-rejected` のいずれかです。",
    "`src/` または `dev/scripts/` を変更する PR では Refactor の有無、「Refactor なし」の理由、および Refactor commit の `dev/tests/` と `docs/test-design/` の内容差分を確認して値を選んでください。それ以外の PR は `not-applicable` としてください。",
    "「Refactor なし」を認める条件は `dev/docs/governance/coding-rules.md` の「量・分割・Refactor の目安」に従ってください。",
    destination,
    ...(blind
      ? [
          "blind review では、実際に試した反証をその結果とともに、verdict file へ行頭に `ATTACK:` を付けて 1 行ずつ書いてください。反証を試みなかった場合、PASS は PASS-WEAK として記録されます。",
        ]
      : []),
    "下記は書式の例です。**実際の出力は行頭に置くこと** (下の例は説明用に字下げしてあります)。",
    EXAMPLE_START,
    // 字下げした例は echo されても `extractAttackTrials` に数えられない (EXAMPLE_INDENT と同じ理由)。
    ...(blind ? [`${EXAMPLE_INDENT}ATTACK: tried counter-example -> observed result`] : []),
    `${EXAMPLE_INDENT}VERDICT: FLAG`,
    `${EXAMPLE_INDENT}FINDING[correctness]: blocking finding summary`,
    `${EXAMPLE_INDENT}FINDING[preference]: non-blocking suggestion`,
    EXAMPLE_END,
  ].join("\n");
}

/** path 不明時の既定契約 (identity 宣言のない review lane はこちらを使う)。 */
export const REVIEW_OUTPUT_CONTRACT = reviewOutputContract();

/**
 * contract 内の parser 検証用模範出力を、行頭形へ dedent して返す。
 *
 * contract 側は echo 対策で字下げしてある (`EXAMPLE_INDENT`) ため、parser へ渡す前に外す。
 * これにより「contract が指示した書式は parser が受理する」round-trip を機械保証できる。
 */
export function reviewOutputContractExample(role?: string): string {
  const contract =
    role === undefined ? REVIEW_OUTPUT_CONTRACT : reviewOutputContract(undefined, role);
  const start = contract.indexOf(EXAMPLE_START);
  const end = contract.indexOf(EXAMPLE_END);
  if (start < 0 || end < 0 || end <= start) return "";
  return contract
    .slice(start + EXAMPLE_START.length, end)
    .split(/\r?\n/)
    .map((line) => (line.startsWith(EXAMPLE_INDENT) ? line.slice(EXAMPLE_INDENT.length) : line))
    .join("\n")
    .trim();
}

function failure(reason: string): Outcome<never> {
  return { ok: false, reasons: [reason] };
}

export function extractVerdict(logText: string): Outcome<VerdictExtraction> {
  const lines = logText.split(/\r?\n/);
  const candidates: Array<{ value: string; lineIndex: number }> = [];
  const verdictLine = /^VERDICT:[ \t]*(.*)$/;

  for (const [lineIndex, line] of lines.entries()) {
    const match = verdictLine.exec(line);
    if (match) candidates.push({ value: match[1].trim(), lineIndex });
  }

  if (candidates.length === 0) return failure("verdict_absent");

  const candidateValues = new Set(candidates.map((candidate) => candidate.value));
  if (candidateValues.size > 1) return failure("verdict_ambiguous");

  const verdict = candidates[0].value;
  if (!VERDICTS.includes(verdict as ReviewVerdictName)) return failure("verdict_unknown");

  const lastVerdictLine = candidates.at(-1)?.lineIndex ?? -1;
  const blockingFindings: string[] = [];
  for (const line of lines.slice(lastVerdictLine + 1)) {
    const match = /^FINDING(?:\[([^\]]*)\])?:(.*)$/.exec(line);
    if (!match) continue;
    const body = match[2].trim();
    // 空本文は数えない (U-RVCON-010)。
    if (!body || match[1] === "preference") continue;
    // 型の無い・未知の型の finding は、審査者の verdict に合わせて数える。書式だけで審査をやり直させない。
    if (match[1] === "correctness" || verdict === "FLAG") blockingFindings.push(body);
  }

  if (verdict === "FLAG" && blockingFindings.length === 0) {
    return failure("flag_without_findings");
  }
  if (verdict !== "FLAG" && blockingFindings.length > 0) {
    return failure("findings_on_pass");
  }

  const refactorLine = /^REFACTOR:[ \t]*(.*)$/;
  const refactorValues = lines.slice(lastVerdictLine + 1).flatMap((line) => {
    const match = refactorLine.exec(line);
    return match ? [match[1].trim()] : [];
  });
  const uniqueRefactorValues = new Set(refactorValues);
  if (refactorValues.some((value) => !isRefactorJudgement(value))) {
    return failure("refactor_judgement_unknown");
  }
  if (uniqueRefactorValues.size > 1) return failure("refactor_judgement_ambiguous");

  return {
    ok: true,
    value: {
      verdict: verdict as ReviewVerdictName,
      blockingFindings,
      ...(refactorValues.length > 0
        ? { refactorJudgement: refactorValues[0] as RefactorJudgement }
        : {}),
    },
  };
}

/**
 * 行頭 `ATTACK:` で内容が空でない行の数 (blind review の反証試行、AC-063 d)。
 * 字下げ行は数えない (契約の echo で増えないようにする。`extractVerdict` と同じ規則)。
 * `VerdictExtraction` の形は変えない (既存の呼び出し側が値の形を固定しているため別関数にした)。
 */
export function extractAttackTrials(logText: string): number {
  return logText.split(/\r?\n/).filter((line) => /^ATTACK:[ \t]*\S/.test(line)).length;
}

/** 反証 0 件の PASS を PASS-WEAK に降格する。PASS-WEAK・FLAG・反証 1 件以上の PASS は不変。 */
export function applyAttackDemotion(
  extraction: VerdictExtraction,
  attackTrials: number,
): VerdictExtraction {
  if (extraction.verdict !== "PASS" || attackTrials >= 1) return extraction;
  return { ...extraction, verdict: "PASS-WEAK" };
}

/** blind review の role か (`blind` で始まる。`delegation-routing.ts` の lane 判定と同じ規則)。 */
export function isBlindReviewRole(role: string | undefined): boolean {
  return role?.trim().toLowerCase().startsWith("blind") === true;
}

/**
 * 実 verdict の経路 (`projectReviewVerdict`) が使う抽出。blind review (role が `blind` で始まる lane) の
 * verdict だけ、反証 0 件の PASS を PASS-WEAK に降格する。他の role は `extractVerdict` と同じ。
 * L6 blind-review-packet.md §4.2 / §4.4 (CANDIDATE-U-BLPKT-016/017)。
 */
export function extractRoleVerdict(logText: string, role: string): Outcome<VerdictExtraction> {
  const extracted = extractVerdict(logText);
  if (!extracted.ok || !isBlindReviewRole(role)) return extracted;
  return { ok: true, value: applyAttackDemotion(extracted.value, extractAttackTrials(logText)) };
}

export const REVIEW_VERDICT_SCHEMA_VERSION = "ut-tdd.review-verdict/v1" as const;

export interface ReviewVerdictEnvelope {
  readonly schemaVersion: typeof REVIEW_VERDICT_SCHEMA_VERSION;
  readonly requestDigest: string;
  readonly attempt: number;
  readonly pr: number;
  readonly exactHead: string;
  readonly reviewRevision: string;
  readonly reviewerProvider: "codex" | "claude";
  readonly reviewerModel: string;
  readonly invocationNonce: string;
}

export function reviewVerdictEnvelope(
  request: ReviewCustodyRequest,
  reviewer: { readonly provider: "codex" | "claude"; readonly model: string },
  attempt: number,
): ReviewVerdictEnvelope {
  return {
    schemaVersion: REVIEW_VERDICT_SCHEMA_VERSION,
    requestDigest: reviewIdentityDigest(request),
    attempt,
    pr: request.pr,
    exactHead: request.exactHead,
    reviewRevision: request.reviewRevision,
    reviewerProvider: reviewer.provider,
    reviewerModel: reviewer.model,
    invocationNonce: request.invocationNonce ?? "",
  };
}

/** 審査者の本文に封筒を付ける。封筒は道具が作り、審査者に転記させない (#386)。 */
export function sealReviewVerdict(
  envelope: Omit<ReviewVerdictEnvelope, "schemaVersion">,
  body: string,
): string {
  return [
    `schema_version: ${REVIEW_VERDICT_SCHEMA_VERSION}`,
    `request_digest: ${envelope.requestDigest}`,
    `attempt: ${envelope.attempt}`,
    `pr: ${envelope.pr}`,
    `exact_head: ${envelope.exactHead}`,
    `review_revision: ${envelope.reviewRevision}`,
    `reviewer_provider: ${envelope.reviewerProvider}`,
    `reviewer_model: ${envelope.reviewerModel}`,
    `invocation_nonce: ${envelope.invocationNonce}`,
    "",
    body,
  ].join("\n");
}

export function parseReviewVerdictEnvelope(
  text: string,
): { ok: true; value: ReviewVerdictEnvelope } | { ok: false; reason: string } {
  const values = new Map<string, string>();
  const fields = [
    "schema_version",
    "request_digest",
    "attempt",
    "pr",
    "exact_head",
    "review_revision",
    "reviewer_provider",
    "reviewer_model",
    "invocation_nonce",
  ];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "" || /^VERDICT:/.test(line)) break;
    const match = /^([a-z_]+):[ \t]*(.*)$/.exec(line);
    if (!match) continue;
    if (!fields.includes(match[1])) return { ok: false, reason: "verdict_identity_mismatch" };
    if (values.has(match[1])) return { ok: false, reason: "verdict_identity_mismatch" };
    values.set(match[1], match[2].trim());
  }
  if (fields.some((field) => !values.has(field)))
    return { ok: false, reason: "verdict_identity_mismatch" };
  const attempt = Number(values.get("attempt"));
  const pr = Number(values.get("pr"));
  if (!Number.isSafeInteger(attempt) || attempt < 1 || !Number.isSafeInteger(pr) || pr < 1) {
    return { ok: false, reason: "verdict_identity_mismatch" };
  }
  const provider = values.get("reviewer_provider");
  if (provider !== "codex" && provider !== "claude")
    return { ok: false, reason: "verdict_identity_mismatch" };
  return {
    ok: true,
    value: {
      schemaVersion: values.get("schema_version") as typeof REVIEW_VERDICT_SCHEMA_VERSION,
      requestDigest: values.get("request_digest") as string,
      attempt,
      pr,
      exactHead: values.get("exact_head") as string,
      reviewRevision: values.get("review_revision") as string,
      reviewerProvider: provider,
      reviewerModel: values.get("reviewer_model") as string,
      invocationNonce: values.get("invocation_nonce") as string,
    },
  };
}

export function reviewVerdictPath(repoRoot: string, requestDigest: string, attempt = 1): string {
  if (!isReviewDigest(requestDigest)) throw new Error("invalid_review_request_digest");
  if (!Number.isSafeInteger(attempt) || attempt < 1) throw new Error("invalid_review_attempt");
  return join(
    resolve(repoRoot),
    ".ut-tdd",
    "review",
    "verdicts",
    requestDigest,
    "attempts",
    `attempt-${attempt}`,
    "verdict.txt",
  );
}

function isContained(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${requireSeparator()}`) && !isAbsoluteLike(rel))
  );
}

function requireSeparator(): string {
  return process.platform === "win32" ? "\\" : "/";
}

function isAbsoluteLike(value: string): boolean {
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value);
}

function hasUnsafeText(value: string): boolean {
  return value.includes("\0") || value.split(/[\\/]/).includes("..");
}

/** 既存の親を一つずつ確認し、symlink/junctionを含む経路を拒否する。 */
function assertSafeParents(repoRoot: string, candidate: string): void {
  const root = realpathSync(resolve(repoRoot));
  const absolute = resolve(candidate);
  if (!isContained(root, absolute)) throw new Error("verdict_path_outside_repo");
  const rel = relative(root, absolute);
  if (hasUnsafeText(rel)) throw new Error("verdict_path_invalid");
  const parts = rel.split(/[\\/]/).filter(Boolean);
  let cursor = root;
  for (const part of parts.slice(0, -1)) {
    cursor = join(cursor, part);
    if (!existsSync(cursor)) continue;
    const info = lstatSync(cursor);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("verdict_path_escape");
  }
  if (existsSync(absolute)) {
    const info = lstatSync(absolute);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error("verdict_path_escape");
  }
}

export function assertReviewVerdictPath(input: {
  repoRoot: string;
  requestDigest: string;
  attempt: number;
  verdictPath: string;
}): void {
  const expected = reviewVerdictPath(input.repoRoot, input.requestDigest, input.attempt);
  const supplied = resolve(input.verdictPath);
  if (supplied !== expected || hasUnsafeText(relative(resolve(input.repoRoot), supplied))) {
    throw new Error("verdict_path_identity_mismatch");
  }
  assertSafeParents(input.repoRoot, supplied);
}

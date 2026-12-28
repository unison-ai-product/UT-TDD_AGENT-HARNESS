/**
 * blind-review lane の委譲で reviewer へ渡す本文を CLI が組む (L6 self-review-denial §4.1.1)。
 * 呼び出し元の task は oracle の path だけを持ち、diff と oracle 本文は git から読むので、
 * 呼び出し元の自由文は reviewer へ渡らない。
 */
import { resolveMergeBase } from "../github/design-protection.ts";
import { type GitCommandPort, resolveCommit, SystemGitCommandPort } from "../github/git-diff.ts";
import { dualRootDirs } from "../shared/dual-root-docs.ts";
import type { ReviewAuthorship, ReviewFamily } from "../shared/review-family.ts";
import { buildRereviewSection, deriveRereviewTarget } from "./blind-rereview.ts";
import { buildBlindReviewPacketForReviewer } from "./blind-review-packet.ts";

const ORACLE_BASE_REF = "origin/main";
/** 本体は dev/ の下、導入先は docs/ のまま。merge-base が移動前の PR もあるので両方を許す (#2868)。 */
const ORACLE_PREFIXES = ["docs/design/", "docs/test-design/", "docs/governance/"].flatMap(
  dualRootDirs,
);

export interface BlindDelegationInput {
  readonly repoRoot: string;
  readonly lane: string | undefined;
  readonly task: string;
  readonly request:
    | (ReviewAuthorship & { readonly pr: number; readonly exactHead: string })
    | undefined;
  readonly provider: ReviewFamily;
  readonly model: string;
  readonly authorModel?: string;
}

export type BlindDelegationResult =
  | {
      readonly ok: true;
      readonly task: string;
      /** 再検のときだけ。review policy の節の後に足す。 */
      readonly rereviewSection?: string;
      readonly rereviewFindingCount?: number;
    }
  | { readonly ok: false; readonly reason: string };

class Denial extends Error {}

function guarded<T>(reason: string, read: () => T): T {
  try {
    return read();
  } catch {
    throw new Denial(reason);
  }
}

/** task の JSON から oracle の path を取る。reason には鍵の名前だけを出し、値は出さない。 */
function parseOraclePaths(task: string): string[] {
  const parsed: unknown = guarded("blind_packet_free_field", () => JSON.parse(task));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new Denial("blind_packet_free_field");
  const extra = Object.keys(parsed).filter((key) => key !== "oraclePaths");
  if (extra.length > 0)
    throw new Denial(
      ["blind_packet_free_field", ...extra.map((key) => `unexpected_key:${key}`)].join(" "),
    );
  const paths = (parsed as { oraclePaths?: unknown }).oraclePaths;
  if (!Array.isArray(paths) || paths.length === 0 || !paths.every(isOraclePath))
    throw new Denial("blind_oracle_unavailable");
  return paths;
}

function isOraclePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    ORACLE_PREFIXES.some((prefix) => path.startsWith(prefix)) &&
    path.endsWith(".md") &&
    !/[\\\0\r\n]/.test(path) &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

/** merge-base の tree にある通常 file だけを読む (symlink は読まない)。 */
function readOracle(git: GitCommandPort, commit: string, path: string): string {
  return guarded("blind_oracle_unavailable", () => {
    const listing = new TextDecoder().decode(
      git.run(["ls-tree", "-z", "--full-tree", commit, "--", path]),
    );
    const entry = /^100(?:644|755) blob ([0-9a-f]+)\t([^\0]*)\0$/.exec(listing);
    if (!entry || entry[2] !== path) throw new Error("not a regular file");
    return new TextDecoder("utf-8", { fatal: true }).decode(
      git.run(["cat-file", "blob", entry[1]]),
    );
  });
}

function readDiff(git: GitCommandPort, from: string, to: string): string {
  return new TextDecoder().decode(
    git.run([
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      from,
      to,
      "--",
    ]),
  );
}

function assemble(input: BlindDelegationInput): BlindDelegationResult {
  const request = input.request;
  if (!request) throw new Denial("blind_review_identity_required");
  const paths = parseOraclePaths(input.task);
  const git = new SystemGitCommandPort(input.repoRoot);
  const { head, base } = guarded("blind_diff_unavailable", () => {
    const resolved = resolveCommit(git, request.exactHead);
    return {
      head: resolved,
      base: resolveMergeBase(git, resolveCommit(git, ORACLE_BASE_REF), resolved),
    };
  });
  const oracle = paths.map((path) => `### ${path}\n${readOracle(git, base, path)}`).join("\n");
  const diff = guarded("blind_diff_unavailable", () => readDiff(git, base, head));
  const packet = buildBlindReviewPacketForReviewer({
    packet: { diff, oracle, exactHead: request.exactHead },
    authorFamily: request.authorFamily,
    coAuthorFamilies: request.coAuthorFamilies,
    provider: input.provider,
    model: input.model,
    authorModel: input.authorModel,
  });
  if (!packet.ok) throw new Denial(packet.reasons.join(" "));
  const target = deriveRereviewTarget({
    repoRoot: input.repoRoot,
    git,
    pr: request.pr,
    exactHead: request.exactHead,
  });
  if (target.kind === "unavailable") throw new Denial("blind_rereview_unavailable");
  if (target.kind === "initial") return { ok: true, task: packet.value };
  return {
    ok: true,
    task: packet.value,
    rereviewSection: buildRereviewSection({
      ...target,
      diff: guarded("blind_rereview_unavailable", () => readDiff(git, target.previousHead, head)),
    }),
    rereviewFindingCount: target.findings.length,
  };
}

/** blind-review lane 以外の task は変えない。拒否は request・attempt・子 process より前に呼ぶ。 */
export function prepareBlindDelegation(input: BlindDelegationInput): BlindDelegationResult {
  if (input.lane !== "blind-review") return { ok: true, task: input.task };
  try {
    return assemble(input);
  } catch (error) {
    if (error instanceof Denial) return { ok: false, reason: error.message };
    throw error;
  }
}

/** review 依頼の本文から、行頭 `blind-oracle: <path>` の path だけを取り出して task にする。 */
export function blindOracleTask(requestBody: string): string | null {
  const paths = [...requestBody.matchAll(/^blind-oracle:[ \t]*(\S+)[ \t]*\r?$/gm)].map(
    (match) => match[1],
  );
  return paths.length > 0 ? JSON.stringify({ oraclePaths: paths }) : null;
}

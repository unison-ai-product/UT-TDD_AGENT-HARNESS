import { parse as parseYaml } from "yaml";
import { frontmatterOf, namesIn } from "../lint/design-doc-owner.ts";
import { dualRootDirs, placedDocId } from "../shared/dual-root-docs.ts";
import {
  decodeUtf8,
  type GitCommandPort,
  GitDiffAdapterError,
  requirePath,
  resolveCommit,
  splitNul,
  validateCommitRef,
} from "./git-diff.ts";

/* L3 / L4 設計文書の freeze を owner 以外に許さない gate (AC-040 (b)、issue #2479)。
 * 契約: dev/docs/design/harness/L6-function-design/design-freeze-owner-gate.md
 * oracle: dev/docs/test-design/harness/L7-unit/L7-design-freeze-owner-gate-test-design.md (CANDIDATE-U-DFRZ-001〜012)
 */

export type DesignFreezeFamily = "claude" | "codex" | "unknown";

export type DesignFreezeOwnerCode =
  | "dfrz.owner_count_invalid"
  | "dfrz.family_unknown"
  | "dfrz.freezer_not_owner"
  | "dfrz.freeze_commit_unresolved";

export interface DesignFreezeTransition {
  path: string;
  /** frontmatter `owner:` の値 (配列は " / " で連結した文字列)。 */
  ownerText: string;
  /** owner の人数。frontmatter の元の値から数える (配列を連結した ownerText からは数えない)。省略時は ownerText から数える。 */
  ownerCount?: number;
  /** 最後に confirmed にした commit の本文。特定できなければ null。 */
  freezeCommitMessage: string | null;
}

export interface DesignFreezeOwnerFinding {
  path: string;
  code: DesignFreezeOwnerCode;
}

export interface DesignFreezeOwnerResult {
  ok: boolean;
  findings: DesignFreezeOwnerFinding[];
}

export interface DesignFreezeOwnerGateResult extends DesignFreezeOwnerResult {
  error?: { code: string; detail: string };
}

/** 旧配置 (docs/) と、再編後の新配置 (dev/docs/) の両方 (#2868)。 */
const HARNESS_DESIGN_ROOTS = dualRootDirs("docs/design/harness/");
const isScopedPath = (path: string): boolean =>
  HARNESS_DESIGN_ROOTS.some(
    (root) => path.startsWith(root) && /^L[34]-[^/]+\/.+\.md$/.test(path.slice(root.length)),
  );
const ZERO_OID = /^0+$/;

export function familyOfCommit(message: string): DesignFreezeFamily {
  const families = new Set<DesignFreezeFamily>();
  for (const line of trailerBlock(message)) {
    const match = /^co-authored-by:\s*(.*)$/i.exec(line);
    if (!match) continue;
    const value = match[1] ?? "";
    if (value.startsWith("Claude")) families.add("claude");
    else if (/^(Codex|OpenAI|GPT)/.test(value)) families.add("codex");
  }
  return families.size === 1 ? [...families][0] : "unknown";
}

/** 最後の段落 (trailer block) だけを見る。本文中に書かれた同じ行は trailer と数えない。 */
function trailerBlock(message: string): string[] {
  const paragraphs = message
    .replace(/\r\n/g, "\n")
    .trimEnd()
    .split(/\n\s*\n/);
  return (paragraphs.at(-1) ?? "").split("\n");
}

export function ownerFamily(ownerText: string): DesignFreezeFamily {
  const families = new Set<DesignFreezeFamily>();
  for (const match of ownerText.matchAll(/[(（]([^)）]*)[)）]/g)) {
    const word = (match[1] ?? "").trim().toLowerCase();
    if (word === "claude" || word === "codex") families.add(word);
  }
  return families.size === 1 ? [...families][0] : "unknown";
}

export function checkDesignFreezeOwner(input: {
  freezes: readonly DesignFreezeTransition[];
}): DesignFreezeOwnerResult {
  const seen = new Set<string>();
  const findings: DesignFreezeOwnerFinding[] = [];
  for (const freeze of input.freezes) {
    for (const code of findingCodesOf(freeze)) {
      const key = `${freeze.path}\0${code}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ path: freeze.path, code });
    }
  }
  findings.sort((a, b) => a.path.localeCompare(b.path) || a.code.localeCompare(b.code));
  return { ok: findings.length === 0, findings };
}

function findingCodesOf(freeze: DesignFreezeTransition): DesignFreezeOwnerCode[] {
  if (freeze.freezeCommitMessage === null) return ["dfrz.freeze_commit_unresolved"];
  if ((freeze.ownerCount ?? namesIn(freeze.ownerText)) !== 1) return ["dfrz.owner_count_invalid"];
  const owner = ownerFamily(freeze.ownerText);
  // family を書いていない owner は役割名だけの文書で、照合する相手が無い。
  if (owner === "unknown") return [];
  const freezer = familyOfCommit(freeze.freezeCommitMessage);
  if (freezer === "unknown") return ["dfrz.family_unknown"];
  return freezer === owner ? [] : ["dfrz.freezer_not_owner"];
}

/**
 * head で confirmed の L3 / L4 文書のうち、この PR が freeze したものを集める。owner は head の値、freeze した者は
 * 区間で最後に confirmed にした commit で見る。途中の commit の不備は、後の commit で直せる (#3088 A09)。
 */
export function readDesignFreezes(
  git: GitCommandPort,
  baseRef: string,
  headRef: string,
): DesignFreezeTransition[] {
  validateCommitRef(baseRef);
  validateCommitRef(headRef);
  const base = resolveCommit(git, baseRef);
  const head = resolveCommit(git, headRef);
  const mergeBase = decodeUtf8(git.run(["merge-base", "--end-of-options", base, head])).trim();
  if (!/^[0-9a-f]{40,64}$/i.test(mergeBase))
    throw new GitDiffAdapterError("git-command-failed", "git merge-base returned no commit");
  // merge commit は取り込んだ側の freeze を含むので数えない。merge の解決で作った freeze は commit を特定できず拒否になる。
  const commits = decodeUtf8(
    git.run(["rev-list", "--topo-order", "--no-merges", `${mergeBase}..${head}`]),
  )
    .split("\n")
    .filter((line) => line !== "");
  const lastFreeze = new Map<string, string>();
  const frozenPaths = new Set<string>();
  for (const commit of commits) {
    for (const doc of confirmedDocs(git, [commit])) {
      if (doc.wasConfirmed) continue;
      frozenPaths.add(doc.path);
      for (const id of doc.ids) if (!lastFreeze.has(id)) lastFreeze.set(id, commit);
    }
  }
  const changed = confirmedDocs(git, [mergeBase, head]);
  return [...changed, ...restoredDocs({ git, head, frozenPaths, changed })].flatMap(
    ({ path, ids, text, wasConfirmed }) => {
      const commit = ids.map((id) => lastFreeze.get(id)).find((sha) => sha !== undefined);
      if (commit === undefined && wasConfirmed) return [];
      return [
        {
          path,
          ownerText: ownerTextOf(text),
          ownerCount: namesIn(frontmatterData(text)?.owner),
          freezeCommitMessage:
            commit === undefined ? null : decodeUtf8(git.run(["log", "-1", "--format=%B", commit])),
        },
      ];
    },
  );
}

interface RawChange {
  status: string;
  oldSha: string;
  newSha: string;
  from: string;
  to: string;
}

interface ConfirmedDoc {
  path: string;
  /** 移動の前後の文書 ID。 */
  ids: string[];
  text: string | null;
  wasConfirmed: boolean;
}

/** commit 1 つの変更、または 2 つの commit の差分のうち、変更後が confirmed の L3 / L4 文書。 */
function confirmedDocs(git: GitCommandPort, range: readonly string[]): ConfirmedDoc[] {
  const raw = git.run(["diff-tree", "--root", "--no-commit-id", "-r", "-M", "-z", ...range]);
  const changes = parseRawChanges(splitNul(raw));
  // 本文が大きく変わった移動は rename にならず削除と追加に分かれる。移動元の status と比べるため、文書 ID で対にする。
  const deletedShas = new Map(
    changes.filter((c) => c.status === "D").map((c) => [placedDocId(c.from), c.oldSha]),
  );
  return changes.flatMap((change) => {
    const path = [change.from, change.to].find(isScopedPath);
    if (path === undefined || change.status === "D") return [];
    const text = blobTextOf(git, change.newSha);
    if (statusOf(text) !== "confirmed") return [];
    const movedFrom = change.status === "A" ? deletedShas.get(placedDocId(change.to)) : undefined;
    const before = blobTextOf(git, movedFrom ?? change.oldSha);
    return [
      {
        path,
        ids: [placedDocId(change.from), placedDocId(change.to)],
        text,
        wasConfirmed: statusOf(before) === "confirmed",
      },
    ];
  });
}

/** 区間で freeze し直したが、内容が merge-base と同じに戻り、差分に現れない文書。 */
function restoredDocs(input: {
  git: GitCommandPort;
  head: string;
  frozenPaths: ReadonlySet<string>;
  changed: readonly ConfirmedDoc[];
}): ConfirmedDoc[] {
  const { git, head, frozenPaths, changed } = input;
  const covered = new Set(changed.flatMap((doc) => doc.ids));
  return [...frozenPaths]
    .filter((path) => !covered.has(placedDocId(path)))
    .flatMap((path) => {
      const entry = decodeUtf8(git.run(["ls-tree", head, "--", path]));
      const sha = entry.split(/\s+/)[2];
      const text = sha ? blobTextOf(git, sha) : null;
      if (statusOf(text) !== "confirmed") return [];
      return [{ path, ids: [placedDocId(path)], text, wasConfirmed: true }];
    });
}

function parseRawChanges(fields: readonly string[]): RawChange[] {
  const changes: RawChange[] = [];
  for (let index = 0; index < fields.length; ) {
    const header = /^:\d{6} \d{6} ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\d*$/.exec(fields[index++] ?? "");
    if (!header) throw new GitDiffAdapterError("git-diff-malformed", "unexpected diff-tree header");
    const [, oldSha = "", newSha = "", status = ""] = header;
    const renamed = status === "R" || status === "C";
    const from = requirePath(fields[index++]);
    const to = renamed ? requirePath(fields[index++]) : from;
    changes.push({ status, oldSha, newSha, from, to });
  }
  return changes;
}

function blobTextOf(git: GitCommandPort, sha: string): string | null {
  if (ZERO_OID.test(sha)) return null;
  return decodeUtf8(git.run(["cat-file", "blob", sha]));
}

function frontmatterData(text: string | null): Record<string, unknown> | null {
  const fm = text === null ? null : frontmatterOf(text);
  if (fm === null) return null;
  try {
    const data = parseYaml(fm) as unknown;
    return data !== null && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function statusOf(text: string | null): string | null {
  const status = frontmatterData(text)?.status;
  return typeof status === "string" ? status.trim() : null;
}

function ownerTextOf(text: string | null): string {
  const owner = frontmatterData(text)?.owner;
  if (owner === undefined || owner === null) return "";
  if (Array.isArray(owner)) return owner.map((item) => String(item)).join(" / ");
  return String(owner);
}

/** design-protection の入口から呼ぶ。git が読めなければ fail-close (ok: false、error 付き)。 */
export function checkDesignFreezeOwnerGate(input: {
  baseRef: string;
  headRef: string;
  git: GitCommandPort;
}): DesignFreezeOwnerGateResult {
  try {
    return checkDesignFreezeOwner({
      freezes: readDesignFreezes(input.git, input.baseRef, input.headRef),
    });
  } catch (error) {
    if (!(error instanceof GitDiffAdapterError)) throw error;
    return { ok: false, findings: [], error: { code: error.code, detail: error.message } };
  }
}

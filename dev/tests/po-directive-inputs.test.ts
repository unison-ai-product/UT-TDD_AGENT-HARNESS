import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPoDirectivesCommand } from "../../src/cli/po-directives.ts";
import { classifyDirectives } from "../../src/handover/po-directive.ts";
import {
  createAncestorCheck,
  type DirectiveSnapshot,
  directiveSnapshotPath,
  fetchDirectiveFacts,
  readDirectiveSnapshot,
  writeDirectiveSnapshot,
} from "../../src/handover/po-directive-inputs.ts";
import { requireProjectMemoryRoot } from "../../src/memory/project-memory-root.ts";
import { gitChecked, gitTextTrimmed } from "./support/git.ts";
import { ago, DAY, EVIDENCE, fact, HOUR, marks, SHA, T } from "./support/po-directive-fixture.ts";
import {
  crossReference,
  type FakeIssue,
  fakeGraphql,
  issueNode,
} from "./support/po-directive-graphql.ts";
import { runPrMergeCli } from "./support/po-directive-merge-fixture.ts";
import { ensureTrackedProjectIdentity } from "./support/project-identity-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";

// 契約: dev/docs/design/harness/L6-function-design/po-directive-tracking.md §4.1・§6・§7.1 (issue #3039)

const IDENTITY = "fixture/po-directive";
const roots: string[] = [];
let repo: string;
const commits: Record<"old" | "merge" | "after" | "side", string> = {
  old: "",
  merge: "",
  after: "",
  side: "",
};

function commit(root: string, message: string): string {
  gitChecked(root, ["commit", "-q", "--allow-empty", "-m", message]);
  return gitTextTrimmed(root, ["rev-parse", "HEAD"]);
}

function makeRepo(name: string): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), `ut-tdd-podir-${name}-`)));
  roots.push(root);
  ensureTrackedProjectIdentity(root, IDENTITY);
  return root;
}

beforeAll(() => {
  repo = makeRepo("git");
  commits.old = commit(repo, "old main");
  commits.merge = commit(repo, "merge of the implementation");
  commits.after = commit(repo, "after");
  gitChecked(repo, ["update-ref", "refs/remotes/origin/main", commits.after]);
  commits.side = commit(repo, "side");
}, 60_000);

afterAll(() => {
  for (const root of roots) removeTestTree(root);
});

const fetchFrom = (issues: FakeIssue[], options: Parameters<typeof fakeGraphql>[1] = {}) =>
  fetchDirectiveFacts({
    graphql: fakeGraphql(issues, options),
    isAncestor: createAncestorCheck(repo),
    clock: options.clock ?? (() => T),
  });

const evidenceOf = (main: string) => `po-directive-evidence: main=${main} result=一覧に出た`;
const owned = (body: string, createdAt = ago(3 * HOUR)) => ({
  authorAssociation: "OWNER",
  createdAt,
  body,
});

describe("fetchDirectiveFacts", () => {
  it("CANDIDATE-U-PODIR-021: 全ページを辿り、途中の失敗で部分の結果を返さない", () => {
    const filler = Array.from({ length: 4 }, () => owned("雑談"));
    const issues = [
      issueNode(1, {
        comments: [owned(evidenceOf(commits.after)), ...filler],
        timeline: [
          { __typename: "ReferencedEvent", createdAt: ago(9 * HOUR), isCrossRepository: false },
          { __typename: "ReferencedEvent", createdAt: ago(8 * HOUR), isCrossRepository: false },
          { __typename: "ReopenedEvent", createdAt: ago(7 * HOUR) },
          { __typename: "ReopenedEvent", createdAt: ago(6 * HOUR) },
        ],
      }),
      issueNode(2),
      issueNode(3),
    ];
    const facts = fetchFrom(issues, { pageSize: 2 });
    expect(facts.map((f) => f.number)).toEqual([1, 2, 3]);
    expect(facts[0]?.marks).toHaveLength(1);
    expect(facts[0]?.commitRefs).toEqual([ago(9 * HOUR), ago(8 * HOUR)]);
    expect(facts[0]?.reopenedAt).toBe(ago(6 * HOUR));

    expect(() => fetchFrom(issues, { pageSize: 2, failAtCall: 2 })).toThrow();
    expect(() => fetchFrom(issues, { errors: [{ message: "partial" }] })).toThrow();
    const pages = (count: number) => Array.from({ length: count }, (_, i) => issueNode(i + 1));
    expect(fetchFrom(pages(10), { pageSize: 1 })).toHaveLength(10);
    expect(() => fetchFrom(pages(11), { pageSize: 1 })).toThrow(/10 pages/);
    const long = (count: number) => [
      issueNode(1, { comments: Array.from({ length: count }, () => owned("雑談")) }),
    ];
    expect(fetchFrom(long(10), { pageSize: 1 })).toHaveLength(1);
    expect(() => fetchFrom(long(11), { pageSize: 1 })).toThrow(/10 pages/);
    let now = T;
    const slow = () => {
      now += 11_000;
      return now;
    };
    expect(() => fetchFrom(issues, { pageSize: 1, clock: slow })).toThrow(/timeout/);
  });

  it("CANDIDATE-U-PODIR-022: git の祖先の判定で、確かめられないことを区別する", () => {
    const checks = (main: string, mergeCommit: string | null = null) => {
      const timeline =
        mergeCommit === null ? [] : [crossReference(1, { mergedAt: ago(4 * HOUR), mergeCommit })];
      const closed = { state: "CLOSED", stateReason: "COMPLETED", closedAt: ago(HOUR) };
      const issue = issueNode(1, { ...closed, comments: [owned(evidenceOf(main))], timeline });
      const [mark] = fetchFrom([issue])[0]?.marks ?? [];
      return mark?.kind === "evidence" ? [mark.onMain, mark.containsMerged] : undefined;
    };
    expect(checks(commits.old)).toEqual([true, true]);
    expect(checks(commits.after)).toEqual([true, true]);
    expect(checks(commits.side)?.[0]).toBe(false);
    expect(checks("f".repeat(40))?.[0]).toBeNull();
    expect(checks(commits.old, commits.merge)).toEqual([true, false]);
    expect(checks(commits.after, commits.merge)).toEqual([true, true]);
    expect(checks(commits.after, "f".repeat(40))).toEqual([true, null]);
  });

  it("CANDIDATE-U-PODIR-027: 証拠より後の merge を、close の判定から外さない", () => {
    const merged = crossReference(1, { mergedAt: ago(2 * HOUR), mergeCommit: commits.merge });
    const findings = (extra: { comments?: unknown[]; timeline?: unknown[] } = {}) => {
      const issue = issueNode(1, {
        state: "CLOSED",
        stateReason: "COMPLETED",
        closedAt: ago(HOUR),
        comments: [owned(evidenceOf(commits.old)), ...(extra.comments ?? [])],
        timeline: [merged, ...(extra.timeline ?? [])],
      });
      return classifyDirectives(fetchFrom([issue]), T).findings.map((f) => f.detail);
    };
    expect(findings()).toEqual(["older-than-merge"]);
    const renewed = { comments: [owned(evidenceOf(commits.merge), ago(1.5 * HOUR))] };
    expect(findings(renewed)).toEqual([]);
    const later = crossReference(1, {
      number: 91,
      mergedAt: ago(HOUR / 2),
      mergeCommit: commits.after,
    });
    expect(findings({ ...renewed, timeline: [later] })).toEqual([]);
  });

  it("この Issue を参照しない PR と別の repo の PR を数えない", () => {
    const timeline = [
      crossReference(1, { number: 90, body: "see #1" }),
      crossReference(1, { number: 91, repository: "someone/fork" }),
      crossReference(1, { number: 92 }),
    ];
    expect(fetchFrom([issueNode(1, { timeline })])[0]?.prs.map((p) => p.number)).toEqual([92]);
  });
});

describe("fetchDirectiveFacts の予算", () => {
  const BUDGET = 30_000;
  const closed = { state: "CLOSED", stateReason: "COMPLETED", closedAt: ago(HOUR) };

  it("最後のページの取得で予算を使い切ったら throw する", () => {
    const run = (spent: number) => {
      let now = T;
      const graphql = fakeGraphql([issueNode(1)]);
      return fetchDirectiveFacts({
        graphql: (...args) => {
          now += spent;
          return graphql(...args);
        },
        isAncestor: () => true,
        clock: () => now,
      });
    };
    expect(run(BUDGET - 1)).toHaveLength(1);
    expect(() => run(BUDGET)).toThrow(/timeout/);
  });

  it("祖先の判定に残りの予算を渡し、最後の判定で使い切ったら throw する", () => {
    const run = (spent: number[]) => {
      let now = T;
      const given: number[] = [];
      const timeline = [crossReference(1, { mergedAt: ago(4 * HOUR), mergeCommit: commits.merge })];
      const comments = [owned(evidenceOf(commits.after))];
      const read = () =>
        fetchDirectiveFacts({
          graphql: fakeGraphql([issueNode(1, { ...closed, comments, timeline })]),
          isAncestor: (_ancestor, _descendant, timeoutMs) => {
            now += spent[given.length] ?? 0;
            given.push(timeoutMs);
            return true;
          },
          clock: () => now,
        });
      return { read, given };
    };
    const within = run([10_000, 19_999]);
    expect(within.read()).toHaveLength(1);
    expect(within.given).toEqual([BUDGET, 20_000]);
    expect(run([10_000, 20_000]).read).toThrow(/timeout/);
    // 途中で使い切ったら、残りの判定を始めない。
    const early = run([BUDGET, 0]);
    expect(early.read).toThrow(/timeout/);
    expect(early.given).toHaveLength(1);
  });
});

describe("snapshot", () => {
  const snapshot = (fetchedAt: string, number = 10): DirectiveSnapshot => ({
    schema_version: "po-directives.v1",
    repository: IDENTITY,
    fetchedAt,
    facts: [fact({ number })],
  });

  it("CANDIDATE-U-PODIR-023: 既定の checkout に 1 つだけ置き、古い取得で上書きしない", () => {
    const main = makeRepo("snapshot");
    const linked = `${main}-linked`;
    roots.push(linked);
    gitChecked(main, ["worktree", "add", "-q", "--detach", linked]);
    writeDirectiveSnapshot(requireProjectMemoryRoot(linked), snapshot(ago(HOUR)));
    const project = requireProjectMemoryRoot(main);
    const path = directiveSnapshotPath(project.canonicalProjectRoot);
    expect(readDirectiveSnapshot(project)).toMatchObject({ ok: true, fetchedAt: ago(HOUR) });
    expect(readDirectiveSnapshot(requireProjectMemoryRoot(linked)).ok).toBe(true);
    expect(() => readFileSync(directiveSnapshotPath(linked))).toThrow();

    const before = readFileSync(path);
    writeDirectiveSnapshot(project, snapshot(ago(DAY), 99));
    expect(readFileSync(path)).toEqual(before);
    const failed = runPoDirectivesCommand({
      fetchFacts: () => {
        throw new Error("offline");
      },
      writeSnapshot: (value) => writeDirectiveSnapshot(project, { ...snapshot(ago(0)), ...value }),
      clock: () => T,
      stdout: () => {},
      stderr: () => {},
    });
    expect(failed).toBe(1);
    expect(readFileSync(path)).toEqual(before);
    writeDirectiveSnapshot(project, snapshot(ago(0), 11));
    expect(readDirectiveSnapshot(project)).toMatchObject({ facts: [{ number: 11 }] });
    expect(readdirSync(dirname(path)).filter((name) => name.includes("po-directives"))).toEqual([
      "po-directives.json",
    ]);
  });

  it("CANDIDATE-U-PODIR-025: 無い・壊れた・版や repository の違う snapshot を理由つきで読めないとする", () => {
    const project = requireProjectMemoryRoot(makeRepo("broken"));
    const path = directiveSnapshotPath(project.canonicalProjectRoot);
    expect(readDirectiveSnapshot(project)).toEqual({ ok: false, reason: "snapshot-missing" });
    mkdirSync(dirname(path), { recursive: true });
    const valid = snapshot(ago(HOUR));
    const [first] = valid.facts;
    const withMark = (mark: unknown) =>
      JSON.stringify({ ...valid, facts: [{ ...first, marks: [mark] }] });
    const withPr = (state: string) =>
      JSON.stringify({ ...valid, facts: [{ ...first, prs: [{ ...pr, state }] }] });
    const pr = {
      number: 1,
      isDraft: false,
      createdAt: ago(HOUR),
      mergedAt: null,
      mergeCommit: null,
      lastCommitAt: null,
    };
    const [evidence] = marks(EVIDENCE, ago(HOUR));
    const [stop] = marks("po-directive-stop: reason=上流の不具合 resume=", ago(HOUR));
    const [successor] = marks("po-directive-superseded: by=#11", ago(HOUR));
    const broken: Array<[string, string]> = [
      ["{", "snapshot-invalid"],
      [JSON.stringify({ ...valid, facts: [{ ...first, marks: [{}] }] }), "snapshot-invalid"],
      [withMark({ ...evidence, result: undefined }), "snapshot-invalid"],
      [withMark({ ...evidence, result: " " }), "snapshot-invalid"],
      [withMark({ ...evidence, main: "bad" }), "snapshot-invalid"],
      [withMark({ ...stop, missing: [] }), "snapshot-invalid"],
      [withMark({ ...stop, reason: "" }), "snapshot-invalid"],
      [withPr("DRAFT"), "snapshot-invalid"],
      [withMark({ ...evidence, result: "TBD" }), "snapshot-invalid"],
      [withMark({ ...successor, by: "garbage" }), "snapshot-invalid"],
      [withMark({ ...stop, reason: "TBD", resume: "ok", missing: [] }), "snapshot-invalid"],
      [JSON.stringify({ ...valid, schema_version: "po-directives.v0" }), "snapshot-version"],
      [JSON.stringify({ ...valid, repository: "other/repo" }), "snapshot-repository"],
    ];
    for (const [text, reason] of broken) {
      writeFileSync(path, text);
      expect(readDirectiveSnapshot(project)).toEqual({ ok: false, reason });
    }
    for (const text of [
      JSON.stringify(valid),
      withMark(evidence),
      withMark(stop),
      withMark(successor),
      withPr("OPEN"),
    ]) {
      writeFileSync(path, text);
      expect(readDirectiveSnapshot(project).ok).toBe(true);
    }
  });
});

describe("ut-tdd github po-directives と pr merge", () => {
  it("CANDIDATE-U-PODIR-024: 取得と書き込みの失敗を終了コードに出し、merge の結果は変えない", async () => {
    const run = (input: { facts?: ReturnType<typeof fact>[]; writeFails?: boolean }) => {
      const out: string[] = [];
      const err: string[] = [];
      let writes = 0;
      const exitCode = runPoDirectivesCommand({
        fetchFacts: () => {
          if (input.facts === undefined) throw new Error("offline");
          return input.facts;
        },
        writeSnapshot: () => {
          if (input.writeFails) throw new Error("read-only");
          writes += 1;
        },
        clock: () => T,
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
      });
      return { exitCode, out: out.join(""), err: err.join(""), writes };
    };
    const moving = [fact({ createdAt: ago(HOUR) })];
    expect(run({ facts: moving })).toMatchObject({ exitCode: 0, writes: 1, err: "" });
    const found = run({ facts: [fact()] });
    expect(found).toMatchObject({ exitCode: 1, writes: 1 });
    expect(found.out).toContain("要対応 silent-stop #10");
    const offline = run({});
    expect(offline).toMatchObject({ exitCode: 1, writes: 0, out: "" });
    expect(offline.err).toContain("offline");
    const unwritable = run({ facts: moving, writeFails: true });
    expect(unwritable.exitCode).toBe(1);
    expect(unwritable.out).toContain("進行中 1");
    expect(unwritable.err).toContain("read-only");

    const merged = await runPrMergeCli(undefined, () => {
      throw new Error("offline");
    });
    expect(merged).toMatchObject({ exitCode: 0, merges: 1, refreshes: 1 });
    expect(merged.stderr).toContain("po-directives: refresh failed (offline)\n");
    const denied = await runPrMergeCli(() => ({
      prLabels: ["hold"],
      issues: [],
      unreadable: [],
      labelsReadable: true,
    }));
    expect(denied).toMatchObject({ exitCode: 1, merges: 0, refreshes: 0 });
  });
});

// EVIDENCE の commit は架空なので、取得を通すと「確かめられない」になる。
it("手元に無い commit の証拠を unverifiable にする", () => {
  const issue = issueNode(1, {
    state: "CLOSED",
    stateReason: "COMPLETED",
    closedAt: ago(HOUR),
    comments: [owned(EVIDENCE)],
  });
  expect(EVIDENCE).toContain(SHA);
  expect(classifyDirectives(fetchFrom([issue]), T).findings[0]?.detail).toBe("unverifiable");
});

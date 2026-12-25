/**
 * issue #2868: 共通 reader の状態と、呼び出し側の判断。git は実物を使う。
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepareReviewPolicy } from "../../src/cli/review-policy.ts";
import { type GitCommandPort, SystemGitCommandPort } from "../../src/github/git-diff.ts";
import { runPolicyStageACommand } from "../../src/github/policy-guard-cli.ts";
import { sha256Hex } from "../../src/shared/decision-ledger.ts";
import { readBlobAtCommit, readPlacedFile } from "../../src/shared/path-at-commit.ts";
import {
  type LedgerRepo,
  ledgerRepo,
  NEW_LEDGER,
  OLD_LEDGER,
} from "./support/placed-ledger-repo.ts";

const POLICY = "docs/governance/harness-policy.md";
const PR = 2700;
const BASE_POLICY = "# Harness Policy\n### HP-001 a\n";
const HEAD_POLICY = `${BASE_POLICY}### HP-002 b\n`;
const rows = (note: string) =>
  JSON.stringify([
    {
      decision_id: "V4D-900",
      status: "active",
      verified: true,
      source: { kind: "issue", issue: 2556, quote: note },
      summary_ja: note,
      policy_changes: [{ path: POLICY, pr: PR, target_digest: sha256Hex(HEAD_POLICY) }],
    },
  ]);
const ONE = rows("one");
const TWO = rows("two");

let repo: LedgerRepo;
beforeEach(() => {
  repo = ledgerRepo();
});
afterEach(() => repo.cleanup());

type Ledgers = { old?: string; new?: string };
const files = (l: Ledgers): Record<string, string> => ({
  ...(l.old === undefined ? {} : { [OLD_LEDGER]: l.old }),
  ...(l.new === undefined ? {} : { [NEW_LEDGER]: l.new }),
});
const failing = (args: readonly string[], text: string | undefined) => {
  if (text !== undefined && args[0] === "cat-file" && args[2] === repo.oid(text))
    throw new Error("blob unreadable");
};

describe("readPlacedFile", () => {
  const read = (l: Ledgers, path: string, fail?: string) => {
    repo.main(files(l));
    return readPlacedFile(
      (args) => {
        failing(args, fail);
        return repo.read(args);
      },
      "origin/main",
      path,
    );
  };

  it("不在・確定・不一致を、旧新どちらの path を渡しても同じく返す", () => {
    for (const path of [OLD_LEDGER, NEW_LEDGER]) {
      expect(read({}, path)).toEqual({ state: "absent" });
      expect(read({ old: ONE }, path)).toEqual({ state: "found", path: OLD_LEDGER, text: ONE });
      expect(read({ new: ONE }, path)).toEqual({ state: "found", path: NEW_LEDGER, text: ONE });
      expect(read({ old: ONE, new: ONE }, path)).toEqual({ state: "found", path, text: ONE });
      const conflict = read({ old: ONE, new: TWO }, path);
      expect(conflict.state).toBe("conflict");
      expect(conflict.state === "conflict" && [...conflict.paths].sort()).toEqual(
        [OLD_LEDGER, NEW_LEDGER].sort(),
      );
      expect(Object.keys(conflict).sort()).toEqual(["paths", "state"]);
    }
  });

  it("空の本文・commit の不在・blob の読み取り失敗は throw", () => {
    for (const blank of ["", " \n\n"]) {
      for (const l of [
        { old: blank },
        { new: blank },
        { old: blank, new: ONE },
        { old: ONE, new: blank },
      ])
        expect(() => read(l, OLD_LEDGER), JSON.stringify(l)).toThrow();
    }
    expect(() => readPlacedFile(repo.read, "origin/nope", OLD_LEDGER)).toThrow();
    for (const fail of [ONE, TWO])
      expect(() => read({ old: ONE, new: TWO }, OLD_LEDGER, fail)).toThrow();
  });
});

type Expected = "absent" | "found" | "conflict" | "error";

async function stageA(git: GitCommandPort, head: string): Promise<string[]> {
  const lines: string[] = [];
  await runPolicyStageACommand(
    ["--base", "origin/main", "--head", head, "--pr", String(PR), "--pr-head-sha", head, "--json"],
    { git, write: (line) => lines.push(line), status: null },
  );
  const result = JSON.parse(lines.join("\n")) as { findings: { code: string }[] };
  return result.findings.map((f) => f.code);
}

async function expectRow(l: Ledgers, expected: Expected, fail?: string) {
  const label = `${expected} ${JSON.stringify(l).slice(0, 60)} ${fail?.slice(0, 20) ?? ""}`;
  const base = { ...files(l), [POLICY]: BASE_POLICY };
  const main = repo.main(base);
  const head = repo.commit({ ...base, [POLICY]: HEAD_POLICY }, main);
  const system = new SystemGitCommandPort(repo.root);
  const git: GitCommandPort = {
    run(args) {
      failing(args, fail);
      return system.run(args);
    },
  };

  expect(await stageA(git, head), label).toEqual(
    expected === "found" ? [] : ["provenance_rejected"],
  );

  const prepared = prepareReviewPolicy({ git, pr: PR, head });
  expect(prepared.kind, label).toBe(expected === "error" ? "unavailable" : "section");
  if (prepared.kind === "section") {
    const marker = expected === "found" ? '"decision_id": "V4D-900"' : "該当する行なし";
    expect(prepared.context.section, label).toContain(marker);
  }
}

type Row = [string, Ledgers, Expected, string?];
const ROWS: Row[] = [
  ["どちらにも無い", {}, "absent"],
  ["旧だけ", { old: ONE }, "found"],
  ["新だけ", { new: ONE }, "found"],
  ["両方で同じ本文", { old: ONE, new: ONE }, "found"],
  ["両方で違う本文 (採用の行は旧側)", { old: ONE, new: "[]" }, "conflict"],
  ["両方で違う本文 (採用の行は新側)", { old: "[]", new: ONE }, "conflict"],
  ["空", { old: "" }, "error"],
  ["空白だけ", { old: " \n" }, "error"],
  ["旧側だけが空", { old: "", new: ONE }, "error"],
  ["新側だけが空", { old: ONE, new: "" }, "error"],
  ["旧側だけが空白", { old: " \n", new: ONE }, "error"],
  ["新側だけが空白", { old: ONE, new: " \n" }, "error"],
  ["blob の読み取りが失敗", { new: ONE }, "error", ONE],
  ["旧側の読み取りが失敗", { old: "[]", new: ONE }, "error", "[]"],
  ["新側の読み取りが失敗", { old: ONE, new: "[]" }, "error", "[]"],
];

describe("状態ごとの呼び出し側の判断", () => {
  it.each(ROWS)("%s", async (_name, ledgers, expected, fail) => {
    await expectRow(ledgers, expected, fail);
  });
});

describe("取得処理の持ち主", () => {
  it("呼び出し側は ls-tree を呼ばず、独立照合は共通 reader に依存しない", () => {
    for (const path of ["src/github/policy-guard-cli.ts", "src/cli/review-policy.ts"]) {
      const source = readFileSync(path, "utf8");
      expect(source, path).not.toContain('"ls-tree"');
      expect(source, path).toMatch(/from "[./]+\/shared\/path-at-commit\.ts"/);
    }
    const restructure = readdirSync("src/restructure", { recursive: true, encoding: "utf8" });
    for (const name of restructure.filter((n) => n.endsWith(".ts")))
      expect(readFileSync(join("src/restructure", name), "utf8"), name).not.toMatch(
        /from "[^"]*path-at-commit\.ts"/,
      );
  });
});

/** 指定した git の呼び出しが初めて返った直後に、`origin/main` を `next` へ動かす。 */
const moveAfter = (command: string, next: string) => {
  let moved = false;
  return (args: readonly string[]) => {
    if (moved || args[0] !== command) return;
    moved = true;
    repo.setMain(next);
  };
};

describe("一覧と読み取りの間の ref の移動", () => {
  it("旧・新を 1 回の一覧で同時に引き、本文は一覧が返した object id で読む", () => {
    for (const command of ["ls-tree", "cat-file"]) {
      const next = repo.commit(files({ old: TWO, new: TWO }));
      repo.main(files({ old: ONE, new: ONE }));
      const advance = moveAfter(command, next);
      const calls: (readonly string[])[] = [];
      const read = (args: readonly string[]) => {
        calls.push(args);
        const out = repo.read(args);
        advance(args);
        return out;
      };
      expect(readPlacedFile(read, "origin/main", OLD_LEDGER)).toMatchObject({ text: ONE });
      const lists = calls.filter((c) => c[0] === "ls-tree");
      expect(lists).toHaveLength(1);
      expect(lists[0]?.slice(lists[0].indexOf("--") + 1).sort()).toEqual(
        [OLD_LEDGER, NEW_LEDGER].sort(),
      );
      for (const call of calls.filter((c) => c[0] === "cat-file"))
        expect(call[2]).toBe(repo.oid(ONE));
    }

    const moved = repo.commit(files({ old: TWO }));
    repo.main(files({ old: ONE }));
    const advance = moveAfter("ls-tree", moved);
    const text = readBlobAtCommit(
      (args) => {
        const out = repo.read(args);
        advance(args);
        return out;
      },
      "origin/main",
      OLD_LEDGER,
    );
    expect(text).toBe(ONE);
  });
});

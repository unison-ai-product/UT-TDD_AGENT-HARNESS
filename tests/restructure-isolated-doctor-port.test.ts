import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createIsolatedDoctorPort,
  type DoctorRunner,
} from "../src/restructure/isolated-doctor-port.ts";

// CANDIDATE-U-RCODEMOD-045: 検査 4 は隔離 checkout で走り、作業用の repo は不変。
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", windowsHide: true }).trim();

function digestTree(root: string): string {
  const h = createHash("sha256");
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      const rel = p.slice(root.length);
      if (statSync(p).isDirectory()) {
        h.update(`d:${rel}\n`);
        walk(p);
      } else h.update(`f:${rel}:${readFileSync(p).toString("base64")}\n`);
    }
  };
  walk(root);
  return h.digest("hex");
}

let work: string;
let head: string;
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), "u045-"));
  git(work, "init", "-q");
  git(work, "config", "user.name", "t");
  git(work, "config", "user.email", "t@example.invalid");
  writeFileSync(join(work, "a.md"), "a\n");
  mkdirSync(join(work, ".ut-tdd"));
  writeFileSync(join(work, ".ut-tdd", "harness.db"), "live-bytes");
  git(work, "add", "a.md");
  git(work, "commit", "-q", "-m", "init");
  head = git(work, "rev-parse", "HEAD");
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("CANDIDATE-U-RCODEMOD-045 isolated doctor port", () => {
  it("runs the runner in a separate clone and leaves the live repo byte-identical", async () => {
    const before = digestTree(work);
    const seen: string[] = [];
    const runner: DoctorRunner = async ({ checkoutPath }) => {
      seen.push(checkoutPath);
      expect(existsSync(join(checkoutPath, "a.md"))).toBe(true);
      expect(existsSync(join(checkoutPath, ".ut-tdd", "harness.db"))).toBe(false);
      writeFileSync(join(checkoutPath, ".ut-tdd-scratch"), "x");
      return { ok: false, exitCode: 1, messages: ["doctor: test-design-naming - violation: x"] };
    };
    const r = await createIsolatedDoctorPort({ runner }).run({ repoRoot: work, commit: head });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.run.checkout.commit).toBe(head);
    expect(r.run.checkout.treeOid).toBe(git(work, "rev-parse", "HEAD^{tree}"));
    expect(r.run.rawMessages).toEqual(["doctor: test-design-naming - violation: x"]);
    expect(r.run.ok).toBe(false);
    expect(seen[0]).not.toBe(work);
    expect(existsSync(seen[0])).toBe(false);
    expect(digestTree(work)).toBe(before);
  });

  it("rejects with typed codes and still leaves the live repo unchanged", async () => {
    const before = digestTree(work);
    const ok: DoctorRunner = async () => ({ ok: true, exitCode: 0, messages: [] });
    const port = createIsolatedDoctorPort({ runner: ok });
    expect(await port.run({ repoRoot: work, commit: "abc" })).toMatchObject({
      code: "invalid_commit",
    });
    expect(await port.run({ repoRoot: work, commit: "0".repeat(40) })).toMatchObject({
      code: "repo_unreadable",
    });
    expect(await port.run({ repoRoot: join(work, "nope"), commit: head })).toMatchObject({
      code: "repo_unreadable",
    });
    const boom = createIsolatedDoctorPort({
      runner: async () => {
        throw new Error("lock");
      },
    });
    expect(await boom.run({ repoRoot: work, commit: head })).toMatchObject({
      code: "runner_failed",
    });
    const bad = createIsolatedDoctorPort({
      runner: (async () => ({ ok: "yes", exitCode: 0, messages: [] })) as unknown as DoctorRunner,
    });
    expect(await bad.run({ repoRoot: work, commit: head })).toMatchObject({
      code: "invalid_runner_output",
    });
    const cloneFail = createIsolatedDoctorPort({
      runner: ok,
      tmpRoot: join(work, "missing-parent"),
    });
    expect(await cloneFail.run({ repoRoot: work, commit: head })).toMatchObject({
      code: "clone_failed",
    });
    expect(digestTree(work)).toBe(before);
  });

  it("rejects a checkout parent inside the live repo as not isolated", async () => {
    const inside = join(work, "tmp-in");
    mkdirSync(inside);
    const r = await createIsolatedDoctorPort({
      runner: async () => ({ ok: true, exitCode: 0, messages: [] }),
      tmpRoot: inside,
    }).run({ repoRoot: work, commit: head });
    rmSync(inside, { recursive: true, force: true });
    expect(r).toMatchObject({ ok: false, code: "checkout_not_isolated" });
  });
});

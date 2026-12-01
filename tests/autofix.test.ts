/**
 * issue #2074 Green: `ut-tdd autofix` の oracle (L7 `L7-autofix-before-fail-test-design.md` §3)。
 * AC-100 の黒箱判定 (001〜005、007、015、017、028) は tests/autofix-red.test.ts にある。
 * 本ファイルは純関数 (006、012〜014、016、018、025〜027)、範囲 (011、023)、書き込み手順 (009、021)、
 * check-only (008、010)、pre-push の実 hook (020 の a、022、024) を判定する。
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type AutofixTools,
  classifyTarget,
  emptyResult,
  fixClassA,
  matchesBiomeIncludes,
  planFile,
  renderAutofixResult,
  syntaxSignature,
  verifyFormatOnly,
} from "../src/lint/autofix.ts";
import {
  resolveRanges,
  runAutofix as runAutofixInProcess,
  writeWithBackup,
} from "../src/lint/autofix-io.ts";
import { commit, git, makeRepo, read, write } from "./support/autofix-red-fixture.ts";
import { removeTestTree } from "./support/temp-tree.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const passthrough: AutofixTools = {
  format: (_path, text) => text,
  safeFix: (_path, text) => text,
  hasDiagnostics: () => false,
};
const biomeClasses = ["B", "C"] as const;

describe("U-AUTOFIX pure: syntax signature, class A, targets, plan", () => {
  it("CANDIDATE-U-AUTOFIX-025: signature ignores quotes, semicolons, trailing commas, parens, numeric spelling", () => {
    const same: [string, string][] = [
      ["export const a = 'x'", 'export const a = "x";'],
      ["const o = { a: 1, b: 2 }", "const o = { a: 1, b: 2, };"],
      ["const v = (1 + 2) * 3", "const v = ((1 + 2)) * 3;"],
      ["const n = 0xFF", "const n = 0xff;"],
      ["const n = 1", "const n = 1.0;"],
      ["const n = 1_000", "const n = 1000;"],
    ];
    for (const [before, after] of same) expect(verifyFormatOnly(before, after), before).toBe(true);
    const different: [string, string][] = [
      ["function f() { return 1; }", "function f() { return 2; }"],
      ["const a = 1;", "const b = 1;"],
      ["const a = 1;", "const a = 2;"],
      ["// one\nconst a = 1;", "// two\nconst a = 1;"],
    ];
    for (const [before, after] of different)
      expect(verifyFormatOnly(before, after), before).toBe(false);
    expect(syntaxSignature("const a = 'x'")).toBe(syntaxSignature('const a = "x";'));
  });

  it("CANDIDATE-U-AUTOFIX-026: class A appends the checkout line ending only", () => {
    expect(fixClassA("a", "lf")).toBe("a\n");
    expect(fixClassA("a", "crlf")).toBe("a\r\n");
    expect(fixClassA("a\n", "lf")).toBe("a\n");
    expect(fixClassA("", "lf")).toBe("");
  });

  it("CANDIDATE-U-AUTOFIX-012: binary, symlink, generated, snapshots, runtime state are not targets", () => {
    const ctx = {
      biomeIncludes: ["src/**/*.ts"],
      isBinary: false,
      isSymlink: false,
      generated: false,
    };
    expect(classifyTarget("src/a.ts", ctx)).toEqual({ eligible: true, classes: ["B", "C"] });
    expect(classifyTarget("notes/a.txt", ctx)).toEqual({ eligible: true, classes: ["A"] });
    for (const [path, override] of [
      ["src/a.ts", { isBinary: true }],
      ["src/a.ts", { isSymlink: true }],
      ["src/a.ts", { generated: true }],
      ["tests/__snapshots__/a.snap", {}],
      [".ut-tdd/state/x.json", {}],
      ["src/a.ts.autofix-orig.0123456789ab.xyz", {}],
    ] as const)
      expect(classifyTarget(path, { ...ctx, ...override }).eligible, path).toBe(false);
    expect(matchesBiomeIncludes("src/x/y.ts", ["src/**/*.ts", "!src/x/**"])).toBe(false);
  });

  it("CANDIDATE-U-AUTOFIX-006: a formatter that changes the signature is not applied", () => {
    const tools: AutofixTools = {
      ...passthrough,
      format: (_p, text) => text.replace("return 1", "return 2"),
    };
    const plan = planFile("src/a.ts", "function f() { return 1 }\n", biomeClasses, tools);
    expect(plan.fixedText).toBeNull();
    expect(plan.unfixable).toEqual([{ path: "src/a.ts", rule: "autofix-not-format-only" }]);
  });

  it("CANDIDATE-U-AUTOFIX-013: a blob that contains CR is an eol-blob-mismatch, not fixed", () => {
    const plan = planFile("notes/a.txt", "a\r\nb\r\n", ["A"], passthrough);
    expect(plan.fixedText).toBeNull();
    expect(plan.unfixable).toEqual([{ path: "notes/a.txt", rule: "eol-blob-mismatch" }]);
    expect(planFile("scripts/x.ps1", "a\nb\n", ["A"], passthrough).unfixable).toEqual([]);
  });

  it("CANDIDATE-U-AUTOFIX-014: a diagnostic that needs --unsafe stays a biome-lint failure", () => {
    const tools: AutofixTools = { ...passthrough, hasDiagnostics: () => true };
    const plan = planFile("src/a.ts", "debugger;\n", biomeClasses, tools);
    expect(plan.fixedText).toBeNull();
    expect(plan.unfixable).toEqual([{ path: "src/a.ts", rule: "biome-lint" }]);
  });

  it("CANDIDATE-U-AUTOFIX-027: a safe lint fix is applied as class C", () => {
    const tools: AutofixTools = {
      ...passthrough,
      safeFix: (_p, text) => text.replace("let z", "const z"),
    };
    const plan = planFile("src/a.ts", "let z = 1;\nexport { z };\n", biomeClasses, tools);
    expect(plan.fixedText).toBe("const z = 1;\nexport { z };\n");
    expect(plan.classes).toEqual(["C"]);
    expect(plan.unfixable).toEqual([]);
  });

  it("CANDIDATE-U-AUTOFIX-018: an unavailable formatter fails closed and writes nothing", () => {
    const tools: AutofixTools = { ...passthrough, format: () => null };
    const plan = planFile("src/a.ts", "export const a=1\n", biomeClasses, tools);
    expect(plan.fixedText).toBeNull();
    expect(plan.unfixable).toEqual([{ path: "src/a.ts", rule: "autofix-tool-unavailable" }]);
  });

  it("CANDIDATE-U-AUTOFIX-016: rendered output carries paths and rules, never file contents", () => {
    const result = emptyResult("write");
    result.fixed.push({ path: "src/a.ts", classes: ["B"] });
    result.unfixable.push({ path: "src/b.ts", rule: "readability" });
    for (const format of ["text", "json"] as const) {
      const out = renderAutofixResult(result, format);
      expect(out).toContain("src/a.ts");
      expect(out).not.toContain("ghp_");
    }
  });
});

describe("U-AUTOFIX range and git states", () => {
  it("CANDIDATE-U-AUTOFIX-011/023: range resolution from --base, stdin lines, and missing bases", () => {
    const ctx = makeRepo();
    try {
      const head = git(ctx.dir, ["rev-parse", "HEAD"]).trim();
      expect(resolveRanges(ctx.dir, { base: ctx.base })).toEqual([
        { base: ctx.base, target: head },
      ]);
      expect(resolveRanges(ctx.dir, { base: "does-not-exist" })).toEqual({
        rule: "autofix-range-unavailable",
        subject: "does-not-exist",
      });
      expect(resolveRanges(ctx.dir, {})).toEqual({
        rule: "autofix-range-unavailable",
        subject: "origin/main",
      });
      const zero = "0".repeat(40);
      expect(
        resolveRanges(ctx.dir, { stdin: `refs/heads/x ${zero} refs/heads/x ${head}\n` }),
      ).toEqual([]);
      const known = `refs/heads/x ${head} refs/heads/x ${ctx.base}\nrefs/heads/y ${head} refs/heads/y ${ctx.base}\n`;
      expect(resolveRanges(ctx.dir, { stdin: known })).toHaveLength(2);
      const fresh = `refs/heads/z ${head} refs/heads/z ${zero}\n`;
      expect(resolveRanges(ctx.dir, { stdin: fresh })).toEqual({
        rule: "autofix-range-unavailable",
        subject: head.slice(0, 12),
      });
      git(ctx.dir, ["update-ref", "refs/remotes/origin/main", ctx.base]);
      expect(resolveRanges(ctx.dir, { stdin: fresh })).toEqual([{ base: ctx.base, target: head }]);
      expect(resolveRanges(ctx.dir, {})).toEqual([{ base: ctx.base, target: head }]);
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-AUTOFIX-008: a staged-only edit counts as dirty and is not written", () => {
    const ctx = makeRepo();
    try {
      commit(ctx.dir, { "src/a.ts": "export const a   =  'x'\n" });
      write(ctx.dir, "src/a.ts", "export const a   =  'y'\n");
      git(ctx.dir, ["add", "src/a.ts"]);
      const run = runAutofixInProcess({ cwd: ctx.dir, check: false, base: ctx.base, json: true });
      const result = JSON.parse(run.stdout) as { skippedDirty: string[]; fixed: unknown[] };
      expect(result.skippedDirty).toEqual(["src/a.ts"]);
      expect(result.fixed).toEqual([]);
      expect(read(ctx.dir, "src/a.ts")).toBe("export const a   =  'y'\n");
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-AUTOFIX-010: a pushed sha that is not HEAD is check-only and writes nothing", () => {
    const ctx = makeRepo();
    try {
      const pushed = commit(ctx.dir, { "src/a.ts": "export const a   =  'x'\n" });
      commit(ctx.dir, { "other.txt": "other\n" });
      const stdin = `refs/heads/x ${pushed} refs/heads/x ${ctx.base}\n`;
      const run = runAutofixInProcess({ cwd: ctx.dir, check: false, stdin, json: true });
      const result = JSON.parse(run.stdout) as {
        mode: string;
        wouldFix: string[];
        fixed: unknown[];
      };
      expect(result.mode).toBe("check-only");
      expect(result.wouldFix).toEqual(["src/a.ts"]);
      expect(result.fixed).toEqual([]);
      expect(run.exitCode).toBe(11);
      expect(read(ctx.dir, "src/a.ts")).toBe("export const a   =  'x'\n");
    } finally {
      removeTestTree(ctx.dir);
    }
  });

  it("CANDIDATE-U-AUTOFIX-018 (range): an unresolvable base fails closed without writing", () => {
    const ctx = makeRepo();
    try {
      commit(ctx.dir, { "src/a.ts": "export const a   =  'x'\n" });
      const run = runAutofixInProcess({ cwd: ctx.dir, check: false, base: "nope", json: true });
      expect(run.exitCode).toBe(1);
      expect(JSON.parse(run.stdout).unfixable[0].rule).toBe("autofix-range-unavailable");
      expect(read(ctx.dir, "src/a.ts")).toBe("export const a   =  'x'\n");
    } finally {
      removeTestTree(ctx.dir);
    }
  });
});

describe("U-AUTOFIX write procedure (non-overwriting)", () => {
  function scratch(): { dir: string; file: string; hash: string } {
    const dir = mkdtempSync(join(tmpdir(), "utautofix-write-"));
    const file = join(dir, "a.ts");
    writeFileSync(file, "old\n");
    const hash = createHash("sha256").update(Buffer.from("old\n")).digest("hex");
    return { dir, file, hash };
  }
  const listing = (dir: string): string[] => readdirSync(dir).sort();

  it("CANDIDATE-U-AUTOFIX-009: no order of foreign edits is overwritten", () => {
    const a = scratch();
    expect(writeWithBackup(a.file, "new\n", "0".repeat(64), "lf").outcome).toBe("skippedChanged");
    expect(readFileSync(a.file, "utf8")).toBe("old\n");
    const b = scratch();
    const edited = writeWithBackup(b.file, "new\n", b.hash, "lf", {
      beforeWrite: () => writeFileSync(b.file, "foreign\n"),
    });
    expect(edited.outcome).toBe("conflict");
    expect(readFileSync(b.file, "utf8")).toBe("foreign\n");
    const c = scratch();
    const raced = writeWithBackup(c.file, "new\n", c.hash, "lf", {
      afterRename: () => writeFileSync(c.file, "created by someone else\n"),
    });
    expect(raced.outcome).toBe("conflict");
    expect(readFileSync(c.file, "utf8")).toBe("created by someone else\n");
    expect(existsSync(raced.backup ?? "")).toBe(true);
    const d = scratch();
    const late = writeWithBackup(d.file, "new\n", d.hash, "lf", {
      afterLink: () => {
        const name = listing(d.dir).find((n) => n.includes("autofix-orig")) ?? "";
        appendFileSync(join(d.dir, name), "late\n");
      },
    });
    expect(late.outcome).toBe("fixed");
    expect(readFileSync(d.file, "utf8")).toBe("new\n");
    expect(readFileSync(late.backup ?? "", "utf8")).toBe("old\nlate\n");
    const e = scratch();
    const first = writeWithBackup(e.file, "new\n", e.hash, "lf");
    writeFileSync(e.file, "old\n");
    const second = writeWithBackup(e.file, "new2\n", e.hash, "lf");
    expect(first.backup).not.toBe(second.backup);
    expect(listing(e.dir).filter((n) => n.includes("autofix-orig"))).toHaveLength(2);
  });

  it("CANDIDATE-U-AUTOFIX-021: a failing write leaves the original bytes and no temp file", () => {
    const s = scratch();
    const run = writeWithBackup(s.file, "new\n", s.hash, "lf", {
      beforeWrite: () => {
        throw new Error("disk full");
      },
    });
    expect(run.outcome).toBe("failed");
    expect(readFileSync(s.file, "utf8")).toBe("old\n");
    expect(listing(s.dir)).toEqual(["a.ts"]);
  });

  it("CANDIDATE-U-AUTOFIX-026 (crlf write): the fixed text uses the checkout line ending", () => {
    const s = scratch();
    expect(writeWithBackup(s.file, "a\nb\n", s.hash, "crlf").outcome).toBe("fixed");
    expect(readFileSync(s.file, "utf8")).toBe("a\r\nb\r\n");
  });
});

describe("U-AUTOFIX pre-push hook (real hook, stub CLI)", () => {
  const snapshot = headSnapshotRoot();
  const hooksDir = join(snapshot, "scripts", "git-hooks");
  const stubCli = [
    'import { readFileSync, writeFileSync } from "node:fs";',
    "writeFileSync(process.env.AUTOFIX_LOG ?? '', JSON.stringify({ args: process.argv.slice(2), stdin: readFileSync(0, 'utf8') }));",
    "process.exit(Number(process.env.AUTOFIX_EXIT ?? 0));",
  ].join("\n");

  function setup(): { work: string; clone: string; log: string } {
    const work = mkdtempSync(join(tmpdir(), "utautofix-hook-"));
    const bare = join(work, "remote.git");
    const clone = join(work, "clone");
    mkdirSync(bare);
    mkdirSync(clone);
    git(bare, ["init", "-q", "--bare"]);
    git(clone, ["init", "-q", "-b", "main"]);
    git(clone, ["remote", "add", "origin", bare]);
    mkdirSync(join(clone, "src"));
    writeFileSync(join(clone, "src", "cli.ts"), stubCli);
    writeFileSync(join(clone, "a.txt"), "a\n");
    git(clone, ["add", "."]);
    git(clone, ["-c", "user.name=t", "-c", "user.email=t@e.invalid", "commit", "-qm", "init"]);
    return { work, clone, log: join(work, "autofix.json") };
  }

  function push(
    clone: string,
    refspec: string,
    env: NodeJS.ProcessEnv,
  ): ReturnType<typeof spawnSync> {
    return spawnSync("git", ["-c", `core.hooksPath=${hooksDir}`, "push", "origin", refspec], {
      cwd: clone,
      encoding: "utf8",
      env: { ...process.env, ...env },
    });
  }

  it("CANDIDATE-U-AUTOFIX-024: stdin reaches autofix; its exit code and the secret scan's combine", () => {
    const h = setup();
    try {
      const env = { AUTOFIX_LOG: h.log, AUTOFIX_EXIT: "0" };
      const ok = push(h.clone, "HEAD:refs/heads/main", env);
      expect(ok.status).toBe(0);
      const seen = JSON.parse(readFileSync(h.log, "utf8")) as { args: string[]; stdin: string };
      expect(seen.args).toEqual(["autofix", "--pre-push"]);
      expect(seen.stdin).toMatch(/^refs\/heads\/main [0-9a-f]{40} refs\/heads\/main 0{40}/);
      writeFileSync(join(h.clone, "b.txt"), "b\n");
      git(h.clone, ["add", "b.txt"]);
      git(h.clone, ["-c", "user.name=t", "-c", "user.email=t@e.invalid", "commit", "-qm", "b"]);
      const stopped = push(h.clone, "HEAD:refs/heads/main", { ...env, AUTOFIX_EXIT: "10" });
      expect(stopped.status).not.toBe(0);
      const multi = push(h.clone, "HEAD:refs/heads/other", { ...env, AUTOFIX_EXIT: "0" });
      expect(multi.status).toBe(0);
      expect(JSON.parse(readFileSync(h.log, "utf8")).stdin).toContain("refs/heads/other");
      const del = push(h.clone, ":refs/heads/other", { ...env, AUTOFIX_EXIT: "0" });
      expect(del.status).toBe(0);
      expect(JSON.parse(readFileSync(h.log, "utf8")).stdin).toMatch(/ 0{40} /);
    } finally {
      removeTestTree(h.work);
    }
  }, 60000);

  it("CANDIDATE-U-AUTOFIX-020/022: the hook calls ut-tdd autofix and never starts doctor", () => {
    const hook = readFileSync(join(hooksDir, "pre-push"), "utf8");
    expect(hook).toContain('src/cli.ts" autofix --pre-push');
    expect(hook).not.toMatch(/\bdoctor\b/);
    const cli = readFileSync(join(snapshot, "src", "cli", "autofix.ts"), "utf8");
    expect(cli).not.toMatch(/\bdoctor\b/);
    const io = readFileSync(join(snapshot, "src", "lint", "autofix-io.ts"), "utf8");
    expect(io).not.toMatch(/runDoctor|doctor\.ts/);
  });
});

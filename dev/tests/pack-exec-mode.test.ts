import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { packStageSteps } from "../../src/cli/distribution-pack-sync.ts";
import { heavyIt } from "./support/hook-bounds.ts";
import { useSyntheticPrivacyHome } from "./support/privacy-denylist-home.ts";
import { removeTestTree } from "./support/temp-tree.ts";

const privacyHome = useSyntheticPrivacyHome();
const scratch = mkdtempSync(join(tmpdir(), "ut-tdd-packmode-"));
afterAll(() => removeTestTree(scratch));

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function initRepo(name: string): string {
  const root = join(scratch, name);
  mkdirSync(root);
  git(root, "init", "-q");
  for (const [key, value] of [
    ["core.filemode", "false"],
    ["core.autocrlf", "false"],
    ["user.email", "test@example.invalid"],
    ["user.name", "PACKMODE"],
    ["commit.gpgsign", "false"],
  ] as const)
    git(root, "config", key, value);
  return root;
}

const executables = (root: string): string[] =>
  git(root, "ls-tree", "-r", "HEAD")
    .split("\n")
    .filter((line) => line.startsWith("100755"))
    .map((line) => line.split("\t")[1] ?? "");

describe("Pack exec mode (#821)", () => {
  heavyIt(
    "U-PACKMODE-001: sync-pack の手順で作った C1 は source の 100755 を保つ",
    ["pack", 75_000],
    () => {
      // Pack の名前は source の dev/ を外した名前。dev/ の外の scripts/git-hooks は互換の入口で出荷しない。
      const expected = executables(process.cwd())
        .filter((path) => path.startsWith("dev/"))
        .map((path) => path.slice("dev/".length))
        .sort();
      expect(expected.length).toBeGreaterThan(0);
      const pack = initRepo("pack");
      const run = spawnSync(
        process.execPath,
        [
          join(process.cwd(), "src", "cli.ts"),
          "distribution",
          "sync-pack",
          "--repo-dir",
          pack,
          "--json",
        ],
        {
          encoding: "utf8",
          env: { ...process.env, HOME: privacyHome.path, USERPROFILE: privacyHome.path },
          windowsHide: true,
        },
      );
      const json = JSON.parse(run.stdout);
      expect(run.status, run.stderr).toBe(0);
      expect(git(pack, "ls-files")).toBe("");
      expect(json.pack.localGitMutationExecuted).toBe(false);
      expect([...json.pack.executablePaths].sort()).toEqual(expected);
      const commands: string[] = json.pack.nextCommands;
      const at = (verb: string) => commands.findIndex((c) => c.includes(` ${verb} `));
      const chmod = at("update-index --chmod=+x");
      expect(chmod).toBeGreaterThan(
        commands.findLastIndex((c) => c.startsWith(`git -C ${pack} add `)),
      );
      expect(chmod).toBeLessThan(at("commit"));
      git(pack, "add", "-A");
      const paths = (commands[chmod] ?? "").split(" -- ")[1]?.split(" ") ?? [];
      git(pack, "update-index", "--chmod=+x", "--", ...paths.map((p) => p.replace(/^'|'$/g, "")));
      git(pack, "commit", "-q", "-m", "C1");
      expect(executables(pack).sort()).toEqual(expected);
    },
  );

  it("U-PACKMODE-002: 実行 bit は HEAD の tree から読み、staged の変更を混ぜない", () => {
    const source = initRepo("source");
    for (const name of ["committed", "staged"]) writeFileSync(join(source, name), "#!/bin/sh\n");
    git(source, "add", "--", "committed", "staged");
    git(source, "update-index", "--chmod=+x", "--", "committed");
    git(source, "commit", "-q", "-m", "seed");
    git(source, "update-index", "--chmod=+x", "--", "staged");
    const addPaths = ["out/committed", "out/staged"];
    const steps = packStageSteps({
      repoRoot: source,
      repoDir: "pack",
      copyPlan: [
        { sourcePath: "committed", artifactPath: "out/committed" },
        { sourcePath: "staged", artifactPath: "out/staged" },
      ],
      addPaths,
      removedPaths: [],
      tag: "v0.0.0-test",
      branch: undefined,
    });
    expect(steps.executablePaths).toEqual(["out/committed"]);
  });
});

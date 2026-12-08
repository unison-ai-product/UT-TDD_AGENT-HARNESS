import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import sourceProfile from "./fixtures/hook-git-source-profile.json" with { type: "json" };
import { readHookGitEntries } from "./support/hook-git-entry-closure.ts";
import * as exemptionModule from "./support/hook-git-file-exemptions.ts";
import { hookGitReasonedExemptions } from "./support/hook-git-file-exemptions.ts";
import {
  checkHookGitDerivedCount,
  deriveHookGitFileExemptions,
  inspectHookGitInventory,
} from "./support/hook-git-inventory.ts";

const root = resolve("hgit-derive-fixture");
const entry = "src/fixture-hook.ts";
const gitLaunch = [
  'import { execFileSync } from "node:child_process";',
  'export const read = () => execFileSync("git", ["status"]);',
].join("\n");
const runnerSource = [
  'import { execFileSync } from "node:child_process";',
  "export function runHookReadOnlyGit(args: string[]) {",
  '  return execFileSync("git", args);',
  "}",
].join("\n");
const adapterA = "src/disposition/adapters/git-authoring-provenance.ts";
const adapterB = "src/disposition/adapters/tracked-target-registry.ts";

function derive(
  sources: Record<string, string>,
  entries: readonly string[] = [entry],
  reasoned: readonly { path: string; reason: string; issue: number }[] = [],
) {
  return deriveHookGitFileExemptions(root, entries, new Map(Object.entries(sources)), reasoned);
}

describe("CANDIDATE-U-HGIT-007: derived off-path Git exemptions", () => {
  it("derives a file exemption from a direct Git launch with no hand-kept list", () => {
    const result = derive({
      [entry]: 'import "./off.ts";',
      "src/off.ts": gitLaunch,
    });
    expect(result.exemptions.map(({ path }) => path)).toEqual(["src/off.ts"]);
    expect(result.exemptions[0].allowLiteralGit).toBe(true);
    expect(result.directGitSites).toBe(1);
    expect(result.findings).toEqual([]);
  });

  it("derives a symbol-limited exemption for non-Git findings and skips allowed forms", () => {
    const nonliteral = [
      'import { spawnSync } from "node:child_process";',
      "export const run = (cmd: string) => spawnSync(cmd, []);",
    ].join("\n");
    const allowed = [
      'import { spawnSync } from "node:child_process";',
      'export const run = () => spawnSync("node", ["-v"]);',
    ].join("\n");
    const result = derive({
      [entry]: 'import "./a.ts"; import "./b.ts";',
      "src/a.ts": nonliteral,
      "src/b.ts": allowed,
    });
    expect(result.exemptions.map(({ path }) => path)).toEqual(["src/a.ts"]);
    expect(result.exemptions[0].allowLiteralGit).toBe(false);
    expect(result.exemptions[0].offPathSymbols).toContain("nonliteral:spawnSync:unresolved");
    expect(result.directGitSites).toBe(0);
  });

  it("derives a mixed runner-importing file but never the runner itself", () => {
    const sources = {
      [entry]: 'import "./mixed.ts";',
      "src/mixed.ts": [
        'import { runHookReadOnlyGit } from "./git/hook-read-only-git.ts";',
        gitLaunch,
        'export const ok = () => runHookReadOnlyGit(["status"]);',
      ].join("
"),
      "src/git/hook-read-only-git.ts": runnerSource,,
    };
    const result = derive(sources);
    expect(result.exemptions.map(({ path }) => path)).toEqual(["src/mixed.ts"]);
    expect(result.directGitSites).toBe(1);
    const inspected = inspectHookGitInventory(
      root,
      [entry],
      new Map(Object.entries(sources)),
      [],
      result.exemptions,
    );
    expect(inspected.findings).toEqual([]);
  });

  it("never exempts an entry file except the CLI dispatcher", () => {
    const hook = derive({ [entry]: gitLaunch });
    expect(hook.exemptions).toEqual([]);
    const cli = derive({ "src/cli.ts": gitLaunch }, ["src/cli.ts"]);
    expect(cli.exemptions.map(({ path }) => path)).toEqual(["src/cli.ts"]);
  });

  it("keeps the two measured adapter files out of the derived exemptions", () => {
    const result = derive({
      [entry]:
        'import "./disposition/adapters/git-authoring-provenance.ts"; import "./disposition/adapters/tracked-target-registry.ts";',
      [adapterA]: gitLaunch,
      [adapterB]: gitLaunch,
    });
    expect(result.exemptions).toEqual([]);
  });

  it("rejects a derived site count that differs from the recorded count in either direction", () => {
    const derived = { exemptions: [], directGitSites: 61, findings: [] };
    expect(checkHookGitDerivedCount(derived, 61)).toEqual([]);
    expect(checkHookGitDerivedCount(derived, 60)).toHaveLength(1);
    expect(checkHookGitDerivedCount(derived, 62)).toHaveLength(1);
  });

  it("flags stale reasoned exemptions and empty scans", () => {
    const stale = derive(
      { [entry]: 'import "./off.ts";', "src/off.ts": gitLaunch },
      [entry],
      [
        { path: "src/off.ts", reason: "duplicate of derivation", issue: 2079 },
        { path: "src/missing.ts", reason: "not scanned", issue: 2079 },
      ],
    );
    expect(stale.findings.map(({ reason }) => reason)).toEqual([
      "stale reasoned exemption",
      "stale reasoned exemption",
    ]);
    const empty = derive({ [entry]: "export const x = 1;" });
    expect(empty.findings.map(({ reason }) => reason)).toEqual(["empty hook Git scan"]);
  });

  it("derives zero findings for the real closure and matches the recorded count", () => {
    expect("hookGitFileExemptions" in exemptionModule).toBe(false);
    const entries = readHookGitEntries(process.cwd());
    const derived = deriveHookGitFileExemptions(
      process.cwd(),
      entries,
      undefined,
      hookGitReasonedExemptions,
    );
    expect(derived.findings).toEqual([]);
    expect(derived.exemptions.length).toBeGreaterThan(0);
    expect(checkHookGitDerivedCount(derived, sourceProfile.unobservedDirectGitSites)).toEqual([]);
    expect(
      inspectHookGitInventory(process.cwd(), entries, undefined, [], derived.exemptions).findings,
    ).toEqual([]);
  });
});

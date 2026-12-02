/**
 * issue #2169 Red (#2066 slice B): CANDIDATE-U-CIUPG-001 / 002 / 007。
 * 契約: docs/design/harness/L6-function-design/release-harness-development.md §5、
 * docs/test-design/harness/L7-release-harness-development-test-design.md §5・§6。
 * 期待値は literal で持ち、実装の定数から組み立てない。003〜006・008 は workflow が無い間は
 * job の不在が Red であり、本ファイルでは扱わない (L7 §6)。
 * 001 のうち取得・照合の挙動 ((b) digest 不一致、(c) 5xx の再試行) は、L6 が取得手順の interface を
 * 固定していないため Green の設計と同時に扱う (本 Red は pin の構造と根拠だけを検査する)。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "./support/hook-bounds.ts";
import { headSnapshotRoot } from "./support/workspace-roots.ts";

const ROOT = headSnapshotRoot();
const WORKFLOW_REL = ".github/workflows/release-upgrade.yml";
const PIN_REL = "tests/fixtures/release-upgrade/canary10-pin.json";
const ASSET_SUFFIXES = [
  ".tar.gz",
  ".tar.gz.sha256",
  ".ut-tdd.mjs",
  ".consumer-runtime.json",
  ".consumer.sha256",
] as const;
const SHA256 = /^sha256:[0-9a-f]{64}$/;
const COMMIT_SHA = /^[0-9a-f]{40}$/;

type Step = { name?: string; run?: string; uses?: string; env?: Record<string, unknown> };
type Job = {
  name?: string;
  "runs-on"?: unknown;
  strategy?: { matrix?: Record<string, unknown> };
  permissions?: Record<string, string> | string;
  steps?: Step[];
};
type Workflow = {
  on?: Record<string, unknown> | string[] | string;
  permissions?: Record<string, string> | string;
  jobs?: Record<string, Job>;
};

function readRepo(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

function parseWorkflow(text: string): Workflow {
  return parseYaml(text) as Workflow;
}

function triggers(workflow: Workflow): Record<string, unknown> {
  const on = workflow.on;
  if (Array.isArray(on)) return Object.fromEntries(on.map((name) => [name, null]));
  if (typeof on === "string") return { [on]: null };
  return on ?? {};
}

function osValues(job: Job): string[] {
  const direct = job["runs-on"];
  const matrix = job.strategy?.matrix ?? {};
  const raw = typeof direct === "string" && direct.includes("matrix.") ? matrix.os : direct;
  return (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === "string");
}

/** 007: workflow の構造の違反を列挙する。 */
function structureFindings(text: string): string[] {
  const findings: string[] = [];
  const workflow = parseWorkflow(text);
  const job = workflow.jobs?.["release-upgrade"];
  if (!job) return ["no release-upgrade job"];
  const systems = osValues(job);
  if (!systems.includes("ubuntu-latest")) findings.push("no ubuntu-latest");
  if (!systems.includes("windows-latest")) findings.push("no windows-latest");
  const on = triggers(workflow);
  for (const name of ["pull_request", "push", "workflow_dispatch"]) {
    if (!(name in on)) findings.push(`no trigger ${name}`);
  }
  for (const name of ["pull_request", "push"]) {
    const value = on[name];
    if (value && typeof value === "object" && ("paths" in value || "paths-ignore" in value)) {
      findings.push(`path filter on ${name}`);
    }
  }
  const push = on.push;
  const branches =
    push && typeof push === "object" ? (push as { branches?: unknown }).branches : undefined;
  if (!Array.isArray(branches) || !branches.includes("main")) findings.push("push is not on main");
  return findings;
}

/** 002: 取得のゼロトラストの違反を列挙する (zero-trust-download-lint 自体の実行は #1741 の Green 待ち)。 */
function zeroTrustFindings(text: string): string[] {
  const findings: string[] = [];
  const workflow = parseWorkflow(text);
  const steps = Object.values(workflow.jobs ?? {}).flatMap((job) => job.steps ?? []);
  for (const step of steps) {
    if (step.uses && !/@[0-9a-f]{40}(\s|$)/.test(step.uses)) {
      findings.push(`action not pinned to a commit SHA: ${step.uses}`);
    }
    const run = step.run ?? "";
    if (/\|\s*(sudo\s+)?(ba|z)?sh\b|\|\s*(iex|Invoke-Expression)\b/i.test(run)) {
      findings.push("fetched content piped to a shell");
    }
    if (/\blatest\b/i.test(run) || /releases\/latest/.test(run)) findings.push("uses latest");
  }
  if (!/(sha256|digest)/i.test(steps.map((s) => s.run ?? "").join("\n"))) {
    findings.push("no digest comparison after the download");
  }
  const levels = [
    workflow.permissions,
    ...Object.values(workflow.jobs ?? {}).map((j) => j.permissions),
  ];
  for (const level of levels) {
    if (level === undefined) continue;
    const entries = typeof level === "string" ? [["all", level]] : Object.entries(level);
    for (const [scope, value] of entries) {
      if (!(scope === "contents" && value === "read"))
        findings.push(`permission ${scope}: ${value}`);
    }
  }
  if (!levels.some((level) => typeof level === "object" && level?.contents === "read")) {
    findings.push("contents: read is not declared");
  }
  if (/\bsecrets\.(?!GITHUB_TOKEN\b)/.test(text)) findings.push("uses an extra secret");
  return findings;
}

const DOLLAR = "$";
const GOOD_WORKFLOW = [
  "name: release-upgrade",
  "on:",
  "  pull_request:",
  "  push:",
  "    branches: [main]",
  "  workflow_dispatch:",
  "permissions:",
  "  contents: read",
  "jobs:",
  "  release-upgrade:",
  "    strategy:",
  "      matrix:",
  "        os: [ubuntu-latest, windows-latest]",
  `    runs-on: ${DOLLAR}{{ matrix.os }}`,
  "    steps:",
  `      - uses: actions/checkout@${"a".repeat(40)}`,
  "      - run: node scripts/fetch-pinned-assets.mjs --pin tests/fixtures/release-upgrade/canary10-pin.json && sha256sum -c pinned.sha256",
].join("\n");

describe("issue #2169 precondition: the checks themselves are sound (independent of the implementation)", () => {
  it("a well-formed workflow has no structure or zero-trust finding", () => {
    expect(structureFindings(GOOD_WORKFLOW)).toEqual([]);
    expect(zeroTrustFindings(GOOD_WORKFLOW)).toEqual([]);
  });

  it("each counterexample of 007 is reported", () => {
    const linuxOnly = GOOD_WORKFLOW.replace("[ubuntu-latest, windows-latest]", "[ubuntu-latest]");
    expect(structureFindings(linuxOnly)).toContain("no windows-latest");
    const filtered = GOOD_WORKFLOW.replace(
      "  pull_request:",
      "  pull_request:\n    paths: ['src/**']",
    );
    expect(structureFindings(filtered)).toContain("path filter on pull_request");
    const noDispatch = GOOD_WORKFLOW.replace("  workflow_dispatch:\n", "");
    expect(structureFindings(noDispatch)).toContain("no trigger workflow_dispatch");
  });

  it("each counterexample of 002 is reported", () => {
    const tagAction = GOOD_WORKFLOW.replace(`@${"a".repeat(40)}`, "@v4");
    expect(zeroTrustFindings(tagAction)).toContain(
      "action not pinned to a commit SHA: actions/checkout@v4",
    );
    const piped = GOOD_WORKFLOW.replace(
      "node scripts/fetch-pinned-assets.mjs",
      "curl -sSL https://example.invalid/x | sh",
    );
    expect(zeroTrustFindings(piped)).toContain("fetched content piped to a shell");
    const latest = GOOD_WORKFLOW.replace("--pin", "releases/latest --pin");
    expect(zeroTrustFindings(latest)).toContain("uses latest");
    const wide = GOOD_WORKFLOW.replace("contents: read", "contents: write");
    expect(zeroTrustFindings(wide)).toContain("permission contents: write");
    const secret = `${GOOD_WORKFLOW}\n      - run: echo \${{ secrets.PACK_TOKEN }}`;
    expect(zeroTrustFindings(secret)).toContain("uses an extra secret");
  });

  it("harness-check.yml is a separate workflow and has no release-upgrade job", () => {
    const jobs = Object.keys(
      parseWorkflow(readRepo(".github/workflows/harness-check.yml")).jobs ?? {},
    );
    expect(jobs).not.toContain("release-upgrade");
  });
});

describe("issue #2169 Red: workflow and pin (CIUPG-001, 002, 007)", () => {
  it.fails("CANDIDATE-U-CIUPG-007: release-upgrade.yml is a separate workflow with the required structure", () => {
    expect(existsSync(join(ROOT, WORKFLOW_REL))).toBe(true);
    expect(structureFindings(readRepo(WORKFLOW_REL))).toEqual([]);
  });

  it.fails("CANDIDATE-U-CIUPG-002: the download is zero-trust (pinned actions, no pipe to a shell, contents: read only)", () => {
    expect(existsSync(join(ROOT, WORKFLOW_REL))).toBe(true);
    expect(zeroTrustFindings(readRepo(WORKFLOW_REL))).toEqual([]);
  });

  it.fails("CANDIDATE-U-CIUPG-001: canary10-pin.json carries the tag, the tag commit, 5 asset digests and the anchor", () => {
    expect(existsSync(join(ROOT, PIN_REL))).toBe(true);
    const pin = JSON.parse(readRepo(PIN_REL)) as {
      tag?: string;
      tag_commit_sha?: string;
      consumer_anchor?: string;
      assets?: Array<{ name: string; sha256: string }>;
    };
    expect(pin.tag).toBe("v4.0.0-canary.10");
    expect(pin.tag_commit_sha).toMatch(COMMIT_SHA);
    expect(pin.consumer_anchor).toMatch(SHA256);
    const names = (pin.assets ?? []).map((asset) => asset.name);
    for (const suffix of ASSET_SUFFIXES) {
      expect(names.some((name) => name.endsWith(suffix))).toBe(true);
    }
    for (const asset of pin.assets ?? []) expect(asset.sha256).toMatch(SHA256);
  });

  it.fails("CANDIDATE-U-CIUPG-001: every asset has at least 2 independent evidences beyond the Release API, with value and reference", () => {
    expect(existsSync(join(ROOT, PIN_REL))).toBe(true);
    const pin = JSON.parse(readRepo(PIN_REL)) as {
      assets?: Array<{
        name: string;
        sha256: string;
        evidence?: Array<{ kind: string; sha256: string; reference: string }>;
      }>;
    };
    expect(pin.assets).toHaveLength(5);
    for (const asset of pin.assets ?? []) {
      const independent = (asset.evidence ?? []).filter((e) => e.kind !== "release-api");
      expect(independent.length).toBeGreaterThanOrEqual(2);
      for (const evidence of independent) {
        expect(evidence.sha256).toBe(asset.sha256);
        expect(evidence.reference).not.toBe("");
      }
    }
  });
});

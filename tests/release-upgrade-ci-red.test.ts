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
  if?: string;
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

type Matrix = {
  os?: unknown;
  include?: Array<{ os?: unknown }>;
  exclude?: Array<{ os?: unknown }>;
};

function osNames(entries: Array<{ os?: unknown }> | undefined): string[] {
  return (entries ?? []).map((e) => e.os).filter((v): v is string => typeof v === "string");
}

function osValues(job: Job): string[] {
  const direct = job["runs-on"];
  const matrix = (job.strategy?.matrix ?? {}) as Matrix;
  const raw = typeof direct === "string" && direct.includes("matrix.") ? matrix.os : direct;
  const base = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === "string");
  return [...base, ...osNames(matrix.include)];
}

function excludedOs(job: Job): string[] {
  return osNames(((job.strategy?.matrix ?? {}) as Matrix).exclude);
}

/** 実行を制限しない条件 (常に真) だけを許す。 */
const ALWAYS_RUNS = new Set(["true", "always()", "!cancelled()"]);

function normalizeCondition(condition: unknown): string {
  return String(condition)
    .replace(/^\s*\$\{\{|\}\}\s*$/g, "")
    .trim();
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
  for (const os of excludedOs(job)) findings.push(`matrix excludes ${os}`);
  if (job.if !== undefined && !ALWAYS_RUNS.has(normalizeCondition(job.if))) {
    findings.push("release-upgrade job is conditional");
  }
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

/** 式の中の secrets の参照 (ドット形式・添字形式・全体の参照) と `secrets:` の継承を検出する。 */
function usesExtraSecret(text: string): boolean {
  if (/^\s*secrets\s*:/m.test(text)) return true;
  for (const match of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    const expression = (match[1] ?? "").replace(
      /\bsecrets\s*(?:\.\s*GITHUB_TOKEN\b|\[\s*['"]GITHUB_TOKEN['"]\s*\])/g,
      "",
    );
    if (/\bsecrets\b/.test(expression)) return true;
  }
  return false;
}

type Evidence = { kind: string; sha256: string; reference: string };
type PinAsset = { name: string; sha256: string; evidence?: Evidence[] };
const RECEIPT_ASSETS = [".consumer-runtime.json", ".consumer.sha256"];

/** 001: pin の根拠の違反を列挙する (API の値 + 種類の異なる独立の根拠 2 つ以上、receipt、値と参照先)。 */
function evidenceFindings(assets: PinAsset[]): string[] {
  const findings: string[] = [];
  if (assets.length !== 5) findings.push(`asset count ${assets.length}`);
  for (const asset of assets) {
    const all = asset.evidence ?? [];
    if (!all.some((e) => e.kind === "release-api")) {
      findings.push(`${asset.name}: no release-api evidence`);
    }
    const independent = all.filter((e) => e.kind !== "release-api");
    const kinds = new Set(independent.map((e) => e.kind));
    if (kinds.size < 2) findings.push(`${asset.name}: fewer than 2 distinct independent kinds`);
    const needsReceipt = RECEIPT_ASSETS.some((suffix) => asset.name.endsWith(suffix));
    if (needsReceipt && !kinds.has("receipt-attestation")) {
      findings.push(`${asset.name}: no receipt-attestation evidence`);
    }
    for (const e of all) {
      if (e.sha256 !== asset.sha256) findings.push(`${asset.name}: ${e.kind} value differs`);
      if (e.reference.trim() === "") findings.push(`${asset.name}: ${e.kind} has no reference`);
    }
  }
  return findings;
}

/**
 * 002: 取得のゼロトラストのうち、構造として決まる 6 項目の違反を列挙する (L7 §5、#2205)。
 * pin との照合・新しい空 directory への取得・tag だけの取得の拒否は、シェルの意味の判定のため
 * ここでは見ず、CIUPG-001 の (d)(e) と CIUPG-008 の実行ベースの判定が担う。
 * zero-trust-download-lint 本体の実行は #1741 の Green 待ち。
 */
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
  if (!steps.some((step) => JSON.stringify(step).includes("canary10-pin.json"))) {
    findings.push("no step references the pin fixture");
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
  if (usesExtraSecret(text)) findings.push("uses an extra secret");
  return findings;
}

const NO_PIN_STEP = "no step references the pin fixture";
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
  `      - run: dir=$(mktemp -d) && node scripts/fetch-pinned-assets.mjs --pin tests/fixtures/release-upgrade/canary10-pin.json --out "$dir" && (cd "$dir" && sha256sum -c pinned.sha256)`,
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
    const excluded = GOOD_WORKFLOW.replace(
      "        os: [ubuntu-latest, windows-latest]",
      "        os: [ubuntu-latest, windows-latest]\n        exclude:\n          - os: windows-latest",
    );
    expect(structureFindings(excluded)).toContain("matrix excludes windows-latest");
    const conditional = GOOD_WORKFLOW.replace(
      "    strategy:",
      "    if: github.event_name == 'push'\n    strategy:",
    );
    expect(structureFindings(conditional)).toContain("release-upgrade job is conditional");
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
    for (const reference of ["secrets.PACK_TOKEN", 'secrets["PACK_TOKEN"]', "toJSON(secrets)"]) {
      const secret = `${GOOD_WORKFLOW}\n      - run: echo ${DOLLAR}{{ ${reference} }}`;
      expect(zeroTrustFindings(secret)).toContain("uses an extra secret");
    }
    const tokenOnly = `${GOOD_WORKFLOW}\n      - run: echo ${DOLLAR}{{ secrets.GITHUB_TOKEN }}`;
    expect(zeroTrustFindings(tokenOnly)).not.toContain("uses an extra secret");
    const noPin = GOOD_WORKFLOW.replace("canary10-pin.json", "other.json");
    expect(zeroTrustFindings(noPin)).toContain(NO_PIN_STEP);
    const bracketToken = `${GOOD_WORKFLOW}\n      - run: echo ${DOLLAR}{{ secrets["GITHUB_TOKEN"] }}`;
    expect(zeroTrustFindings(bracketToken)).not.toContain("uses an extra secret");
  });

  it("an always-true job condition is not reported as conditional", () => {
    const conditions = [
      "always()",
      `${DOLLAR}{{ always() }}`,
      "true",
      `${DOLLAR}{{ !cancelled() }}`,
    ];
    for (const condition of conditions) {
      const withIf = GOOD_WORKFLOW.replace("    strategy:", `    if: ${condition}\n    strategy:`);
      expect(structureFindings(withIf)).toEqual([]);
    }
  });

  it("each counterexample of 001 is reported (duplicate kind, no API value, missing receipt, empty reference)", () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const ev = (kind: string, reference = "ref"): Evidence => ({ kind, sha256: digest, reference });
    const make = (name: string, kinds: string[], api = true): PinAsset => ({
      name,
      sha256: digest,
      evidence: [...(api ? [ev("release-api")] : []), ...kinds.map((k) => ev(k))],
    });
    const base = ["issue-comment", "release-note"];
    const assets = (): PinAsset[] => [
      make("x.tar.gz", base),
      make("x.tar.gz.sha256", base),
      make("x.ut-tdd.mjs", base),
      make("x.consumer-runtime.json", [...base, "receipt-attestation"]),
      make("x.consumer.sha256", [...base, "receipt-attestation"]),
    ];
    expect(evidenceFindings(assets())).toEqual([]);
    const dup = assets();
    dup[0] = make("x.tar.gz", ["issue-comment", "issue-comment"]);
    expect(evidenceFindings(dup)).toContain("x.tar.gz: fewer than 2 distinct independent kinds");
    const noApi = assets();
    noApi[1] = make("x.tar.gz.sha256", base, false);
    expect(evidenceFindings(noApi)).toContain("x.tar.gz.sha256: no release-api evidence");
    const noReceipt = assets();
    noReceipt[3] = make("x.consumer-runtime.json", base);
    expect(evidenceFindings(noReceipt)).toContain(
      "x.consumer-runtime.json: no receipt-attestation evidence",
    );
    const blank = assets();
    blank[2] = {
      ...make("x.ut-tdd.mjs", []),
      evidence: [ev("release-api"), ev("issue-comment", " "), ev("release-note")],
    };
    expect(evidenceFindings(blank)).toContain("x.ut-tdd.mjs: issue-comment has no reference");
    expect(evidenceFindings(assets().slice(0, 4))).toContain("asset count 4");
    const blankApi = assets();
    blankApi[0] = {
      ...make("x.tar.gz", base),
      evidence: [ev("release-api", ""), ...base.map((k) => ev(k))],
    };
    expect(evidenceFindings(blankApi)).toContain("x.tar.gz: release-api has no reference");
    const otherApi = assets();
    otherApi[0] = {
      ...make("x.tar.gz", base),
      evidence: [
        ev("release-api"),
        { kind: "release-api", sha256: `sha256:${"b".repeat(64)}`, reference: "ref" },
        ...base.map((k) => ev(k)),
      ],
    };
    expect(evidenceFindings(otherApi)).toContain("x.tar.gz: release-api value differs");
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
    const pin = JSON.parse(readRepo(PIN_REL)) as { assets?: PinAsset[] };
    expect(evidenceFindings(pin.assets ?? [])).toEqual([]);
  });
});

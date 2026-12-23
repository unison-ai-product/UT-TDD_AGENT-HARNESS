import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { evaluateRightArmStaticGate } from "../../src/gate/right-arm-static.ts";
import { evaluateStaticGate } from "../../src/gate/static.ts";
import { finalV2, v1 } from "./support/layer-gate-transition-fixtures.ts";

const FIXTURE_ROOT = join(process.cwd(), "dev/tests/fixtures/layer-gate-transition-consumer");
const G11_MANIFEST = ".ut-tdd/evidence/g11-uat/engine-swap.json";
const G11_DOC = "docs/process/evidence/g11-uat-review-design.md";
const G11_TRACE = ".ut-tdd/evidence/g11-uat/artifacts/trace-review.json";
const G11_DECISION = ".ut-tdd/evidence/g11-uat/artifacts/po-uat-decision.json";

function root(): string {
  const path = mkdtempSync(join(tmpdir(), "ut-tdd-v2-consumer-gates-"));
  cpSync(FIXTURE_ROOT, path, { recursive: true });
  writeFileSync(
    join(path, "package.json"),
    JSON.stringify({ utTdd: { artifactProfile: "consumer" } }),
  );
  return path;
}

function writeContract(repoRoot: string, value: unknown): void {
  const path = join(repoRoot, "docs/process/vmodel-contract.yaml");
  writeFileSync(path, YAML.stringify(value));
}

function runG12(mutate: (root: string) => void): { passed: boolean; messages: string[] } {
  const repoRoot = root();
  try {
    writeContract(repoRoot, finalV2());
    mutate(repoRoot);
    return evaluateStaticGate({ gate: "G12", repoRoot });
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
}

describe("final v2 gates on an old-placement consumer", () => {
  it("passes G8-G13 with consumer docs and retained G11 evidence", () => {
    const repoRoot = root();
    try {
      writeContract(repoRoot, finalV2());
      for (const gate of ["G8", "G9", "G10", "G11", "G12", "G13"]) {
        const result = evaluateStaticGate({ gate, repoRoot });
        expect(result.passed, `${gate}: ${result.messages.join("; ")}`).toBe(true);
      }
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("keeps the old G11 validator passing on the same fixture under v1", () => {
    const repoRoot = root();
    try {
      writeContract(repoRoot, v1());
      const result = evaluateRightArmStaticGate("G11", repoRoot);
      expect(result.passed, result.messages.join("; ")).toBe(true);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "schema marker",
      (root: string) =>
        updateManifest(root, (value) => (value.schema_version = "g12-acceptance-evidence-v1")),
    ],
    [
      "output digest",
      (root: string) =>
        updateManifest(root, (value) => (command(value).output_digest = "sha256:bad")),
    ],
    [
      "unknown mandatory UAT",
      (root: string) =>
        updateManifest(root, (value) => (value.mandatory_uat_ids as string[]).push("UAT-MISSING")),
    ],
    ["empty plan", (root: string) => updateManifest(root, (value) => (value.plan_id = ""))],
    [
      "failed command",
      (root: string) => updateManifest(root, (value) => (command(value).exit_code = 1)),
    ],
    ["missing commands", (root: string) => updateManifest(root, (value) => (value.commands = []))],
    [
      "rejected PO decision",
      (root: string) => updateJson(root, G11_DECISION, (value) => (value.decision = "reject")),
    ],
    [
      "untraced requirement",
      (root: string) => updateJson(root, G11_TRACE, (value) => (value.requirements = [])),
    ],
    ["duplicate UAT case", (root: string) => duplicateUatCase(root)],
  ])("rejects G12 when retained G11 has %s", (_name, mutate) => {
    const result = runG12(mutate);
    expect(result.passed).toBe(false);
  });

  it("requires the exact legacy G11 engine-swap manifest", () => {
    const result = runG12((repoRoot) => {
      const path = join(repoRoot, G11_MANIFEST);
      const misplaced = path.replace("engine-swap.json", "ok.json");
      writeFileSync(misplaced, readFileSync(path, "utf8"));
      rmSync(path);
    });
    expect(result.passed).toBe(false);
  });
});

function updateManifest(root: string, mutate: (value: Record<string, unknown>) => void): void {
  updateJson(root, G11_MANIFEST, mutate);
}

function updateJson(
  root: string,
  path: string,
  mutate: (value: Record<string, unknown>) => void,
): void {
  const absolutePath = join(root, path);
  const value = JSON.parse(readFileSync(absolutePath, "utf8")) as Record<string, unknown>;
  mutate(value);
  writeFileSync(absolutePath, JSON.stringify(value));
}

function command(value: Record<string, unknown>): Record<string, unknown> {
  const commands = value.commands;
  if (!Array.isArray(commands) || typeof commands[0] !== "object" || commands[0] === null)
    throw new Error("G11 fixture command missing");
  return commands[0] as Record<string, unknown>;
}

function duplicateUatCase(root: string): void {
  const path = join(root, G11_DOC);
  const content = readFileSync(path, "utf8");
  const row = content.match(/^\|.*UAT-CONSUMER-01.*\|$/m)?.[0];
  if (!row) throw new Error("G11 fixture case row missing");
  writeFileSync(path, content.replace(row, `${row}\n${row}`));
}

import { readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { admitNodeGenerationAggregate } from "../src/lint/node-generation-ci-policy.ts";
import { resolveAggregateSlots } from "../src/github/ci-aggregate-attempt-resolution.ts";

const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`missing ${name}`);
  return value;
};
const root = resolve(required("NODE_GENERATION_EVIDENCE_DIR"));
const artifacts = [];
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) throw new Error(`unexpected aggregate artifact entry: ${entry.name}`);
  const prefix = entry.name.replace(/-([1-3])-of-3-run-/, "-$1/3-run-").replace(/-(evidence|success)$/, "");
  const markerArtifact = entry.name.endsWith("-success");
  const matches = [];
  const visit = (directory) => {
    for (const child of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, child.name);
      if (child.isDirectory()) visit(path);
      else if (child.isFile() && ["node-generation-evidence.json", "lane-evidence.json", "shard-evidence.json"].includes(basename(path)) || child.isFile() && /-success\.json$/.test(basename(path))) matches.push(path);
    }
  };
  visit(join(root, entry.name));
  if (matches.length !== 1) throw new Error(`expected one aggregate JSON in ${entry.name}`);
  artifacts.push({
    name: `${prefix}.${markerArtifact ? "success" : "evidence"}.json`,
    bytes: readFileSync(matches[0]),
  });
}

const sha = required("GITHUB_SHA");
const runId = required("GITHUB_RUN_ID");
const runAttempt = Number(required("GITHUB_RUN_ATTEMPT"));
const needs = Object.entries(JSON.parse(required("NEEDS_JSON"))).map(([job, value]) => ({ job, result: value.result }));
const resolution = resolveAggregateSlots(artifacts, {
  run_id: runId,
  run_attempt: runAttempt,
  head_sha: sha,
  workflow_revision: sha,
  subject_revision: sha,
  needs,
  windows_lane: required("WINDOWS_CI_LANE"),
});
if (!resolution.ok) throw new Error(`aggregate-attempt-resolution-rejected:${resolution.reason}:${resolution.affected.join(",")}`);
const node = resolution.selected.filter((entry) => entry.aggregate === "node-generation");
const bySlot = Object.fromEntries(node.map((entry) => [entry.slot, entry]));
const result = admitNodeGenerationAggregate({
  evidence: [bySlot.linux?.evidence, bySlot.windows?.evidence],
  expected: { workflow_revision: sha, subject_revision: sha, run_id: runId, run_attempt: runAttempt },
  selectedAttempts: { linux: bySlot.linux.attempt, windows: bySlot.windows.attempt },
});
if (!result.ok) throw new Error(`node-generation-aggregate-rejected:${result.reason}`);
console.log(JSON.stringify({ schema_version: "node-generation-aggregate.v1", ...result }));

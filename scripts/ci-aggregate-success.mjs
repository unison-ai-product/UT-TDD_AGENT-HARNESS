import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`missing ${key}`);
  return value;
};
const aggregate = required("CI_AGGREGATE");
const slot = required("CI_AGGREGATE_SLOT");
const evidenceFile = resolve(required("CI_AGGREGATE_EVIDENCE_FILE"));
const markerFile = resolve(required("CI_AGGREGATE_SUCCESS_FILE"));
const runId = required("GITHUB_RUN_ID");
const runAttempt = Number(required("GITHUB_RUN_ATTEMPT"));
const headSha = required("GITHUB_SHA");
if (!Number.isSafeInteger(runAttempt) || runAttempt < 1 || !/^[a-f0-9]{40}$/.test(headSha))
  throw new Error("invalid current run binding");
const evidenceBytes = readFileSync(evidenceFile);
const evidence = JSON.parse(evidenceBytes.toString("utf8"));
const evidenceHead = aggregate === "node-generation" ? evidence.workflow_revision : evidence.head_sha;
if (evidence.run_id !== runId || evidence.run_attempt !== runAttempt || evidenceHead !== headSha)
  throw new Error("evidence does not bind current run");
const prefix = `${aggregate === "node-generation" ? "node-generation" : aggregate === "windows-lane" ? "harness-lane" : "windows-shard"}-${slot}-run-${runId}-attempt-${runAttempt}`;
const marker = {
  schema_version: "ci-aggregate-success.v1",
  aggregate,
  slot,
  run_id: runId,
  run_attempt: runAttempt,
  head_sha: headSha,
  evidence_name: `${prefix}.evidence.json`,
  evidence_sha256: createHash("sha256").update(evidenceBytes).digest("hex"),
  ...(aggregate === "node-generation"
    ? { workflow_revision: evidence.workflow_revision, subject_revision: evidence.subject_revision }
    : aggregate === "windows-lane"
      ? { lane: evidence.lane }
      : { shard: evidence.shard }),
};
writeFileSync(markerFile, `${JSON.stringify(marker)}\n`, { flag: "wx" });

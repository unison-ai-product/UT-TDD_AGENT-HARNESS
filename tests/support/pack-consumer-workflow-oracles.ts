import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";

const sourcePath = "docs/templates/github/common/pack-release-acceptance.yml";
const packPath = ".github/workflows/release-acceptance.yml";

export function seedPackWorkflow(root: string): void {
  const source = join(root, sourcePath);
  const destination = join(root, packPath);
  mkdirSync(dirname(source), { recursive: true });
  mkdirSync(dirname(destination), { recursive: true });
  const workflow = "name: Pack release acceptance\non: workflow_dispatch\n";
  writeFileSync(source, workflow);
  writeFileSync(destination, workflow);
}

export function assertPackWorkflowSource(root: string, revision: string): void {
  const show = (path: string) =>
    execFileSync("git", ["show", `${revision}:${path}`], { cwd: root, windowsHide: true });
  const source = show(sourcePath);
  expect(source.length).toBeGreaterThan(0);
  expect(show(packPath)).toEqual(source);
}

export function assertConsumerWorkflowExcluded(paths: readonly string[]): void {
  expect(paths.length).toBeGreaterThan(0);
  expect(paths).not.toContain(packPath);
}

export function assertInstalledConsumerWorkflow(root: string): void {
  expect(existsSync(join(root, packPath))).toBe(false);
  expect(readFileSync(join(root, ".github/workflows/harness-check.yml"), "utf8")).toContain(
    "harness-check",
  );
}

export function expectUnboundRepositorySetup(run: {
  status: number | null;
  stdout: string;
  stderr: string;
}): void {
  expect(run.status, `stdout:\n${run.stdout}\nstderr:\n${run.stderr}`).toBe(2);
  expect(run.stderr).toContain("identity: denied (identity_repository_unbound)");
  expect(run.stderr).toContain("recovery:");
}

export const canonical = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join(",")}}`;
};

export function expectBytesNotToContain(
  buffers: Iterable<Buffer>,
  forbidden: Iterable<string>,
): void {
  for (const bytes of buffers) {
    for (const value of forbidden) {
      if (!value || value.length < 4) continue;
      if (bytes.includes(Buffer.from(value, "utf8")))
        throw new Error(`forbidden producer identity bytes: ${JSON.stringify(value)}`);
    }
  }
}

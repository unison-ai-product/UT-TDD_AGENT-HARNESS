import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const parseRecord = (bytes: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(bytes);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

export const sha256 = (bytes: string): string =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

export const stableJson = (value: unknown): string => `${JSON.stringify(value)}\n`;

export const safeName = (value: string): string =>
  value.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
export const authorityPath = (root: string, workspaceId: string): string =>
  join(root, "authorities", `${workspaceId}.authority.json`);
export const capabilityPath = (root: string, sessionId: string): string =>
  join(root, "capabilities", `${safeName(sessionId)}.capability.json`);

export function atomicWrite(path: string, bytes: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, bytes, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

export function removeIfPresent(path: string): void {
  if (existsSync(path)) unlinkSync(path);
}

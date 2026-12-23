import { readFileSync } from "node:fs";
import { join } from "node:path";

/** True only for the source checkout identified by its package marker. */
export function isHarnessSourceCheckout(repoRoot: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      utTdd?: { artifactProfile?: unknown };
    };
    return pkg.utTdd?.artifactProfile === "source";
  } catch {
    return false;
  }
}

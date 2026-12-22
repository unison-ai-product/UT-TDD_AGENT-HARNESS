import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveTemplateSourcePath } from "../shared/design-root.ts";

export interface GithubWorkflowDoc {
  file: string;
  content: string;
  profile: "source" | "pack";
  role: "runtime" | "source_template" | "pack_template" | "setup_builtin" | "attestation_runtime";
}

export interface LoadGithubCiPolicyDocsInput {
  repoRoot?: string;
  setupBuiltinWorkflow?: string;
  runtimeProfile: GithubWorkflowDoc["profile"];
}

export const ATTESTATION_WORKFLOW_FILE = ".github/workflows/review-attestation.yml";

export function resolveGithubCiRuntimeProfile(repoRoot: string): GithubWorkflowDoc["profile"] {
  const parsed = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
    utTdd?: { artifactProfile?: unknown };
  };
  const profile = parsed.utTdd?.artifactProfile;
  if (profile !== "source" && profile !== "pack") {
    throw new Error("package.json utTdd.artifactProfile must be source or pack");
  }
  return profile;
}

export function loadGithubCiPolicyDocs(input: LoadGithubCiPolicyDocsInput): GithubWorkflowDoc[] {
  const repoRoot = input.repoRoot ?? process.cwd();
  const candidates: GithubWorkflowDoc[] = [];
  const addCandidate = (
    relativeFile: string,
    role: GithubWorkflowDoc["role"],
    profile: GithubWorkflowDoc["profile"],
    resolveSourcePlacement = false,
  ) => {
    const sourceFile = resolveSourcePlacement
      ? resolveTemplateSourcePath(repoRoot, relativeFile)
      : relativeFile;
    const absoluteFile = join(repoRoot, sourceFile);
    if (!existsSync(absoluteFile)) return;
    candidates.push({
      file: relativeFile.replaceAll("\\", "/"),
      content: readFileSync(absoluteFile, "utf8"),
      profile,
      role,
    });
  };
  addCandidate(join(".github", "workflows", "harness-check.yml"), "runtime", input.runtimeProfile);
  if (input.runtimeProfile === "source")
    addCandidate(ATTESTATION_WORKFLOW_FILE, "attestation_runtime", "source");
  addCandidate(
    join("docs", "templates", "github", "common", "harness-check.yml"),
    "source_template",
    "source",
    input.runtimeProfile === "source",
  );
  addCandidate(
    join("docs", "templates", "github", "common", "pack-harness-check.yml"),
    "pack_template",
    "pack",
    input.runtimeProfile === "source",
  );
  if (input.setupBuiltinWorkflow !== undefined) {
    candidates.push({
      file: "setup-builtin:common/harness-check.yml",
      content: input.setupBuiltinWorkflow,
      profile: "source",
      role: "setup_builtin",
    });
  }
  return candidates;
}

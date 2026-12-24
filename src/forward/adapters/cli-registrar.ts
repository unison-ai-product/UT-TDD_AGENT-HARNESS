import type { Command } from "commander";
import type {
  ForwardCliEnvelope,
  ForwardWorkflowApplication,
} from "../application/forward-workflow.ts";
import type { ForwardEventName } from "../domain/transition-policy.ts";
import type { ForwardSubject } from "../domain/types.ts";

export interface ForwardWorkflowCliDeps {
  readonly application?: ForwardWorkflowApplication;
  readonly createApplication?: () => ForwardWorkflowApplication;
}

export function registerForwardWorkflowCommands(
  program: Command,
  deps: ForwardWorkflowCliDeps = {},
): void {
  // 台帳の実装が渡されない間は必ず失敗するので、ヘルプに出さない。
  const unavailable = !deps.application && !deps.createApplication;
  const workflow = program
    .command("workflow", { hidden: unavailable })
    .description("append-only Forward FSM workflow query and transition");
  workflow
    .command("status")
    .requiredOption("--issue <number>")
    .option("--revision <revision>", "subject revision", "1")
    .option("--source-commit <commit>", "tracked source commit", "unknown")
    .action((options: CliOptions) => {
      render(deps, "status", subject(options));
    });
  workflow
    .command("transition")
    .requiredOption("--issue <number>")
    .requiredOption("--event <event>")
    .option("--command-id <id>")
    .option("--revision <revision>", "subject revision", "1")
    .option("--source-commit <commit>", "tracked source commit", "unknown")
    .action((options: CliOptions) => {
      render(deps, "transition", {
        ...subject(options),
        event: options.event as ForwardEventName,
        commandId: options.commandId,
        evidence: [],
      });
    });
  workflow
    .command("explain")
    .requiredOption("--issue <number>")
    .requiredOption("--event <event>")
    .option("--revision <revision>", "subject revision", "1")
    .option("--source-commit <commit>", "tracked source commit", "unknown")
    .action((options: CliOptions) => {
      render(deps, "explain", {
        ...subject(options),
        event: options.event as ForwardEventName,
        evidence: [],
      });
    });
  // 直接 --help を開いた利用者にも、使えないことと代わりの照会方法を示す。
  if (unavailable) {
    for (const command of [workflow, ...workflow.commands]) {
      command.description(
        "Forward の台帳は未実装のため使えません。Issue の現在地は gh issue view <number> で確認してください。",
      );
    }
  }
}

function render(
  deps: ForwardWorkflowCliDeps,
  command: "status" | "transition" | "explain",
  input:
    | ForwardSubject
    | (ForwardSubject & {
        readonly event: ForwardEventName;
        readonly commandId?: string;
        readonly evidence?: readonly never[];
      }),
): void {
  const application = deps.application ?? deps.createApplication?.();
  if (!application) {
    const unavailable = forwardUnavailableEnvelope(command, input);
    process.stdout.write(`${JSON.stringify(unavailable)}\n`);
    process.stderr.write(
      "workflow: forward-ledger-unavailable\n" +
        "  Forward の台帳は未実装のため、このコマンドはまだ使えません (初期化の手順もありません)。\n" +
        `  Issue の現在地は GitHub で確認してください: gh issue view ${input.subjectId}\n`,
    );
    process.exitCode = 3;
    return;
  }
  const result =
    command === "status"
      ? application.status(input)
      : command === "explain"
        ? application.explain(input, input as never)
        : application.transition(input as never);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.exitCode !== 0) process.stderr.write(`workflow ${command}: ${result.ruleId}\n`);
  process.exitCode = result.exitCode;
}

function forwardUnavailableEnvelope(
  command: "status" | "transition" | "explain",
  input: ForwardSubject,
): ForwardCliEnvelope {
  return {
    schemaVersion: "forward-cli/v1",
    command,
    planId: input.subjectId,
    subjectId: input.subjectId,
    subjectRevision: input.subjectRevision,
    state: null,
    currentState: null,
    event: null,
    nextState: null,
    verdict: "deny",
    ruleId: "forward-ledger-unavailable",
    evidence: { required: [], accepted: [], rejected: [] },
    digest: `sha256:${"0".repeat(64)}`,
    exitCode: 3,
  };
}

interface CliOptions {
  readonly issue: string;
  readonly revision: string;
  readonly sourceCommit: string;
  readonly event: string;
  readonly commandId?: string;
}

function subject(options: CliOptions): ForwardSubject {
  if (!/^[1-9][0-9]*$/.test(options.issue) || !Number.isSafeInteger(Number(options.issue))) {
    throw new Error("--issue must be a positive integer");
  }
  return {
    subjectId: options.issue,
    subjectRevision: Number(options.revision),
    sourceCommit: options.sourceCommit,
  };
}

import type {
  ForwardEvent,
  ForwardReduction,
  ForwardSubject,
} from "../../src/forward/domain/types.ts";
import type {
  ForwardLedgerAppend,
  ForwardLedgerLoad,
  ForwardLedgerPort,
} from "../../src/forward/ports/forward-ledger.ts";
import type {
  ForwardProjectionPort,
  ForwardProjectionResult,
} from "../../src/forward/ports/forward-projection.ts";

export function key(subject: ForwardSubject): string {
  return `${subject.subjectId}:${subject.subjectRevision}:${subject.sourceCommit}`;
}

export class InMemoryForwardLedger implements ForwardLedgerPort {
  readonly appended: ForwardEvent[] = [];
  private readonly events = new Map<string, ForwardEvent[]>();
  private readonly options: { readonly unavailable?: boolean };
  constructor(options: { readonly unavailable?: boolean } = {}) {
    this.options = options;
  }
  isAvailable(): boolean {
    return !this.options.unavailable;
  }
  reconstruct(subject: ForwardSubject): ForwardLedgerLoad {
    if (!this.isAvailable())
      return { ok: false, ruleId: "forward-ledger-unavailable", exitCode: 3 };
    return { ok: true, events: Object.freeze([...(this.events.get(key(subject)) ?? [])]) };
  }
  findByCommand(subject: ForwardSubject, commandId: string): ForwardEvent | null {
    return (
      (this.events.get(key(subject)) ?? []).find((event) => event.commandId === commandId) ?? null
    );
  }
  append(event: ForwardEvent): ForwardLedgerAppend {
    if (!this.isAvailable())
      return { ok: false, ruleId: "forward-ledger-unavailable", exitCode: 3 };
    const bucket = this.events.get(key(event)) ?? [];
    const existing = bucket.find((candidate) => candidate.commandId === event.commandId);
    if (existing)
      return existing.digest === event.digest
        ? { ok: true, replayed: true, event: existing }
        : { ok: false, ruleId: "forward-command-conflict", exitCode: 1 };
    bucket.push(event);
    this.events.set(key(event), bucket);
    this.appended.push(event);
    return { ok: true, replayed: false, event };
  }
}

export class InMemoryForwardProjection implements ForwardProjectionPort {
  readonly writes: ForwardEvent[] = [];
  private readonly values = new Map<string, ForwardReduction>();
  private readonly options: { readonly unavailable?: boolean };
  constructor(options: { readonly unavailable?: boolean } = {}) {
    this.options = options;
  }
  isAvailable(): boolean {
    return !this.options.unavailable;
  }
  project(
    subject: ForwardSubject,
    event: ForwardEvent,
    reduction: ForwardReduction,
  ): ForwardProjectionResult {
    if (!this.isAvailable())
      return { ok: false, ruleId: "forward-ledger-unavailable", exitCode: 3 };
    const previous = this.values.get(key(subject));
    if (previous?.eventDigests.includes(event.digest)) return { ok: true, replayed: true };
    this.values.set(key(subject), reduction);
    this.writes.push(event);
    return { ok: true, replayed: false };
  }
  read(
    subject: ForwardSubject,
  ): ForwardReduction | { readonly ok: false; readonly ruleId: string; readonly exitCode: 3 } {
    if (!this.isAvailable())
      return { ok: false, ruleId: "forward-ledger-unavailable", exitCode: 3 };
    return (
      this.values.get(key(subject)) ?? {
        ok: false,
        ruleId: "forward-ledger-unavailable",
        exitCode: 3,
      }
    );
  }
}

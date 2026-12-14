import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { authorModelDenial } from "./author-model.ts";

/**
 * 委譲 (`ut-tdd claude|codex --execute`) の audit record と、そこからの author model の導出 (#2522)。
 * 記録が無い・曖昧・壊れている・model 不明は、すべて拒否する (fail-close)。
 */
export const DELEGATION_RECORD_SCHEMA = "ut-tdd.delegation-record/v1";

export const DELEGATION_RECORD_REASONS = {
  missing: "review_author_model_record_missing",
  invalid: "review_author_model_record_invalid",
  ambiguous: "review_author_model_record_ambiguous",
  mismatch: "review_author_model_record_mismatch",
  unresolved: "delegation_record_unresolved_reservation",
  reserveFailed: "delegation_record_reserve_failed",
  commitFailed: "delegation_record_commit_failed",
  notStarted: "delegation_child_not_started",
  abandonFailed: "delegation_record_abandon_failed",
} as const;

export const DELEGATION_RESERVATION_SCHEMA = "ut-tdd.delegation-reservation/v1";

const RESERVATION_KEYS = [
  "schemaVersion",
  "recordId",
  "provider",
  "reviewLane",
  "headAtStart",
  "startedAt",
] as const;

export interface DelegationReservation {
  readonly schemaVersion: typeof DELEGATION_RESERVATION_SCHEMA;
  readonly recordId: string;
  readonly provider: Family;
  readonly reviewLane: boolean;
  readonly headAtStart: string | null;
  readonly startedAt: string;
}

type Family = "codex" | "claude";

const RECORD_KEYS = [
  "schemaVersion",
  "recordId",
  "provider",
  "role",
  "model",
  "reviewLane",
  "headAtStart",
  "headAtEnd",
  "startedAt",
  "completedAt",
  "exitCode",
] as const;

export interface DelegationRecord {
  readonly schemaVersion: typeof DELEGATION_RECORD_SCHEMA;
  readonly recordId: string;
  readonly provider: Family;
  readonly role: string;
  readonly model: string | null;
  readonly reviewLane: boolean;
  readonly headAtStart: string | null;
  readonly headAtEnd: string | null;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly exitCode: number | null;
}

/** 記録本文 (schemaVersion と recordId を除く)。 */
export type DelegationRecordBody = Omit<DelegationRecord, "schemaVersion" | "recordId">;

export interface DelegationRecordReservation {
  readonly recordId: string;
  readonly directory: string;
}

export type DelegationRecordStep =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export function delegationRecordDir(repoRoot: string): string {
  return join(repoRoot, ".ut-tdd", "delegation", "records");
}

/**
 * 子プロセスを起動する前の確保 (reserve)。records dir を作り `<recordId>.reserved` を排他で作る。
 * `.reserved` は導出の読み取り対象ではない。失敗したら起動してはならない。
 */
export function reserveDelegationRecord(input: {
  readonly repoRoot: string;
  readonly provider: Family;
  readonly reviewLane: boolean;
  readonly headAtStart: string | null;
  readonly startedAt: string;
}):
  | { readonly ok: true; readonly reservation: DelegationRecordReservation }
  | { readonly ok: false; readonly reason: string } {
  const stamp = input.startedAt.replace(/[^0-9]/g, "");
  const recordId = `${input.provider}-${stamp}-${randomBytes(4).toString("hex")}`;
  const directory = delegationRecordDir(input.repoRoot);
  const reservation: DelegationReservation = {
    schemaVersion: DELEGATION_RESERVATION_SCHEMA,
    recordId,
    provider: input.provider,
    reviewLane: input.reviewLane,
    headAtStart: input.headAtStart,
    startedAt: input.startedAt,
  };
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, `${recordId}.reserved`),
      `${JSON.stringify(reservation, null, 2)}\n`,
      {
        flag: "wx",
      },
    );
  } catch {
    return { ok: false, reason: DELEGATION_RECORD_REASONS.reserveFailed };
  }
  return { ok: true, reservation: { recordId, directory } };
}

/**
 * 子プロセスの終了後の確定 (commit)。`<recordId>.json` を排他で作り、成功したら `.reserved` を消す。
 * 失敗したら作りかけの `.json` を消し、`.reserved` は証跡として残す (導出は record missing で止まる)。
 */
export function commitDelegationRecord(
  reservation: DelegationRecordReservation,
  body: DelegationRecordBody,
): DelegationRecordStep {
  const jsonPath = join(reservation.directory, `${reservation.recordId}.json`);
  const record: DelegationRecord = {
    schemaVersion: DELEGATION_RECORD_SCHEMA,
    recordId: reservation.recordId,
    ...body,
  };
  try {
    writeFileSync(jsonPath, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    // EEXIST は他者の file の可能性があるので消さない。それ以外の失敗は部分書き込みを消す。
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      try {
        unlinkSync(jsonPath);
      } catch {
        // 部分書き込みが無ければ消すものは無い。
      }
    }
    return { ok: false, reason: DELEGATION_RECORD_REASONS.commitFailed };
  }
  try {
    unlinkSync(join(reservation.directory, `${reservation.recordId}.reserved`));
  } catch {
    // record は確定済み。消せなかった .reserved は導出の対象外なので無害。
  }
  return { ok: true };
}

/** 子プロセスが起動に至らなかった予約を解決する (`<recordId>.abandoned` を排他で作る)。 */
export function abandonDelegationRecord(
  reservation: DelegationRecordReservation,
): DelegationRecordStep {
  try {
    writeFileSync(join(reservation.directory, `${reservation.recordId}.abandoned`), "", {
      flag: "wx",
    });
  } catch {
    return { ok: false, reason: DELEGATION_RECORD_REASONS.abandonFailed };
  }
  return { ok: true };
}

/** reserve と commit を続けて行う (テスト fixture 向け)。失敗は例外にする。 */
export function writeDelegationRecord(
  input: DelegationRecordBody & { readonly repoRoot: string; readonly provider: Family },
): DelegationRecord {
  const reserved = reserveDelegationRecord(input);
  if (!reserved.ok) throw new Error(reserved.reason);
  const { repoRoot: _repoRoot, ...body } = input;
  const step = commitDelegationRecord(reserved.reservation, body);
  if (!step.ok) throw new Error(step.reason);
  return {
    schemaVersion: DELEGATION_RECORD_SCHEMA,
    recordId: reserved.reservation.recordId,
    ...body,
  };
}

const HEX40 = /^[0-9a-f]{40}$/;

function isNullableHex(value: unknown): boolean {
  return value === null || (typeof value === "string" && HEX40.test(value));
}

/** exact keys と型を検査する。読めない・余分な key を持つ record は受理しない。 */
export function parseDelegationRecord(text: string): DelegationRecord | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join(",") !== [...RECORD_KEYS].sort().join(",")) return undefined;
  if (record.schemaVersion !== DELEGATION_RECORD_SCHEMA) return undefined;
  if (typeof record.recordId !== "string" || record.recordId.length === 0) return undefined;
  if (record.provider !== "codex" && record.provider !== "claude") return undefined;
  if (typeof record.role !== "string") return undefined;
  if (record.model !== null && typeof record.model !== "string") return undefined;
  if (typeof record.reviewLane !== "boolean") return undefined;
  if (!isNullableHex(record.headAtStart) || !isNullableHex(record.headAtEnd)) return undefined;
  if (typeof record.startedAt !== "string" || typeof record.completedAt !== "string") {
    return undefined;
  }
  if (record.exitCode !== null && typeof record.exitCode !== "number") return undefined;
  return record as unknown as DelegationRecord;
}

/** `.reserved` の exact keys と型を検査する。読めなければ undefined。 */
export function parseDelegationReservation(text: string): DelegationReservation | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const reservation = value as Record<string, unknown>;
  if (Object.keys(reservation).sort().join(",") !== [...RESERVATION_KEYS].sort().join(","))
    return undefined;
  if (reservation.schemaVersion !== DELEGATION_RESERVATION_SCHEMA) return undefined;
  if (typeof reservation.recordId !== "string" || reservation.recordId.length === 0)
    return undefined;
  if (reservation.provider !== "codex" && reservation.provider !== "claude") return undefined;
  if (typeof reservation.reviewLane !== "boolean") return undefined;
  if (!isNullableHex(reservation.headAtStart)) return undefined;
  if (typeof reservation.startedAt !== "string") return undefined;
  return reservation as unknown as DelegationReservation;
}

export type AuthorModelDerivation =
  | { readonly ok: true; readonly model: string }
  | { readonly ok: false; readonly reason: string };

/**
 * 委譲の記録から author model を導く (§3.2)。
 * 読めない file が 1 件でもあれば止める。未解決の予約が同じ family・reviewer 以外・HEAD (開始時 or null) にあれば、
 * 既存の record があっても止める。候補は family・reviewLane=false・head (開始時か終了時) の一致で絞る。
 */
export function deriveAuthorModel(input: {
  readonly repoRoot: string;
  readonly authorFamily: Family;
  readonly exactHead: string;
}): AuthorModelDerivation {
  const directory = delegationRecordDir(input.repoRoot);
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return { ok: false, reason: DELEGATION_RECORD_REASONS.missing };
  }
  const present = new Set(names);
  const head = input.exactHead.toLowerCase();
  const candidates: DelegationRecord[] = [];
  const reservations: DelegationReservation[] = [];
  for (const name of names) {
    if (!name.endsWith(".json") && !name.endsWith(".reserved")) continue;
    let text: string;
    try {
      text = readFileSync(join(directory, name), "utf8");
    } catch {
      return { ok: false, reason: DELEGATION_RECORD_REASONS.invalid };
    }
    if (name.endsWith(".reserved")) {
      const reservation = parseDelegationReservation(text);
      if (!reservation) return { ok: false, reason: DELEGATION_RECORD_REASONS.invalid };
      reservations.push(reservation);
      continue;
    }
    const record = parseDelegationRecord(text);
    if (!record) return { ok: false, reason: DELEGATION_RECORD_REASONS.invalid };
    if (record.provider !== input.authorFamily || record.reviewLane) continue;
    if (record.headAtStart !== head && record.headAtEnd !== head) continue;
    candidates.push(record);
  }
  const unresolved = reservations.some(
    (reservation) =>
      !present.has(`${reservation.recordId}.json`) &&
      !present.has(`${reservation.recordId}.abandoned`) &&
      reservation.provider === input.authorFamily &&
      !reservation.reviewLane &&
      (reservation.headAtStart === head || reservation.headAtStart === null),
  );
  if (unresolved) return { ok: false, reason: DELEGATION_RECORD_REASONS.unresolved };
  if (candidates.length === 0) return { ok: false, reason: DELEGATION_RECORD_REASONS.missing };
  if (candidates.some((record) => record.model === null)) {
    return { ok: false, reason: DELEGATION_RECORD_REASONS.invalid };
  }
  const models = [...new Set(candidates.map((record) => record.model as string))];
  if (models.length > 1) return { ok: false, reason: DELEGATION_RECORD_REASONS.ambiguous };
  const model = models[0] as string;
  const denial = authorModelDenial(input.authorFamily, model);
  if (denial) return { ok: false, reason: denial };
  return { ok: true, model };
}

/**
 * `live-dispatch` の author model。導出値が正本で、申告値 (任意) は照合にだけ使う。
 * 申告値が導出値と違えば拒否する。
 */
export function resolveDispatchAuthorModel(input: {
  readonly repoRoot: string;
  readonly authorFamily: Family;
  readonly exactHead: string;
  readonly declared?: string;
}): AuthorModelDerivation {
  const derived = deriveAuthorModel(input);
  if (!derived.ok) return derived;
  if (input.declared !== undefined && input.declared !== derived.model) {
    return { ok: false, reason: DELEGATION_RECORD_REASONS.mismatch };
  }
  return derived;
}

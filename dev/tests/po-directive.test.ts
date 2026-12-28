import { describe, expect, it } from "vitest";
import {
  classifyDirectives,
  type DirectiveFact,
  type DirectiveResult,
  formatDirectiveSection,
  parseDirectiveMarks,
} from "../../src/handover/po-directive.ts";
import {
  ago,
  closedFact,
  comment,
  DAY,
  EVIDENCE,
  fact,
  HOUR,
  MINUTE,
  marks,
  pr,
  SHA,
  STOP,
  T,
} from "./support/po-directive-fixture.ts";

// 契約: dev/docs/design/harness/L6-function-design/po-directive-tracking.md §3・§4・§7.2 (issue #3039)

/** 1 件の Issue の判定を `種別:detail`、`stopped`、`moving` の並びで返す。 */
function judge(...facts: DirectiveFact[]): string[] {
  const report = classifyDirectives(facts, T);
  return [
    ...report.findings.map((f) => `${f.kind}:${f.detail}`),
    ...report.stopped.map(() => "stopped"),
    ...report.moving.map(() => "moving"),
  ];
}

describe("parseDirectiveMarks", () => {
  it("CANDIDATE-U-PODIR-001: 3 種の印を前後の文から分けて読む", () => {
    const at = ago(HOUR);
    const body = ["確認しました。", EVIDENCE, "", STOP, "po-directive-superseded: by=#50", "以上"];
    expect(parseDirectiveMarks([comment(body.join("\r\n"), at)])).toEqual([
      expect.objectContaining({ kind: "evidence", at, main: SHA, result: "一覧に 3 件が出た" }),
      { kind: "stop", at, reason: "上流の不具合", resume: "#12 の合流", missing: [] },
      { kind: "superseded", at, by: "#50" },
    ]);
    expect(parseDirectiveMarks([comment(`結果は ${EVIDENCE}`)])).toEqual([]);
  });

  it("CANDIDATE-U-PODIR-002: 書き手の権限が無い印、引用、code fence の中の印を読まない", () => {
    const count = (body: string, association?: string) =>
      parseDirectiveMarks([comment(body, ago(HOUR), association)]).length;
    expect(count(EVIDENCE, "NONE")).toBe(0);
    expect(count(EVIDENCE, "CONTRIBUTOR")).toBe(0);
    expect(count(`> ${EVIDENCE}`)).toBe(0);
    expect(count(`\`\`\`\n${EVIDENCE}\n\`\`\``)).toBe(0);
    expect(count(`~~~~\n~~~\n${EVIDENCE}\n~~~~`)).toBe(0);
    expect(count(EVIDENCE, "COLLABORATOR")).toBe(1);
    expect(count(`\`\`\`\nlog\n\`\`\`\n${EVIDENCE}`)).toBe(1);
  });

  it("CANDIDATE-U-PODIR-003: 停止の印の欠けた項目を missing に持つ", () => {
    const missing = (rest: string) =>
      parseDirectiveMarks([comment(`po-directive-stop: ${rest}`)]).map((mark) =>
        mark.kind === "stop" ? mark.missing : mark.kind,
      );
    expect(missing("reason=上流の不具合")).toEqual([["resume"]]);
    expect(missing("reason=上流の不具合 resume=未定")).toEqual([["resume"]]);
    expect(missing("reason= resume=#12 の合流")).toEqual([["reason"]]);
    expect(missing("reason=tbd resume=#12 の合流")).toEqual([["reason"]]);
    expect(missing("reason=上流の不具合 resume=#12 の合流")).toEqual([[]]);
  });

  it("CANDIDATE-U-PODIR-004: 形の違う印を malformed として報告する", () => {
    const lines = [
      `po-directive-evidence: main=${"a".repeat(39)} result=出た`,
      `po-directive-evidence: main=${SHA} result=`,
      "po-directive-superseded: by=#10",
      "po-directive-superseded: by=後で",
      `po-directive-evidense: main=${SHA} result=出た`,
    ];
    const target = fact({ marks: parseDirectiveMarks([comment(lines.join("\n"))]) });
    const found = classifyDirectives([target], T).findings;
    expect(found.filter((f) => f.kind === "mark-malformed")).toHaveLength(5);
    // 0 で始まる番号は、自分を指しても別の Issue に見えるので受けない。
    const padded = fact({ marks: marks("po-directive-superseded: by=#010", ago(HOUR)) });
    expect(judge(padded)).toEqual([
      "silent-stop:240h",
      "mark-malformed:po-directive-superseded: by=#010",
    ]);
    // 対照: 自分以外の Issue と PO 決定は後継として読む。
    const valid = "po-directive-superseded: by=#50\npo-directive-superseded: by=V4D-119";
    expect(judge(fact({ marks: parseDirectiveMarks([comment(valid)]) }))).toEqual(["moving"]);
  });
});

describe("classifyDirectives: 閉じた Issue", () => {
  it("CANDIDATE-U-PODIR-005: 印の無い完了のコメントを証拠に数えない", () => {
    const only = parseDirectiveMarks([comment("完了しました")]);
    expect(judge(closedFact({ marks: only }))).toEqual(["closed-without-evidence:missing"]);
    expect(judge(closedFact({ marks: marks(EVIDENCE, ago(HOUR)) }))).toEqual([]);
  });

  it("CANDIDATE-U-PODIR-006: 確かめられない証拠を正常にしない", () => {
    const detail = (onMain: boolean | null, containsMerged: boolean | null) =>
      judge(closedFact({ marks: marks(EVIDENCE, ago(HOUR), { onMain, containsMerged }) }));
    expect(detail(true, true)).toEqual([]);
    expect(detail(false, true)).toEqual(["closed-without-evidence:not-on-main"]);
    expect(detail(true, false)).toEqual(["closed-without-evidence:older-than-merge"]);
    expect(detail(null, true)).toEqual(["closed-without-evidence:unverifiable"]);
    expect(detail(true, null)).toEqual(["closed-without-evidence:unverifiable"]);
  });

  it("CANDIDATE-U-PODIR-007: reopen の前の証拠を使い回さない", () => {
    const old = marks(EVIDENCE, ago(3 * DAY));
    const reopened = { reopenedAt: ago(2 * DAY) };
    expect(judge(closedFact({ ...reopened, marks: old }))).toEqual([
      "closed-without-evidence:missing",
    ]);
    const renewed = [...old, ...marks(EVIDENCE, ago(DAY))];
    expect(judge(closedFact({ ...reopened, marks: renewed }))).toEqual([]);
  });

  it("CANDIDATE-U-PODIR-008: 閉じた理由ごとに要る印を分ける", () => {
    const successor = marks("po-directive-superseded: by=#50", ago(HOUR));
    const kinds = (input: Partial<DirectiveFact>) =>
      classifyDirectives([closedFact(input)], T).findings.map((f) => f.kind);
    expect(kinds({ stateReason: "NOT_PLANNED" })).toEqual(["closed-without-successor"]);
    expect(kinds({ stateReason: "DUPLICATE", marks: successor })).toEqual([]);
    expect(kinds({ stateReason: "COMPLETED", marks: successor })).toEqual([
      "closed-without-evidence",
    ]);
    expect(kinds({ stateReason: null })).toEqual(["closed-without-evidence"]);
    expect(kinds({ stateReason: "UNKNOWN_REASON" })).toEqual(["closed-without-successor"]);
  });

  it("閉じた後に書いた証拠と後継で、その close を正常にしない", () => {
    const closedAt = ago(2 * HOUR);
    const superseded = "po-directive-superseded: by=#50";
    const at = (line: string, ms: number, input: Partial<DirectiveFact> = {}) =>
      judge(closedFact({ closedAt, marks: marks(line, ago(ms)), ...input }));
    expect(at(EVIDENCE, 2 * HOUR - 1)).toEqual(["closed-without-evidence:missing"]);
    expect(at(EVIDENCE, 2 * HOUR)).toEqual([]);
    const dropped = { stateReason: "NOT_PLANNED" };
    expect(at(superseded, 2 * HOUR - 1, dropped)).toEqual(["closed-without-successor:missing"]);
    expect(at(superseded, 2 * HOUR, dropped)).toEqual([]);
    // 閉じた後の印は、閉じる前の有効な証拠も置き換えない。
    const late = marks(EVIDENCE, ago(HOUR), { onMain: false, containsMerged: true });
    const both = [...marks(EVIDENCE, ago(3 * HOUR)), ...late];
    expect(judge(closedFact({ closedAt, marks: both }))).toEqual([]);
  });

  it("CANDIDATE-U-PODIR-009: 配列の順に関係なく最新の証拠で判定する", () => {
    const older = marks(EVIDENCE, ago(2 * HOUR));
    const newer = marks(EVIDENCE, ago(HOUR), { onMain: false, containsMerged: true });
    expect(judge(closedFact({ marks: [...newer, ...older] }))).toEqual([
      "closed-without-evidence:not-on-main",
    ]);
  });
});

describe("classifyDirectives: 開いている Issue", () => {
  it("CANDIDATE-U-PODIR-010: 停止より前からある open の PR は停止を隠さない", () => {
    const report = classifyDirectives(
      [fact({ marks: marks(STOP, ago(3 * DAY)), prs: [pr({ createdAt: ago(4 * DAY) })] })],
      T,
    );
    expect(report.stopped).toEqual([
      { number: 10, title: "指示", reason: "上流の不具合", resume: "#12 の合流", days: 3 },
    ]);
    expect(report.findings).toEqual([]);
    expect(report.moving).toEqual([]);
  });

  it("CANDIDATE-U-PODIR-011: 再開条件の無い停止を検出し、再開したら消す", () => {
    const incomplete = marks("po-directive-stop: reason=上流の不具合", ago(3 * DAY));
    expect(judge(fact({ marks: incomplete }))).toEqual(["stop-incomplete:resume"]);
    expect(judge(fact({ marks: incomplete, prs: [pr({ createdAt: ago(DAY) })] }))).toEqual([
      "moving",
    ]);
  });

  it("CANDIDATE-U-PODIR-012: 停止を消すのは PR と証拠だけで、最新の停止を出す", () => {
    const stop = marks(STOP, ago(3 * DAY));
    const merged = pr({ state: "MERGED", mergedAt: ago(HOUR), mergeCommit: SHA });
    expect(judge(fact({ marks: stop, prs: [merged] }))).toEqual(["moving"]);
    expect(judge(fact({ marks: [...stop, ...marks(EVIDENCE, ago(HOUR))] }))).toEqual(["moving"]);
    const talk = parseDirectiveMarks([comment("見ています")]);
    expect(judge(fact({ marks: [...stop, ...talk] }))).toEqual(["stopped"]);
    const second = marks("po-directive-stop: reason=別の理由 resume=来週の判断", ago(HOUR));
    const report = classifyDirectives([fact({ marks: [...second, ...stop] })], T);
    expect(report.stopped.map((s) => s.reason)).toEqual(["別の理由"]);
  });

  it("CANDIDATE-U-PODIR-013: 停止の印の無い hold ラベルを検出する", () => {
    const held = { labels: ["po-directive", "hold"], prs: [pr()] };
    expect(judge(fact(held))).toEqual(["stop-incomplete:hold-label-without-mark"]);
    expect(judge(fact({ ...held, marks: marks(STOP, ago(DAY)) }))).toEqual(["stopped"]);
  });

  it("CANDIDATE-U-PODIR-014: 24 時間ちょうどから silent-stop にする", () => {
    const kinds = (ms: number) =>
      judge(fact({ createdAt: ago(ms) })).map((line) => line.split(":")[0]);
    expect(kinds(1440 * MINUTE)).toEqual(["silent-stop"]);
    expect(kinds(1440 * MINUTE - 1)).toEqual(["moving"]);
  });

  it("CANDIDATE-U-PODIR-015: 印の無いコメントと空の draft PR を動きに数えない", () => {
    const base = { createdAt: ago(48 * HOUR) };
    const kind = (input: Partial<DirectiveFact>) =>
      judge(fact({ ...base, ...input })).map((line) => line.split(":")[0]);
    const draft = (input: Partial<ReturnType<typeof pr>>) => [
      pr({ isDraft: true, createdAt: ago(48 * HOUR), lastCommitAt: ago(48 * HOUR), ...input }),
    ];
    expect(kind({ marks: parseDirectiveMarks([comment("見ています")]) })).toEqual(["silent-stop"]);
    expect(kind({ commitRefs: [ago(HOUR)] })).toEqual(["moving"]);
    const merged = pr({ state: "MERGED", mergedAt: ago(HOUR), mergeCommit: SHA });
    expect(kind({ prs: [merged] })).toEqual(["moving"]);
    expect(kind({ prs: draft({ lastCommitAt: ago(HOUR) }) })).toEqual(["moving"]);
    expect(kind({ prs: draft({ createdAt: ago(HOUR) }) })).toEqual(["silent-stop"]);
  });

  it("CANDIDATE-U-PODIR-028: reopen の前の停止の印を使わない", () => {
    const old = [
      ...marks(STOP, ago(5 * DAY)),
      ...marks("po-directive-superseded: by=#50", ago(4 * DAY)),
    ];
    const reopened = { marks: old, reopenedAt: ago(48 * HOUR) };
    expect(judge(fact(reopened)).map((line) => line.split(":")[0])).toEqual(["silent-stop"]);
    const again = marks("po-directive-stop: reason=別の理由 resume=来週の判断", ago(HOUR));
    const report = classifyDirectives([fact({ ...reopened, marks: [...old, ...again] })], T);
    expect(report.findings).toEqual([]);
    expect(report.stopped.map((s) => s.reason)).toEqual(["別の理由"]);
    expect(judge(fact({ ...reopened, labels: ["po-directive", "hold"] }))).toEqual([
      "stop-incomplete:hold-label-without-mark",
    ]);
  });
});

describe("classifyDirectives: 共通", () => {
  it("CANDIDATE-U-PODIR-016: 0 件と読めない時刻を正常にしない", () => {
    const kinds = (...facts: DirectiveFact[]) =>
      classifyDirectives(facts, T).findings.map((f) => f.kind);
    expect(kinds()).toEqual(["no-targets"]);
    expect(kinds(fact({ createdAt: "昨日" }))).toEqual(["data-incomplete"]);
    expect(kinds(fact({ marks: marks(STOP, ago(-HOUR)) }))).toEqual(["data-incomplete"]);
    expect(kinds(closedFact({ closedAt: null, marks: marks(EVIDENCE, ago(HOUR)) }))).toEqual([
      "data-incomplete",
    ]);
  });

  it("CANDIDATE-U-PODIR-017: 全件を、入力の順に依存しない並びで返す", () => {
    const facts = [
      closedFact({ number: 7 }),
      fact({ number: 3, createdAt: ago(3 * DAY) }),
      fact({
        number: 5,
        labels: ["po-directive", "hold"],
        marks: parseDirectiveMarks([comment("po-directive-stopp: reason=綴り")]),
      }),
      fact({ number: 9, marks: marks(STOP, ago(DAY)) }),
      fact({ number: 2, marks: marks(STOP, ago(2 * DAY)) }),
      fact({ number: 4, createdAt: ago(HOUR) }),
    ];
    const report = classifyDirectives(facts, T);
    expect(report.findings.map((f) => `${f.kind}#${f.number}`)).toEqual([
      "closed-without-evidence#7",
      "stop-incomplete#5",
      "silent-stop#3",
      "mark-malformed#5",
    ]);
    expect(report.stopped.map((s) => s.number)).toEqual([2, 9]);
    expect(report.moving.map((m) => m.number)).toEqual([4]);
    expect(classifyDirectives([...facts].reverse(), T)).toEqual(report);
  });
});

describe("formatDirectiveSection", () => {
  const read = (facts: DirectiveFact[], fetchedAt = ago(HOUR)): DirectiveResult => ({
    ok: true,
    fetchedAt,
    facts,
  });

  it("CANDIDATE-U-PODIR-025: 読めない状態を明示し、読めた一覧は件数で切らない", () => {
    for (const result of [
      { ok: false, reason: "snapshot-missing" } as const,
      read([fact()], ago(-HOUR)),
    ]) {
      const lines = formatDirectiveSection(result, T);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("po-directives: 取得できなかった (");
      expect(lines[0]).toContain("ut-tdd github po-directives で取得する");
    }
    const fresh = [fact({ createdAt: ago(HOUR) })];
    expect(formatDirectiveSection(read(fresh, ago(DAY - 1)), T)).toEqual([
      `po-directives: 要対応 0 / 停止中 0 / 進行中 1 (取得 ${ago(DAY - 1)})`,
    ]);
    expect(formatDirectiveSection(read(fresh, ago(DAY)), T)[1]).toBe(
      "po-directives: 一覧が古い (24h)。ut-tdd github po-directives で取り直す",
    );
    const many = Array.from({ length: 60 }, (_, index) =>
      fact({ number: index + 1, marks: index < 30 ? [] : marks(STOP, ago(3 * DAY)) }),
    );
    const lines = formatDirectiveSection(read(many), T);
    expect(lines[0]).toContain("要対応 30 / 停止中 30 / 進行中 0");
    expect(lines).toHaveLength(61);
    expect(lines[1]).toContain("  要対応 silent-stop #1 指示 (");
    expect(lines[31]).toBe("  停止中 #31 指示 理由=上流の不具合 再開=#12 の合流 (3d)");
    const [stop] = marks(STOP, ago(3 * DAY));
    const long = fact({ marks: [{ ...stop, reason: `一\n${"長".repeat(198)}` } as typeof stop] });
    const [, line] = formatDirectiveSection(read([long]), T);
    expect(line).toBe(`  停止中 #10 指示 理由=一 ${"長".repeat(118)} 再開=#12 の合流 (3d)`);
  });
});

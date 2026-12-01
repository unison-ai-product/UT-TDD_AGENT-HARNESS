/**
 * Issue #2073 Red: 滞留の検出 (UTV4-FR-083 / UTV4-AC-099)。
 *
 * 凍結済みの L6 `stall-detection.md` と L7 `L7-stall-detection-test-design.md` の
 * `CANDIDATE-U-STALL-*` を、実装 (`src/handover/stall-detection.ts`) が無いことで Red になる
 * test にする。Red は `it.fails` で表す (実装が入ると反転して fail するので、Green の PR で
 * `it.fails` を `it` に戻す)。
 *
 * Red の理由: 実装 module が存在しないこと。最初の test (`Red reason`) が、その理由と
 * fixture の自己整合を `it.fails` ではなく通常の `it` で固定する。
 *
 * この file が扱わない oracle (理由は PR 本文):
 * - `CANDIDATE-U-STALL-019` (b): FR-082 (`roadmap next`) の Green の後に有効になる。
 * - `CANDIDATE-U-STALL-017` (a): 既定のしきい値の値そのものの固定。30 分の 2 つは仮の値
 *   (#1465) なので、本 file は 30 分の 2 つを明示的に注入し、既定値を固定しない。
 * - `CANDIDATE-U-STALL-018`、`019` (c): `loadStallInputs` と unavailable の表示の形が
 *   L6 で凍結されていない。
 */
import { existsSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_REVIEW_DISPATCH_SLA } from "../src/feedback/review-dispatch.ts";
import {
  ago,
  brief,
  comment,
  detect,
  type FixturePr,
  type FixtureRequest,
  input,
  kinds,
  loadStallModule,
  NOW,
  pr,
  receipt,
  request,
  stallModulePath,
} from "./support/stall-detection-fixture.ts";

/** 仮の値 (#1465) を既定に頼らず明示する。 */
const PROVISIONAL = { mergeWaitMin: 30, laneRequestMin: 30 };

/** 006 の merge 待ちの基準。現行の依頼に有効な PASS があり、check が成功している。 */
function mergeReady(passAt: string, checkAt: string, extra: Partial<FixturePr> = {}) {
  return input({
    prs: [
      pr({
        requiredChecks: { headSha: "H1", allSuccess: true, completedAt: checkAt },
        ...extra,
      }),
    ],
    reviewRequests: [request({ requestedAt: ago(120) })],
    reviewReceipts: [receipt({ at: passAt })],
    thresholds: PROVISIONAL,
  });
}

function laneRequestPr(number: number, createdAt: string, to = "codex") {
  return pr({ number, comments: [comment(`お願い\nlane-request: to=${to}\n`, createdAt)] });
}

/** 5 種を 1 つずつと、同種別 (ready-no-request) の 45m / 90m / 90m を含む入力。016 と 019 で使う。 */
function allKinds() {
  const readyOnly = (number: number, min: number) => pr({ number, readyAt: ago(min) });
  return input({
    prs: [
      readyOnly(310, 45),
      readyOnly(305, 90),
      readyOnly(301, 90),
      pr({ number: 320, headSha: "H2", headChangedAt: ago(5) }),
      pr({ number: 321 }),
      pr({
        number: 322,
        requiredChecks: { headSha: "H1", allSuccess: true, completedAt: ago(35) },
      }),
      laneRequestPr(323, ago(40)),
    ],
    reviewRequests: [
      request({ pr: 320, memoryId: "m20", exactHead: "H1", requestedAt: ago(90) }),
      request({ pr: 321, memoryId: "m21", requestedAt: ago(70) }),
      request({ pr: 322, memoryId: "m22", requestedAt: ago(120) }),
    ],
    reviewReceipts: [receipt({ pr: 322, memoryId: "m22", at: ago(40) })],
    thresholds: PROVISIONAL,
  });
}

/** StallInput の型 (継承・参照先を含む) が持つ property 名を、型検査器で解決して集める。 */
function resolveStallInputType() {
  const path = stallModulePath();
  const program = ts.createProgram([path], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(path);
  const moduleSymbol = source ? checker.getSymbolAtLocation(source) : undefined;
  const exported = moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
  const detect = exported.find((candidate) => candidate.name === "detectStalls");
  if (!source || !detect) throw new Error("detectStalls is not exported");
  // StallInput の export の有無に依らず、公開関数 detectStalls の第 1 引数の型を解決する。
  const detectType = checker.getTypeOfSymbolAtLocation(detect, detect.valueDeclaration ?? source);
  const firstParameter = detectType.getCallSignatures()[0]?.getParameters()[0];
  if (!firstParameter) throw new Error("detectStalls has no input parameter");
  const names = (type: ts.Type, seen = new Set<ts.Type>(), out = new Set<string>()) => {
    if (seen.has(type)) return out;
    seen.add(type);
    if (type.isUnionOrIntersection()) {
      for (const member of type.types) names(member, seen, out);
      return out;
    }
    const element = type.getNumberIndexType();
    if (element) names(element, seen, out);
    if (!(type.flags & ts.TypeFlags.Object)) return out;
    for (const property of checker.getPropertiesOfType(type)) {
      out.add(property.name);
      const node = property.valueDeclaration ?? source;
      names(checker.getTypeOfSymbolAtLocation(property, node), seen, out);
    }
    return out;
  };
  const inputType = checker.getTypeOfSymbolAtLocation(
    firstParameter,
    firstParameter.valueDeclaration ?? source,
  );
  const thresholds = inputType.getProperty("thresholds");
  const thresholdType = thresholds
    ? checker.getTypeOfSymbolAtLocation(thresholds, thresholds.valueDeclaration ?? source)
    : undefined;
  return {
    allNames: names(inputType),
    thresholdNames: thresholdType ? names(thresholdType) : new Set<string>(),
  };
}

describe("Issue #2073 Red: stall detection (FR-083)", () => {
  it("Red reason: the only missing piece is the implementation module", () => {
    expect(existsSync(stallModulePath())).toBe(false);
    expect(ago(61)).toBe("2026-11-30T10:59:00.000Z");
    expect(ago(59, 59)).toBe("2026-11-30T11:00:01.000Z");
    expect(NOW).toBe(Date.parse("2026-11-30T12:00:00.000Z"));
  });

  it.fails("CANDIDATE-U-STALL-001: review request past the threshold is reported", async () => {
    const items = await detect(input({ prs: [pr()], reviewRequests: [request()] }));
    expect(brief(items)).toEqual([
      {
        kind: "review-unanswered",
        subject: "pr#305",
        lane: "codex",
        elapsedMin: 61,
        thresholdMin: 60,
        status: "stalled",
      },
      {
        kind: "review-unanswered",
        subject: "pr#301",
        lane: "codex",
        elapsedMin: 61,
        thresholdMin: 60,
        status: "stalled",
      },
    ]);
    expect(items[0]?.startedAt).toBe(ago(61));
  });

  it.fails("CANDIDATE-U-STALL-002: boundary is >= threshold and follows the SLA", async () => {
    const at = (min: number, sec: number) =>
      detect(input({ prs: [pr()], reviewRequests: [request({ requestedAt: ago(min, sec) })] }));
    const exact = await at(60, 0);
    expect(brief(exact)).toEqual([
      expect.objectContaining({ kind: "review-unanswered", elapsedMin: 60, thresholdMin: 60 }),
    ]);
    expect(await at(59, 59)).toEqual([]);
    const original = DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes;
    try {
      DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes = 90;
      expect(await at(60, 0)).toEqual([]);
      expect(brief(await at(90, 0))).toEqual([
        expect.objectContaining({ kind: "review-unanswered", elapsedMin: 90, thresholdMin: 90 }),
      ]);
    } finally {
      DEFAULT_REVIEW_DISPATCH_SLA.verdictMinutes = original;
    }
  });

  it.fails("CANDIDATE-U-STALL-003: only a valid verdict resolves the request", async () => {
    const run = (receipts: ReturnType<typeof receipt>[]) =>
      detect(input({ prs: [pr()], reviewRequests: [request()], reviewReceipts: receipts }));
    const stillStalled = [
      [receipt({ kind: "acknowledged", verdict: undefined })],
      [receipt({ kind: "in_review", verdict: undefined })],
      [receipt({ head: "H0" })],
      [receipt({ reviewRevision: "r0" })],
      [receipt({ memoryId: "other" })],
      [receipt({ reviewerFamily: "claude" })],
      [receipt({ at: ago(70) })],
    ];
    for (const receipts of stillStalled) {
      expect(kinds(await run(receipts))).toEqual(["review-unanswered"]);
    }
    for (const receipts of [[receipt()], [receipt({ verdict: "FLAG" })]]) {
      expect(await run(receipts)).toEqual([]);
    }
  });

  it.fails("CANDIDATE-U-STALL-004: a changed head reports head-mismatch only", async () => {
    const stale = request({ requestedAt: ago(90) });
    const changed = pr({ headSha: "H2", headChangedAt: ago(10), committedDate: ago(60 * 24) });
    const items = await detect(input({ prs: [changed], reviewRequests: [stale] }));
    expect(brief(items)).toEqual([
      {
        kind: "head-mismatch",
        subject: "pr#301",
        lane: "claude",
        elapsedMin: 10,
        thresholdMin: 0,
        status: "stalled",
      },
    ]);
    expect(items[0]?.startedAt).toBe(ago(10));
    const unknown = pr({ headSha: "H2", headChangedAt: null, committedDate: ago(60 * 24) });
    const incomplete = await detect(input({ prs: [unknown], reviewRequests: [stale] }));
    expect(brief(incomplete)).toEqual([
      expect.objectContaining({ kind: "head-mismatch", elapsedMin: 0, status: "data_incomplete" }),
    ]);
  });

  it.fails("CANDIDATE-U-STALL-005: head-mismatch is limited to a missing re-request", async () => {
    const flagged = [request({ requestedAt: ago(90) })];
    const flag = [receipt({ verdict: "FLAG", at: ago(80) })];
    const h2 = pr({ headSha: "H2", headChangedAt: ago(10) });
    const reRequest = request({
      memoryId: "m2",
      exactHead: "H2",
      reviewRevision: "r2",
      requestedAt: ago(5),
    });
    // (i) 再依頼済みなら何も出ない。
    const i = input({ prs: [h2], reviewRequests: [...flagged, reRequest], reviewReceipts: flag });
    expect(await detect(i)).toEqual([]);
    // (ii) 依頼が 1 件も無い PR は head-mismatch ではない (ready-no-request の領分)。
    expect(await detect(input({ prs: [h2] }))).toEqual([]);
    // (iii) 再依頼が無ければ出る。
    const iii = input({ prs: [h2], reviewRequests: flagged, reviewReceipts: flag });
    expect(kinds(await detect(iii))).toEqual(["head-mismatch"]);
    // (iv) head を進めていない PR は review-unanswered だけ。
    const iv = input({ prs: [pr()], reviewRequests: [request({ requestedAt: ago(61) })] });
    expect(kinds(await detect(iv))).toEqual(["review-unanswered"]);
  });

  it.fails("CANDIDATE-U-STALL-006: merge-waiting starts at the later time", async () => {
    const items = await detect(mergeReady(ago(40), ago(30)));
    expect(brief(items)).toEqual([
      {
        kind: "merge-waiting",
        subject: "pr#301",
        lane: "control",
        elapsedMin: 30,
        thresholdMin: 30,
        status: "stalled",
      },
    ]);
    expect(items[0]?.startedAt).toBe(ago(30));
    // 逆順: PASS が遅いと起点は PASS。5 分では出ない。
    expect(await detect(mergeReady(ago(5), ago(40)))).toEqual([]);
    const late = await detect(mergeReady(ago(30), ago(40)));
    expect(late).toHaveLength(1);
    expect(late[0]?.startedAt).toBe(ago(30));
    expect(late[0]?.elapsedMin).toBe(30);
  });

  it.fails("CANDIDATE-U-STALL-007: invalid PASS or check never waits", async () => {
    const check = ago(30);
    const none = async (value: ReturnType<typeof input>) =>
      expect(kinds(await detect(value))).not.toContain("merge-waiting");
    await none(mergeReady(ago(40), ago(29, 59)));
    // (ii) 現 head H1・現行の依頼あり・PASS の対象だけ古い head H0。review は未応答のまま。
    const wrongHead = mergeReady(ago(40), check);
    wrongHead.reviewReceipts = [receipt({ head: "H0", at: ago(40) })];
    expect(kinds(await detect(wrongHead))).toEqual(["review-unanswered"]);
    // (iii) check が古い head H0 のもの。
    const old = input({
      prs: [pr({ requiredChecks: { headSha: "H0", allSuccess: true, completedAt: check } })],
      reviewRequests: [request({ requestedAt: ago(120) })],
      reviewReceipts: [receipt({ at: ago(40) })],
      thresholds: PROVISIONAL,
    });
    await none(old);
    const failing = { headSha: "H1", allSuccess: false, completedAt: check };
    await none(mergeReady(ago(40), check, { requiredChecks: failing }));
    await none(mergeReady(ago(40), check, { isDraft: true }));
    await none(mergeReady(ago(40), check, { mergeable: "CONFLICTING" }));
    await none(mergeReady(ago(40), check, { labels: ["do-not-merge"] }));
    await none(mergeReady(ago(40), check, { state: "MERGED" }));
    // (ix) FLAG は何も出ない。
    const flag = mergeReady(ago(40), check);
    flag.reviewReceipts = [receipt({ verdict: "FLAG", at: ago(40) })];
    expect(await detect(flag)).toEqual([]);
    // (x) 現 head の依頼が無く PASS だけ: head-mismatch だけ。
    const mismatch = mergeReady(ago(40), check);
    mismatch.reviewRequests = [request({ exactHead: "H0", requestedAt: ago(120) })];
    expect(kinds(await detect(mismatch))).toEqual(["head-mismatch"]);
    // (xi) 新 revision の依頼が未応答で、旧 revision の PASS しかない。
    const stale = mergeReady(ago(40), check);
    stale.reviewRequests = [
      request({ requestedAt: ago(120) }),
      request({ memoryId: "m2", reviewRevision: "r2", requestedAt: ago(61) }),
    ];
    expect(kinds(await detect(stale))).toEqual(["review-unanswered"]);
    // (xii) 依頼と同 family の PASS、(xiii) 依頼より前の PASS。
    const same = mergeReady(ago(40), check);
    same.reviewReceipts = [receipt({ reviewerFamily: "claude", at: ago(40) })];
    expect(kinds(await detect(same))).toEqual(["review-unanswered"]);
    const before = mergeReady(ago(130), check);
    expect(kinds(await detect(before))).toEqual(["review-unanswered"]);
  });

  it.fails("CANDIDATE-U-STALL-008: ready without a request is reported with its lane", async () => {
    const labeled = pr({ readyAt: ago(15), labels: ["lane:codex"] });
    const items = await detect(input({ prs: [labeled] }));
    expect(brief(items)).toEqual([
      {
        kind: "ready-no-request",
        subject: "pr#301",
        lane: "codex",
        elapsedMin: 15,
        thresholdMin: 15,
        status: "stalled",
      },
    ]);
    expect(items[0]?.startedAt).toBe(ago(15));
    const unlabeled = await detect(input({ prs: [pr({ readyAt: ago(15) })] }));
    expect(brief(unlabeled)).toEqual([
      {
        kind: "ready-no-request",
        subject: "pr#301",
        lane: "unassigned",
        elapsedMin: 15,
        thresholdMin: 15,
        status: "stalled",
      },
    ]);
  });

  it.fails("CANDIDATE-U-STALL-009: ready-no-request boundary and start time", async () => {
    const run = (overrides: Partial<FixturePr>, requests: FixtureRequest[] = []) =>
      detect(input({ prs: [pr(overrides)], reviewRequests: requests }));
    expect(await run({ readyAt: ago(14, 59) })).toEqual([]);
    expect(await run({ isDraft: true, readyAt: ago(60) })).toEqual([]);
    const fresh = await run({ readyAt: ago(20), createdAt: ago(20) });
    expect(brief(fresh)).toEqual([
      expect.objectContaining({ kind: "ready-no-request", elapsedMin: 20 }),
    ]);
    expect(await run({ readyAt: ago(5), createdAt: ago(60) })).toEqual([]);
    const past = [request({ exactHead: "H0", requestedAt: ago(200) })];
    const other = await run({ readyAt: ago(60) }, past);
    expect(kinds(other)).not.toContain("ready-no-request");
  });

  it.fails("CANDIDATE-U-STALL-010: unanswered lane request on a PR or an issue", async () => {
    const value = input({ prs: [laneRequestPr(302, ago(30))], thresholds: PROVISIONAL });
    const items = await detect(value);
    expect(brief(items)).toEqual([
      {
        kind: "lane-unanswered",
        subject: "pr#302",
        lane: "codex",
        elapsedMin: 30,
        thresholdMin: 30,
        status: "stalled",
      },
    ]);
    expect(items[0]?.startedAt).toBe(ago(30));
    const issue = {
      number: 50,
      state: "OPEN" as const,
      comments: [comment("lane-request: to=codex", ago(30))],
    };
    const onIssue = await detect(input({ issues: [issue], thresholds: PROVISIONAL }));
    expect(brief(onIssue)).toEqual([
      {
        kind: "lane-unanswered",
        subject: "issue#50",
        lane: "codex",
        elapsedMin: 30,
        thresholdMin: 30,
        status: "stalled",
      },
    ]);
    expect(onIssue[0]?.startedAt).toBe(ago(30));
  });

  it.fails("CANDIDATE-U-STALL-011: below the threshold is not reported", async () => {
    const both = input({
      prs: [laneRequestPr(302, ago(30)), laneRequestPr(303, ago(29, 59), "claude")],
      thresholds: PROVISIONAL,
    });
    const expected302 = {
      kind: "lane-unanswered",
      subject: "pr#302",
      lane: "codex",
      elapsedMin: 30,
      thresholdMin: 30,
      status: "stalled",
    };
    expect(brief(await detect(both))).toEqual([expected302]);
    both.prs[1] = laneRequestPr(303, ago(30), "claude");
    expect(brief(await detect(both))).toEqual([
      expected302,
      { ...expected302, subject: "pr#303", lane: "claude" },
    ]);
  });

  it.fails("CANDIDATE-U-STALL-012: a reply resolves earlier requests", async () => {
    const run = (comments: ReturnType<typeof comment>[]) =>
      detect(input({ prs: [pr({ number: 302, comments })], thresholds: PROVISIONAL }));
    const ask = (min: number) => comment("lane-request: to=codex", ago(min));
    const reply = (min: number, lane = "codex") =>
      comment(`lane-reply: from=${lane}`, ago(min), lane);
    expect(await run([ask(30), reply(5)])).toEqual([]);
    expect(kinds(await run([ask(30), reply(40)]))).toEqual(["lane-unanswered"]);
    expect(kinds(await run([ask(30), reply(5, "claude")]))).toEqual(["lane-unanswered"]);
    expect(await run([ask(50), ask(30), reply(5)])).toEqual([]);
    const later = await run([ask(90), reply(60), ask(30)]);
    expect(brief(later)).toEqual([
      expect.objectContaining({ kind: "lane-unanswered", lane: "codex", elapsedMin: 30 }),
    ]);
  });

  it.fails("CANDIDATE-U-STALL-013: a resolved item disappears and no state is kept", async () => {
    const stalled = input({ prs: [pr()], reviewRequests: [request()] });
    expect(kinds(await detect(stalled))).toEqual(["review-unanswered"]);
    const answered = { ...stalled, reviewReceipts: [receipt()] };
    expect(await detect(answered)).toEqual([]);
    expect(kinds(await detect(stalled))).toEqual(["review-unanswered"]);

    const waiting = mergeReady(ago(40), ago(30));
    expect(kinds(await detect(waiting))).toEqual(["merge-waiting"]);
    const merged = mergeReady(ago(40), ago(30), { state: "MERGED" });
    expect(await detect(merged)).toEqual([]);
    expect(kinds(await detect(waiting))).toEqual(["merge-waiting"]);

    const ready = input({ prs: [pr({ readyAt: ago(15) })] });
    expect(kinds(await detect(ready))).toEqual(["ready-no-request"]);
    const requested = { ...ready, reviewRequests: [request({ requestedAt: ago(1) })] };
    expect(await detect(requested)).toEqual([]);
    expect(kinds(await detect(ready))).toEqual(["ready-no-request"]);
  });

  it.fails("CANDIDATE-U-STALL-014: only whole-line marks of open items count", async () => {
    const run = (body: string, overrides: Partial<FixturePr> = {}) =>
      detect(
        input({
          prs: [pr({ number: 302, comments: [comment(body, ago(60))], ...overrides })],
          thresholds: PROVISIONAL,
        }),
      );
    // 陽性対照: 正しい印は読まれる。
    expect(kinds(await run("lane-request: to=codex"))).toEqual(["lane-unanswered"]);
    expect(await run("> lane-request: to=codex")).toEqual([]);
    expect(await run("```\nlane-request: to=codex\n```")).toEqual([]);
    expect(await run("please lane-request: to=codex")).toEqual([]);
    expect(await run("lane-request: to=Codex")).toEqual([]);
    const edited = { ...comment("lane-request: to=codex", ago(10)), updatedAt: ago(40) };
    const editedInput = input({
      prs: [pr({ number: 302, comments: [edited] })],
      thresholds: PROVISIONAL,
    });
    expect(await detect(editedInput)).toEqual([]);
    const closedIssue = {
      number: 50,
      state: "CLOSED" as const,
      comments: [comment("lane-request: to=codex", ago(60))],
    };
    expect(await detect(input({ issues: [closedIssue], thresholds: PROVISIONAL }))).toEqual([]);
    expect(await run("lane-request: to=codex", { state: "CLOSED" })).toEqual([]);
  });

  it.fails("CANDIDATE-U-STALL-015: bad timestamps become data_incomplete items", async () => {
    const missing = { ...request({ pr: 301 }), requestedAt: undefined };
    const future = request({ pr: 302, memoryId: "m2", requestedAt: ago(-5) });
    const value = input({
      prs: [
        pr({ number: 301 }),
        pr({ number: 302 }),
        pr({ number: 303, readyAt: "not-a-date" }),
        pr({ number: 305 }),
      ],
      reviewRequests: [
        missing as never,
        future,
        request({ pr: 305, memoryId: "m5", requestedAt: ago(61) }),
      ],
    });
    const items = brief(await detect(value));
    const incomplete = { elapsedMin: 0, status: "data_incomplete" };
    expect(items).toEqual([
      {
        kind: "review-unanswered",
        subject: "pr#305",
        lane: "codex",
        elapsedMin: 61,
        thresholdMin: 60,
        status: "stalled",
      },
      {
        kind: "review-unanswered",
        subject: "pr#301",
        lane: "codex",
        thresholdMin: 60,
        ...incomplete,
      },
      {
        kind: "review-unanswered",
        subject: "pr#302",
        lane: "codex",
        thresholdMin: 60,
        ...incomplete,
      },
      {
        kind: "ready-no-request",
        subject: "pr#303",
        lane: "unassigned",
        thresholdMin: 15,
        ...incomplete,
      },
    ]);
  });

  it.fails("CANDIDATE-U-STALL-016: order is deterministic", async () => {
    const value = allKinds();
    const first = await detect(value);
    expect(brief(first).map((item) => `${item.kind}:${item.subject}`)).toEqual([
      "head-mismatch:pr#320",
      "review-unanswered:pr#321",
      "merge-waiting:pr#322",
      "lane-unanswered:pr#323",
      "ready-no-request:pr#301",
      "ready-no-request:pr#305",
      "ready-no-request:pr#310",
    ]);
    expect(await detect(value)).toEqual(first);
    const reversed = input({
      prs: [...value.prs].reverse(),
      reviewRequests: [...value.reviewRequests].reverse(),
      reviewReceipts: [...value.reviewReceipts].reverse(),
      thresholds: PROVISIONAL,
    });
    expect(await detect(reversed)).toEqual(first);
  });

  it.fails("CANDIDATE-U-STALL-017: injected thresholds apply", async () => {
    const wider = { mergeWaitMin: 45, laneRequestMin: 45 };
    const merge = mergeReady(ago(60), ago(30));
    merge.thresholds = wider;
    expect(await detect(merge)).toEqual([]);
    const long = mergeReady(ago(80), ago(45));
    long.thresholds = wider;
    expect(brief(await detect(long))).toEqual([
      expect.objectContaining({ kind: "merge-waiting", elapsedMin: 45, thresholdMin: 45 }),
    ]);
    const lane = input({ prs: [laneRequestPr(302, ago(30))], thresholds: wider });
    expect(await detect(lane)).toEqual([]);
    lane.prs = [laneRequestPr(302, ago(45))];
    expect(brief(await detect(lane))).toEqual([
      expect.objectContaining({ kind: "lane-unanswered", elapsedMin: 45, thresholdMin: 45 }),
    ]);
  });

  it.fails("CANDIDATE-U-STALL-017: reviewUnansweredMin is not an injectable input", () => {
    // (c) は型で判定する。SLA への追従は 002 の (iii)(iv) が判定する。
    const { thresholdNames } = resolveStallInputType();
    expect([...thresholdNames].sort()).toEqual([
      "headMismatchMin",
      "laneRequestMin",
      "mergeWaitMin",
      "readyNoRequestMin",
    ]);
  });

  it.fails("CANDIDATE-U-STALL-019: formatStallLines lines for all five kinds", async () => {
    const module = await loadStallModule();
    const items = module.detectStalls(allKinds(), NOW);
    const lines = module.formatStallLines(items);
    expect(lines).toHaveLength(items.length);
    expect(lines).toHaveLength(7);
    const expected = [
      ["head-mismatch", "PR #320", "lane=claude", "5m"],
      ["review-unanswered", "PR #321", "lane=codex", "70m"],
      ["merge-waiting", "PR #322", "lane=control", "35m"],
      ["lane-unanswered", "PR #323", "lane=codex", "40m"],
      ["ready-no-request", "PR #301", "lane=unassigned", "90m"],
      ["ready-no-request", "PR #305", "lane=unassigned", "90m"],
      ["ready-no-request", "PR #310", "lane=unassigned", "45m"],
    ];
    expected.forEach(([kind, subject, lane, elapsed], index) => {
      for (const part of [kind, subject, lane]) expect(lines[index]).toContain(part);
      // 経過は数値と m を 1 つの独立したトークンとして照合する (35m や 135m を 5m と取り違えない)。
      expect(lines[index]).toMatch(new RegExp(`(?<![0-9A-Za-z])${elapsed}(?![0-9A-Za-z])`));
    });
    const issue = {
      number: 50,
      state: "OPEN" as const,
      comments: [comment("lane-request: to=codex", ago(30))],
    };
    const onIssue = input({ issues: [issue], thresholds: PROVISIONAL });
    const issueLines = module.formatStallLines(module.detectStalls(onIssue, NOW));
    expect(issueLines).toHaveLength(1);
    for (const part of ["lane-unanswered", "Issue #50", "lane=codex"]) {
      expect(issueLines[0]).toContain(part);
    }
    expect(issueLines[0]).toMatch(/(?<![0-9A-Za-z])30m(?![0-9A-Za-z])/);
  });

  describe("CANDIDATE-U-STALL-020: no memory, clock or I/O", () => {
    function parseSource() {
      const path = stallModulePath();
      const text = readFileSync(path, "utf8");
      return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    }

    it.fails("(a) imports and clock reads are absent", () => {
      const source = parseSource();
      const forbidden = /(^|[/:])(fs|child_process)$|node:(fs|child_process)|memory|handover-/;
      const specifiers: string[] = [];
      const clockReads: string[] = [];
      const isDate = (node: ts.Node) => ts.isIdentifier(node) && node.text === "Date";
      const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          specifiers.push(node.moduleSpecifier.text);
        }
        if (ts.isCallExpression(node)) {
          const [first] = node.arguments;
          const dynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
          const required = ts.isIdentifier(node.expression) && node.expression.text === "require";
          if (dynamicImport || required) {
            specifiers.push(first && ts.isStringLiteralLike(first) ? first.text : "<non-literal>");
          }
          if (isDate(node.expression)) clockReads.push("Date()");
        }
        if (ts.isPropertyAccessExpression(node) && isDate(node.expression)) {
          if (node.name.text === "now") clockReads.push("Date.now");
        }
        if (ts.isElementAccessExpression(node) && isDate(node.expression)) {
          const key = node.argumentExpression;
          if (!ts.isStringLiteralLike(key) || key.text === "now") clockReads.push("Date[now]");
        }
        if (ts.isNewExpression(node) && isDate(node.expression) && !node.arguments?.length) {
          clockReads.push("new Date()");
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      expect(specifiers.filter((specifier) => forbidden.test(specifier))).toEqual([]);
      expect(specifiers).not.toContain("<non-literal>");
      expect(clockReads).toEqual([]);
    });

    it.fails("(b) the result does not depend on Date.now for any kind", async () => {
      const value = allKinds();
      const first = await detect(value);
      expect(first).toHaveLength(7);
      const spy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60 * 60 * 1000);
      try {
        expect(await detect(value)).toEqual(first);
      } finally {
        spy.mockRestore();
      }
    });

    it.fails("(c) StallInput has no memory or local-record field", () => {
      // review-dispatch の `memoryId` (依頼の識別子) は許す。それ以外の memory・handover・local は不可。
      const { allNames } = resolveStallInputType();
      expect(allNames.size).toBeGreaterThan(0);
      const offending = [...allNames].filter(
        (name) => name !== "memoryId" && /memor|handover|local/i.test(name),
      );
      expect(offending).toEqual([]);
    });
  });

  it.fails("CANDIDATE-U-STALL-021: only the current request of a head counts", async () => {
    const build = (requests: FixtureRequest[], receipts: ReturnType<typeof receipt>[]) =>
      input({
        prs: [pr({ requiredChecks: { headSha: "H1", allSuccess: true, completedAt: ago(30) } })],
        reviewRequests: requests,
        reviewReceipts: receipts,
        thresholds: PROVISIONAL,
      });
    const run = async (requests: FixtureRequest[], receipts: ReturnType<typeof receipt>[]) => {
      const items = await detect(build(requests, receipts));
      // 依頼・受領の配列の順を逆にしても同じ結果になる。
      const reversed = build([...requests].reverse(), [...receipts].reverse());
      expect(await detect(reversed)).toEqual(items);
      return items;
    };
    const r1 = (min: number) => request({ requestedAt: ago(min) });
    const r2 = (min: number) =>
      request({ memoryId: "m2", reviewRevision: "r2", requestedAt: ago(min) });
    const r1Pass = (min: number) => receipt({ at: ago(min) });
    const r2Pass = (min: number) => receipt({ memoryId: "m2", reviewRevision: "r2", at: ago(min) });
    // (i) r1 は失効し、r2 の有効な PASS だけが merge-waiting の根拠になる。
    const i = await run([r1(120), r2(90)], [r2Pass(60)]);
    expect(brief(i)).toEqual([
      expect.objectContaining({ kind: "merge-waiting", elapsedMin: 30, thresholdMin: 30 }),
    ]);
    // (ii) r1 の PASS では何も解消しない。r2 の未応答だけが出る。
    const ii = await run([r1(120), r2(90)], [r1Pass(100)]);
    expect(brief(ii)).toEqual([
      expect.objectContaining({ kind: "review-unanswered", elapsedMin: 90 }),
    ]);
    expect(ii[0]?.startedAt).toBe(ago(90));
    // (iii) r2 が 61 分前。
    const iii = await run([r1(120), r2(61)], [r1Pass(100)]);
    expect(brief(iii)).toEqual([
      expect.objectContaining({ kind: "review-unanswered", elapsedMin: 61 }),
    ]);
    // (iv) 同時刻の同点は reviewRevision の辞書順で r2 が現行。r1 に有効な PASS があっても r2 が選ばれる。
    const iv = await run([r1(90), r2(90)], [r1Pass(60)]);
    expect(brief(iv)).toEqual([
      expect.objectContaining({ kind: "review-unanswered", elapsedMin: 90 }),
    ]);
    // (v) r2 は 30 分でしきい値未満。r1 の分は出ない。
    expect(await run([r1(120), r2(30)], [])).toEqual([]);
  });
});

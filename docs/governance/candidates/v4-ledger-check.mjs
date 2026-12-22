#!/usr/bin/env node
// v4 決定台帳と L1 要求候補・L3 要件候補・受入候補の対応、および要件の区分と版の割当 (v4-roadmap) の整合を機械で確かめる (依存なし)。
// 使い方: node docs/governance/candidates/v4-ledger-check.mjs [ledger.json] [requests.md] [requirements.md] [acceptance.md]
//         node docs/governance/candidates/v4-ledger-check.mjs --compare-policy-changes <before.json> <after.json>
// 基点と比較の契約: harness-policy-guard の L6 §12。相対の引数は repo root から解決する。
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const findRoot = (dir) => {
  if (existsSync(resolve(dir, ".git"))) return dir;
  return dirname(dir) === dir ? null : findRoot(dirname(dir));
};
const resolveArg = (arg) => {
  if (isAbsolute(arg)) return arg;
  const root = findRoot(here);
  if (root === null) {
    console.error(`FAIL .git が無く repo root を決められないので、相対の引数を解決できない: ${arg}`);
    process.exit(1);
  }
  return resolve(root, arg);
};
// 既定の file は script と一緒に移るので、同じ dir から file 名で引く。全体の path で書くのは、再編の変換器が
// 裸の file 名を「止める分類」にするため。dir の部分は使わないので、書き換わっても結果は変わらない。
const inputPath = (arg, defaultPath) => (arg === undefined ? resolve(here, basename(defaultPath)) : resolveArg(arg));

const validPolicyChange = (c) =>
  c && typeof c === "object" && typeof c.path === "string" && c.path !== "" &&
  Number.isInteger(c.pr) && c.pr > 0 && /^[0-9a-f]{64}$/.test(c.target_digest ?? "");

// 移動の前後の台帳で、全行の (decision_id, pr, path, target_digest) の多重集合を比べる。
const comparePolicyChanges = (args) => {
  const stop = (msg) => {
    console.error(`FAIL ${msg}`);
    process.exit(1);
  };
  if (args.length !== 2) stop("--compare-policy-changes には移動の前と後の台帳を 2 つ渡すこと");
  const read = (path) => {
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      return stop(`ledger JSON を読めない: ${e.message}`);
    }
  };
  const tuplesOf = (arg) => {
    const rows = read(resolveArg(arg));
    if (!Array.isArray(rows)) stop(`ledger の最上位は配列であること: ${arg}`);
    return rows.flatMap((d) => {
      if (typeof d?.decision_id !== "string") stop(`decision_id の無い行がある: ${arg}`);
      if (d.policy_changes === undefined) return [];
      if (!Array.isArray(d.policy_changes) || !d.policy_changes.every(validPolicyChange))
        stop(`${d.decision_id}: policy_changes の形が不正: ${arg}`);
      return d.policy_changes.map((c) => JSON.stringify([d.decision_id, c.pr, c.path, c.target_digest]));
    });
  };
  const [before, after] = args.map(tuplesOf);
  const surplus = new Map();
  for (const t of after) surplus.set(t, (surplus.get(t) ?? 0) + 1);
  for (const t of before) surplus.set(t, (surplus.get(t) ?? 0) - 1);
  const diff = [...surplus].filter(([, n]) => n !== 0);
  if (diff.length > 0) {
    console.error("FAIL policy_changes が前後で一致しない");
    for (const [t, n] of diff) console.error(`  ${n < 0 ? "後に無い" : "後に余る"} (${Math.abs(n)} 件): ${t}`);
    process.exit(1);
  }
  console.log("OK policy_changes unchanged", JSON.stringify({ entries: before.length }));
  process.exit(0);
};
if (process.argv[2] === "--compare-policy-changes") comparePolicyChanges(process.argv.slice(3));

const ledgerPath = inputPath(process.argv[2], "docs/governance/candidates/v4-decision-ledger.json");
const requestsPath = inputPath(process.argv[3], "docs/governance/candidates/ut-tdd-concept-v4-requests.md");
const requirementsPath = inputPath(process.argv[4], "docs/governance/candidates/ut-tdd-concept-v4-requirements.md");
const acceptancePath = inputPath(process.argv[5], "docs/governance/candidates/ut-tdd-concept-v4-acceptance.md");

const errors = [];
const fail = (msg) => errors.push(msg);

// 1. ledger JSON が正しいこと
let ledger;
try {
  ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
} catch (e) {
  console.error(`FAIL ledger JSON を読めない: ${e.message}`);
  process.exit(1);
}
if (!Array.isArray(ledger)) {
  console.error("FAIL ledger の最上位は配列であること");
  process.exit(1);
}

const ID_RE = /^V4D-\d{3}$/;
const ids = new Set();
for (const [i, d] of ledger.entries()) {
  const at = d?.decision_id ?? `#${i}`;
  if (!d || typeof d !== "object") { fail(`${at}: entry がオブジェクトでない`); continue; }
  if (!ID_RE.test(d.decision_id ?? "")) fail(`${at}: decision_id の形式が不正`);
  if (ids.has(d.decision_id)) fail(`${at}: decision_id が重複`);
  ids.add(d.decision_id);
  if (!d.source || typeof d.source !== "object") fail(`${at}: source が無い`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date ?? "")) fail(`${at}: date が YYYY-MM-DD でない`);
  if (typeof d.summary_ja !== "string" || d.summary_ja.trim() === "") fail(`${at}: summary_ja が空`);
  if (!["active", "superseded"].includes(d.status)) fail(`${at}: status は active | superseded`);
  if (typeof d.high_impact !== "boolean") fail(`${at}: high_impact が boolean でない`);
  if (typeof d.verified !== "boolean") fail(`${at}: verified が boolean でない`);
  if (d.policy_changes !== undefined) {
    if (!Array.isArray(d.policy_changes) || d.policy_changes.length === 0) fail(`${at}: policy_changes は空でない配列`);
    else
      for (const c of d.policy_changes) {
        if (!validPolicyChange(c)) fail(`${at}: policy_changes の要素は { path, pr (正の整数), target_digest (sha256 hex) }`);
      }
  }
  if (d.poc_adoptions !== undefined) {
    if (!Array.isArray(d.poc_adoptions) || d.poc_adoptions.length === 0) fail(`${at}: poc_adoptions は空でない配列`);
    else
      for (const a of d.poc_adoptions) {
        if (!(a && typeof a === "object" && Number.isInteger(a.poc_issue) && a.poc_issue > 0))
          fail(`${at}: poc_adoptions の要素は { poc_issue (正の整数) }`);
      }
  }
  if (!Array.isArray(d.maps_to)) fail(`${at}: maps_to が配列でない`);
  if (d.status === "superseded" && !d.superseded_by) fail(`${at}: superseded なのに superseded_by が無い`);
  if (d.status === "active" && d.superseded_by) fail(`${at}: active なのに superseded_by がある`);
}
for (const d of ledger) {
  const refs = [d.superseded_by, ...(d.partially_superseded_by ?? [])].filter(Boolean);
  for (const r of refs) {
    if (!ids.has(r)) fail(`${d.decision_id}: 置換先 ${r} が ledger に無い`);
    const target = ledger.find((x) => x.decision_id === r);
    if (target && target.status !== "active" && r === d.superseded_by) fail(`${d.decision_id}: 置換先 ${r} が active でない`);
  }
}

// 2. requests doc の要求行を読む (## L1 要求候補 の表だけ)
const md = readFileSync(requestsPath, "utf8");
const sectionIn = (text, title) => {
  const start = text.indexOf(`\n## ${title}`);
  if (start < 0) return "";
  const next = text.indexOf("\n## ", start + 4);
  return text.slice(start, next < 0 ? undefined : next);
};
const section = (title) => sectionIn(md, title);
const requestSection = section("L1 要求候補");
if (!requestSection) fail("requests doc に「## L1 要求候補」節が無い");
const requests = new Map();
for (const line of requestSection.split(/\r?\n/)) {
  const m = line.match(/^\|\s*(UTV4-BR-\d{3})\s*\|/);
  if (!m) continue;
  if (requests.has(m[1])) fail(`${m[1]}: 要求行が重複`);
  requests.set(m[1], line);
}
if (requests.size === 0) fail("要求行が 1 件も無い");

// 3. 有効な決定は maps_to か out_of_scope_reason を持ち、maps_to は実在の要求を指す
for (const d of ledger) {
  const maps = Array.isArray(d.maps_to) ? d.maps_to : [];
  const oos = typeof d.out_of_scope_reason === "string" && d.out_of_scope_reason.trim() !== "";
  if (d.status === "active" && maps.length === 0 && !oos) fail(`${d.decision_id}: active なのに maps_to も out_of_scope_reason も無い`);
  if (maps.length > 0 && oos) fail(`${d.decision_id}: maps_to と out_of_scope_reason が両方ある`);
  if (d.status === "superseded" && maps.length > 0) fail(`${d.decision_id}: superseded なのに maps_to がある`);
  for (const br of maps) if (!requests.has(br)) fail(`${d.decision_id}: maps_to ${br} が requests doc に無い`);
}

// 4. 各要求行は実在の V4D を 1 件以上引く。引いた決定の maps_to と双方向に一致する
const active = new Map(ledger.filter((d) => d.status === "active").map((d) => [d.decision_id, d]));
// 根拠は表の 3 列目 (根拠 (V4D)) だけを読む。他の列の説明文に出る V4D は数えない。
for (const [br, line] of requests) {
  const basis = line.split("|")[3] ?? "";
  const cited = [...new Set(basis.match(/V4D-\d{3}/g) ?? [])];
  if (cited.length === 0) fail(`${br}: 根拠列に V4D id が 1 件も無い`);
  for (const c of cited) {
    if (!ids.has(c)) { fail(`${br}: ${c} が ledger に無い`); continue; }
    const d = active.get(c);
    if (!d) { fail(`${br}: ${c} は superseded (有効な決定を引くこと)`); continue; }
    if (!d.maps_to.includes(br)) fail(`${br}: ${c} を引くが ${c}.maps_to に ${br} が無い`);
  }
  for (const d of active.values()) {
    if (d.maps_to.includes(br) && !cited.includes(d.decision_id)) fail(`${br}: ${d.decision_id}.maps_to が指すのに根拠列に無い`);
  }
  const backed = [...active.values()].some((d) => d.maps_to.includes(br));
  if (!backed) fail(`${br}: どの有効な決定の maps_to にも現れない`);
}

// 5. 廃止表の根拠も実在の V4D を引く
const dropped = section("廃止した要求");
for (const line of dropped.split(/\r?\n/)) {
  if (!line.startsWith("|") || /^\|\s*[-旧]/.test(line)) continue;
  const cited = line.match(/V4D-\d{3}/g) ?? [];
  if (cited.length === 0) fail(`廃止表の行に V4D id が無い: ${line.slice(0, 60)}`);
  for (const c of cited) if (!ids.has(c)) fail(`廃止表: ${c} が ledger に無い`);
}

// 6. L3 要件: 各要件行は実在の BR を 1 件以上、有効な V4D を 1 件以上引く
//    列は | ID | 要件 | 要求 | 根拠 (V4D) | ... 。要求列と根拠列だけを読む。
let reqMd = "";
try {
  reqMd = readFileSync(requirementsPath, "utf8");
} catch (e) {
  fail(`requirements doc を読めない: ${e.message}`);
}
const tableRows = (text) =>
  text.split(/\r?\n/).filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l));
const frSection = sectionIn(reqMd, "要件候補");
if (!frSection) fail("requirements doc に「## 要件候補」節が無い");
const frs = new Map();
const realized = new Set();
for (const line of frSection.split(/\r?\n/)) {
  const m = line.match(/^\|\s*(UTV4-FR-\d{3})\s*\|/);
  if (!m) continue;
  const fr = m[1];
  if (frs.has(fr)) fail(`${fr}: 要件行が重複`);
  frs.set(fr, line);
  const cells = line.split("|");
  const brs = [...new Set(cells[3]?.match(/UTV4-BR-\d{3}/g) ?? [])];
  const v4ds = [...new Set(cells[4]?.match(/V4D-\d{3}/g) ?? [])];
  if (brs.length === 0) fail(`${fr}: 要求列に UTV4-BR id が 1 件も無い`);
  for (const br of brs) {
    if (!requests.has(br)) fail(`${fr}: 要求 ${br} が requests doc に無い`);
    else realized.add(br);
  }
  if (v4ds.length === 0) fail(`${fr}: 根拠列に V4D id が 1 件も無い`);
  for (const c of v4ds) {
    if (!ids.has(c)) fail(`${fr}: ${c} が ledger に無い`);
    else if (!active.has(c)) fail(`${fr}: ${c} は superseded (有効な決定を引くこと)`);
  }
  if (!v4ds.some((c) => active.has(c))) fail(`${fr}: 有効な V4D を 1 件も引いていない`);
}
if (frs.size === 0) fail("要件行が 1 件も無い");

// 7. 各要求は 1 件以上の要件で実現されるか、「要件化不要」表に理由付きで載る
const notRequired = new Map();
for (const line of tableRows(sectionIn(reqMd, "要件化不要"))) {
  const m = line.match(/^\|\s*(UTV4-BR-\d{3})\s*\|([^|]*)\|/);
  if (!m) continue;
  if (!requests.has(m[1])) fail(`要件化不要: ${m[1]} が requests doc に無い`);
  if (m[2].trim() === "") fail(`要件化不要: ${m[1]} に理由が無い`);
  notRequired.set(m[1], m[2].trim());
}
for (const br of requests.keys()) {
  const r = realized.has(br);
  const n = notRequired.has(br);
  if (!r && !n) fail(`${br}: どの要件にも実現されず、要件化不要にも無い`);
  if (r && n) fail(`${br}: 要件で実現しているのに要件化不要にも載っている`);
}

// 8. 要件の廃止表は実在の V4D を引く。未確定表は実在の要件と有効な V4D を引く
for (const line of tableRows(sectionIn(reqMd, "廃止した要件"))) {
  const cells = line.split("|");
  if (cells[1]?.trim().startsWith("旧 ID")) continue;
  const cited = cells[3]?.match(/V4D-\d{3}/g) ?? [];
  if (cited.length === 0) fail(`要件の廃止表の行に V4D id が無い: ${line.slice(0, 60)}`);
  for (const c of cited) if (!ids.has(c)) fail(`要件の廃止表: ${c} が ledger に無い`);
}
for (const line of tableRows(sectionIn(reqMd, "要件で未確定"))) {
  const cells = line.split("|");
  if (cells[1]?.trim() === "項目") continue;
  const at = cells[1]?.trim().slice(0, 20);
  const refs = cells[2]?.match(/UTV4-FR-\d{3}/g) ?? [];
  if (refs.length === 0) fail(`未確定 ${at}: 関係する要件が無い`);
  for (const r of refs) if (!frs.has(r)) fail(`未確定 ${at}: ${r} が要件候補に無い`);
  const cited = cells[5]?.match(/V4D-\d{3}/g) ?? [];
  if (!cited.some((c) => active.has(c))) fail(`未確定 ${at}: 有効な V4D を引いていない`);
  for (const c of cited) if (!active.has(c)) fail(`未確定 ${at}: ${c} は有効な決定でない`);
}

// 9. 受入: 各受入行は実在の要件を 1 件以上引き、release 必須 (yes / no) を持つ。
//    列は | ID | 受け入れる要件 | 確認すること | 手段 | 合格条件 | release 必須 | 区分 |。
let accMd = "";
try {
  accMd = readFileSync(acceptancePath, "utf8");
} catch (e) {
  fail(`acceptance doc を読めない: ${e.message}`);
}
const acSection = sectionIn(accMd, "受入候補");
if (!acSection) fail("acceptance doc に「## 受入候補」節が無い");
const acs = new Set();
const accepted = new Set();
const acRows = new Map();
let releaseBlocking = 0;
for (const line of acSection.split(/\r?\n/)) {
  const m = line.match(/^\|\s*(UTV4-AC-\d{3})\s*\|/);
  if (!m) continue;
  const ac = m[1];
  if (acs.has(ac)) fail(`${ac}: 受入行が重複`);
  acs.add(ac);
  const cells = line.split("|");
  const cited = [...new Set(cells[2]?.match(/UTV4-FR-\d{3}/g) ?? [])];
  if (cited.length === 0) fail(`${ac}: 要件列に UTV4-FR id が 1 件も無い`);
  for (const fr of cited) {
    if (!frs.has(fr)) fail(`${ac}: 要件 ${fr} が requirements doc に無い`);
    else accepted.add(fr);
  }
  const flag = cells[6]?.trim();
  if (flag !== "yes" && flag !== "no") fail(`${ac}: release 必須の列が yes / no でない (${flag ?? "欠落"})`);
  if (flag === "yes") releaseBlocking++;
  acRows.set(ac, { frs: cited, yes: flag === "yes", line });
}
if (acs.size === 0) fail("受入行が 1 件も無い");

// 10. 各要件は 1 件以上の受入行で受け入れるか、「受入不要」表に理由付きで載る
const noAcceptance = new Map();
for (const line of tableRows(sectionIn(accMd, "受入不要"))) {
  const m = line.match(/^\|\s*(UTV4-FR-\d{3})\s*\|([^|]*)\|/);
  if (!m) continue;
  if (!frs.has(m[1])) fail(`受入不要: ${m[1]} が requirements doc に無い`);
  if (m[2].trim() === "") fail(`受入不要: ${m[1]} に理由が無い`);
  noAcceptance.set(m[1], m[2].trim());
}
for (const fr of frs.keys()) {
  const a = accepted.has(fr);
  const n = noAcceptance.has(fr);
  if (!a && !n) fail(`${fr}: どの受入行にも受け入れられず、受入不要にも無い`);
  if (a && n) fail(`${fr}: 受入行があるのに受入不要にも載っている`);
}

// 11. 受入の廃止表は実在の V4D を引く
for (const line of tableRows(sectionIn(accMd, "廃止した受入"))) {
  const cells = line.split("|");
  if (cells[1]?.trim().startsWith("旧 ID")) continue;
  const cited = cells[3]?.match(/V4D-\d{3}/g) ?? [];
  if (cited.length === 0) fail(`受入の廃止表の行に V4D id が無い: ${line.slice(0, 60)}`);
  for (const c of cited) if (!ids.has(c)) fail(`受入の廃止表: ${c} が ledger に無い`);
}

// 12. 要件の区分と版の割当 (v4-roadmap) の整合。
//     区分は要件候補の最初の表の行頭の印だけで決める (後ろの表の同じ id では上書きしない)。
//     区分は 4 つだけ: 残す / 簡素化 / 先送り / 撤回。
//     残す・簡素化は段 (0.3.0 / 0.4.0 / 0.5.0 / 1.0.0 / 2.0.0) のどれか 1 つに入り、
//     先送り・撤回は段に入らず README の「1.0.0 の対象外」の一覧にある。
const roadmapDir = resolve(dirname(requirementsPath), "v4-roadmap");
const readLines = (name) => {
  try {
    return readFileSync(resolve(roadmapDir, name), "utf8").split(/\r?\n/);
  } catch (e) {
    fail(`${name} を読めない: ${e.message}`);
    return [];
  }
};
const classOf = (fr, line) => {
  const cell = (line.split("|")[2] ?? "").trim();
  if (/^【\d{4}-\d{2}-\d{2} 簡素化/.test(cell)) return "簡素化";
  if (/^【\d{4}-\d{2}-\d{2} 先送り/.test(cell)) return "先送り";
  if (/^【\d{4}-\d{2}-\d{2} 撤回/.test(cell)) return "撤回";
  if (cell.startsWith("【")) fail(`${fr}: 行頭の印が 簡素化 / 先送り / 撤回 のどれでもない`);
  return "残す";
};
const cls = new Map([...frs].map(([fr, line]) => [fr.replace("UTV4-", ""), classOf(fr, line)]));
// "FR-010 / 015 / 017" を FR-010, FR-015, FR-017 に展開する
const frList = (s) => {
  const out = new Set();
  for (const m of s.matchAll(/FR-(\d{3})((?:\s*\/\s*\d{3})*)/g)) {
    out.add(`FR-${m[1]}`);
    for (const x of m[2].matchAll(/(\d{3})/g)) out.add(`FR-${x[1]}`);
  }
  return out;
};
const RUNGS = ["0.3.0", "0.4.0", "0.5.0", "1.0.0", "2.0.0"];
const readme = readLines("README.md");
const rungOf = new Map(); // FR -> 段
const deferred = new Set();
const withdrawn = new Set();
const seenLists = new Set();
for (const l of readme) {
  let m = l.match(/^- \*\*(0\.3\.0|0\.4\.0|0\.5\.0|1\.0\.0|2\.0\.0):\*\* (.*)$/);
  if (m) {
    seenLists.add(m[1]);
    for (const fr of frList(m[2])) {
      if (rungOf.has(fr)) fail(`README: ${fr} が段 ${rungOf.get(fr)} と ${m[1]} の両方にある`);
      rungOf.set(fr, m[1]);
    }
    continue;
  }
  m = l.match(/^- \*\*(先送り|撤回) \((\d+) 件\):\*\* (.*)$/);
  if (m) {
    seenLists.add(m[1]);
    const set = frList(m[3]);
    if (set.size !== Number(m[2])) fail(`README: ${m[1]}の件数 ${m[2]} が一覧の ${set.size} 件と合わない`);
    for (const fr of set) (m[1] === "先送り" ? deferred : withdrawn).add(fr);
  }
}
for (const k of [...RUNGS, "先送り", "撤回"]) if (!seenLists.has(k)) fail(`README: 「${k}」の一覧行が無い`);
// (b) 区分と割当
for (const [fr, c] of cls) {
  const inRung = rungOf.has(fr);
  const inDefer = deferred.has(fr);
  const inGone = withdrawn.has(fr);
  if (c === "先送り") {
    if (inRung) fail(`${fr}: 先送りなのに段 ${rungOf.get(fr)} にある`);
    if (!inDefer) fail(`${fr}: 先送りなのに README の対象外の「先送り」一覧に無い`);
    if (inGone) fail(`${fr}: 先送りなのに「撤回」一覧にもある`);
  } else if (c === "撤回") {
    if (inRung) fail(`${fr}: 撤回なのに段 ${rungOf.get(fr)} にある`);
    if (!inGone) fail(`${fr}: 撤回なのに README の対象外の「撤回」一覧に無い`);
    if (inDefer) fail(`${fr}: 撤回なのに「先送り」一覧にもある`);
  } else {
    if (!inRung) fail(`${fr}: ${c}なのにどの段 (0.3.0 〜 2.0.0) にも無い`);
    if (inDefer || inGone) fail(`${fr}: ${c}なのに README の対象外の一覧にある`);
  }
}
for (const fr of [...rungOf.keys(), ...deferred, ...withdrawn]) if (!cls.has(fr)) fail(`README: ${fr} が要件候補に無い`);
const verOf = (fr) => rungOf.get(fr) ?? "対象外";
const acVerOf = (list) => {
  const v = list.map(verOf).filter((x) => x !== "対象外");
  return v.length === 0 ? "対象外" : RUNGS[Math.max(...v.map((x) => RUNGS.indexOf(x)))];
};
// (a) release 必須 yes の受入が、先送り・撤回の要件を受けるなら、行の中で適用しない部分に印を付ける
for (const [ac, a] of acRows) {
  if (!a.yes) continue;
  for (const fr of a.frs) {
    const c = cls.get(fr.replace("UTV4-", ""));
    if ((c === "先送り" || c === "撤回") && !a.line.includes(`【1.0.0 では適用しない: ${fr}`)) {
      fail(`${ac}: release 必須 yes なのに${c}の ${fr} を受ける (行の中に「【1.0.0 では適用しない: ${fr} ...】」の印が無い)`);
    }
  }
}
// (a2) release 必須 yes の受入は 1.0.0 を止める。2.0.0 の要件だけを受ける受入は no にする
for (const [ac, a] of acRows) {
  if (!a.yes) continue;
  const vs = a.frs.map((x) => rungOf.get(x.replace("UTV4-", ""))).filter(Boolean);
  if (vs.length > 0 && vs.every((v) => v === "2.0.0")) fail(`${ac}: release 必須 yes なのに 2.0.0 の要件だけを受ける (no にする)`);
}
// (c)(d) trace: 要件の区分・版の列、受入の対応 FR・release 必須・版の列
const covered = new Set();
for (const l of readLines("trace/REQUIREMENT_COVERAGE.md")) {
  const m = l.match(/^\| (UTV4-FR-\d{3}) /);
  if (!m) continue;
  const fr = m[1].replace("UTV4-", "");
  const c = l.split("|").map((s) => s.trim());
  if (covered.has(fr)) fail(`REQUIREMENT_COVERAGE: ${fr} の行が重複`);
  covered.add(fr);
  if (!cls.has(fr)) { fail(`REQUIREMENT_COVERAGE: ${fr} が要件候補に無い`); continue; }
  if (c[c.length - 2] !== cls.get(fr)) fail(`REQUIREMENT_COVERAGE: ${fr} の区分 ${c[c.length - 2]} が要件候補の ${cls.get(fr)} と違う`);
  if (c[c.length - 3] !== verOf(fr)) fail(`REQUIREMENT_COVERAGE: ${fr} の新しい版 ${c[c.length - 3]} が README の ${verOf(fr)} と違う`);
}
for (const fr of cls.keys()) if (!covered.has(fr)) fail(`REQUIREMENT_COVERAGE: ${fr} の行が無い`);
const coveredAc = new Set();
for (const l of readLines("trace/AC_COVERAGE.md")) {
  const m = l.match(/^\| (UTV4-AC-\d{3}) \|/);
  if (!m || !acRows.has(m[1])) continue;
  const a = acRows.get(m[1]);
  const c = l.split("|").map((s) => s.trim());
  coveredAc.add(m[1]);
  const got = [...new Set(c[2].match(/UTV4-FR-\d{3}/g) ?? [])].sort().join();
  if (got !== [...a.frs].sort().join()) fail(`AC_COVERAGE: ${m[1]} の対応 FR が受入候補と違う`);
  if (c[4] !== (a.yes ? "yes" : "no")) fail(`AC_COVERAGE: ${m[1]} の release 必須 ${c[4]} が受入候補と違う`);
  const want = acVerOf(a.frs.map((x) => x.replace("UTV4-", "")));
  if (c[5] !== want) fail(`AC_COVERAGE: ${m[1]} の新しい版 ${c[5]} が README の割当から求めた ${want} と違う`);
}
for (const ac of acRows.keys()) if (!coveredAc.has(ac)) fail(`AC_COVERAGE: ${ac} の行が無い`);

const count = (f) => ledger.filter(f).length;
const summary = {
  decisions: ledger.length,
  active: count((d) => d.status === "active"),
  superseded: count((d) => d.status === "superseded"),
  out_of_scope: count((d) => typeof d.out_of_scope_reason === "string" && d.out_of_scope_reason.trim() !== ""),
  high_impact: count((d) => d.high_impact === true),
  requests: requests.size,
  requirements: frs.size,
  requests_realized: realized.size,
  requests_not_required: notRequired.size,
  acceptance: acs.size,
  requirements_accepted: accepted.size,
  requirements_no_acceptance: noAcceptance.size,
  release_blocking: releaseBlocking,
  classes: Object.fromEntries(["残す", "簡素化", "先送り", "撤回"].map((c) => [c, [...cls.values()].filter((x) => x === c).length])),
  rungs: Object.fromEntries(RUNGS.map((r) => [r, [...rungOf.values()].filter((x) => x === r).length])),
};

if (errors.length > 0) {
  for (const e of errors) console.error(`FAIL ${e}`);
  console.error(`${errors.length} violation(s)`, JSON.stringify(summary));
  process.exit(1);
}
console.log("OK v4 ledger check", JSON.stringify(summary));

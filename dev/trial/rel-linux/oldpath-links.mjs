// 使い方: node oldpath.mjs <調べる dir|file> <Pack の tree 一覧> <source の tree 一覧> <移動表> [--root <tree 内の接頭辞>]
import { readFileSync, readdirSync, statSync } from "node:fs"; import { posix, join } from "node:path";
const [dir, packList, srcList, table] = process.argv.slice(2);
const rd = (f) => new Set(readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean));
const pack = rd(packList), src = rd(srcList), moves = JSON.parse(readFileSync(table, "utf8")).moves;
const dirsOf = (s) => { const d = new Set(); for (const p of s) { let q = p; while ((q = posix.dirname(q)) !== ".") d.add(q); } return d; };
const packD = dirsOf(pack), srcD = dirsOf(src), has = (s, d, p) => s.has(p) || d.has(p);
const files = []; const walk = (p, r) => { if (statSync(p).isDirectory()) for (const e of readdirSync(p)) { if (e !== ".git" && e !== "node_modules") walk(join(p, e), r ? r + "/" + e : e); } else files.push([p, r || p]); };
walk(dir, "");
const isOld = (p) => moves.some((m) => p === m.from || p.startsWith(m.from + "/"));
const out = { urlSource: [], urlPack: [], rel: [], total: { files: 0, url: 0, rel: 0 } };
const urlRe = /https?:\/\/(?:github\.com|raw\.githubusercontent\.com)\/unison-ai-product\/(UT-TDD_AGENT-HARNESS(?:-Pack)?)\/(?:(?:blob|tree|raw|edit)\/)?([^\/\s"'`)]+)\/([^\s"'`)<>#?;\\,]+)/gi;
const linkRe = /\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
for (const [abs, rel] of files) {
  const t = readFileSync(abs); if (t.includes(0)) continue; const s = t.toString("utf8"); out.total.files++;
  s.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(urlRe)) {
      if (/^(issues|pull|releases|actions|commit|compare|discussions)$/.test(m[2])) continue;
      const p = decodeURIComponent(m[3].replace(/[.。、]+$/, "")); out.total.url++;
      const isPack = /-Pack$/i.test(m[1]), ok = isPack ? has(pack, packD, p) : has(src, srcD, p);
      const pinned = /^[0-9a-f]{40}$/.test(m[2]);
      if (!ok || (!isPack && isOld(p) && !pinned)) out[isPack ? "urlPack" : "urlSource"].push({ at: `${rel}:${i + 1}`, ref: m[2], path: p, pinned, old: isOld(p) });
    }
    if (/\.(md|markdown)$/i.test(rel)) for (const m of line.matchAll(linkRe)) {
      const h = m[1].replace(/^<|>$/g, "").split(/[#?]/)[0]; if (!h || /^[a-z][a-z0-9+.-]*:/i.test(h)) continue; out.total.rel++;
      const p = posix.normalize(h.startsWith("/") ? h.slice(1) : posix.join(posix.dirname(rel), decodeURIComponent(h))).replace(/\/$/, "");
      if (!has(pack, packD, p)) out.rel.push({ at: `${rel}:${i + 1}`, link: m[1], resolved: p, old: isOld(p), srcHas: has(src, srcD, p) });
    }
  });
}
console.log(JSON.stringify(out, null, 1));

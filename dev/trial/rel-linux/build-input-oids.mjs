// pack-release-runbook.md §4.1 の照合。使い方: node build-input-oids.mjs <source> <source SHA> <Pack> <C1> <記録 file>
import { execFileSync } from "node:child_process"; import { writeFileSync } from "node:fs"; import { pathToFileURL } from "node:url";
const [src, sha, pack, c1, out] = process.argv.slice(2);
const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
const trailer = git(pack, "log", "-1", "--format=%(trailers:key=Source-Commit,valueonly,unfold)", c1).trim();
if (trailer !== sha || git(src, "rev-parse", "HEAD").trim() !== sha) { console.error("STOP: Source-Commit が source の HEAD と違う"); process.exit(1); }
const oids = (dir, rev) => new Map(git(dir, "ls-tree", "-r", rev).split("\n").filter(Boolean).map((l) => { const [meta, path] = l.split("\t"); return [path, meta.split(" ")[2]]; }));
const { selectPackBuildInputs } = await import(pathToFileURL(src + "/src/setup/pack-build-inputs.ts").href);
const a = oids(src, sha), b = oids(pack, c1), s = selectPackBuildInputs([...a.keys()]);
if (!s.ok) { console.error("STOP", JSON.stringify(s.reasons)); process.exit(1); }
const rows = s.mappings.map((m) => { const x = b.get(m.c1Name) ?? "MISSING", y = a.get(m.sourcePath) ?? "MISSING"; return [x !== "MISSING" && x === y ? "ok" : "MISMATCH", m.c1Name, m.sourcePath, x, y].join(" "); });
writeFileSync(out, rows.join("\n") + "\n"); const bad = rows.filter((r) => r.startsWith("MISMATCH"));
console.log(`build inputs ${rows.length} 件 ${bad.length ? "STOP" : "OK"}`); if (bad.length) { console.error(bad.join("\n")); process.exit(1); }

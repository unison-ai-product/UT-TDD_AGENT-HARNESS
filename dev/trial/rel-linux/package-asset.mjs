// 使い方: node package-asset.mjs <source clone> <Pack checkout> <tag> <まだ無い出力先> <log の接頭辞>
import { spawnSync } from "node:child_process"; import { mkdirSync, writeFileSync } from "node:fs";
const [src, cwd, tag, out, log] = process.argv.slice(2); mkdirSync(out); const t = Date.now();
const r = spawnSync(process.execPath, [src + "/src/cli.ts", "distribution", "package", "--tag", tag, "--out", out, "--json"], { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
writeFileSync(log + ".json", r.stdout ?? ""); writeFileSync(log + ".err", r.stderr ?? "");
console.log(`package rc=${r.status} ${Math.round((Date.now() - t) / 1000)}s`); process.exit(r.status ?? 1);

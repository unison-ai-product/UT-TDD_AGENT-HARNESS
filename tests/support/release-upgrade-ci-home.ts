// issue #2066 slice B (L6 release-harness-development §5.3): release-upgrade.yml の現行の組み立て step が、
// 合成の denylist を置いた一時 home を用意するための入口。CI 検証専用で、私有の denylist も secret も使わない。
// 合成語と置き場は test と同じ helper (privacy-denylist-home.ts) に任せ、workflow には書かない (U-PRIVSCAN-016)。
// 引数の home は repo (cwd) の外でなければならない (repo の中の denylist は in-repo として拒否されるため)。
import { isAbsolute, relative, resolve } from "node:path";
import { writeSyntheticPrivacyDenylist } from "./privacy-denylist-home.ts";

const [target] = process.argv.slice(2);
if (!target) {
  console.error("usage: node tests/support/release-upgrade-ci-home.ts <home>");
  process.exit(2);
}
const home = resolve(target);
const rel = relative(process.cwd(), home);
if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
  console.error(`home must be outside the repository: ${home}`);
  process.exit(2);
}
writeSyntheticPrivacyDenylist(home);
console.log(`synthetic home ready: ${home}`);

import type { MoveEntry } from "./independent-check-types.ts";

/** 移動元の full relative path の残存 (path 境界で区切られた出現) 1 件。 */
export interface RawHit {
  offset: number;
  end: number;
  text: string;
  /** どの移動の `from` に当たったか (移動表の index)。 */
  move: number;
  /** 絶対 path の綴りのとき、old path の直前までの token。 */
  absolutePrefix?: string;
}

const isWord = (c: number | undefined): boolean =>
  c !== undefined &&
  ((c >= 0x30 && c <= 0x39) ||
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x61 && c <= 0x7a) ||
    c === 0x5f ||
    c === 0x2d);
const isPathByte = (c: number | undefined): boolean => isWord(c) || c === 0x2e || c === 0x2f;

/** 直後の境界。dir の移動は `/` に続く子孫を含み、それ以外は path の要素の途中を拒む。 */
function afterBoundary(bytes: Buffer, at: number, kind: MoveEntry["kind"]): boolean {
  const c = bytes[at];
  if (c === undefined) return true;
  if (c === 0x2f) return kind === "dir";
  if (c === 0x2e) return !isWord(bytes[at + 1]);
  return !isWord(c);
}

/** URL の例外判定に使う、この repo の識別子 (小文字の owner/repo) と tag 名。 */
export interface UrlPolicy {
  slugs: ReadonlySet<string>;
  tags: ReadonlySet<string>;
}

/** 識別子が分からない (slugs が空) ときは、どの GitHub URL もこの repo として扱う (fail-closed)。 */
export const FAIL_CLOSED_URLS: UrlPolicy = { slugs: new Set(), tags: new Set() };

const GITHUB_URL =
  /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(?:blob|tree|raw|blame|edit)\/(.+)\/$/i;
const RAW_URL = /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(.+)\/$/i;
const ANY_GITHUB = /^https?:\/\/(?:www\.)?(?:github\.com|raw\.githubusercontent\.com)\//i;

/**
 * 旧 path の直前が URL のとき、残存に数えない例外か。他の repo の URL と、この repo の
 * commit SHA か tag に固定した URL だけを除く。この repo の branch ref (main を含む) は残存に数える。
 */
function urlExempt(token: string, policy: UrlPolicy): boolean {
  const m = GITHUB_URL.exec(token) ?? RAW_URL.exec(token);
  if (!m) return !ANY_GITHUB.test(token);
  const slug = `${m[1]}/${(m[2] ?? "").replace(/\.git$/i, "")}`.toLowerCase();
  if (policy.slugs.size > 0 && !policy.slugs.has(slug)) return true;
  const ref = m[3] ?? "";
  return (
    /^[0-9a-f]{40}$/.test(ref) ||
    policy.tags.has(ref) ||
    policy.tags.has(ref.replace(/^refs\/tags\//, ""))
  );
}

function tokenStart(bytes: Buffer, at: number): number {
  let start = at;
  while (start > 0) {
    const c = bytes[start - 1];
    if (!(isPathByte(c) || c === 0x3a || c === 0x5c)) break;
    start -= 1;
  }
  return start;
}

function isAbsoluteToken(token: string): boolean {
  return token.startsWith("/") || /^[A-Za-z]:[\\/]/.test(token);
}

/**
 * 直前の判定。`undefined` は hit でない。`""` は相対の hit、非空は絶対 path の綴りの
 * (old path の直前までの) token。`/` が直前にある出現は、より長い path の suffix として数えない。
 */
function beforeKind(bytes: Buffer, at: number, policy: UrlPolicy): string | undefined {
  const c = bytes[at - 1];
  if (at === 0 || (!isPathByte(c) && c !== 0x5c)) return "";
  if (c !== 0x2f) return undefined;
  if (bytes[at - 2] === 0x2e && !isPathByte(bytes[at - 3]) && bytes[at - 3] !== 0x5c) return "";
  const token = bytes.subarray(tokenStart(bytes, at), at).toString("utf8");
  if (isAbsoluteToken(token)) return token;
  return /^https?:\/\//i.test(token) && !urlExempt(token, policy) ? "" : undefined;
}

function spanEnd(bytes: Buffer, from: number, minimum: number): number {
  let end = from;
  while (end < bytes.length && isPathByte(bytes[end])) end += 1;
  while (end > minimum && bytes[end - 1] === 0x2e) end -= 1;
  return end;
}

/** blob bytes を読み、移動元の full relative path の出現を path 境界つきで列挙する。 */
export function scanOldPaths(
  bytes: Buffer,
  moves: readonly MoveEntry[],
  policy: UrlPolicy = FAIL_CLOSED_URLS,
): RawHit[] {
  const hits = new Map<number, RawHit>();
  moves.forEach((move, index) => {
    const needle = Buffer.from(move.from, "utf8");
    if (needle.length === 0) return;
    let cursor = bytes.indexOf(needle);
    while (cursor >= 0) {
      const found = cursor;
      cursor = bytes.indexOf(needle, found + 1);
      if (!afterBoundary(bytes, found + needle.length, move.kind)) continue;
      const before = beforeKind(bytes, found, policy);
      if (before === undefined) continue;
      const end = spanEnd(bytes, found + needle.length, found + needle.length);
      const known = hits.get(found);
      if (known && known.end - known.offset >= end - found) continue;
      const hit: RawHit = {
        offset: found,
        end,
        text: bytes.subarray(found, end).toString("utf8"),
        move: index,
      };
      if (before !== "") hit.absolutePrefix = before;
      hits.set(found, hit);
    }
  });
  return [...hits.values()].sort((a, b) => a.offset - b.offset);
}

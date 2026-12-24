/**
 * 旧語の一致の境界と許容の範囲 (OVB r4、Issue #2419)。
 * 契約: dev/docs/design/harness/L6-function-design/old-vocabulary-boundary.md §2.3・§2.4
 */

const NAME_POSITION_LAYER = "L7";
const NAME_FOLLOWERS = /^[ \u3000]*(?:$|スプリント|sprint|工程|層|[)）」\]*|、,/→←+])/i;
const LEADING_MARKERS = /^(?:[|#\-*>\s]|\d+\.)*$/;

/** L7 の組の語は、層の名前の位置にあるときだけ当てる (§2.3)。ほかの層には制限が無い。 */
export function isLayerNamePosition(
  layer: string,
  unit: string,
  term: { start: number; end: number; form: "after-token" | "before-token" },
): boolean {
  if (layer !== NAME_POSITION_LAYER) return true;
  return term.form === "after-token"
    ? NAME_FOLLOWERS.test(unit.slice(term.end))
    : LEADING_MARKERS.test(unit.slice(0, term.start));
}

const NOT_PATH = "\\s`|()\\[\\]\"',、。";
// 層の token にも語にも区切りにもならない文字。長さを変えないので列がずれない。
const MASK = "\uFFFF";

/**
 * 経過措置の行の path の文字列を照合から外す (§2.3)。dir の行 (`/` で終わる) は続く path の
 * 文字まで、file の行はその path だけを外す。`dev/docs/…` のように別の path の途中に現れる
 * 同じ文字列は、行の path ではないので外さない。
 */
export function maskTransitionalPaths(
  unit: string,
  rowPaths: readonly string[],
): { text: string; masked: string[] } {
  const masked: string[] = [];
  if (!rowPaths.length) return { text: unit, masked };
  const rows = rowPaths.map((path) => {
    const literal = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return path.endsWith("/") ? `${literal}[^${NOT_PATH}]*` : `${literal}(?![^${NOT_PATH}])`;
  });
  const pattern = new RegExp(`(?<![^${NOT_PATH}])(?:${rows.join("|")})`, "g");
  const text = unit.replace(pattern, (path) => {
    masked.push(path);
    return MASK.repeat(path.length);
  });
  return { text, masked };
}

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

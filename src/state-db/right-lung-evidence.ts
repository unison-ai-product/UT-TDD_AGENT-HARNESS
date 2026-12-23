/** 右肺のテスト設計の文書を指す証跡 path の判定 (Refs #2868)。 */
import { withPlacedAuthoringPaths } from "../shared/design-root.ts";

const RIGHT_LUNG_TEST_DESIGN_PATHS = new Set([
  "docs/test-design/harness/L8-integration-test-design.md",
  "docs/test-design/harness/L9-system-test-design.md",
  "docs/test-design/harness/L10-ux-validation-test-design.md",
  "docs/test-design/harness/L12-acceptance-test-design.md",
  "docs/test-design/harness/L14-operational-test-design.md",
]);

/** 本体だけが移動先の path も証跡とする。導入先は配布名だけを読む (logical-path-roots.md §4)。 */
const HARNESS_EVIDENCE_PATHS = withPlacedAuthoringPaths(RIGHT_LUNG_TEST_DESIGN_PATHS);

export function isRightLungTestDesignEvidence(path: string, harness: boolean): boolean {
  const paths = harness ? HARNESS_EVIDENCE_PATHS : RIGHT_LUNG_TEST_DESIGN_PATHS;
  return paths.has(path.replace(/\\/g, "/"));
}

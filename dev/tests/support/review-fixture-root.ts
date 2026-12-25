import { ensureTrackedProjectIdentity } from "./project-identity-fixture.ts";

/** review live CLI の fixture 根。tracked identity を置く。 */
export function prepareReviewFixtureRoot(root: string, identity: string): string {
  ensureTrackedProjectIdentity(root, identity);
  return root;
}

export { withReviewHome } from "./review-home-fixture.ts";

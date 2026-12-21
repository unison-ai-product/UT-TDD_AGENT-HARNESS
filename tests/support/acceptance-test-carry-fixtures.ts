/**
 * issue #2470 Red の共通 fixture と呼び出し口 (UTV4-AC-078)。実装 (src/github/acceptance-test-carry.ts) には依存しない。
 * 期待値は literal で持つ。module が無い間は `fnOf` の assertion で「未実装」として落ちる。
 */
import { expect } from "vitest";
import { loadIfPresent } from "./human-free-acceptance-fixtures.ts";

export type Obj = Record<string, unknown>;
type Fn = (...args: readonly unknown[]) => unknown;
export type Carry = Record<string, Fn>;

export const MODULE_PATH = "src/github/acceptance-test-carry.ts";
/** 変数の指定子: 未実装の間は存在チェックで読み込まれないため、型検査の解決 (TS2307) を避ける。 */
const MODULE_SPEC: string = "../../src/github/acceptance-test-carry.ts";
export const loadModule = (): Promise<Carry> => import(MODULE_SPEC);

/** 関数を取り出す。module が無い・関数が無いときは assertion で落ち、Red の理由は「未実装」に固定する。 */
export async function fnOf(name: string): Promise<Fn> {
  const mod = await loadIfPresent<Carry>(MODULE_PATH, loadModule);
  expect(mod[name], `${name} は未実装`).toBeTypeOf("function");
  return mod[name] as Fn;
}

export async function call(name: string, ...args: readonly unknown[]): Promise<Obj> {
  return (await fnOf(name))(...args) as Obj;
}

/** L12 の宣言行 1 件 (主表の形)。期待値は literal。 */
export function declaration(id: string, overrides: Obj = {}): Obj {
  return {
    id,
    requirements: ["UTV4-FR-065"],
    dependency_paths: ["src/github/acceptance-test-carry.ts"],
    dependency_completeness: "complete",
    execution_kind: "unit-test",
    environment: { os: "any", tools: [] },
    input_contract: "repository-snapshot",
    mandatory_when: { release: "1.0.0" },
    acceptance_conditions: ["exit-code-0"],
    ...overrides,
  };
}

/** 基準 tree `67aa70cb9904b452accc7f3d6f52cbd309844b73` の宣言 digest を持つ baseline (literal)。 */
export const BASELINE_TREE = "67aa70cb9904b452accc7f3d6f52cbd309844b73";
export const L12_MAIN = "docs/test-design/harness/L12-acceptance-test-design.md";
export const L12_CONSUMER =
  "docs/test-design/harness/L12-consumer-runtime-upgrade-acceptance-test-design.md";
export const L12_PACK = "docs/test-design/harness/L12-pack-internal-canary-test-design.md";
export const headBaseline = {
  tree: BASELINE_TREE,
  rows: [{ documentPath: L12_MAIN, id: "AT-R1", digest: "sha256:r1-baseline" }],
};

export const EXPECTED_L12_DECLARATIONS = 127;

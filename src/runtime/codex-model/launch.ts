/**
 * Codex の起動直前に、指定 (系列名または世代付き ID) を最新世代の ID へ解決する (Issue #2939)。
 * 契約: dev/docs/design/harness/L6-function-design/codex-model-series-resolution.md §4.1 / §4.5
 *
 * 起動 1 回につき 1 回だけ呼び、返った ID を引数・判定・記録のすべてで使う。
 */
import { codexModelSeriesOf, parseCodexModelId } from "../../shared/codex-model-series.ts";
import { nodeCodexCliModelPorts } from "./node-ports.ts";
import { CODEX_MODEL_REASONS, type CodexModelPorts, resolveCodexModel } from "./resolution.ts";

export type CodexLaunchModel =
  | { readonly ok: true; readonly model: string; readonly audit: string }
  | { readonly ok: false; readonly message: string };

/** 確かめられないまま、指定のモデルで起動する。 */
function requestedAsIs(requested: string, why: string): CodexLaunchModel {
  return {
    ok: true,
    model: requested,
    audit: `codex_model_resolution: WARN ${why}; requested=${requested} model=${requested} source=requested`,
  };
}

/** 指定した世代付き ID は系列の指定として扱う。下の版や別の系列へは替えない。 */
export function resolveCodexLaunchModel(
  requested: string,
  repoRoot: string,
  ports: CodexModelPorts = nodeCodexCliModelPorts(repoRoot),
): CodexLaunchModel {
  const series = codexModelSeriesOf(requested);
  if (!series) return requestedAsIs(requested, "codex_model_series_unknown");
  const resolved = resolveCodexModel(series, ports);
  if (!resolved.ok) {
    if (resolved.reason === CODEX_MODEL_REASONS.listUnavailable && parseCodexModelId(requested))
      return requestedAsIs(requested, resolved.reason);
    return { ok: false, message: `${resolved.reason}: requested=${requested} series=${series}` };
  }
  return {
    ok: true,
    model: resolved.model,
    audit:
      `codex_model_resolution: requested=${requested} series=${series} ` +
      `model=${resolved.model} source=${resolved.source} ` +
      `last_refreshed=${resolved.resolvedAt}`,
  };
}

/** dry-run は Codex を呼ばないので、系列名と未解決を表示する (L6 §4.1)。 */
export function unresolvedCodexModelLine(requested: string): string {
  return `codex_model_resolution: series=${codexModelSeriesOf(requested) ?? requested} unresolved`;
}

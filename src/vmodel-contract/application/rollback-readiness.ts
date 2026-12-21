// layer-gate-transition L6 §4: 切替後 tree から既存 move table の逆引きで切替前 path を復元できるかを判定する純関数。
// 新しい manifest・保存 bridge は作らない。入力は T0 と切替後 tree の blob oid、凍結 move table の (from,to) 行だけ。

export interface RollbackMove {
  readonly from: string;
  readonly to: string;
  readonly kind: "file" | "dir";
}

export interface RollbackReadiness {
  readonly ready: boolean;
  readonly restored: readonly { readonly from: string; readonly to: string }[];
  readonly reasons: readonly string[];
}

/** t0 と post は path -> blob oid。移動対象の T0 bytes と移動先 bytes が一致するときだけ復元可能とする。 */
export function evaluateRollbackReadiness(input: {
  readonly moves: readonly RollbackMove[];
  readonly t0: ReadonlyMap<string, string>;
  readonly post: ReadonlyMap<string, string>;
}): RollbackReadiness {
  const reasons: string[] = [];
  const restored: { from: string; to: string }[] = [];
  const bySource = new Map<string, number>();
  const byTarget = new Map<string, number>();
  for (const move of input.moves) {
    bySource.set(move.from, (bySource.get(move.from) ?? 0) + 1);
    byTarget.set(move.to, (byTarget.get(move.to) ?? 0) + 1);
  }
  for (const move of input.moves) {
    const sourceOid = input.t0.get(move.from);
    const targetOid = input.post.get(move.to);
    if (sourceOid === undefined) {
      reasons.push(`T0 source missing: ${move.from}`);
      continue;
    }
    if (targetOid === undefined) {
      reasons.push(`move destination missing after switch: ${move.to}`);
      continue;
    }
    if (targetOid !== sourceOid) {
      reasons.push(`bytes changed for ${move.to} (T0 ${move.from})`);
      continue;
    }
    if ((bySource.get(move.from) ?? 0) !== 1) {
      reasons.push(`reverse lookup is not unique for source ${move.from}`);
      continue;
    }
    if ((byTarget.get(move.to) ?? 0) !== 1) {
      reasons.push(`reverse lookup is not unique for destination ${move.to}`);
      continue;
    }
    restored.push({ from: move.from, to: move.to });
  }
  const ready = reasons.length === 0 && restored.length === input.moves.length;
  return { ready, restored: ready ? restored : [], reasons };
}

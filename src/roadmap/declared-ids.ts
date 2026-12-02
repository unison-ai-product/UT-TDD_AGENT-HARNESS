import { ORACLE_ID } from "../lint/oracle-test-trace.ts";

const DECLARED_ID =
  "((?:CANDIDATE-(?:U|IT|ST|P|M)-[A-Z0-9]+(?:-[A-Z0-9]+)*-[0-9]{2,3})|(?:AT-[A-Z0-9]+(?:-[A-Z0-9]+)*-[0-9]{2,3})|(?:UTV4-AC-[0-9]{3}))";
const DECLARED_CELL = new RegExp(`^\\|\\s*\`?${DECLARED_ID}\`?\\s*\\|`);
/** 「未検証の確認」の節の箇条書きの先頭で宣言された受入 (例: `- \`AT-...\` (対象: ...)`)。 */
const DECLARED_ITEM = new RegExp(`^\\s*-\\s+\`${DECLARED_ID}\`\\s`);

/**
 * 宣言された検査の ID を集める。`U|IT|ST|P|M` の ID は oracle-test-trace.ts の ORACLE_ID と同じ規則、
 * `CANDIDATE-*`・`AT-*`・`UTV4-AC-NNN` は表の先頭のセル、または箇条書きの先頭で宣言されたものを集める。
 */
export function collectDeclaredCheckIds(docs: { path: string; text: string }[]): Set<string> {
  const ids = new Set<string>();
  const oracle = new RegExp(ORACLE_ID.source, "g");
  for (const doc of docs) {
    for (const match of doc.text.matchAll(oracle)) ids.add(match[0]);
    for (const line of doc.text.split("\n")) {
      const cell = DECLARED_CELL.exec(line) ?? DECLARED_ITEM.exec(line);
      if (cell) ids.add(cell[1]);
    }
  }
  return ids;
}

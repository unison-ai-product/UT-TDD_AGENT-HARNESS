import { ORACLE_ID } from "../lint/oracle-test-trace.ts";

const DECLARED_CELL =
  /^\|\s*`?((?:CANDIDATE-(?:U|IT|ST|P|M)-[A-Z0-9]+(?:-[A-Z0-9]+)*-[0-9]{2,3})|(?:AT-[A-Z0-9]+(?:-[A-Z0-9]+)*-[0-9]{2,3})|(?:UTV4-AC-[0-9]{3}))`?\s*\|/;

/**
 * 宣言された検査の ID を集める。`U|IT|ST|P|M` の ID は oracle-test-trace.ts の ORACLE_ID と同じ規則、
 * `CANDIDATE-*`・`AT-*`・`UTV4-AC-NNN` は表の先頭のセルで宣言されたものを集める。
 */
export function collectDeclaredCheckIds(docs: { path: string; text: string }[]): Set<string> {
  const ids = new Set<string>();
  const oracle = new RegExp(ORACLE_ID.source, "g");
  for (const doc of docs) {
    for (const match of doc.text.matchAll(oracle)) ids.add(match[0]);
    for (const line of doc.text.split("\n")) {
      const cell = DECLARED_CELL.exec(line);
      if (cell) ids.add(cell[1]);
    }
  }
  return ids;
}

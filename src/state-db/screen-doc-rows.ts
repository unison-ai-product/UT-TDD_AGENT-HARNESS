/** 画面の設計文書の表を行に分解する (projection-writer の projectScreens が使う)。 */

export function parseScreenListRows(content: string): Array<{
  screenId: string;
  name: string;
  category: string;
  url: string;
  l1Ref: string;
}> {
  const rows: Array<{
    screenId: string;
    name: string;
    category: string;
    url: string;
    l1Ref: string;
  }> = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length < 5) continue;
    const screenId = cells[0].replace(/\*\*/g, "").trim();
    if (!/^(?:PM|HM|GD)-\d+$/.test(screenId)) continue;
    rows.push({
      screenId,
      name: cells[1],
      category: cells[2],
      url: cells[3].replace(/`/g, "").trim(),
      l1Ref: cells[4],
    });
  }
  return rows;
}

/** screen-requirements.md §5.5 (画面 → BR/UX/FR-L1 逆 trace) を画面×要求の edge に分解する。 */
export function parseScreenTraceRows(content: string): Array<{
  screenId: string;
  requirementId: string;
  kind: string;
}> {
  const out: Array<{ screenId: string; requirementId: string; kind: string }> = [];
  const start = content.search(/^###?\s+§5\.5/m);
  if (start < 0) return out;
  // heading 行の直後から次の見出しまでを §5.5 セクションとする (現 heading を再マッチしないよう改行後から探索)。
  const afterHeading = content.indexOf("\n", start);
  const rest = content.slice(afterHeading < 0 ? start : afterHeading + 1);
  const nextSection = rest.search(/^###?\s+/m);
  const section = nextSection < 0 ? rest : rest.slice(0, nextSection);
  for (const line of section.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const screenId = cells[0].replace(/\*\*/g, "").trim();
    if (!/^(?:PM|HM|GD)-\d+$/.test(screenId)) continue;
    for (const cell of [cells[1], cells[2]]) {
      for (const raw of cell.split("/")) {
        const id = raw.replace(/\*\*/g, "").trim();
        if (!/^(?:BR-\d+|UX-\d+|FR-L1-\d+)$/.test(id)) continue;
        const kind = id.startsWith("FR-L1") ? "fr" : id.startsWith("BR") ? "br" : "ux";
        out.push({ screenId, requirementId: id, kind });
      }
    }
  }
  return out;
}

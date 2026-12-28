/**
 * コメント本文のうち、書き手自身の行だけを返す。code fence の中と、行頭が `>` の引用行を除く。
 * 行全体で一致を見る印 (滞留の lane-request、PO 指示の po-directive-*) が共有する。
 */

// 行頭 3 桁までの空白に続く、同じ文字 (` か ~) 3 つ以上の並び。続きは info 文字列か空白。
const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})(.*)$/;

export function authoredLines(body: string): string[] {
  const lines: string[] = [];
  let fence: { char: string; length: number } | undefined;
  for (const rawLine of body.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    const marker = FENCE_PATTERN.exec(line);
    if (fence === undefined) {
      if (marker?.[1]) fence = { char: marker[1].charAt(0), length: marker[1].length };
      else if (!line.startsWith(">")) lines.push(line);
      continue;
    }
    const closes =
      marker?.[1] !== undefined &&
      marker[1].charAt(0) === fence.char &&
      marker[1].length >= fence.length &&
      marker[2]?.trim() === "";
    if (closes) fence = undefined;
  }
  return lines;
}

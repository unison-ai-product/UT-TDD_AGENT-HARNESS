import * as ts from "typescript";
import type { GitTreeEntry } from "./reference-commit.ts";
import type { RewriteInputHit } from "./reference-rewrite.ts";

const PIN_FILE = "src/github/design-protection.ts";
const PIN_NAME = "RESTRUCTURE_MOVE_PIN";
const PIN_FIELD = "codemodEntryPath";

function propertyName(node: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) return node.text;
  return undefined;
}

function pinnedLiteralSpan(source: string): { start: number; end: number } | undefined {
  const file = ts.createSourceFile(
    PIN_FILE,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const declarations = file.statements.flatMap((statement) =>
    ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.filter(
          (declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === PIN_NAME,
        )
      : [],
  );
  if (declarations.length !== 1) return undefined;
  const initializer = declarations[0]?.initializer;
  if (!initializer || !ts.isObjectLiteralExpression(initializer)) return undefined;
  const members = initializer.properties.filter(
    (member) => ts.isPropertyAssignment(member) && propertyName(member.name) === PIN_FIELD,
  );
  const member = members[0];
  if (members.length !== 1 || !member || !ts.isPropertyAssignment(member)) return undefined;
  if (!ts.isStringLiteral(member.initializer)) return undefined;
  const raw = source.slice(member.initializer.getStart(file) + 1, member.initializer.end - 1);
  if (raw !== member.initializer.text) return undefined;
  return { start: member.initializer.getStart(file) + 1, end: member.initializer.end - 1 };
}

/** Mark scanner hits inside the active pin's literal as excluded from rewrite planning. */
export function excludePinnedCodemodEntryHits(input: {
  entries: readonly GitTreeEntry[];
  blobs: ReadonlyMap<string, Buffer>;
  hits: readonly RewriteInputHit[];
}): { hits: readonly RewriteInputHit[]; excludedCount: number } {
  const pin = input.entries.find((entry) => entry.path === PIN_FILE);
  const bytes = pin ? input.blobs.get(pin.oid) : undefined;
  if (!pin || !bytes) return { hits: input.hits, excludedCount: 0 };
  const source = bytes.toString("utf8");
  const span = pinnedLiteralSpan(source);
  if (!span) return { hits: input.hits, excludedCount: 0 };
  const start = Buffer.byteLength(source.slice(0, span.start), "utf8");
  const end = Buffer.byteLength(source.slice(0, span.end), "utf8");
  let excludedCount = 0;
  const hits = input.hits.map((hit) => {
    if (hit.file !== PIN_FILE || hit.blob !== pin.oid || hit.offset < start || hit.end > end)
      return hit;
    excludedCount += 1;
    return { ...hit, kind: "excluded_pinned" };
  });
  return { hits, excludedCount };
}

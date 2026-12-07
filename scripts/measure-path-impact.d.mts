export interface PathImpactSourceGroup {
  id: string;
  regex: string;
  unit: string;
  files_count: number;
  occurrence_count: number;
  files: Array<{ file: string; occurrences: number }>;
}

export interface PathImpactStringFile {
  file: string;
  groups: Record<string, number>;
  contexts: { runtime: number; mention: number; other: number };
  occurrences: number;
}

export interface PathImpactSourceReport {
  method: Record<string, unknown>;
  source_groups: PathImpactSourceGroup[];
  string_literals: {
    roots: string;
    occurrence_count: number;
    context_counts: { runtime: number; mention: number; other: number };
    files: PathImpactStringFile[];
    execution_and_literal_files: PathImpactStringFile[];
    comment_and_document_files: string[];
    occurrences?: Array<{
      file: string;
      blob: string;
      offset: number;
      end: number;
      line: number;
      column: number;
      text: string;
      context: "runtime" | "mention" | "other";
      group: string;
    }>;
  };
}

export function measureSourceReferences(
  repo: string,
  baseCommit: string,
  options?: { includeOccurrences?: boolean },
): PathImpactSourceReport;

export function runMeasurement(args?: string[]): Promise<Record<string, unknown>>;

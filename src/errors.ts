export interface Diagnostic {
  code: string;
  message: string;
  line?: number;
  column?: number;
  hint?: string;
}

export class GlyphmoteError extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => formatDiagnostic(d)).join("\n"));
    this.name = "GlyphmoteError";
    this.diagnostics = diagnostics;
  }
}

export function formatDiagnostic(
  diagnostic: Diagnostic,
  sourceName?: string
): string {
  const location =
    diagnostic.line !== undefined
      ? `${sourceName ? `${sourceName}:` : ""}${diagnostic.line}:${diagnostic.column ?? 1}`
      : sourceName ?? "";
  const lines = [`error[${diagnostic.code}]: ${diagnostic.message}`];
  if (location) lines.push(`  --> ${location}`);
  if (diagnostic.hint) lines.push(`  hint: ${diagnostic.hint}`);
  return lines.join("\n");
}

export function fail(
  code: string,
  message: string,
  line?: number,
  column?: number,
  hint?: string
): never {
  const diagnostic: Diagnostic = { code, message };
  if (line !== undefined) diagnostic.line = line;
  if (column !== undefined) diagnostic.column = column;
  if (hint !== undefined) diagnostic.hint = hint;
  throw new GlyphmoteError([diagnostic]);
}

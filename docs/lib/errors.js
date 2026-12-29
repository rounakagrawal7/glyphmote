export class GlyphmoteError extends Error {
    diagnostics;
    constructor(diagnostics) {
        super(diagnostics.map((d) => formatDiagnostic(d)).join("\n"));
        this.name = "GlyphmoteError";
        this.diagnostics = diagnostics;
    }
}
export function formatDiagnostic(diagnostic, sourceName) {
    const location = diagnostic.line !== undefined
        ? `${sourceName ? `${sourceName}:` : ""}${diagnostic.line}:${diagnostic.column ?? 1}`
        : sourceName ?? "";
    const lines = [`error[${diagnostic.code}]: ${diagnostic.message}`];
    if (location)
        lines.push(`  --> ${location}`);
    if (diagnostic.hint)
        lines.push(`  hint: ${diagnostic.hint}`);
    return lines.join("\n");
}
export function fail(code, message, line, column, hint) {
    const diagnostic = { code, message };
    if (line !== undefined)
        diagnostic.line = line;
    if (column !== undefined)
        diagnostic.column = column;
    if (hint !== undefined)
        diagnostic.hint = hint;
    throw new GlyphmoteError([diagnostic]);
}

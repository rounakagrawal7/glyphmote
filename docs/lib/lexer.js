import { fail } from "./errors.js";
const NOTE_TOKEN_RE = /^[A-Ga-g][#b]?[0-9](?![A-Za-z0-9_-])/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]*/;
const NUMBER_RE = /^[0-9]+(?:\.[0-9]+)?/;
const FINGERPRINT_TOKEN_RE = /^sha256:[^\s{}]*/i;
const HEX6_RE = /^#[0-9a-fA-F]{6}(?![0-9a-fA-F])/;
const HEX3_RE = /^#[0-9a-fA-F]{3}(?![0-9a-fA-F])/;
const SIMPLE_ESCAPES = {
    '"': '"',
    "\\": "\\",
    n: "\n",
    r: "\r",
    t: "\t",
};
export function lex(source) {
    const tokens = [];
    let index = 0;
    let line = 1;
    let column = 1;
    const length = source.length;
    const push = (kind, value, atLine, atColumn) => {
        tokens.push({ kind, value, line: atLine, column: atColumn });
    };
    const advance = (count = 1) => {
        for (let i = 0; i < count && index < length; i++) {
            if (source[index] === "\n") {
                line += 1;
                column = 1;
            }
            else {
                column += 1;
            }
            index += 1;
        }
    };
    if (source.charCodeAt(0) === 0xfeff)
        advance();
    while (index < length) {
        const ch = source[index];
        const rest = source.slice(index);
        if (ch === " " || ch === "\t" || ch === "\r") {
            advance();
            continue;
        }
        if (ch === "\n") {
            push("NEWLINE", "\\n", line, column);
            advance();
            continue;
        }
        if (ch === "/" && source[index + 1] === "/") {
            while (index < length && source[index] !== "\n")
                advance();
            continue;
        }
        if (ch === "#") {
            const hexMatch = HEX6_RE.exec(rest) ?? HEX3_RE.exec(rest);
            if (hexMatch) {
                const token = hexMatch[0];
                push("HEX", token, line, column);
                advance(token.length);
                continue;
            }
            while (index < length && source[index] !== "\n")
                advance();
            continue;
        }
        if (ch === "{") {
            push("LBRACE", ch, line, column);
            advance();
            continue;
        }
        if (ch === "}") {
            push("RBRACE", ch, line, column);
            advance();
            continue;
        }
        if (ch === ":") {
            push("COLON", ch, line, column);
            advance();
            continue;
        }
        if (ch === "⟡") {
            push("GLYPH_MARK", ch, line, column);
            advance();
            continue;
        }
        if (ch === "⌁") {
            push("PULSE_MARK", ch, line, column);
            advance();
            continue;
        }
        if (ch === "—") {
            push("MEMORY_MARK", ch, line, column);
            advance();
            continue;
        }
        if (ch === '"') {
            const startLine = line;
            const startColumn = column;
            advance(); // opening quote
            let value = "";
            let closed = false;
            while (index < length) {
                const current = source[index];
                if (current === '"') {
                    advance();
                    closed = true;
                    break;
                }
                if (current === "\n") {
                    fail("GM001", "unterminated string literal", startLine, startColumn, "close the string with a double quote on the same line; use \\n for a line break");
                }
                if (current === "\\") {
                    const escapeLine = line;
                    const escapeColumn = column;
                    advance();
                    const escape = source[index];
                    if (escape === undefined) {
                        fail("GM001", "unterminated escape sequence in string", escapeLine, escapeColumn);
                    }
                    if (escape === "u") {
                        const hex = source.slice(index + 1, index + 5);
                        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
                            fail("GM001", "invalid unicode escape in string", escapeLine, escapeColumn, "use \\uXXXX with four hexadecimal digits");
                        }
                        value += String.fromCharCode(parseInt(hex, 16));
                        advance(5);
                        continue;
                    }
                    const mapped = SIMPLE_ESCAPES[escape];
                    if (mapped === undefined) {
                        fail("GM001", `unknown escape sequence \\${escape}`, escapeLine, escapeColumn, "supported escapes: \\\" \\\\ \\n \\r \\t \\uXXXX");
                    }
                    value += mapped;
                    advance();
                    continue;
                }
                value += current;
                advance();
            }
            if (!closed) {
                fail("GM001", "unterminated string literal", startLine, startColumn, "close the string with a double quote");
            }
            push("STRING", value, startLine, startColumn);
            continue;
        }
        const fingerprintMatch = FINGERPRINT_TOKEN_RE.exec(rest);
        if (fingerprintMatch) {
            const token = fingerprintMatch[0];
            push("FINGERPRINT", token, line, column);
            advance(token.length);
            continue;
        }
        const noteMatch = NOTE_TOKEN_RE.exec(rest);
        if (noteMatch) {
            const token = noteMatch[0];
            push("NOTE", token, line, column);
            advance(token.length);
            continue;
        }
        const identMatch = IDENT_RE.exec(rest);
        if (identMatch) {
            const token = identMatch[0];
            push("IDENT", token, line, column);
            advance(token.length);
            continue;
        }
        const numberMatch = NUMBER_RE.exec(rest);
        if (numberMatch) {
            const token = numberMatch[0];
            push("NUMBER", token, line, column);
            advance(token.length);
            continue;
        }
        fail("GM001", `unexpected character ${JSON.stringify(ch)}`, line, column, "expected a glyph declaration, field, string, number or comment");
    }
    push("EOF", "", line, column);
    return tokens;
}

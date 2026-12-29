import type { FieldKey, RawField, GlyphAst } from "./ast.js";
import { fail } from "./errors.js";
import { lex, type Token, type TokenKind } from "./lexer.js";
import { normaliseFrequencyHz, normaliseNote } from "./tones.js";

const FIELD_KEYS: readonly FieldKey[] = [
  "memory",
  "emotion",
  "colour",
  "tone",
  "intensity",
  "pulse",
  "reply",
];

function isFieldKey(value: string): value is FieldKey {
  return (FIELD_KEYS as readonly string[]).includes(value);
}

function describe(token: Token): string {
  switch (token.kind) {
    case "NEWLINE":
      return "newline";
    case "EOF":
      return "end of file";
    case "STRING":
      return "string";
    case "NUMBER":
      return `number '${token.value}'`;
    case "FINGERPRINT":
      return `fingerprint '${token.value}'`;
    case "IDENT":
      return `'${token.value}'`;
    default:
      return `'${token.value}'`;
  }
}

class Parser {
  private position = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    const index = Math.min(this.position + offset, this.tokens.length - 1);
    return this.tokens[index]!;
  }

  private next(): Token {
    const token = this.peek();
    if (this.position < this.tokens.length - 1) this.position += 1;
    return token;
  }

  private at(kind: TokenKind): boolean {
    return this.peek().kind === kind;
  }

  private skipNewlines(): void {
    while (this.at("NEWLINE")) this.next();
  }

  private expect(kind: TokenKind, expectation: string, hint?: string): Token {
    const token = this.peek();
    if (token.kind !== kind) {
      fail(
        "GM002",
        `expected ${expectation} — found ${describe(token)}`,
        token.line,
        token.column,
        hint
      );
    }
    return this.next();
  }

  parseProgram(): GlyphAst[] {
    const glyphs: GlyphAst[] = [];
    this.skipNewlines();
    while (!this.at("EOF")) {
      const token = this.peek();
      const isGlyphKeyword =
        token.kind === "GLYPH_MARK" ||
        (token.kind === "IDENT" && token.value.toLowerCase() === "glyph");
      if (!isGlyphKeyword) {
        fail(
          "GM002",
          `expected 'glyph' or '⟡' to start a declaration — found ${describe(token)}`,
          token.line,
          token.column,
          "example: glyph first-light { ... }"
        );
      }
      glyphs.push(this.parseGlyph());
      this.skipNewlines();
    }
    return glyphs;
  }

  private parseGlyph(): GlyphAst {
    const keyword = this.next();
    const nameToken = this.expect(
      "IDENT",
      "a glyph name after 'glyph'",
      "example: glyph first-light { ... }"
    );
    this.expect(
      "LBRACE",
      "'{' after the glyph name",
      `example: glyph ${nameToken.value} { ... }`
    );

    const fields: RawField[] = [];
    const seen = new Map<FieldKey, Token>();

    while (true) {
      this.skipNewlines();
      if (this.at("EOF")) {
        fail(
          "GM002",
          `expected '}' to close glyph '${nameToken.value}'`,
          keyword.line,
          keyword.column,
          "add a closing } on its own line"
        );
      }
      if (this.at("RBRACE")) {
        this.next();
        break;
      }

      const field = this.parseField();
      const previous = seen.get(field.key);
      if (previous) {
        fail(
          "GM004",
          `duplicate field '${field.key}'`,
          field.line,
          field.column,
          `already set on line ${previous.line}`
        );
      }
      seen.set(field.key, { kind: "IDENT", value: field.key, line: field.line, column: field.column });
      fields.push(field);
    }

    return {
      name: nameToken.value,
      line: keyword.line,
      column: keyword.column,
      fields,
    };
  }

  private parseField(): RawField {
    const keyToken = this.peek();
    let key: FieldKey;

    if (keyToken.kind === "IDENT") {
      const candidate = keyToken.value.toLowerCase();
      if (!isFieldKey(candidate)) {
        fail(
          "GM005",
          `unknown field '${keyToken.value}'`,
          keyToken.line,
          keyToken.column,
          "valid fields: memory, emotion, colour, tone, intensity, pulse, reply"
        );
      }
      key = candidate;
      this.next();
      this.expect(
        "COLON",
        `':' after '${key}'`,
        `example: ${key}: ...`
      );
    } else if (keyToken.kind === "MEMORY_MARK") {
      key = "memory";
      this.next();
      if (this.at("COLON")) this.next();
    } else if (keyToken.kind === "PULSE_MARK") {
      key = "pulse";
      this.next();
      if (this.at("COLON")) this.next();
    } else {
      fail(
        "GM002",
        `expected a field name — found ${describe(keyToken)}`,
        keyToken.line,
        keyToken.column,
        "use memory, emotion, colour, tone, intensity, pulse or reply"
      );
    }

    const valueToken = this.peek();
    let value: string | string[] | number;

    switch (key) {
      case "memory": {
        const stringToken = this.expect(
          "STRING",
          "a quoted memory string",
          'example: memory: "the morning you stayed"'
        );
        value = stringToken.value;
        break;
      }
      case "emotion": {
        if (this.at("IDENT") || this.at("STRING")) {
          value = this.next().value;
        } else {
          fail(
            "GM007",
            `emotion must be a word or quoted string — found ${describe(valueToken)}`,
            valueToken.line,
            valueToken.column,
            "example: emotion: warmth"
          );
        }
        break;
      }
      case "colour": {
        if (this.at("IDENT") || this.at("HEX")) {
          value = this.next().value;
        } else {
          fail(
            "GM007",
            `colour must be a palette name or hex value — found ${describe(valueToken)}`,
            valueToken.line,
            valueToken.column,
            "example: colour: amber or colour: #e8a33d"
          );
        }
        break;
      }
      case "tone": {
        value = this.parseToneList(keyToken);
        break;
      }
      case "intensity": {
        const numberToken = this.expect(
          "NUMBER",
          "a number between 0 and 1",
          "example: intensity: 0.62"
        );
        value = Number(numberToken.value);
        break;
      }
      case "pulse": {
        const pulseToken = this.expect(
          "IDENT",
          "a pulse value: still, slow, steady or quick",
          "example: pulse: slow"
        );
        value = pulseToken.value;
        break;
      }
      case "reply": {
        if (this.at("FINGERPRINT") || this.at("STRING")) {
          value = this.next().value;
        } else {
          fail(
            "GM007",
            `reply must be a sha256 fingerprint — found ${describe(valueToken)}`,
            valueToken.line,
            valueToken.column,
            "example: reply: sha256:<64 hex characters> (use the fingerprint of the glyph you are replying to)"
          );
        }
        break;
      }
    }

    const after = this.peek();
    if (after.kind === "NEWLINE") {
      this.next();
    } else if (after.kind !== "RBRACE" && after.kind !== "EOF") {
      fail(
        "GM002",
        `unexpected ${describe(after)} after ${key} value`,
        after.line,
        after.column,
        "each field must be on its own line; use // or # for comments"
      );
    }

    return { key, value, line: keyToken.line, column: keyToken.column };
  }

  private parseToneList(keyToken: Token): string[] {
    const tones: string[] = [];

    while (!this.at("NEWLINE") && !this.at("RBRACE") && !this.at("EOF")) {
      const token = this.peek();
      if (token.kind === "NOTE") {
        this.next();
        const normalised = normaliseNote(token.value);
        if (!normalised) {
          fail(
            "GM007",
            `note '${token.value}' is out of range`,
            token.line,
            token.column,
            "use notes from C0 to C9, e.g. C4, F#4, Bb3"
          );
        }
        tones.push(normalised);
        continue;
      }
      if (token.kind === "NUMBER") {
        this.next();
        const unit = this.peek();
        if (unit.kind !== "IDENT" || unit.value.toLowerCase() !== "hz") {
          fail(
            "GM007",
            `frequency '${token.value}' must be followed by Hz`,
            token.line,
            token.column,
            "example: 440Hz or 261.63Hz"
          );
        }
        this.next();
        const normalised = normaliseFrequencyHz(Number(token.value));
        if (!normalised) {
          fail(
            "GM007",
            `frequency '${token.value}Hz' is out of range`,
            token.line,
            token.column,
            "use a frequency between 16Hz and 20000Hz"
          );
        }
        tones.push(normalised);
        continue;
      }
      fail(
        "GM007",
        `invalid tone token ${describe(token)}`,
        token.line,
        token.column,
        "tones are notes (C4, F#4, Bb3) or frequencies (440Hz)"
      );
    }

    if (tones.length === 0) {
      fail(
        "GM007",
        "tone requires at least one note or frequency",
        keyToken.line,
        keyToken.column,
        "example: tone: C4 E4 G4"
      );
    }
    if (tones.length > 8) {
      fail(
        "GM007",
        "tone supports at most 8 notes or frequencies",
        keyToken.line,
        keyToken.column,
        "use 1–8 tones"
      );
    }

    return tones;
  }
}

export function parseSource(source: string): GlyphAst[] {
  return new Parser(lex(source)).parseProgram();
}

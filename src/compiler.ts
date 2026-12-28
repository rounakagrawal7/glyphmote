import { PALETTE_NAMES, resolveColour } from "./colours.js";
import { sha256Fingerprint } from "./canonical.js";
import { fail, GlyphmoteError, type Diagnostic } from "./errors.js";
import { parseSource } from "./parser.js";
import { FORMAT_NAME, LANGUAGE_VERSION } from "./version.js";

export const PULSES = ["still", "slow", "steady", "quick"] as const;
export type Pulse = (typeof PULSES)[number];

export interface Sigil {
  name: string;
  memory: string;
  emotion: string;
  colour: string;
  colourHex: string;
  tone: string[];
  intensity: number;
  pulse: Pulse;
  fingerprint: string;
}

export interface MoteDocument {
  format: typeof FORMAT_NAME;
  version: string;
  sigils: Sigil[];
}

const REQUIRED_FIELDS = [
  "memory",
  "emotion",
  "colour",
  "tone",
  "intensity",
] as const;

const MAX_MEMORY_LENGTH = 500;
const MAX_EMOTION_LENGTH = 80;
const MAX_NAME_LENGTH = 64;

function sigilContent(sigil: Omit<Sigil, "fingerprint">) {
  return {
    name: sigil.name,
    memory: sigil.memory,
    emotion: sigil.emotion,
    colour: sigil.colour,
    colourHex: sigil.colourHex,
    tone: sigil.tone,
    intensity: sigil.intensity,
    pulse: sigil.pulse,
  };
}

export function fingerprintSigil(sigil: Omit<Sigil, "fingerprint">): string {
  return sha256Fingerprint(sigilContent(sigil));
}

export function compile(source: string): MoteDocument {
  const declarations = parseSource(source);
  const diagnostics: Diagnostic[] = [];

  if (declarations.length === 0) {
    diagnostics.push({
      code: "GM008",
      message: "a Glyphmote file needs at least one sigil",
      line: 1,
      column: 1,
      hint: "example: sigil first-light { ... }",
    });
  }

  const seenNames = new Map<string, { line: number }>();
  const sigils: Sigil[] = [];

  for (const declaration of declarations) {
    const fields = new Map<string, { value: string | string[] | number; line: number; column: number }>();
    for (const field of declaration.fields) {
      fields.set(field.key, { value: field.value, line: field.line, column: field.column });
    }

    let sigilValid = true;
    const nameKey = declaration.name.toLowerCase();
    const previousName = seenNames.get(nameKey);
    if (previousName) {
      diagnostics.push({
        code: "GM003",
        message: `duplicate sigil name '${declaration.name}'`,
        line: declaration.line,
        column: declaration.column,
        hint: `a sigil with this name was already declared on line ${previousName.line}`,
      });
      sigilValid = false;
    } else {
      seenNames.set(nameKey, { line: declaration.line });
    }
    if (declaration.name.length > MAX_NAME_LENGTH) {
      diagnostics.push({
        code: "GM007",
        message: `sigil name must be ${MAX_NAME_LENGTH} characters or fewer`,
        line: declaration.line,
        column: declaration.column,
        hint: "use a short name like first-light",
      });
      sigilValid = false;
    }

    for (const required of REQUIRED_FIELDS) {
      if (!fields.has(required)) {
        diagnostics.push({
          code: "GM006",
          message: `missing required field '${required}'`,
          line: declaration.line,
          column: declaration.column,
          hint: "required fields: memory, emotion, colour, tone, intensity",
        });
        sigilValid = false;
      }
    }

    const memoryField = fields.get("memory");
    let memory = "";
    if (memoryField) {
      const value = memoryField.value;
      if (typeof value !== "string") {
        diagnostics.push({
          code: "GM007",
          message: "memory must be a string",
          line: memoryField.line,
          column: memoryField.column,
          hint: 'example: memory: "the morning you stayed"',
        });
        sigilValid = false;
      } else {
        const length = [...value].length;
        if (value.trim().length === 0) {
          diagnostics.push({
            code: "GM007",
            message: "memory cannot be empty",
            line: memoryField.line,
            column: memoryField.column,
            hint: "write a small, specific memory — one line is enough",
          });
          sigilValid = false;
        } else if (length > MAX_MEMORY_LENGTH) {
          diagnostics.push({
            code: "GM007",
            message: `memory is too long (${length} characters; maximum is ${MAX_MEMORY_LENGTH})`,
            line: memoryField.line,
            column: memoryField.column,
            hint: "keep the memory to one or two short sentences",
          });
          sigilValid = false;
        } else {
          memory = value;
        }
      }
    }

    const emotionField = fields.get("emotion");
    let emotion = "";
    if (emotionField) {
      const value = emotionField.value;
      if (typeof value !== "string") {
        diagnostics.push({
          code: "GM007",
          message: "emotion must be a word or quoted string",
          line: emotionField.line,
          column: emotionField.column,
          hint: "example: emotion: warmth",
        });
        sigilValid = false;
      } else {
        const trimmed = value.trim();
        if (trimmed.length === 0) {
          diagnostics.push({
            code: "GM007",
            message: "emotion cannot be empty",
            line: emotionField.line,
            column: emotionField.column,
            hint: "example: emotion: warmth",
          });
          sigilValid = false;
        } else if ([...trimmed].length > MAX_EMOTION_LENGTH) {
          diagnostics.push({
            code: "GM007",
            message: `emotion is too long (maximum is ${MAX_EMOTION_LENGTH} characters)`,
            line: emotionField.line,
            column: emotionField.column,
            hint: "use one or two words, e.g. warmth or quiet-joy",
          });
          sigilValid = false;
        } else {
          emotion = trimmed;
        }
      }
    }

    const colourField = fields.get("colour");
    let colour = "";
    let colourHex = "";
    if (colourField) {
      const value = colourField.value;
      if (typeof value !== "string") {
        diagnostics.push({
          code: "GM007",
          message: "colour must be a palette name or hex value",
          line: colourField.line,
          column: colourField.column,
          hint: "example: colour: amber or colour: #e8a33d",
        });
        sigilValid = false;
      } else {
        const resolved = resolveColour(value);
        if (!resolved) {
          diagnostics.push({
            code: "GM007",
            message: `unknown colour '${value}'`,
            line: colourField.line,
            column: colourField.column,
            hint: `use a palette name (${PALETTE_NAMES.join(", ")}) or hex like #e8a33d`,
          });
          sigilValid = false;
        } else {
          colour = resolved.colour;
          colourHex = resolved.colourHex;
        }
      }
    }

    const toneField = fields.get("tone");
    let tone: string[] = [];
    if (toneField) {
      if (!Array.isArray(toneField.value)) {
        diagnostics.push({
          code: "GM007",
          message: "tone must be a list of notes or frequencies",
          line: toneField.line,
          column: toneField.column,
          hint: "example: tone: C4 E4 G4",
        });
        sigilValid = false;
      } else {
        tone = [...toneField.value];
      }
    }

    const intensityField = fields.get("intensity");
    let intensity = 0;
    if (intensityField) {
      const value = intensityField.value;
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
        diagnostics.push({
          code: "GM007",
          message: `intensity must be between 0 and 1${typeof value === "number" ? ` — got ${value}` : ""}`,
          line: intensityField.line,
          column: intensityField.column,
          hint: "use a decimal between 0 and 1, e.g. 0.62",
        });
        sigilValid = false;
      } else {
        intensity = Math.round(value * 10000) / 10000;
      }
    }

    const pulseField = fields.get("pulse");
    let pulse: Pulse = "steady";
    if (pulseField) {
      const value = pulseField.value;
      if (typeof value !== "string" || !(PULSES as readonly string[]).includes(value.toLowerCase())) {
        diagnostics.push({
          code: "GM007",
          message: `unknown pulse '${String(value)}'`,
          line: pulseField.line,
          column: pulseField.column,
          hint: "valid pulses: still, slow, steady, quick",
        });
        sigilValid = false;
      } else {
        pulse = value.toLowerCase() as Pulse;
      }
    }

    if (sigilValid) {
      const content = {
        name: declaration.name,
        memory,
        emotion,
        colour,
        colourHex,
        tone,
        intensity,
        pulse,
      };
      sigils.push({ ...content, fingerprint: fingerprintSigil(content) });
    }
  }

  if (diagnostics.length > 0) {
    throw new GlyphmoteError(diagnostics);
  }

  return {
    format: FORMAT_NAME,
    version: LANGUAGE_VERSION,
    sigils,
  };
}

function documentFail(message: string, hint?: string): never {
  fail("GM009", message, undefined, undefined, hint);
}

export function parseDocument(input: string | unknown): MoteDocument {
  let value: unknown = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      documentFail("invalid JSON — could not parse canonical document", "pass a mote.json produced by `mote compile`");
    }
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    documentFail("canonical document must be a JSON object");
  }
  const doc = value as Record<string, unknown>;
  if (doc.format !== FORMAT_NAME) {
    documentFail(`canonical document format must be '${FORMAT_NAME}'`);
  }
  if (typeof doc.version !== "string") {
    documentFail("canonical document version must be a string");
  }
  if (doc.version !== LANGUAGE_VERSION) {
    documentFail(
      `unsupported Glyphmote version '${doc.version}'`,
      `this compiler supports ${LANGUAGE_VERSION}`
    );
  }
  if (!Array.isArray(doc.sigils) || doc.sigils.length === 0) {
    documentFail("canonical document must contain a non-empty 'sigils' array");
  }

  const sigils: Sigil[] = [];
  const seen = new Set<string>();
  doc.sigils.forEach((entry, index) => {
    const path = `sigils[${index}]`;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      documentFail(`${path} must be an object`);
    }
    const raw = entry as Record<string, unknown>;
    const readString = (key: string): string => {
      const v = raw[key];
      if (typeof v !== "string") documentFail(`${path}.${key} must be a string`);
      return v;
    };
    const name = readString("name");
    if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
      documentFail(`${path}.name must be 1–${MAX_NAME_LENGTH} characters`);
    }
    const nameKey = name.toLowerCase();
    if (seen.has(nameKey)) documentFail(`duplicate sigil name '${name}' in canonical document`);
    seen.add(nameKey);

    const memory = readString("memory");
    const emotion = readString("emotion").trim();
    const colourRaw = readString("colour");
    const colourHexRaw = readString("colourHex");
    const resolved = resolveColour(colourRaw);
    if (!resolved) documentFail(`${path}.colour '${colourRaw}' is not a known palette name or hex colour`);
    if (resolved.colourHex !== colourHexRaw.toLowerCase()) {
      documentFail(`${path}.colourHex does not match colour '${colourRaw}'`);
    }
    if (!Array.isArray(raw.tone) || raw.tone.length < 1 || raw.tone.length > 8) {
      documentFail(`${path}.tone must be an array of 1–8 notes or frequencies`);
    }
    const tone = raw.tone.map((item, toneIndex) => {
      if (typeof item !== "string") documentFail(`${path}.tone[${toneIndex}] must be a string`);
      return item;
    });
    const intensity = raw.intensity;
    if (typeof intensity !== "number" || !Number.isFinite(intensity) || intensity < 0 || intensity > 1) {
      documentFail(`${path}.intensity must be a number between 0 and 1`);
    }
    const pulseRaw = readString("pulse").toLowerCase();
    if (!(PULSES as readonly string[]).includes(pulseRaw)) {
      documentFail(`${path}.pulse must be one of: still, slow, steady, quick`);
    }
    const content = {
      name,
      memory,
      emotion,
      colour: resolved.colour,
      colourHex: resolved.colourHex,
      tone,
      intensity: Math.round(intensity * 10000) / 10000,
      pulse: pulseRaw as Pulse,
    };
    const expected = fingerprintSigil(content);
    const provided = raw.fingerprint;
    if (typeof provided !== "string") {
      documentFail(`${path}.fingerprint must be a string`);
    }
    if (provided !== expected) {
      documentFail(
        `${path}.fingerprint does not match its meaning`,
        "the canonical JSON may have been edited — recompile from the .mote source"
      );
    }
    sigils.push({ ...content, fingerprint: expected });
  });

  return {
    format: FORMAT_NAME,
    version: LANGUAGE_VERSION,
    sigils,
  };
}

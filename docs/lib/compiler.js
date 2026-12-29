import { PALETTE_NAMES, resolveColour } from "./colours.js";
import { sha256Fingerprint } from "./canonical.js";
import { fail, GlyphmoteError } from "./errors.js";
import { parseSource } from "./parser.js";
import { normaliseReply } from "./reply.js";
import { FORMAT_NAME, LANGUAGE_VERSION, SUPPORTED_LANGUAGE_VERSIONS } from "./version.js";
export const PULSES = ["still", "slow", "steady", "quick"];
const REQUIRED_FIELDS = [
    "memory",
    "emotion",
    "colour",
    "tone",
    "intensity",
];
const MAX_MEMORY_LENGTH = 500;
const MAX_EMOTION_LENGTH = 80;
const MAX_NAME_LENGTH = 64;
function glyphContent(glyph) {
    const content = {
        name: glyph.name,
        memory: glyph.memory,
        emotion: glyph.emotion,
        colour: glyph.colour,
        colourHex: glyph.colourHex,
        tone: glyph.tone,
        intensity: glyph.intensity,
        pulse: glyph.pulse,
    };
    if (glyph.reply !== undefined)
        content.reply = glyph.reply;
    return content;
}
export function fingerprintGlyph(glyph) {
    return sha256Fingerprint(glyphContent(glyph));
}
export function compile(source) {
    const declarations = parseSource(source);
    const diagnostics = [];
    if (declarations.length === 0) {
        diagnostics.push({
            code: "GM008",
            message: "a Glyphmote file needs at least one glyph",
            line: 1,
            column: 1,
            hint: "example: glyph first-light { ... }",
        });
    }
    const seenNames = new Map();
    const glyphs = [];
    for (const declaration of declarations) {
        const fields = new Map();
        for (const field of declaration.fields) {
            fields.set(field.key, { value: field.value, line: field.line, column: field.column });
        }
        let glyphValid = true;
        const nameKey = declaration.name.toLowerCase();
        const previousName = seenNames.get(nameKey);
        if (previousName) {
            diagnostics.push({
                code: "GM003",
                message: `duplicate glyph name '${declaration.name}'`,
                line: declaration.line,
                column: declaration.column,
                hint: `a glyph with this name was already declared on line ${previousName.line}`,
            });
            glyphValid = false;
        }
        else {
            seenNames.set(nameKey, { line: declaration.line });
        }
        if (declaration.name.length > MAX_NAME_LENGTH) {
            diagnostics.push({
                code: "GM007",
                message: `glyph name must be ${MAX_NAME_LENGTH} characters or fewer`,
                line: declaration.line,
                column: declaration.column,
                hint: "use a short name like first-light",
            });
            glyphValid = false;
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
                glyphValid = false;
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
                glyphValid = false;
            }
            else {
                const length = [...value].length;
                if (value.trim().length === 0) {
                    diagnostics.push({
                        code: "GM007",
                        message: "memory cannot be empty",
                        line: memoryField.line,
                        column: memoryField.column,
                        hint: "write a small, specific memory — one line is enough",
                    });
                    glyphValid = false;
                }
                else if (length > MAX_MEMORY_LENGTH) {
                    diagnostics.push({
                        code: "GM007",
                        message: `memory is too long (${length} characters; maximum is ${MAX_MEMORY_LENGTH})`,
                        line: memoryField.line,
                        column: memoryField.column,
                        hint: "keep the memory to one or two short sentences",
                    });
                    glyphValid = false;
                }
                else {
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
                glyphValid = false;
            }
            else {
                const trimmed = value.trim();
                if (trimmed.length === 0) {
                    diagnostics.push({
                        code: "GM007",
                        message: "emotion cannot be empty",
                        line: emotionField.line,
                        column: emotionField.column,
                        hint: "example: emotion: warmth",
                    });
                    glyphValid = false;
                }
                else if ([...trimmed].length > MAX_EMOTION_LENGTH) {
                    diagnostics.push({
                        code: "GM007",
                        message: `emotion is too long (maximum is ${MAX_EMOTION_LENGTH} characters)`,
                        line: emotionField.line,
                        column: emotionField.column,
                        hint: "use one or two words, e.g. warmth or quiet-joy",
                    });
                    glyphValid = false;
                }
                else {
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
                glyphValid = false;
            }
            else {
                const resolved = resolveColour(value);
                if (!resolved) {
                    diagnostics.push({
                        code: "GM007",
                        message: `unknown colour '${value}'`,
                        line: colourField.line,
                        column: colourField.column,
                        hint: `use a palette name (${PALETTE_NAMES.join(", ")}) or hex like #e8a33d`,
                    });
                    glyphValid = false;
                }
                else {
                    colour = resolved.colour;
                    colourHex = resolved.colourHex;
                }
            }
        }
        const toneField = fields.get("tone");
        let tone = [];
        if (toneField) {
            if (!Array.isArray(toneField.value)) {
                diagnostics.push({
                    code: "GM007",
                    message: "tone must be a list of notes or frequencies",
                    line: toneField.line,
                    column: toneField.column,
                    hint: "example: tone: C4 E4 G4",
                });
                glyphValid = false;
            }
            else {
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
                glyphValid = false;
            }
            else {
                intensity = Math.round(value * 10000) / 10000;
            }
        }
        const pulseField = fields.get("pulse");
        let pulse = "steady";
        if (pulseField) {
            const value = pulseField.value;
            if (typeof value !== "string" || !PULSES.includes(value.toLowerCase())) {
                diagnostics.push({
                    code: "GM007",
                    message: `unknown pulse '${String(value)}'`,
                    line: pulseField.line,
                    column: pulseField.column,
                    hint: "valid pulses: still, slow, steady, quick",
                });
                glyphValid = false;
            }
            else {
                pulse = value.toLowerCase();
            }
        }
        const replyField = fields.get("reply");
        let reply;
        if (replyField) {
            const value = replyField.value;
            if (typeof value !== "string") {
                diagnostics.push({
                    code: "GM007",
                    message: "reply must be a sha256 fingerprint",
                    line: replyField.line,
                    column: replyField.column,
                    hint: "example: reply: sha256:<64 hex characters>",
                });
                glyphValid = false;
            }
            else {
                const normalised = normaliseReply(value);
                if (!normalised) {
                    diagnostics.push({
                        code: "GM007",
                        message: `invalid reply fingerprint '${value}'`,
                        line: replyField.line,
                        column: replyField.column,
                        hint: "use a full sha256 fingerprint from another glyph's mote.json: reply: sha256:<64 hex characters>",
                    });
                    glyphValid = false;
                }
                else {
                    reply = normalised;
                }
            }
        }
        if (glyphValid) {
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
            if (reply !== undefined)
                content.reply = reply;
            glyphs.push({ ...content, fingerprint: fingerprintGlyph(content) });
        }
    }
    if (diagnostics.length > 0) {
        throw new GlyphmoteError(diagnostics);
    }
    return {
        format: FORMAT_NAME,
        version: LANGUAGE_VERSION,
        glyphs,
    };
}
function documentFail(message, hint) {
    fail("GM009", message, undefined, undefined, hint);
}
export function parseDocument(input) {
    let value = input;
    if (typeof input === "string") {
        try {
            value = JSON.parse(input);
        }
        catch {
            documentFail("invalid JSON — could not parse canonical document", "pass a mote.json produced by `mote compile`");
        }
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
        documentFail("canonical document must be a JSON object");
    }
    const doc = value;
    if (doc.format !== FORMAT_NAME) {
        documentFail(`canonical document format must be '${FORMAT_NAME}'`);
    }
    if (typeof doc.version !== "string") {
        documentFail("canonical document version must be a string");
    }
    if (!SUPPORTED_LANGUAGE_VERSIONS.includes(doc.version)) {
        documentFail(`unsupported Glyphmote version '${doc.version}'`, `this compiler supports ${SUPPORTED_LANGUAGE_VERSIONS.join(" and ")}`);
    }
    const documentVersion = doc.version;
    if (!Array.isArray(doc.glyphs) || doc.glyphs.length === 0) {
        documentFail("canonical document must contain a non-empty 'glyphs' array");
    }
    const glyphs = [];
    const seen = new Set();
    doc.glyphs.forEach((entry, index) => {
        const path = `glyphs[${index}]`;
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
            documentFail(`${path} must be an object`);
        }
        const raw = entry;
        const readString = (key) => {
            const v = raw[key];
            if (typeof v !== "string")
                documentFail(`${path}.${key} must be a string`);
            return v;
        };
        const name = readString("name");
        if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
            documentFail(`${path}.name must be 1–${MAX_NAME_LENGTH} characters`);
        }
        const nameKey = name.toLowerCase();
        if (seen.has(nameKey))
            documentFail(`duplicate glyph name '${name}' in canonical document`);
        seen.add(nameKey);
        const memory = readString("memory");
        const emotion = readString("emotion").trim();
        const colourRaw = readString("colour");
        const colourHexRaw = readString("colourHex");
        const resolved = resolveColour(colourRaw);
        if (!resolved)
            documentFail(`${path}.colour '${colourRaw}' is not a known palette name or hex colour`);
        if (resolved.colourHex !== colourHexRaw.toLowerCase()) {
            documentFail(`${path}.colourHex does not match colour '${colourRaw}'`);
        }
        if (!Array.isArray(raw.tone) || raw.tone.length < 1 || raw.tone.length > 8) {
            documentFail(`${path}.tone must be an array of 1–8 notes or frequencies`);
        }
        const tone = raw.tone.map((item, toneIndex) => {
            if (typeof item !== "string")
                documentFail(`${path}.tone[${toneIndex}] must be a string`);
            return item;
        });
        const intensity = raw.intensity;
        if (typeof intensity !== "number" || !Number.isFinite(intensity) || intensity < 0 || intensity > 1) {
            documentFail(`${path}.intensity must be a number between 0 and 1`);
        }
        const pulseRaw = readString("pulse").toLowerCase();
        if (!PULSES.includes(pulseRaw)) {
            documentFail(`${path}.pulse must be one of: still, slow, steady, quick`);
        }
        let reply;
        if (raw.reply !== undefined) {
            if (documentVersion === "0.1.0") {
                documentFail(`${path}.reply is only supported in Glyphmote canonical version 0.2.0`);
            }
            if (typeof raw.reply !== "string") {
                documentFail(`${path}.reply must be a string`);
            }
            const normalised = normaliseReply(raw.reply);
            if (!normalised) {
                documentFail(`${path}.reply must be a sha256 fingerprint`);
            }
            reply = normalised;
        }
        const content = {
            name,
            memory,
            emotion,
            colour: resolved.colour,
            colourHex: resolved.colourHex,
            tone,
            intensity: Math.round(intensity * 10000) / 10000,
            pulse: pulseRaw,
        };
        if (reply !== undefined)
            content.reply = reply;
        const expected = fingerprintGlyph(content);
        const provided = raw.fingerprint;
        if (typeof provided !== "string") {
            documentFail(`${path}.fingerprint must be a string`);
        }
        if (provided !== expected) {
            documentFail(`${path}.fingerprint does not match its meaning`, "the canonical JSON may have been edited — recompile from the .mote source");
        }
        glyphs.push({ ...content, fingerprint: expected });
    });
    return {
        format: FORMAT_NAME,
        version: documentVersion,
        glyphs,
    };
}

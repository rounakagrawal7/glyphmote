import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compile,
  GlyphmoteError,
  LANGUAGE_VERSION,
  parseDocument,
  type MoteDocument,
} from "../src/index.js";

const FIRST_LIGHT = `sigil first-light {
  memory: "the morning you stayed"
  emotion: warmth
  colour: amber
  tone: C4 E4 G4
  intensity: 0.62
  pulse: slow
}
`;

function expectError(source: string): GlyphmoteError {
  try {
    compile(source);
  } catch (error) {
    assert.ok(error instanceof GlyphmoteError, `expected GlyphmoteError, got ${String(error)}`);
    return error;
  }
  assert.fail("expected compile to throw");
}

function codes(error: GlyphmoteError): string[] {
  return error.diagnostics.map((diagnostic) => diagnostic.code);
}

test("compiles canonical ASCII syntax into a deterministic document", () => {
  const document = compile(FIRST_LIGHT);
  assert.equal(document.format, "glyphmote");
  assert.equal(document.version, LANGUAGE_VERSION);
  assert.equal(document.sigils.length, 1);
  const sigil = document.sigils[0]!;
  assert.equal(sigil.name, "first-light");
  assert.equal(sigil.memory, "the morning you stayed");
  assert.equal(sigil.emotion, "warmth");
  assert.equal(sigil.colour, "amber");
  assert.equal(sigil.colourHex, "#e8a33d");
  assert.deepEqual(sigil.tone, ["C4", "E4", "G4"]);
  assert.equal(sigil.intensity, 0.62);
  assert.equal(sigil.pulse, "slow");
  assert.match(sigil.fingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(compile(FIRST_LIGHT), document);
});

test("glyph sugar ⟡ ⌁ — is equivalent to the ASCII keywords", () => {
  const ascii = compile(`sigil quiet-ember {
  memory: "the ember still glowing after everyone left"
  emotion: hope
  colour: ember
  tone: E4 G#4 B4
  intensity: 0.7
  pulse: steady
}
`);
  const sugar = compile(`⟡ quiet-ember {
  — "the ember still glowing after everyone left"
  emotion: hope
  colour: ember
  tone: E4 G#4 B4
  intensity: 0.7
  ⌁ steady
}
`);
  assert.deepEqual(sugar, ascii);
});

test("field order does not affect canonical output or fingerprint", () => {
  const a = compile(`sigil order-test {
  memory: "same memory"
  emotion: calm
  colour: teal
  tone: A3 C4 E4
  intensity: 0.4
  pulse: still
}
`);
  const b = compile(`sigil order-test {
  pulse: still
  intensity: 0.40
  tone: A3 C4 E4
  colour: teal
  emotion: calm
  memory: "same memory"
}
`);
  assert.deepEqual(a, b);
});

test("defaults pulse to steady, expands short hex, and normalises frequency tones", () => {
  const document = compile(`sigil normalise {
  memory: "a normal form"
  emotion: "quiet joy"
  colour: #AbC
  tone: 440.0 Hz 261.626Hz
  intensity: 0.123456
}
`);
  const sigil = document.sigils[0]!;
  assert.equal(sigil.pulse, "steady");
  assert.equal(sigil.colour, "#aabbcc");
  assert.equal(sigil.colourHex, "#aabbcc");
  assert.equal(sigil.emotion, "quiet joy");
  assert.deepEqual(sigil.tone, ["440Hz", "261.626Hz"]);
  assert.equal(sigil.intensity, 0.1235);
});

test("multiple sigils, comments, and escapes are supported", () => {
  const document = compile(`// leading comment
# another comment style
sigil one {
  memory: "line one\\nline two \\"quoted\\""
  emotion: wonder
  colour: #ff00aa // trailing comment
  tone: C4
  intensity: 0
}
sigil two {
  memory: "\\u2735 star"
  emotion: playful
  colour: coral
  tone: 100Hz
  intensity: 1
  pulse: quick
}
`);
  assert.equal(document.sigils.length, 2);
  assert.equal(document.sigils[0]!.memory, 'line one\nline two "quoted"');
  assert.equal(document.sigils[0]!.colour, "#ff00aa");
  assert.equal(document.sigils[0]!.intensity, 0);
  assert.equal(document.sigils[1]!.memory, "✵ star");
  assert.equal(document.sigils[1]!.pulse, "quick");
});

test("fingerprint changes when meaning changes", () => {
  const a = compile(FIRST_LIGHT).sigils[0]!;
  const b = compile(FIRST_LIGHT.replace("the morning you stayed", "the morning you left")).sigils[0]!;
  assert.notEqual(a.fingerprint, b.fingerprint);
});

test("canonical document round-trips through parseDocument", () => {
  const document = compile(FIRST_LIGHT);
  const parsed = parseDocument(JSON.stringify(document));
  assert.deepEqual(parsed, document);
  const doc = JSON.parse(JSON.stringify(document)) as MoteDocument;
  doc.sigils[0]!.memory = "tampered";
  assert.throws(() => parseDocument(doc), (error: unknown) => {
    assert.ok(error instanceof GlyphmoteError);
    assert.deepEqual(codes(error), ["GM009"]);
    return true;
  });
});

test("missing required fields produce GM006 diagnostics", () => {
  const error = expectError(`sigil incomplete {
  memory: "only one field"
}
`);
  assert.ok(codes(error).every((code) => code === "GM006"));
  assert.equal(error.diagnostics.length, 4);
  assert.ok(error.diagnostics.some((diagnostic) => diagnostic.message.includes("emotion")));
});

test("invalid field values produce helpful GM007 diagnostics", () => {
  const intensity = expectError(FIRST_LIGHT.replace("intensity: 0.62", "intensity: 1.4"));
  assert.deepEqual(codes(intensity), ["GM007"]);
  assert.match(intensity.diagnostics[0]!.message, /intensity must be between 0 and 1/);

  const unknownColour = expectError(FIRST_LIGHT.replace("colour: amber", "colour: neon-pink"));
  assert.deepEqual(codes(unknownColour), ["GM007"]);
  assert.match(unknownColour.diagnostics[0]!.message, /unknown colour/);

  const badPulse = expectError(FIRST_LIGHT.replace("pulse: slow", "pulse: frantic"));
  assert.deepEqual(codes(badPulse), ["GM007"]);
  assert.match(badPulse.diagnostics[0]!.message, /unknown pulse/);

  const badTone = expectError(FIRST_LIGHT.replace("tone: C4 E4 G4", "tone: C4 X4 G4"));
  assert.deepEqual(codes(badTone), ["GM007"]);

  const badFrequency = expectError(FIRST_LIGHT.replace("tone: C4 E4 G4", "tone: 99999Hz"));
  assert.deepEqual(codes(badFrequency), ["GM007"]);

  const emptyMemory = expectError(FIRST_LIGHT.replace("the morning you stayed", "   "));
  assert.deepEqual(codes(emptyMemory), ["GM007"]);

  const longMemory = expectError(FIRST_LIGHT.replace("the morning you stayed", "x".repeat(501)));
  assert.deepEqual(codes(longMemory), ["GM007"]);
});

test("structural errors have distinct diagnostic codes", () => {
  const duplicateField = expectError(`sigil dup {
  memory: "a"
  memory: "b"
  emotion: calm
  colour: teal
  tone: C4
  intensity: 0.5
}
`);
  assert.deepEqual(codes(duplicateField), ["GM004"]);

  const unknownField = expectError(FIRST_LIGHT.replace("pulse: slow", "mood: slow"));
  assert.deepEqual(codes(unknownField), ["GM005"]);

  const duplicateName = expectError(`${FIRST_LIGHT}\n${FIRST_LIGHT.replace("first-light", "First-Light")}`);
  assert.deepEqual(codes(duplicateName), ["GM003"]);

  const empty = expectError("// only comments here\n");
  assert.deepEqual(codes(empty), ["GM008"]);

  const syntax = expectError('sigil broken {\n  memory "missing colon"\n}\n');
  assert.deepEqual(codes(syntax), ["GM002"]);

  const unterminated = expectError('sigil broken {\n  memory: "oops\n');
  assert.deepEqual(codes(unterminated), ["GM001"]);
});

test("every shipped example compiles", () => {
  const examplesDir = join(process.cwd(), "examples");
  const files = readdirSync(examplesDir).filter((file) => file.endsWith(".mote"));
  assert.ok(files.length >= 8);
  for (const file of files) {
    const source = readFileSync(join(examplesDir, file), "utf8");
    const document = compile(source);
    assert.ok(document.sigils.length >= 1, `${file} should have at least one sigil`);
  }
});

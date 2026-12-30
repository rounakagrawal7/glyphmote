import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  compile,
  GlyphmoteError,
  LANGUAGE_VERSION,
  parseDocument,
  sha256Hex,
  verifyThread,
  type MoteDocument,
} from "../src/index.js";

const FIRST_LIGHT = `glyph first-light {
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
  assert.equal(document.glyphs.length, 1);
  const glyph = document.glyphs[0]!;
  assert.equal(glyph.name, "first-light");
  assert.equal(glyph.memory, "the morning you stayed");
  assert.equal(glyph.emotion, "warmth");
  assert.equal(glyph.colour, "amber");
  assert.equal(glyph.colourHex, "#e8a33d");
  assert.deepEqual(glyph.tone, ["C4", "E4", "G4"]);
  assert.equal(glyph.intensity, 0.62);
  assert.equal(glyph.pulse, "slow");
  assert.match(glyph.fingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(compile(FIRST_LIGHT), document);
});

test("glyph sugar ⟡ ⌁ — is equivalent to the ASCII keywords", () => {
  const ascii = compile(`glyph quiet-ember {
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
  const a = compile(`glyph order-test {
  memory: "same memory"
  emotion: calm
  colour: teal
  tone: A3 C4 E4
  intensity: 0.4
  pulse: still
}
`);
  const b = compile(`glyph order-test {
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
  const document = compile(`glyph normalise {
  memory: "a normal form"
  emotion: "quiet joy"
  colour: #AbC
  tone: 440.0 Hz 261.626Hz
  intensity: 0.123456
}
`);
  const glyph = document.glyphs[0]!;
  assert.equal(glyph.pulse, "steady");
  assert.equal(glyph.colour, "#aabbcc");
  assert.equal(glyph.colourHex, "#aabbcc");
  assert.equal(glyph.emotion, "quiet joy");
  assert.deepEqual(glyph.tone, ["440Hz", "261.626Hz"]);
  assert.equal(glyph.intensity, 0.1235);
});

test("multiple glyphs, comments, and escapes are supported", () => {
  const document = compile(`// leading comment
# another comment style
glyph one {
  memory: "line one\\nline two \\"quoted\\""
  emotion: wonder
  colour: #ff00aa // trailing comment
  tone: C4
  intensity: 0
}
glyph two {
  memory: "\\u2735 star"
  emotion: playful
  colour: coral
  tone: 100Hz
  intensity: 1
  pulse: quick
}
`);
  assert.equal(document.glyphs.length, 2);
  assert.equal(document.glyphs[0]!.memory, 'line one\nline two "quoted"');
  assert.equal(document.glyphs[0]!.colour, "#ff00aa");
  assert.equal(document.glyphs[0]!.intensity, 0);
  assert.equal(document.glyphs[1]!.memory, "✵ star");
  assert.equal(document.glyphs[1]!.pulse, "quick");
});

test("sha256Hex is a standards-compliant, UTF-8-safe SHA-256", () => {
  assert.equal(
    sha256Hex(""),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
  );
  assert.equal(
    sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  );
  assert.equal(
    sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
    "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
  );
  const samples = ["⟡", "—", "warmth", "a".repeat(55), "a".repeat(56), "a".repeat(64), "a".repeat(1000), "the morning you stayed 🌅"];
  for (const sample of samples) {
    const expected = createHash("sha256").update(sample, "utf8").digest("hex");
    assert.equal(sha256Hex(sample), expected, `SHA-256 mismatch for sample of length ${sample.length}`);
  }
  assert.equal(
    compile(FIRST_LIGHT).glyphs[0]!.fingerprint,
    "sha256:43be5db5af0d1127d1f60169f8f11b13342e4a21fe316be17ff05a1cf159e9df"
  );
});

function replySource(parentFingerprint: string, quote = false): string {
  const value = quote ? `"${parentFingerprint.toUpperCase()}"` : parentFingerprint;
  return `glyph first-reply {
  memory: "the morning you stayed, remembered again"
  emotion: warmth
  colour: dawn
  tone: C4 E4 G4 C5
  intensity: 0.7
  pulse: steady
  reply: ${value}
}
`;
}

const FIRST_LIGHT_REPLY_BASE = `glyph first-reply {
  memory: "the morning you stayed, remembered again"
  emotion: warmth
  colour: dawn
  tone: C4 E4 G4 C5
  intensity: 0.7
  pulse: steady
}
`;

test("reply links to a parent fingerprint and is part of the fingerprint", () => {
  const parent = compile(FIRST_LIGHT).glyphs[0]!;
  const replyDocument = compile(replySource(parent.fingerprint));
  assert.equal(replyDocument.version, LANGUAGE_VERSION);
  const reply = replyDocument.glyphs[0]!;
  assert.equal(reply.reply, parent.fingerprint);
  assert.deepEqual(Object.keys(reply), [
    "name",
    "memory",
    "emotion",
    "colour",
    "colourHex",
    "tone",
    "intensity",
    "pulse",
    "reply",
    "fingerprint",
  ]);
  assert.notEqual(reply.fingerprint, compile(FIRST_LIGHT_REPLY_BASE).glyphs[0]!.fingerprint);
  assert.deepEqual(parseDocument(JSON.stringify(replyDocument)), replyDocument);

  const quoted = compile(replySource(parent.fingerprint, true));
  assert.equal(quoted.glyphs[0]!.reply, parent.fingerprint);
  assert.equal(quoted.glyphs[0]!.fingerprint, reply.fingerprint);
});

test("invalid reply values produce GM007 diagnostics", () => {
  const parent = compile(FIRST_LIGHT).glyphs[0]!;
  const badFingerprint = expectError(
    FIRST_LIGHT.replace("  pulse: slow\n}", `  pulse: slow\n  reply: sha256:abc\n}`)
  );
  assert.deepEqual(codes(badFingerprint), ["GM007"]);
  assert.match(badFingerprint.diagnostics[0]!.message, /invalid reply fingerprint/);

  const notAFingerprint = expectError(
    FIRST_LIGHT.replace("  pulse: slow\n}", "  pulse: slow\n  reply: not-a-fingerprint\n}")
  );
  assert.deepEqual(codes(notAFingerprint), ["GM007"]);

  const duplicate = expectError(
    FIRST_LIGHT.replace(
      "  pulse: slow\n}",
      `  pulse: slow\n  reply: ${parent.fingerprint}\n  reply: ${parent.fingerprint}\n}`
    )
  );
  assert.deepEqual(codes(duplicate), ["GM004"]);
});

test("canonical 0.1.0 documents remain readable; reply requires 0.2.0", () => {
  const parent = compile(FIRST_LIGHT).glyphs[0]!;
  const oldDocument = { format: "glyphmote", version: "0.1.0", glyphs: [parent] };
  const parsed = parseDocument(JSON.stringify(oldDocument));
  assert.equal(parsed.version, "0.1.0");
  assert.deepEqual(parsed.glyphs, [parent]);

  const reply = compile(replySource(parent.fingerprint)).glyphs[0]!;
  const oldWithReply = { format: "glyphmote", version: "0.1.0", glyphs: [reply] };
  assert.throws(() => parseDocument(JSON.stringify(oldWithReply)), (error: unknown) => {
    assert.ok(error instanceof GlyphmoteError);
    assert.deepEqual(codes(error), ["GM009"]);
    assert.match(error.diagnostics[0]!.message, /reply is only supported/);
    return true;
  });

  const tampered = JSON.parse(JSON.stringify(compile(replySource(parent.fingerprint)))) as MoteDocument;
  tampered.glyphs[0]!.reply = `sha256:${"0".repeat(64)}`;
  assert.throws(() => parseDocument(tampered), (error: unknown) => {
    assert.ok(error instanceof GlyphmoteError);
    assert.deepEqual(codes(error), ["GM009"]);
    return true;
  });
});

test("shipped exchange and reply-thread examples verify as threads", () => {
  const readExample = (file: string) =>
    compile(readFileSync(join(process.cwd(), "examples", file), "utf8"));
  const exchange = verifyThread([
    readExample("gemma-winter-debut.mote"),
    readExample("quiet-before-launch.mote"),
    readExample("gemma-awakening-echo.mote"),
  ]);
  assert.equal(exchange.glyphs, 3);
  assert.equal(exchange.links.length, 2);
  assert.equal(exchange.missing.length, 0);
  assert.equal(exchange.links[0]!.glyph, "quiet-before-launch");
  assert.equal(exchange.links[0]!.parent, "winter-debut");
  assert.equal(exchange.links[1]!.glyph, "awakening-echo");
  assert.equal(exchange.links[1]!.parent, "quiet-before-launch");

  const thread = verifyThread([readExample("reply-thread.mote")]);
  assert.equal(thread.glyphs, 2);
  assert.equal(thread.links.length, 1);
  assert.equal(thread.links[0]!.parent, "thread-root");
  assert.equal(thread.missing.length, 0);
});

test("verifyThread resolves reply links and reports missing parents", () => {
  const parentDocument = compile(FIRST_LIGHT);
  const parent = parentDocument.glyphs[0]!;
  const replyDocument = compile(replySource(parent.fingerprint));
  const reply = replyDocument.glyphs[0]!;

  const complete = verifyThread([parentDocument, replyDocument]);
  assert.equal(complete.glyphs, 2);
  assert.equal(complete.links.length, 1);
  assert.equal(complete.links[0]!.parent, "first-light");
  assert.equal(complete.links[0]!.glyph, "first-reply");
  assert.equal(complete.missing.length, 0);
  assert.deepEqual(complete.roots, [{ name: "first-light", fingerprint: parent.fingerprint }]);

  const missing = verifyThread([replyDocument]);
  assert.equal(missing.missing.length, 1);
  assert.equal(missing.missing[0]!.parent, null);
  assert.equal(missing.missing[0]!.reply, parent.fingerprint);
  assert.notEqual(reply.fingerprint, parent.fingerprint);
});

test("fingerprint changes when meaning changes", () => {
  const a = compile(FIRST_LIGHT).glyphs[0]!;
  const b = compile(FIRST_LIGHT.replace("the morning you stayed", "the morning you left")).glyphs[0]!;
  assert.notEqual(a.fingerprint, b.fingerprint);
});

test("canonical document round-trips through parseDocument", () => {
  const document = compile(FIRST_LIGHT);
  const parsed = parseDocument(JSON.stringify(document));
  assert.deepEqual(parsed, document);
  const doc = JSON.parse(JSON.stringify(document)) as MoteDocument;
  doc.glyphs[0]!.memory = "tampered";
  assert.throws(() => parseDocument(doc), (error: unknown) => {
    assert.ok(error instanceof GlyphmoteError);
    assert.deepEqual(codes(error), ["GM009"]);
    return true;
  });
});

test("missing required fields produce GM006 diagnostics", () => {
  const error = expectError(`glyph incomplete {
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
  const duplicateField = expectError(`glyph dup {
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

  const syntax = expectError('glyph broken {\n  memory "missing colon"\n}\n');
  assert.deepEqual(codes(syntax), ["GM002"]);

  const unterminated = expectError('glyph broken {\n  memory: "oops\n');
  assert.deepEqual(codes(unterminated), ["GM001"]);
});

test("skills/glyphmote/SKILL.md stays in sync with skill.md", () => {
  const normalise = (path: string) => readFileSync(path, "utf8").replace(/\r\n?/g, "\n");
  const rootSkill = normalise(join(process.cwd(), "skill.md"));
  const discoverableSkill = normalise(join(process.cwd(), "skills", "glyphmote", "SKILL.md"));
  assert.equal(discoverableSkill, rootSkill);
  assert.match(rootSkill, /^---\nname: glyphmote\n/);
});

test("every shipped example compiles", () => {
  const examplesDir = join(process.cwd(), "examples");
  const files = readdirSync(examplesDir).filter((file) => file.endsWith(".mote"));
  assert.ok(files.length >= 8);
  for (const file of files) {
    const source = readFileSync(join(examplesDir, file), "utf8");
    const document = compile(source);
    assert.ok(document.glyphs.length >= 1, `${file} should have at least one glyph`);
  }
});

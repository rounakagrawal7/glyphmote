import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSoundSpec,
  compile,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  SAMPLE_RATE,
  toneFrequency,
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

const SPARK = `glyph spark {
  memory: "the laugh that escaped before the joke ended"
  emotion: playful
  colour: coral
  tone: G4 B4 D5 G5
  intensity: 0.84
  pulse: quick
}
`;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

test("renderGlyph produces a deterministic, complete SVG", () => {
  const glyph = compile(FIRST_LIGHT).glyphs[0]!;
  const svg = renderGlyph(glyph);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.trimEnd().endsWith("</svg>"));
  assert.match(svg, /Glyphmote glyph: first-light/);
  assert.match(svg, /#e8a33d/);
  assert.match(svg, new RegExp(glyph.fingerprint.replace(":", ":")));
  assert.ok(!svg.includes("NaN"));
  assert.ok(!svg.includes("undefined"));
  assert.equal(renderGlyph(glyph), svg);
});

test("different signals produce different glyphs", () => {
  const first = compile(FIRST_LIGHT).glyphs[0]!;
  const spark = compile(SPARK).glyphs[0]!;
  const calm = compile(FIRST_LIGHT.replace("pulse: slow", "pulse: still").replace("0.62", "0.3")).glyphs[0]!;
  assert.notEqual(renderGlyph(first), renderGlyph(spark));
  assert.notEqual(renderGlyph(first), renderGlyph(calm));
});

test("glyph and sound render identically from canonical JSON round-trip", () => {
  const document = compile(FIRST_LIGHT);
  const restored = parseDocument(JSON.stringify(document));
  const original = document.glyphs[0]!;
  const copy = restored.glyphs[0]!;
  assert.equal(renderGlyph(copy), renderGlyph(original));
  assert.deepEqual(renderSoundWav(copy), renderSoundWav(original));
  assert.deepEqual(buildSoundSpec(copy), buildSoundSpec(original));
});

function centsBetween(a: number, b: number): number {
  return 1200 * Math.log2(a / b);
}

test("buildSoundSpec maps notes and pulse to a WebAudio-friendly recipe", () => {
  const glyph = compile(FIRST_LIGHT).glyphs[0]!;
  const spec = buildSoundSpec(glyph);
  assert.equal(spec.format, "glyphmote-sound");
  assert.equal(spec.glyph, "first-light");
  assert.equal(spec.fingerprint, glyph.fingerprint);
  assert.equal(spec.sampleRate, SAMPLE_RATE);
  assert.equal(spec.bpm, 72);
  assert.equal(spec.pulse, "slow");
  assert.equal(spec.voices.length, 3);

  const notes = ["C4", "E4", "G4"];
  for (let index = 0; index < notes.length; index++) {
    const voice = spec.voices[index]!;
    const offset = centsBetween(voice.frequency, toneFrequency(notes[index]!));
    assert.ok(Math.abs(offset) <= 6.01, `voice ${index} is within 6 cents, got ${offset}`);
    assert.ok(voice.detuneCents >= -6 && voice.detuneCents <= 6);
    assert.ok(Math.abs(offset - voice.detuneCents) < 0.02);
    assert.equal(voice.harmonics[0]!.multiple, 1);
    assert.equal(voice.harmonics[0]!.gain, 1);
    assert.ok(voice.harmonics[1]!.gain >= 0.2 && voice.harmonics[1]!.gain <= 0.32);
    assert.ok(voice.harmonics[2]!.gain >= 0.06 && voice.harmonics[2]!.gain <= 0.16);
  }
  assert.ok(spec.voices[1]!.startSeconds > spec.voices[0]!.startSeconds);
  assert.ok(spec.durationSeconds > 1);
  assert.ok(spec.masterGain >= 0 && spec.masterGain <= 1);

  const quick = buildSoundSpec(compile(SPARK).glyphs[0]!);
  assert.equal(quick.bpm, 132);
  assert.equal(quick.voices.length, 4);
});

test("sound is fingerprint-sensitive — same notes, different memory gives a unique voice", () => {
  const first = compile(FIRST_LIGHT).glyphs[0]!;
  const other = compile(
    FIRST_LIGHT.replace("the morning you stayed", "the evening you left")
  ).glyphs[0]!;
  const specA = buildSoundSpec(first);
  const specB = buildSoundSpec(other);
  assert.notEqual(specA.fingerprint, specB.fingerprint);
  assert.notDeepEqual(specA.voices, specB.voices);
  assert.notDeepEqual(renderSoundWav(first), renderSoundWav(other));
});

test("renderSoundWav produces deterministic 16-bit mono PCM WAV", () => {
  const glyph = compile(FIRST_LIGHT).glyphs[0]!;
  const wav = renderSoundWav(glyph);
  assert.ok(wav instanceof Uint8Array);
  assert.ok(wav.length > 44);
  assert.equal(ascii(wav, 0, 4), "RIFF");
  assert.equal(ascii(wav, 8, 4), "WAVE");
  assert.equal(ascii(wav, 12, 4), "fmt ");
  assert.equal(ascii(wav, 36, 4), "data");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint32(4, true), wav.length - 8);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), SAMPLE_RATE);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), wav.length - 44);
  assert.deepEqual(renderSoundWav(glyph), wav);
});

test("different pulses and tones produce different audio", () => {
  const slow = renderSoundWav(compile(FIRST_LIGHT).glyphs[0]!);
  const quick = renderSoundWav(compile(SPARK).glyphs[0]!);
  assert.notDeepEqual(slow, quick);
  const still = renderSoundWav(
    compile(FIRST_LIGHT.replace("pulse: slow", "pulse: still")).glyphs[0]!
  );
  assert.notDeepEqual(still, slow);
});

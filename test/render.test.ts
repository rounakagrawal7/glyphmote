import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSoundSpec,
  compile,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  SAMPLE_RATE,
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

const SPARK = `sigil spark {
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
  const sigil = compile(FIRST_LIGHT).sigils[0]!;
  const svg = renderGlyph(sigil);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.trimEnd().endsWith("</svg>"));
  assert.match(svg, /Glyphmote sigil: first-light/);
  assert.match(svg, /#e8a33d/);
  assert.match(svg, new RegExp(sigil.fingerprint.replace(":", ":")));
  assert.ok(!svg.includes("NaN"));
  assert.ok(!svg.includes("undefined"));
  assert.equal(renderGlyph(sigil), svg);
});

test("different signals produce different glyphs", () => {
  const first = compile(FIRST_LIGHT).sigils[0]!;
  const spark = compile(SPARK).sigils[0]!;
  const calm = compile(FIRST_LIGHT.replace("pulse: slow", "pulse: still").replace("0.62", "0.3")).sigils[0]!;
  assert.notEqual(renderGlyph(first), renderGlyph(spark));
  assert.notEqual(renderGlyph(first), renderGlyph(calm));
});

test("glyph and sound render identically from canonical JSON round-trip", () => {
  const document = compile(FIRST_LIGHT);
  const restored = parseDocument(JSON.stringify(document));
  const original = document.sigils[0]!;
  const copy = restored.sigils[0]!;
  assert.equal(renderGlyph(copy), renderGlyph(original));
  assert.deepEqual(renderSoundWav(copy), renderSoundWav(original));
  assert.deepEqual(buildSoundSpec(copy), buildSoundSpec(original));
});

test("buildSoundSpec maps notes and pulse to a WebAudio-friendly recipe", () => {
  const sigil = compile(FIRST_LIGHT).sigils[0]!;
  const spec = buildSoundSpec(sigil);
  assert.equal(spec.format, "glyphmote-sound");
  assert.equal(spec.sampleRate, SAMPLE_RATE);
  assert.equal(spec.bpm, 72);
  assert.equal(spec.pulse, "slow");
  assert.equal(spec.voices.length, 3);
  assert.equal(spec.voices[0]!.frequency, 261.626);
  assert.equal(spec.voices[1]!.frequency, 329.628);
  assert.equal(spec.voices[2]!.frequency, 391.995);
  assert.ok(spec.voices[1]!.startSeconds > spec.voices[0]!.startSeconds);
  assert.ok(spec.durationSeconds > 1);
  assert.ok(spec.masterGain >= 0 && spec.masterGain <= 1);

  const quick = buildSoundSpec(compile(SPARK).sigils[0]!);
  assert.equal(quick.bpm, 132);
  assert.equal(quick.voices.length, 4);
});

test("renderSoundWav produces deterministic 16-bit mono PCM WAV", () => {
  const sigil = compile(FIRST_LIGHT).sigils[0]!;
  const wav = renderSoundWav(sigil);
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
  assert.deepEqual(renderSoundWav(sigil), wav);
});

test("different pulses and tones produce different audio", () => {
  const slow = renderSoundWav(compile(FIRST_LIGHT).sigils[0]!);
  const quick = renderSoundWav(compile(SPARK).sigils[0]!);
  assert.notDeepEqual(slow, quick);
  const still = renderSoundWav(
    compile(FIRST_LIGHT.replace("pulse: slow", "pulse: still")).sigils[0]!
  );
  assert.notDeepEqual(still, slow);
});

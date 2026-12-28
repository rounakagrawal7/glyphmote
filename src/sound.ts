import type { Pulse, Glyph } from "./compiler.js";
import { toneFrequency } from "./tones.js";
import { LANGUAGE_VERSION } from "./version.js";

export const SAMPLE_RATE = 44100;

export const PULSE_BPM: Record<Pulse, number> = {
  still: 48,
  slow: 72,
  steady: 96,
  quick: 132,
};

export interface Harmonic {
  multiple: number;
  gain: number;
}

export interface SoundVoice {
  frequency: number;
  detuneCents: number;
  startSeconds: number;
  durationSeconds: number;
  gain: number;
  waveform: "sine";
  harmonics: Harmonic[];
}

export interface SoundEnvelope {
  attackSeconds: number;
  releaseSeconds: number;
}

export interface SoundSpec {
  format: "glyphmote-sound";
  version: string;
  glyph: string;
  fingerprint: string;
  pulse: Pulse;
  bpm: number;
  sampleRate: number;
  durationSeconds: number;
  masterGain: number;
  envelope: SoundEnvelope;
  voices: SoundVoice[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function fingerprintBytes(fingerprint: string): Uint8Array {
  const hex = fingerprint.startsWith("sha256:")
    ? fingerprint.slice("sha256:".length)
    : fingerprint;
  const bytes = new Uint8Array(12);
  for (let index = 0; index < bytes.length; index++) {
    const parsed = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
    bytes[index] = Number.isFinite(parsed) ? parsed & 0xff : 0;
  }
  return bytes;
}

export function pulseToBpm(pulse: Pulse): number {
  return PULSE_BPM[pulse];
}

export function buildSoundSpec(glyph: Glyph): SoundSpec {
  const intensity = Math.max(0, Math.min(1, glyph.intensity));
  const bpm = PULSE_BPM[glyph.pulse];
  const step = (60 / bpm) * 0.5;
  const noteDuration = Math.max(0.42, step * 1.9);
  const attackSeconds = round3(0.018 + (1 - intensity) * 0.022);
  const releaseSeconds = round3(0.3 + (1 - intensity) * 0.18);
  const voiceDuration = noteDuration + releaseSeconds;
  const voiceGain = round3(1 / Math.sqrt(glyph.tone.length));
  const masterGain = round3(0.5 + intensity * 0.35);

  // Fingerprint-sensitive voice colour: every meaning gets its own subtle
  // detune and harmonic balance, deterministically derived from its hash.
  const bytes = fingerprintBytes(glyph.fingerprint);
  const byteAt = (index: number): number => bytes[index] ?? 0;
  const unit = (index: number): number => byteAt(index) / 255;
  const baseDetuneCents = round2(
    -5 + ((byteAt(0) * 256 + byteAt(1)) / 65535) * 10
  );
  const secondHarmonicGain = round3(0.2 + unit(2) * 0.12);
  const thirdHarmonicGain = round3(0.06 + unit(3) * 0.1);

  const voices: SoundVoice[] = glyph.tone.map((token, index) => {
    const voiceDetuneCents = round2(
      baseDetuneCents + (-1 + unit(4 + index) * 2)
    );
    const baseFrequency = toneFrequency(token);
    const frequency = round4(
      baseFrequency * Math.pow(2, voiceDetuneCents / 1200)
    );
    return {
      frequency,
      detuneCents: voiceDetuneCents,
      startSeconds: round3(index * step),
      durationSeconds: round3(voiceDuration),
      gain: voiceGain,
      waveform: "sine",
      harmonics: [
        { multiple: 1, gain: 1 },
        { multiple: 2, gain: secondHarmonicGain },
        { multiple: 3, gain: thirdHarmonicGain },
      ],
    };
  });

  const lastEnd = voices.reduce(
    (latest, voice) => Math.max(latest, voice.startSeconds + voice.durationSeconds),
    0
  );

  return {
    format: "glyphmote-sound",
    version: LANGUAGE_VERSION,
    glyph: glyph.name,
    fingerprint: glyph.fingerprint,
    pulse: glyph.pulse,
    bpm,
    sampleRate: SAMPLE_RATE,
    durationSeconds: round3(Math.max(0.8, lastEnd + 0.05)),
    masterGain,
    envelope: { attackSeconds, releaseSeconds },
    voices,
  };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index++) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

export function renderSoundWav(glyph: Glyph): Uint8Array {
  const spec = buildSoundSpec(glyph);
  const sampleCount = Math.max(1, Math.ceil(spec.durationSeconds * spec.sampleRate));
  const mix = new Float64Array(sampleCount);
  const { attackSeconds, releaseSeconds } = spec.envelope;

  for (const voice of spec.voices) {
    const startSample = Math.round(voice.startSeconds * spec.sampleRate);
    const voiceSamples = Math.round(voice.durationSeconds * spec.sampleRate);
    const attackSamples = Math.max(1, Math.round(attackSeconds * spec.sampleRate));
    const releaseSamples = Math.max(1, Math.round(releaseSeconds * spec.sampleRate));
    const sustainEnd = Math.max(attackSamples, voiceSamples - releaseSamples);

    for (let sampleIndex = 0; sampleIndex < voiceSamples; sampleIndex++) {
      const target = startSample + sampleIndex;
      if (target >= sampleCount) break;

      let envelope = 1;
      if (sampleIndex < attackSamples) {
        envelope = Math.sin((Math.PI / 2) * (sampleIndex / attackSamples));
      } else if (sampleIndex > sustainEnd) {
        const progress = Math.min(1, (sampleIndex - sustainEnd) / releaseSamples);
        envelope = Math.cos((Math.PI / 2) * progress);
      }

      const time = sampleIndex / spec.sampleRate;
      let value = 0;
      for (const harmonic of voice.harmonics) {
        value +=
          Math.sin(2 * Math.PI * voice.frequency * harmonic.multiple * time) *
          harmonic.gain;
      }
      mix[target] = (mix[target] ?? 0) + value * envelope * voice.gain;
    }
  }

  // Global fade to avoid clicks at the edges of the clip.
  const fadeSamples = Math.min(Math.round(0.02 * spec.sampleRate), Math.floor(sampleCount / 2));
  for (let index = 0; index < fadeSamples; index++) {
    const gain = index / fadeSamples;
    mix[index] = (mix[index] ?? 0) * gain;
    const tailIndex = sampleCount - 1 - index;
    mix[tailIndex] = (mix[tailIndex] ?? 0) * gain;
  }

  let peak = 0;
  for (let index = 0; index < sampleCount; index++) {
    const value = (mix[index] ?? 0) * spec.masterGain;
    mix[index] = value;
    const absolute = Math.abs(value);
    if (absolute > peak) peak = absolute;
  }
  const limit = 0.92;
  const scale = peak > limit ? limit / peak : 1;

  const dataSize = sampleCount * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, spec.sampleRate, true);
  view.setUint32(28, spec.sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  for (let index = 0; index < sampleCount; index++) {
    const value = Math.max(-1, Math.min(1, (mix[index] ?? 0) * scale));
    view.setInt16(44 + index * 2, Math.round(value * 32767), true);
  }

  return bytes;
}

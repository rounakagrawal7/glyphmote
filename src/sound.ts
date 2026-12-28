import type { Pulse, Sigil } from "./compiler.js";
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
  sigil: string;
  pulse: Pulse;
  bpm: number;
  sampleRate: number;
  durationSeconds: number;
  masterGain: number;
  envelope: SoundEnvelope;
  voices: SoundVoice[];
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function pulseToBpm(pulse: Pulse): number {
  return PULSE_BPM[pulse];
}

export function buildSoundSpec(sigil: Sigil): SoundSpec {
  const intensity = Math.max(0, Math.min(1, sigil.intensity));
  const bpm = PULSE_BPM[sigil.pulse];
  const step = (60 / bpm) * 0.5;
  const noteDuration = Math.max(0.42, step * 1.9);
  const attackSeconds = round3(0.018 + (1 - intensity) * 0.022);
  const releaseSeconds = round3(0.3 + (1 - intensity) * 0.18);
  const voiceDuration = noteDuration + releaseSeconds;
  const voiceGain = round3(1 / Math.sqrt(sigil.tone.length));
  const masterGain = round3(0.5 + intensity * 0.35);

  const voices: SoundVoice[] = sigil.tone.map((token, index) => ({
    frequency: round3(toneFrequency(token)),
    startSeconds: round3(index * step),
    durationSeconds: round3(voiceDuration),
    gain: voiceGain,
    waveform: "sine",
    harmonics: [
      { multiple: 1, gain: 1 },
      { multiple: 2, gain: 0.26 },
      { multiple: 3, gain: 0.11 },
    ],
  }));

  const lastEnd = voices.reduce(
    (latest, voice) => Math.max(latest, voice.startSeconds + voice.durationSeconds),
    0
  );

  return {
    format: "glyphmote-sound",
    version: LANGUAGE_VERSION,
    sigil: sigil.name,
    pulse: sigil.pulse,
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

export function renderSoundWav(sigil: Sigil): Uint8Array {
  const spec = buildSoundSpec(sigil);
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

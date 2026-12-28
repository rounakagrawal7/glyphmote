export const MIN_FREQUENCY_HZ = 16;
export const MAX_FREQUENCY_HZ = 20000;

const NOTE_RE = /^([A-Ga-g])([#b]?)([0-9])$/;
const SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export function normaliseNote(raw: string): string | null {
  const match = NOTE_RE.exec(raw);
  if (!match) return null;
  const letter = match[1]!.toUpperCase();
  const accidental = match[2] ?? "";
  const octave = match[3]!;
  const note = `${letter}${accidental}${octave}`;
  const frequency = noteToFrequency(note);
  if (frequency < MIN_FREQUENCY_HZ || frequency > MAX_FREQUENCY_HZ) {
    return null;
  }
  return note;
}

export function noteToFrequency(note: string): number {
  const match = NOTE_RE.exec(note);
  if (!match) return Number.NaN;
  const letter = match[1]!.toUpperCase();
  const accidental = match[2] ?? "";
  const octave = Number(match[3]);
  const semitone = SEMITONES[letter];
  if (semitone === undefined) return Number.NaN;
  const offset = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  const midi = (octave + 1) * 12 + semitone + offset;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function normaliseFrequencyHz(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  if (value < MIN_FREQUENCY_HZ || value > MAX_FREQUENCY_HZ) return null;
  const rounded = Math.round(value * 1000) / 1000;
  const text = Number.isInteger(rounded)
    ? String(rounded)
    : String(rounded).replace(/0+$/, "").replace(/\.$/, "");
  return `${text}Hz`;
}

export function toneFrequency(token: string): number {
  if (token.toLowerCase().endsWith("hz")) {
    return Number(token.slice(0, -2));
  }
  return noteToFrequency(token);
}

export function isFrequencyToken(token: string): boolean {
  return /^[0-9]+(?:\.[0-9]+)?Hz$/.test(token);
}

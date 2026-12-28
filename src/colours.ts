export const PALETTE: Record<string, string> = {
  amber: "#e8a33d",
  coral: "#e2725b",
  rose: "#d96c86",
  violet: "#8a63d2",
  indigo: "#4c5fd7",
  sky: "#67a9d8",
  teal: "#1f9e8f",
  moss: "#5e8c5a",
  gold: "#d8b45a",
  silver: "#b9c2cf",
  pearl: "#e9e2d0",
  dusk: "#5b5f8a",
  ember: "#c8553d",
  dawn: "#f2c7a0",
  ink: "#24364f",
};

export const PALETTE_NAMES = Object.keys(PALETTE);

export interface ResolvedColour {
  colour: string;
  colourHex: string;
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normaliseHex(raw: string): string | null {
  if (!HEX_RE.test(raw)) return null;
  const body = raw.slice(1).toLowerCase();
  if (body.length === 3) {
    return `#${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`;
  }
  return `#${body}`;
}

export function resolveColour(raw: string): ResolvedColour | null {
  if (raw.startsWith("#")) {
    const hex = normaliseHex(raw);
    return hex ? { colour: hex, colourHex: hex } : null;
  }
  const name = raw.toLowerCase();
  const hex = PALETTE[name];
  return hex ? { colour: name, colourHex: hex } : null;
}

export function isHexColourToken(token: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(token);
}

export function hexToRgb(hex: string): [number, number, number] {
  const body = hex.slice(1);
  const full =
    body.length === 3
      ? `${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`
      : body;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[r, g, b]
    .map((n) => clamp(n).toString(16).padStart(2, "0"))
    .join("")}`;
}

export function mixHex(a: string, b: string, amount: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const t = Math.max(0, Math.min(1, amount));
  return rgbToHex(
    ar + (br - ar) * t,
    ag + (bg - ag) * t,
    ab + (bb - ab) * t
  );
}

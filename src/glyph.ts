import { hexToRgb, mixHex } from "./colours.js";
import type { Pulse, Sigil } from "./compiler.js";
import { LANGUAGE_VERSION } from "./version.js";

interface PulseStyle {
  ringDash: string;
  ticks: number;
  orbits: number;
  arcs: number;
  arcDash: string;
}

const PULSE_STYLE: Record<Pulse, PulseStyle> = {
  still: { ringDash: "", ticks: 8, orbits: 1, arcs: 1, arcDash: "300 90" },
  slow: { ringDash: "240 128", ticks: 12, orbits: 1, arcs: 2, arcDash: "72 36" },
  steady: { ringDash: "104 52", ticks: 16, orbits: 2, arcs: 2, arcDash: "36 18" },
  quick: { ringDash: "26 18", ticks: 24, orbits: 3, arcs: 3, arcDash: "16 12" },
};

function rounded(value: number): string {
  const roundedValue = Math.round(value * 100) / 100;
  return String(Object.is(roundedValue, -0) ? 0 : roundedValue);
}

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function seedFromFingerprint(fingerprint: string): number {
  const hex = fingerprint.startsWith("sha256:")
    ? fingerprint.slice("sha256:".length)
    : fingerprint;
  return parseInt(hex.slice(0, 8), 16) >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function polar(cx: number, cy: number, radius: number, angleDegrees: number): [number, number] {
  const radians = (angleDegrees * Math.PI) / 180;
  return [cx + Math.cos(radians) * radius, cy + Math.sin(radians) * radius];
}

function polygonPoints(
  cx: number,
  cy: number,
  count: number,
  outerRadius: number,
  innerRadius: number,
  rotation: number
): string {
  const points: string[] = [];
  const total = count * 2;
  for (let index = 0; index < total; index++) {
    const angle = rotation + (index * 360) / total;
    const radius = index % 2 === 0 ? outerRadius : innerRadius;
    const [x, y] = polar(cx, cy, radius, angle);
    points.push(`${rounded(x)},${rounded(y)}`);
  }
  return points.join(" ");
}

function sparklePath(cx: number, cy: number, radius: number, pinch = 0.24): string {
  const inner = radius * pinch;
  const coords: string[] = [
    `M ${rounded(cx)} ${rounded(cy - radius)}`,
    `L ${rounded(cx + inner)} ${rounded(cy - inner)}`,
    `L ${rounded(cx + radius)} ${rounded(cy)}`,
    `L ${rounded(cx + inner)} ${rounded(cy + inner)}`,
    `L ${rounded(cx)} ${rounded(cy + radius)}`,
    `L ${rounded(cx - inner)} ${rounded(cy + inner)}`,
    `L ${rounded(cx - radius)} ${rounded(cy)}`,
    `L ${rounded(cx - inner)} ${rounded(cy - inner)}`,
    "Z",
  ];
  return coords.join(" ");
}

export function renderGlyph(sigil: Sigil): string {
  const random = mulberry32(seedFromFingerprint(sigil.fingerprint));
  const range = (min: number, max: number) => min + random() * (max - min);

  const cx = 256;
  const cy = 256;
  const base = sigil.colourHex;
  const accent = mixHex(base, "#fff7e6", range(0.3, 0.5));
  const deep = mixHex(base, "#0e1a2b", 0.45);
  const [br, bg, bb] = hexToRgb(base);
  const luminance = (0.299 * br + 0.587 * bg + 0.114 * bb) / 255;
  const lightColour = luminance > 0.6;
  const stroke = lightColour ? mixHex(base, deep, 0.42) : base;
  const accentStroke = lightColour ? mixHex(accent, deep, 0.28) : accent;
  const intensity = Math.max(0, Math.min(1, sigil.intensity));
  const pulse = PULSE_STYLE[sigil.pulse];
  const toneCount = Math.min(8, Math.max(1, sigil.tone.length));
  const symmetry = Math.min(8, Math.max(3, toneCount + 2));
  const rotation = range(0, 360);

  const outerRadius = range(184, 192);
  const rosetteOuter = range(112, 138);
  const rosetteInner = range(46, 68);
  const innerCircle = range(38, 46);
  const glowOpacity = 0.2 + intensity * 0.28;
  const ringWidth = 1.4 + intensity * 1.6;

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-labelledby="glyphmote-title">`
  );
  lines.push(`  <title id="glyphmote-title">Glyphmote sigil: ${xmlEscape(sigil.name)}</title>`);
  lines.push(
    `  <desc>Deterministic glyph rendered from a Glyphmote sigil (${xmlEscape(sigil.emotion)}, ${xmlEscape(sigil.colour)}, ${xmlEscape(sigil.pulse)}).</desc>`
  );
  lines.push(`  <metadata>glyphmote ${LANGUAGE_VERSION} · ${xmlEscape(sigil.fingerprint)}</metadata>`);
  lines.push(`  <defs>`);
  lines.push(`    <radialGradient id="glow" cx="50%" cy="50%" r="50%">`);
  lines.push(`      <stop offset="0%" stop-color="${base}" stop-opacity="${rounded(glowOpacity)}"/>`);
  lines.push(`      <stop offset="58%" stop-color="${accent}" stop-opacity="${rounded(glowOpacity * 0.35)}"/>`);
  lines.push(`      <stop offset="100%" stop-color="${base}" stop-opacity="0"/>`);
  lines.push(`    </radialGradient>`);
  lines.push(`    <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">`);
  lines.push(`      <stop offset="0%" stop-color="${accent}" stop-opacity="${rounded(0.25 + intensity * 0.3)}"/>`);
  lines.push(`      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>`);
  lines.push(`    </radialGradient>`);
  lines.push(`  </defs>`);
  lines.push(`  <circle cx="${cx}" cy="${cy}" r="240" fill="url(#glow)"/>`);
  lines.push(`  <circle cx="${cx}" cy="${cy}" r="${rounded(innerCircle + 34)}" fill="url(#coreGlow)"/>`);

  // Outer ring
  const ringDashAttribute = pulse.ringDash ? ` stroke-dasharray="${pulse.ringDash}"` : "";
  const ringDashOffset = pulse.ringDash ? ` stroke-dashoffset="${rounded(range(0, 60))}"` : "";
  lines.push(
    `  <g fill="none" stroke-linecap="round" stroke-linejoin="round">`
  );
  lines.push(
    `    <circle cx="${cx}" cy="${cy}" r="${rounded(outerRadius)}" stroke="${stroke}" stroke-width="${rounded(ringWidth)}" stroke-opacity="0.6"${ringDashAttribute}${ringDashOffset}/>`
  );
  lines.push(
    `    <circle cx="${cx}" cy="${cy}" r="${rounded(outerRadius - 12)}" stroke="${accentStroke}" stroke-width="0.9" stroke-opacity="0.38" stroke-dasharray="2 9"/>`
  );

  // Tick marks
  const tickStart = outerRadius + 8;
  for (let index = 0; index < pulse.ticks; index++) {
    const angle = rotation * 0.35 + (index * 360) / pulse.ticks;
    const accentTick = index % 4 === 0;
    const tickLength = accentTick ? 11 + intensity * 7 : 4 + intensity * 4;
    const [x1, y1] = polar(cx, cy, tickStart, angle);
    const [x2, y2] = polar(cx, cy, tickStart + tickLength, angle);
    lines.push(
      `    <line x1="${rounded(x1)}" y1="${rounded(y1)}" x2="${rounded(x2)}" y2="${rounded(y2)}" stroke="${accentTick ? accent : base}" stroke-width="${accentTick ? 1.6 : 1.1}" stroke-opacity="${accentTick ? 0.7 : 0.4}"/>`
    );
  }
  lines.push(`  </g>`);

  // Rosette
  const rosettePoints = polygonPoints(
    cx,
    cy,
    symmetry,
    rosetteOuter,
    rosetteInner,
    rotation
  );
  const innerRosetteOuter = rosetteOuter * (0.5 + intensity * 0.06);
  const innerRosetteInner = rosetteInner * (0.78 + intensity * 0.08);
  const innerRosettePoints = polygonPoints(
    cx,
    cy,
    symmetry,
    innerRosetteOuter,
    innerRosetteInner,
    rotation + 180 / symmetry
  );

  lines.push(`  <g stroke-linecap="round" stroke-linejoin="round">`);
  lines.push(
    `    <polygon points="${rosettePoints}" fill="${base}" fill-opacity="${rounded(0.035 + intensity * 0.04)}" stroke="${stroke}" stroke-width="${rounded(1.7 + intensity * 1.2)}" stroke-opacity="0.88"/>`
  );
  lines.push(
    `    <polygon points="${innerRosettePoints}" fill="none" stroke="${accentStroke}" stroke-width="${rounded(1.1 + intensity * 0.8)}" stroke-opacity="0.62"/>`
  );
  lines.push(`  </g>`);

  // Inner ring
  lines.push(
    `  <circle cx="${cx}" cy="${cy}" r="${rounded(innerCircle)}" fill="${accent}" fill-opacity="0.08" stroke="${accentStroke}" stroke-width="1.4" stroke-opacity="0.66"/>`
  );
  lines.push(
    `  <circle cx="${cx}" cy="${cy}" r="${rounded(innerCircle - 8)}" fill="none" stroke="${stroke}" stroke-width="0.9" stroke-opacity="0.4" stroke-dasharray="1.5 5"/>`
  );

  // Pulse arcs
  for (let index = 0; index < pulse.arcs; index++) {
    const arcRadius = 154 - index * 13 + range(-3, 3);
    const arcRotation = rotation + index * (360 / Math.max(1, pulse.arcs)) * 0.6;
    const circumference = 2 * Math.PI * arcRadius;
    const dashPattern = pulse.arcDash;
    lines.push(
      `  <circle cx="${cx}" cy="${cy}" r="${rounded(arcRadius)}" fill="none" stroke="${index % 2 === 0 ? accent : deep}" stroke-width="${rounded(1.3 + intensity * 1.1)}" stroke-opacity="${rounded(0.5 - index * 0.08)}" stroke-linecap="round" stroke-dasharray="${dashPattern}" stroke-dashoffset="${rounded(range(0, circumference))}" transform="rotate(${rounded(arcRotation)} ${cx} ${cy})"/>`
    );
  }

  // Orbiting motes
  for (let index = 0; index < pulse.orbits; index++) {
    const angle = rotation + 90 + index * (360 / Math.max(1, pulse.orbits)) + range(-14, 14);
    const orbitRadius = outerRadius + 16 + index * 13 + range(-3, 3);
    const [mx, my] = polar(cx, cy, orbitRadius, angle);
    const moteRadius = range(2.8, 5.2);
    lines.push(
      `  <circle cx="${rounded(mx)}" cy="${rounded(my)}" r="${rounded(moteRadius)}" fill="${accent}" fill-opacity="0.92"/>`
    );
    lines.push(
      `  <circle cx="${rounded(mx)}" cy="${rounded(my)}" r="${rounded(moteRadius + 4)}" fill="none" stroke="${accentStroke}" stroke-width="0.8" stroke-opacity="0.35"/>`
    );
  }

  // Centre sparkle
  const sparkleRadius = 15 + intensity * 8;
  lines.push(
    `  <path d="${sparklePath(cx, cy, sparkleRadius)}" fill="${accent}" fill-opacity="0.92" stroke="${stroke}" stroke-width="0.8" stroke-opacity="0.55"/>`
  );
  lines.push(`  <circle cx="${cx}" cy="${cy}" r="${rounded(2.6 + intensity * 1.6)}" fill="${base}"/>`);
  lines.push(`  <circle cx="${cx}" cy="${cy}" r="4.5" fill="none" stroke="${accentStroke}" stroke-width="0.8" stroke-opacity="0.65"/>`);
  lines.push(`</svg>`);
  return lines.join("\n") + "\n";
}

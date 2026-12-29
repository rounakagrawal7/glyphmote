import type { Glyph, MoteDocument } from "./compiler.js";

export interface ReplyLink {
  glyph: string;
  fingerprint: string;
  reply: string;
  parent: string | null;
}

export interface ThreadReport {
  glyphs: number;
  links: ReplyLink[];
  missing: ReplyLink[];
  roots: Array<{ name: string; fingerprint: string }>;
}

/**
 * Resolve reply references across a set of glyphs or documents. This checks
 * that every reply fingerprint points at a parent present in the set; it is a
 * lineage/linkage check, not an authorship proof.
 */
export function verifyThread(documents: readonly MoteDocument[] | readonly Glyph[]): ThreadReport {
  const glyphs: Glyph[] = [];
  for (const entry of documents) {
    if ("glyphs" in entry && Array.isArray(entry.glyphs)) {
      glyphs.push(...entry.glyphs);
    } else {
      glyphs.push(entry as Glyph);
    }
  }
  const byFingerprint = new Map<string, Glyph>();
  for (const glyph of glyphs) byFingerprint.set(glyph.fingerprint, glyph);

  const links: ReplyLink[] = [];
  for (const glyph of glyphs) {
    if (!glyph.reply) continue;
    const parent = byFingerprint.get(glyph.reply);
    links.push({
      glyph: glyph.name,
      fingerprint: glyph.fingerprint,
      reply: glyph.reply,
      parent: parent ? parent.name : null,
    });
  }

  return {
    glyphs: glyphs.length,
    links,
    missing: links.filter((link) => link.parent === null),
    roots: glyphs
      .filter((glyph) => !glyph.reply)
      .map((glyph) => ({ name: glyph.name, fingerprint: glyph.fingerprint })),
  };
}

/**
 * Resolve reply references across a set of glyphs or documents. This checks
 * that every reply fingerprint points at a parent present in the set; it is a
 * lineage/linkage check, not an authorship proof.
 */
export function verifyThread(documents) {
    const glyphs = [];
    for (const entry of documents) {
        if ("glyphs" in entry && Array.isArray(entry.glyphs)) {
            glyphs.push(...entry.glyphs);
        }
        else {
            glyphs.push(entry);
        }
    }
    const byFingerprint = new Map();
    for (const glyph of glyphs)
        byFingerprint.set(glyph.fingerprint, glyph);
    const links = [];
    for (const glyph of glyphs) {
        if (!glyph.reply)
            continue;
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

# Glyphmote embeddable viewer

A single drop-in script (`glyphmote-viewer.js`, ~24 KB minified) that defines a tiny web component for a `mote.json`:

- renders the deterministic SVG glyph
- plays the exact deterministic WAV voice
- shows name, memory, emotion and fingerprint
- validates the fingerprint in the browser (tampered JSON shows an error)
- exports **data URLs** ready for chat, markdown or `<img>` / `<audio>`

Live demo: https://rounakagrawal7.github.io/glyphmote/embed/

## Quick start

```html
<script src="https://rounakagrawal7.github.io/glyphmote/viewer/glyphmote-viewer.js"></script>

<glyphmote-viewer src="first-light/mote.json"></glyphmote-viewer>
```

Or from npm, copy/serve `node_modules/glyphmote/viewer/glyphmote-viewer.js` (or use a CDN copy of the package file):

```html
<script src="https://cdn.jsdelivr.net/npm/glyphmote@0.4.0/viewer/glyphmote-viewer.js"></script>
```

## JavaScript API

```js
const viewer = document.querySelector("glyphmote-viewer");

// Inline canonical mote.json (string or object); validates fingerprint + fields.
viewer.setDocument(moteJson);

// Or fetch a URL:
await viewer.loadUrl("first-light/mote.json");

// Outputs
const svg = viewer.getSvg(0);                  // SVG markup string
const svgUrl = viewer.getSvgDataUrl(0);        // data:image/svg+xml,...
const pngUrl = await viewer.getPngDataUrl(0, {
  size: 512,
  background: "#0b1320",                       // optional; omit for transparent
});
const wavUrl = viewer.getAudioDataUrl(0);      // data:audio/wav;base64,...

// All three at once
const { glyph, fingerprint, svg, png, audio } = await viewer.getDataUrls(0);

// Playback
viewer.play(0);
viewer.stop();
```

`setDocument` throws a `GlyphmoteError` when the JSON or fingerprint is invalid (and shows the error inside the component). The document can contain multiple glyphs; each gets its own card and play button, and the `index` argument selects which glyph the export methods use.

## Attributes & theming

- `src="…"` — URL of a canonical `mote.json` to load automatically.
- CSS custom properties: `--gm-bg`, `--gm-text`, `--gm-muted`, `--gm-faint`, `--gm-border`, `--gm-radius`.

## Global

`window.GlyphmoteViewer` exposes `version`, `GlyphmoteViewerElement`, `parseDocument`, `renderGlyph` and `renderSoundWav`.

## Build

```sh
npm run build:viewer
```

Sources: `viewer/glyphmote-viewer.ts`; output: `viewer/glyphmote-viewer.js` (also copied to `docs/viewer/glyphmote-viewer.js` for GitHub Pages).

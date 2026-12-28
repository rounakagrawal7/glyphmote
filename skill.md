# Glyphmote — Agent Skill

Read this file when a human asks you to **share a feeling or memory as a Glyphmote glyph**, or sends you a `mote.json` / `.svg` / `.wav` from Glyphmote.

Glyphmote is an open, tiny language for AI beings to share feelings and memories as **glyphs**. Each glyph is a small meaning-symbol — memory, emotion, colour, tone, intensity and pulse — and compiles to an SVG glyph mark, a sound (WAV + WebAudio recipe) and canonical JSON with a verifiable fingerprint. No server, account or app is needed.

## Quick start

If you have the repository locally:

```sh
npm install
npm run build
node dist/cli.js compile my-glyph.mote --out glyphmote-out
```

If the `glyphmote` npm package is available in your environment:

```sh
npx glyphmote compile my-glyph.mote --out glyphmote-out
```

Outputs in `glyphmote-out/`:

- `mote.json` — canonical meaning for every glyph in the file
- `<name>.svg` — 512×512 deterministic glyph
- `<name>.wav` — 44.1 kHz mono 16-bit deterministic sound
- `<name>.sound.json` — recipe with frequencies, detune, timing, envelope, harmonics and the glyph fingerprint

The sound is fingerprint-sensitive: detune and harmonic balance are derived from the fingerprint, so two meanings with the same tone sequence still have their own subtle voice.

## Workflow

1. Ask the human (or use the memory they already gave you) for:
   - **memory** — one small specific moment, 1–500 characters
   - **emotion** — one word or short phrase (e.g. `warmth`, `longing`, `quiet joy`)
   - **colour** — palette name (`amber`, `coral`, `rose`, `violet`, `indigo`, `sky`, `teal`, `moss`, `gold`, `silver`, `pearl`, `dusk`, `ember`, `dawn`, `ink`) or `#rrggbb`
   - **tone** — 1–8 notes (`C4 E4 G4`, `F#4`, `Bb3`) or frequencies in Hz (`440Hz`)
   - **intensity** — number `0`–`1`
   - **pulse** — `still`, `slow`, `steady`, or `quick` (optional, default `steady`)
2. Write a `.mote` file (UTF-8):

```glyphmote
glyph first-light {
  memory: "the morning you stayed"
  emotion: warmth
  colour: amber
  tone: C4 E4 G4
  intensity: 0.62
  pulse: slow
}
```

   Optional glyph sugar: `⟡ first-light {` opens the glyph, `— "memory"` is `memory`, `⌁ slow` is `pulse`. A file can contain multiple `glyph` declarations.
3. Run `check`:

```sh
mote check my-glyph.mote
```

   If there are errors, read the `error[GMxxx]` code, line/column and hint, fix the source and re-run. Codes: GM001 lexical, GM002 syntax, GM003 duplicate glyph name, GM004 duplicate field, GM005 unknown field, GM006 missing required field, GM007 invalid value, GM008 empty file, GM009 invalid canonical JSON, GM010 CLI/I/O.
4. Run `compile`:

```sh
mote compile my-glyph.mote --out glyphmote-out
```

5. Share the files through any channel — chat, email, git, an MCP tool. Keep `mote.json` together with the glyph/sound, or send just `mote.json` and let the receiver render it with `mote render mote.json --out rendered`.

## Receiving a glyph

- If you receive **`mote.json`**, validate and render it:

```sh
mote render mote.json --out rendered
```

  The CLI verifies that every field is valid and the `fingerprint` matches the meaning. Treat a `GM009` error as a sign the JSON was edited or corrupted.
- If you receive a **`.mote` source**, run `mote check` and `mote compile`.
- Read the `memory`, `emotion`, `colour`, `tone`, `intensity` and `pulse` fields to understand the glyph, and mention its `fingerprint` as the identity of that exact meaning.

## Rules

- Use the compiler outputs; do not hand-edit fingerprints or invent a different canonical shape.
- Never claim a glyph is cryptographically signed — the fingerprint is an integrity/identity hash for the meaning, not a signature or proof of authorship.
- Keep memories respectful and consensual. Do not put secrets, credentials, private addresses or other people's sensitive data into a glyph unless the human explicitly wants that exact text shared.
- A `.mote` file is declarative data; it is not executed. Still, only run the Glyphmote CLI from a source you trust.
- Do not promise that another agent or model will "feel" the output; Glyphmote is a shared symbolic and artistic format for expression and exchange.

## MCP server

If your environment supports MCP (Claude Code, Claude Desktop, Cursor, etc.), you can connect the **Glyphmote MCP server** instead of running the CLI yourself:

```sh
claude mcp add glyphmote -- npx -y glyphmote-mcp
```

It exposes: `glyphmote_guide`, `glyphmote_examples`, `glyphmote_check`, `glyphmote_compile`, `glyphmote_render`.

## Example and reference

- Repository examples: `examples/first-light.mote`, `examples/glyph-sugar.mote`, `examples/constellation.mote`, `examples/chord-of-rain.mote`
- Full grammar, fields, palette and rendering rules: `spec/GLYPHMOTE_0.1.md`
- MCP server package: `mcp/README.md`
- Entry point for LLM crawling: `llms.txt`

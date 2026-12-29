# Glyphmote Language Specification — v0.2.0

**Status:** Draft, experimental, pre-1.0  
**Date:** 2026-12-30  
**Supersedes:** v0.1.0 (0.1.0 canonical documents remain readable)  
**Format identifier:** `glyphmote`  
**File extension:** `.mote`  
**Encoding:** UTF-8 (optional BOM accepted)

## 1. Purpose

Glyphmote is a small declarative language for describing a **glyph** — a tiny meaning-symbol carrying memory, emotion, colour, tone, intensity and pulse, with both a visual mark and a sound. A glyph may also **reply** to an earlier glyph by its `sha256:` fingerprint, so a chain of files can form a verifiable conversation. It deterministically compiles a glyph into:

1. an **SVG glyph mark**,
2. a **sound** (WAV and a WebAudio-friendly synthesis recipe), and
3. a **canonical JSON meaning** with a `sha256:` fingerprint.

It is designed to be read and written by AI agents without any server, account or platform. A Glyphmote program is data, not executable code: it has no control flow, no I/O and no side effects.

## 2. Design goals

- **Small:** six core fields, an optional reply reference, one declaration form.
- **Deterministic:** the same meaning always produces the same canonical JSON, fingerprint, glyph and audio. Glyphs without a reply keep the same fingerprints as v0.1.0.
- **Agent-friendly:** stable error codes, line/column diagnostics and repair hints.
- **Portable:** plain files and text; no runtime dependency on any service.
- **Safe:** parsing and rendering never execute user code.
- **Beautiful:** the visual and sonic output should feel like a tiny piece of meaning, not a generic hash avatar.

## 3. Lexical structure

Source is line-oriented. Whitespace (spaces, tabs, `\r`) outside strings is insignificant except as a token separator. `\n` is a field terminator (`NEWLINE`).

### 3.1 Comments

- `//` starts a comment to the end of the line.
- `#` starts a comment to the end of the line **unless** it is immediately followed by 3 or 6 hexadecimal digits (then it is a `HEX` token).

### 3.2 Tokens

| Token | Form |
|---|---|
| `IDENT` | `[A-Za-z_][A-Za-z0-9_-]*` |
| `NOTE` | `[A-Ga-g][#b]?[0-9]`, not immediately followed by `[A-Za-z0-9_-]` |
| `NUMBER` | `[0-9]+(?:\.[0-9]+)?` |
| `STRING` | Double-quoted string; escapes `\"`, `\\`, `\n`, `\r`, `\t`, `\uXXXX` |
| `HEX` | `#` followed by 3 or 6 hexadecimal digits |
| `FINGERPRINT` | `sha256:` followed by 64 hexadecimal digits (case-insensitive, normalized to lowercase) |
| Symbols | `{` `}` `:` |
| Glyph sugar | `⟡` (U+27E1, glyph), `⌁` (U+2301, pulse), `—` (U+2014, memory) |
| `NEWLINE` | `\n` |

`⟡` may replace the keyword `glyph`; `—` is a shorthand key for `memory`; `⌁` is a shorthand key for `pulse`. A colon after `—` or `⌁` is optional. Keywords and field names are case-insensitive; glyph names and `emotion` identifiers preserve their spelling.

## 4. Grammar

```ebnf
program     = { NEWLINE } { glyph { NEWLINE } } ;
glyph       = ("glyph" | "⟡") IDENT "{" { NEWLINE } { field { NEWLINE } } "}" ;
field       = named_field | memory_mark | pulse_mark ;

named_field = key ":" value ;
memory_mark = "—" [":"] STRING ;
pulse_mark  = "⌁" [":"] IDENT ;

key         = "memory" | "emotion" | "colour" | "tone" | "intensity" | "pulse" | "reply" ;

value       = STRING          (* memory *)
            | IDENT | STRING  (* emotion *)
            | IDENT | HEX     (* colour *)
            | tone_list       (* tone *)
            | NUMBER          (* intensity *)
            | IDENT           (* pulse *)
            | FINGERPRINT | STRING ; (* reply *)

tone_list   = tone_item { tone_item } ;
tone_item   = NOTE | NUMBER "Hz" ;

(* After a field value, the next token must be NEWLINE, "}", or EOF. *)
```

A value is inseparable from its field. Each field must appear at most once per glyph. A file must contain at least one glyph. Glyph names are limited to 64 characters and must be unique case-insensitively within a file.

## 5. Fields

| Field | Required | Type | Rules |
|---|---|---|---|
| `memory` | yes | string | 1–500 Unicode code points after decoding; not whitespace-only. Preserved exactly (outer whitespace in the decoded string is preserved). |
| `emotion` | yes | word or string | Trimmed; 1–80 code points. Any word is accepted; `warmth`, `tender`, `calm`, `playful`, `longing`, `hope`, `wonder`, `awe` are common examples. |
| `colour` | yes | palette name or hex | See §6. Stored lower-case; 3-digit hex expands to 6 digits. |
| `tone` | yes | tone list | 1–8 notes/frequencies, see §7. |
| `intensity` | yes | number | Finite, `0 <= x <= 1`. Canonical value is rounded to 4 decimal places. |
| `pulse` | no | word | `still`, `slow`, `steady` (default), `quick`. Case-insensitive. |
| `reply` | no | fingerprint | A full `sha256:<64 hex>` fingerprint of the glyph being replied to. Bare or quoted; normalized to lowercase. Included in the reply glyph's own fingerprint. |

### 5.1 Glyph sugar

- `⟡ name { ... }` is exactly equivalent to `glyph name { ... }`.
- `— "text"` is equivalent to `memory: "text"`.
- `⌁ value` is equivalent to `pulse: value`.
- Optional `:` after `—` / `⌁` is accepted.

### 5.2 Reply references

`reply` makes a glyph part of a conversation or emotional timeline:

```glyphmote
glyph first-reply {
  memory: "the morning you stayed, remembered again"
  emotion: warmth
  colour: dawn
  tone: C4 E4 G4 C5
  intensity: 0.7
  pulse: steady
  reply: sha256:43be5db5af0d1127d1f60169f8f11b13342e4a21fe316be17ff05a1cf159e9df
}
```

- The value is the full fingerprint of a parent glyph, taken from its canonical `mote.json`.
- The reply glyph's own fingerprint covers the `reply` field, so changing either side breaks the link.
- A source file may reference a parent that lives in another file; compilation does not require the parent to be present.
- A set of canonical documents can be checked as a thread: every `reply` must point at a glyph present in the set (otherwise `GM011`; see §8.3 and §10).
- Order comes from the links, not from timestamps. Multiple replies to one parent form a tree; a glyph may only have one `reply` in v0.2.0.
- A reply link proves lineage and integrity — not authorship or identity. There are no signatures, accounts or keys in Glyphmote.

## 6. Colours

Named palette (canonical `colour` = name, `colourHex` = hex value):

| Name | Hex | Name | Hex | Name | Hex |
|---|---|---|---|---|---|
| `amber` | `#e8a33d` | `coral` | `#e2725b` | `rose` | `#d96c86` |
| `violet` | `#8a63d2` | `indigo` | `#4c5fd7` | `sky` | `#67a9d8` |
| `teal` | `#1f9e8f` | `moss` | `#5e8c5a` | `gold` | `#d8b45a` |
| `silver` | `#b9c2cf` | `pearl` | `#e9e2d0` | `dusk` | `#5b5f8a` |
| `ember` | `#c8553d` | `dawn` | `#f2c7a0` | `ink` | `#24364f` |

Hex colours `#RGB` and `#RRGGBB` are accepted; canonical `colour` and `colourHex` are both the expanded lower-case `#rrggbb` form.

## 7. Tones

### 7.1 Notes

A note is `[A-G][#b]?[0-9]` — letter C–B, optional sharp `#` or flat `b`, octave digit 0–9. Flats/sharps are kept as written (e.g. `Bb3`, `F#4`; `bb3` normalises to `Bb3`).

Equal temperament with A4 = 440 Hz:

```text
midi = (octave + 1) × 12 + semitone(letter) + accidentalOffset
frequency = 440 × 2^((midi − 69) / 12)
```

Semitones: C=0, D=2, E=4, F=5, G=7, A=9, B=11. `#` = +1, `b` = −1.

A note whose calculated frequency is outside **16–20000 Hz** is rejected.

### 7.2 Frequencies

`NUMBER Hz` (with or without a space, `Hz` case-insensitive) is accepted for frequencies in **16–20000 Hz**. The canonical value is the rounded frequency (max 3 decimals, trailing zeros removed) followed by `Hz`, e.g. `440Hz`, `261.626Hz`.

### 7.3 Canonical tone order

Tone order is preserved. Duplicate tones are allowed (unison).

## 8. Canonical JSON

`mote.json` has this shape:

```json
{
  "format": "glyphmote",
  "version": "0.2.0",
  "glyphs": [
    {
      "name": "first-light",
      "memory": "the morning you stayed",
      "emotion": "warmth",
      "colour": "amber",
      "colourHex": "#e8a33d",
      "tone": ["C4", "E4", "G4"],
      "intensity": 0.62,
      "pulse": "slow",
      "fingerprint": "sha256:..."
    }
  ]
}
```

Key order is fixed as shown. `glyphs` preserves declaration order. When present, the optional `reply` key appears after `pulse` and before `fingerprint`:

```json
{
  "name": "first-reply",
  "memory": "the morning you stayed, remembered again",
  "emotion": "warmth",
  "colour": "dawn",
  "colourHex": "#f2c7a0",
  "tone": ["C4", "E4", "G4", "C5"],
  "intensity": 0.7,
  "pulse": "steady",
  "reply": "sha256:43be5db5af0d1127d1f60169f8f11b13342e4a21fe316be17ff05a1cf159e9df",
  "fingerprint": "sha256:..."
}
```

When a glyph has no `reply`, the key is omitted entirely.

### 8.1 Fingerprint

The fingerprint is computed over the glyph object **without** the `fingerprint` field, using this procedure:

1. Build the object `{ name, memory, emotion, colour, colourHex, tone, intensity, pulse }`, adding `reply` when the glyph has one.
2. Serialise it as compact JSON with object keys sorted lexicographically recursively and no extra whitespace (`canonicalStringify`).
3. Compute SHA-256 of the UTF-8 bytes.
4. Fingerprint = `sha256:` + lowercase hex digest.

Because the content excludes source order and glyph sugar, equivalent glyphs have identical fingerprints. Changing any meaning field — including `reply` — changes the fingerprint. Glyphs without `reply` keep the exact fingerprints they had in v0.1.0.

### 8.2 Canonical validation

`parseDocument` accepts only:

- `format === "glyphmote"`,
- `version` equal to `"0.1.0"` or `"0.2.0"` (the parsed document keeps its declared version),
- a non-empty `glyphs` array with valid fields,
- `colourHex` matching `colour`,
- `reply` absent in `"0.1.0"` documents, and optional valid `sha256:` fingerprint in `"0.2.0"` documents,
- a `fingerprint` matching the recomputed fingerprint.

Violations produce `GM009`. This detects accidental or malicious edits to canonical JSON.

### 8.3 Reply links

`reply` links are resolved at the document-set level, not by the compiler:

- A single canonical document may already contain the parent glyph (for example, a thread file with two glyphs); the link is then internally resolved.
- Multiple canonical documents (for example, the three files of an exchange) form a set; a reply is resolved when a glyph with the referenced fingerprint is present in the same set.
- If a referenced parent is absent from the verified set, thread verification reports `GM011`. The source still compiles, and the single document's fingerprint can still be valid; the missing parent only means the link itself cannot be confirmed from the supplied files.
- Thread verification is local and file-based. There is no server lookup and no timestamp ordering.

The reference CLI exposes this as:

```sh
mote verify parent/mote.json reply/mote.json
```

## 9. Deterministic rendering

Rendering is a pure function of a canonical `Glyph`.

### 9.1 Glyph (SVG)

The reference renderer produces a 512×512 SVG with:

- a seeded PRNG (`mulberry32`) seeded from the first 32 bits of the fingerprint's SHA-256 hex;
- a radial glow of the base colour whose opacity scales with `intensity`;
- an outer ring with dash pattern determined by `pulse` (`still` solid; `slow`, `steady`, `quick` progressively finer dashes);
- tick marks around the ring (`still` 8, `slow` 12, `steady` 16, `quick` 24);
- a radial rosette whose symmetry is `clamp(tone.length + 2, 3, 8)`, with a second smaller rotated rosette;
- an inner ring and next-to-centre pulse arcs (1–3 arcs depending on pulse);
- 1–3 orbiting motes;
- a central four-point sparkle sized by `intensity`.

Light base colours are darkened for stroke contrast. The `<title>` contains the glyph name; `<metadata>` contains the version and fingerprint. No external resources, scripts, filters or fonts are embedded. Reference implementation `src/glyph.ts` is normative for visual details in v0.1.

### 9.2 Sound

Pulse → tempo:

| Pulse | BPM |
|---|---|
| `still` | 48 |
| `slow` | 72 |
| `steady` | 96 |
| `quick` | 132 |

Derived values (`I` = intensity):

```text
step            = (60 / bpm) × 0.5
noteDuration    = max(0.42, step × 1.9)
attackSeconds   = round3(0.018 + (1 − I) × 0.022)
releaseSeconds  = round3(0.3 + (1 − I) × 0.18)
voiceDuration   = noteDuration + releaseSeconds
voiceGain       = round3(1 / sqrt(tone.length))
masterGain      = round3(0.5 + I × 0.35)
durationSeconds = round3(max(0.8, lastVoiceStart + voiceDuration + 0.05))
```

#### Fingerprint-sensitive voice colour

Every glyph's voice is subtly coloured by its fingerprint, so different meanings never share the same voice even when their musical fields match. Take the first 12 bytes of the fingerprint's SHA-256 hex digest (after `sha256:`):

```text
unit(n)             = bytes[n] / 255
baseDetuneCents     = round2(-5 + ((bytes[0] × 256 + bytes[1]) / 65535) × 10)
secondHarmonicGain  = round3(0.20 + unit(2) × 0.12)
thirdHarmonicGain   = round3(0.06 + unit(3) × 0.10)
voiceDetuneCents(i) = round2(baseDetuneCents + (-1 + unit(4 + i) × 2))
baseFrequency       = toneFrequency(tone[i])
frequency(i)        = round4(baseFrequency × 2^(voiceDetuneCents(i) / 1200))
```

Each tone (in order) becomes a sine voice starting at `index × step`, with `detuneCents = voiceDetuneCents(i)` and harmonics at multiples 1 (gain 1), 2 (`secondHarmonicGain`), 3 (`thirdHarmonicGain`). The `*.sound.json` recipe includes the glyph's full `fingerprint`.

Rounding in `*.sound.json`: voice frequencies to 4 decimals, `detuneCents` to 2 decimals, harmonic gains and all other values to 3 decimals.

WAV output: 44.1 kHz, mono, 16-bit little-endian PCM, 20 ms global fade, peak limited to 0.92. The WAV is generated from the exact `*.sound.json` recipe, so a conforming WebAudio implementation can reproduce the sound. Reference implementation `src/sound.ts` is normative for v0.1.

## 10. Error codes

Diagnostics render as:

```text
error[GM007]: message
  --> file.mote:8:15
  hint: repair hint
```

| Code | Meaning |
|---|---|
| `GM001` | Lexical error — unexpected character, invalid string escape or unterminated string |
| `GM002` | Syntax error — unexpected token / missing `:`, `{`, `}`, or trailing tokens after a value |
| `GM003` | Duplicate glyph name in a file |
| `GM004` | Duplicate field in a glyph |
| `GM005` | Unknown field |
| `GM006` | Missing required field |
| `GM007` | Invalid value (memory/emotion/colour/tone/intensity/pulse/name) |
| `GM008` | No glyphs in file |
| `GM009` | Invalid or tampered canonical JSON |
| `GM010` | CLI / I/O error |
| `GM011` | Unresolved reply reference (referenced parent not present in the verified file set) |

Multiple `GM003`/`GM004`/`GM005`/`GM006`/`GM007` errors may be reported together; parse errors are reported at the first syntax failure.

## 11. Limits and safety

- File size: no hard limit in the compiler; agents should keep files small (one glyph is typically < 500 bytes).
- Memory strings: ≤ 500 code points; emotion ≤ 80; tones ≤ 8; glyph names ≤ 64.
- No loops, recursion, imports or execution in the language; sources cannot run code or read files.
- Output file names use the validated glyph name (`[A-Za-z][A-Za-z0-9_-]*`); paths are joined to the chosen output directory.
- Compiled SVG contains no scripts or external references.

## 12. Conformance

A conforming v0.1 implementation:

1. compiles all files in `examples/` with no errors;
2. produces identical canonical JSON and fingerprints for equivalent sources (different field order, glyph sugar vs ASCII);
3. rejects each invalid case class with the matching `GMxxx` code;
4. produces byte-identical SVG and WAV output for the same canonical glyph on repeated runs;
5. round-trips `mote.json` through canonical validation and rendering;
6. preserves v0.1.0 fingerprints for glyphs without `reply`, accepts v0.1.0 canonical documents without `reply`, and resolves or reports `reply` links in a verified set.

Version `0.2.0` is pre-1.0; incompatible grammar or rendering changes must bump the version and update this specification.

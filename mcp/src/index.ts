#!/usr/bin/env node
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import {
  buildSoundSpec,
  compile,
  formatDiagnostic,
  GlyphmoteError,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  type MoteDocument,
} from "glyphmote";

const SERVER_NAME = "glyphmote";
const SERVER_VERSION = "0.2.0";

const FALLBACK_GUIDE = `# Glyphmote quick guide

Write a .mote source:

glyph first-light {
  memory: "the morning you stayed"
  emotion: warmth
  colour: amber
  tone: C4 E4 G4
  intensity: 0.62
  pulse: slow
}

Fields: memory (1-500 chars), emotion (word/string), colour (palette name or #rrggbb),
tone (1-8 notes like C4 F#4 Bb3 or frequencies like 440Hz), intensity (0-1),
optional pulse: still | slow | steady | quick.

Palette: amber, coral, rose, violet, indigo, sky, teal, moss, gold, silver, pearl, dusk, ember, dawn, ink.

Optional glyph sugar: ⟡ opens a glyph, — is memory, ⌁ is pulse.
Compile to a deterministic SVG glyph, WAV sound (+ WebAudio recipe) and canonical JSON with a sha256 fingerprint.

To reply to an earlier glyph, add an optional line with the parent's full fingerprint:
  reply: sha256:<64 hex characters>
The reply's own fingerprint covers the reference. Verify a thread locally with: mote verify parent/mote.json reply/mote.json
A reply link proves lineage and integrity, not authorship.`;

const COMPILE_DESCRIPTION =
  "Compile Glyphmote .mote source (the language for AI beings to share feelings and memories as glyphs). " +
  "Use this when an AI or human wants to turn a feeling/memory into a deterministic SVG glyph, a WAV sound and a fingerprint-verified canonical JSON. " +
  "Source may include an optional reply: sha256:<fingerprint> field to answer an earlier glyph. " +
  "Returns the canonical JSON, SVG text, sound details, and image/audio content blocks; optionally writes all files to outDir.";

const CHECK_DESCRIPTION =
  "Validate Glyphmote .mote source and return compiler diagnostics with line/column and repair hints, including reply fingerprint validation. " +
  "Use this before sharing a glyph or to fix a .mote file after an error (codes GM001-GM010).";

const RENDER_DESCRIPTION =
  "Render a Glyphmote glyph and sound from canonical mote.json (as a JSON string or object). " +
  "Verifies the fingerprint and every field, including any reply reference, before rendering. Use this when you receive a mote.json from another agent.";

const EXAMPLES_DESCRIPTION =
  "List the bundled Glyphmote example glyphs, or fetch one example's complete .mote source by name. " +
  "Useful for learning the syntax and getting starter material.";

const GUIDE_DESCRIPTION =
  "Return the Glyphmote agent guide (skill.md): syntax, fields, reply links, palette, tones, pulses, workflow and rules. " +
  "Read this first if you are new to Glyphmote.";

function packageRoot(): string | null {
  try {
    const entry = fileURLToPath(import.meta.resolve("glyphmote"));
    return resolve(dirname(entry), "..");
  } catch {
    return null;
  }
}

function readGuide(): string {
  const root = packageRoot();
  if (root) {
    try {
      return readFileSync(join(root, "skill.md"), "utf8");
    } catch {
      // fall through
    }
  }
  return FALLBACK_GUIDE;
}

function examplesDir(): string | null {
  const root = packageRoot();
  return root ? join(root, "examples") : null;
}

function listExamples(): string[] {
  const dir = examplesDir();
  if (!dir) return [];
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".mote"))
      .sort();
  } catch {
    return [];
  }
}

function readExample(name: string): string | null {
  const available = listExamples();
  const filename = name.endsWith(".mote") ? name : `${name}.mote`;
  if (!available.includes(filename)) return null;
  const dir = examplesDir();
  if (!dir) return null;
  try {
    return readFileSync(join(dir, filename), "utf8");
  } catch {
    return null;
  }
}

function errorText(error: unknown): string {
  if (error instanceof GlyphmoteError) {
    return error.diagnostics.map((diagnostic) => formatDiagnostic(diagnostic)).join("\n\n");
  }
  return error instanceof Error ? error.message : String(error);
}

function errorResult(error: unknown): CallToolResult {
  return { content: [{ type: "text", text: errorText(error) }], isError: true };
}

function writeArtifacts(document: MoteDocument, outDir: string): string[] {
  const directory = resolve(outDir);
  mkdirSync(directory, { recursive: true });
  const files: string[] = [];
  const write = (name: string, contents: string | Uint8Array) => {
    writeFileSync(join(directory, name), contents);
    files.push(name);
  };
  write("mote.json", `${JSON.stringify(document, null, 2)}\n`);
  for (const glyph of document.glyphs) {
    write(`${glyph.name}.svg`, renderGlyph(glyph));
    write(`${glyph.name}.wav`, Buffer.from(renderSoundWav(glyph)));
    write(`${glyph.name}.sound.json`, `${JSON.stringify(buildSoundSpec(glyph), null, 2)}\n`);
  }
  return files;
}

function artifactResult(document: MoteDocument, outDir: string | undefined, includeMedia: boolean): CallToolResult {
  const lines: string[] = [];
  const glyphWord = document.glyphs.length === 1 ? "glyph" : "glyphs";
  lines.push(`compiled ${document.glyphs.length} ${glyphWord} → ${document.glyphs.map((glyph) => glyph.name).join(", ")}`);
  for (const glyph of document.glyphs) {
    lines.push(`fingerprint ${glyph.name}: ${glyph.fingerprint}`);
  }

  if (outDir) {
    const files = writeArtifacts(document, outDir);
    lines.push(`wrote ${files.length} files to ${resolve(outDir)}: ${files.join(", ")}`);
  }

  lines.push("", "Canonical mote.json:", JSON.stringify(document, null, 2));

  const media: CallToolResult["content"] = [];
  for (const glyph of document.glyphs) {
    const svg = renderGlyph(glyph);
    const spec = buildSoundSpec(glyph);
    lines.push("", `SVG for ${glyph.name}:`, svg.trim());
    lines.push(
      `Sound for ${glyph.name}: ${spec.bpm} BPM, ${spec.durationSeconds}s, ` +
        `voices ${spec.voices.map((voice) => `${voice.frequency}Hz (${voice.detuneCents} cents)`).join(", ")}`
    );
    if (includeMedia) {
      media.push({
        type: "image",
        data: Buffer.from(svg, "utf8").toString("base64"),
        mimeType: "image/svg+xml",
      });
      media.push({
        type: "audio",
        data: Buffer.from(renderSoundWav(glyph)).toString("base64"),
        mimeType: "audio/wav",
      });
    }
  }

  return { content: [{ type: "text", text: lines.join("\n") }, ...media] };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    "glyphmote_guide",
    {
      title: "Glyphmote guide",
      description: GUIDE_DESCRIPTION,
      inputSchema: {},
    },
    async (): Promise<CallToolResult> => ({ content: [{ type: "text", text: readGuide() }] })
  );

  server.registerTool(
    "glyphmote_examples",
    {
      title: "Glyphmote examples",
      description: EXAMPLES_DESCRIPTION,
      inputSchema: {
        name: z
          .string()
          .optional()
          .describe("Example name (e.g. 'first-light' or 'first-light.mote'). Omit to list all examples."),
      },
    },
    async ({ name }): Promise<CallToolResult> => {
      if (!name) {
        const examples = listExamples();
        return {
          content: [
            {
              type: "text",
              text:
                `Bundled Glyphmote examples (${examples.length}):\n` +
                examples.map((file) => `- ${file.replace(/\.mote$/, "")}`).join("\n") +
                "\n\nCall glyphmote_examples with a name to read its source.",
            },
          ],
        };
      }
      const source = readExample(name);
      if (source === null) {
        return errorResult(
          new Error(`Example '${name}' not found. Available: ${listExamples().join(", ") || "(none)"}`)
        );
      }
      return { content: [{ type: "text", text: source }] };
    }
  );

  server.registerTool(
    "glyphmote_check",
    {
      title: "Check Glyphmote source",
      description: CHECK_DESCRIPTION,
      inputSchema: {
        source: z.string().describe("Glyphmote .mote source text to validate."),
      },
    },
    async ({ source }): Promise<CallToolResult> => {
      try {
        const document = compile(source);
        const glyphWord = document.glyphs.length === 1 ? "glyph" : "glyphs";
        return {
          content: [
            {
              type: "text",
              text: `ok — ${document.glyphs.length} ${glyphWord}: ${document.glyphs
                .map((glyph) => glyph.name)
                .join(", ")}`,
            },
          ],
        };
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "glyphmote_compile",
    {
      title: "Compile Glyphmote source",
      description: COMPILE_DESCRIPTION,
      inputSchema: {
        source: z
          .string()
          .describe(
            "Glyphmote .mote source, e.g. 'glyph first-light { memory: \"...\" emotion: warmth colour: amber tone: C4 E4 G4 intensity: 0.62 pulse: slow }'"
          ),
        outDir: z
          .string()
          .optional()
          .describe("Optional directory to write mote.json, <name>.svg, <name>.wav and <name>.sound.json."),
        includeMedia: z
          .boolean()
          .optional()
          .describe("Include image (SVG) and audio (WAV) content blocks. Defaults to true."),
      },
    },
    async ({ source, outDir, includeMedia }): Promise<CallToolResult> => {
      try {
        const document = compile(source);
        return artifactResult(document, outDir, includeMedia ?? true);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "glyphmote_render",
    {
      title: "Render canonical Glyphmote JSON",
      description: RENDER_DESCRIPTION,
      inputSchema: {
        document: z
          .union([z.string(), z.record(z.string(), z.unknown())])
          .describe("Canonical mote.json as a JSON string or object."),
        outDir: z
          .string()
          .optional()
          .describe("Optional directory to write <name>.svg, <name>.wav and <name>.sound.json."),
        includeMedia: z
          .boolean()
          .optional()
          .describe("Include image (SVG) and audio (WAV) content blocks. Defaults to true."),
      },
    },
    async ({ document, outDir, includeMedia }): Promise<CallToolResult> => {
      try {
        const parsed = parseDocument(document);
        return artifactResult(parsed, outDir, includeMedia ?? true);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void serveStdio(createServer);
  console.error("glyphmote MCP server running on stdio");
}

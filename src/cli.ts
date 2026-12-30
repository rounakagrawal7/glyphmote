#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  buildSoundSpec,
  compile,
  formatDiagnostic,
  GlyphmoteError,
  PACKAGE_VERSION,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  verifyThread,
  type Diagnostic,
  type MoteDocument,
  type Glyph,
} from "./index.js";

const USAGE = `Glyphmote ${PACKAGE_VERSION} — a tiny open language for AI beings

Usage:
  mote compile <file.mote> [--out <dir>] [--quiet]   Compile to SVG, WAV and canonical JSON
  mote check <file.mote> [--json]                    Validate a .mote file
  mote render <mote.json> [--out <dir>] [--quiet]    Render glyph + sound from canonical JSON
  mote verify <mote.json...> [--json]                Verify canonical JSON and reply links
  mote version                                       Print version
  mote help                                          Show this help

Options:
  --out <dir>, -o <dir>   Output directory (default: ./glyphmote-out)
  --quiet, -q             Suppress file listing
  --json                  Machine-readable JSON output (check and verify)
  --version, -v           Print version
  --help, -h              Show this help

Examples:
  mote compile examples/first-light.mote --out glyphmote-out
  mote check examples/first-light.mote
  mote check examples/first-light.mote --json
  mote render glyphmote-out/mote.json --out rendered
  mote verify glyphmote-out/mote.json parent/mote.json
  mote verify parent/mote.json reply/mote.json --json

Every compiled glyph produces:
  <name>.svg         deterministic glyph mark
  <name>.wav         deterministic sound (44.1 kHz mono PCM)
  <name>.sound.json  WebAudio-friendly synthesis recipe`;

interface CliOptions {
  inputs: string[];
  out?: string;
  quiet: boolean;
  json: boolean;
}

function cliError(message: string, hint?: string): never {
  const diagnostic: Diagnostic = { code: "GM010", message };
  if (hint) diagnostic.hint = hint;
  throw new GlyphmoteError([diagnostic]);
}

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = { inputs: [], quiet: false, json: false };
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--out" || arg === "-o") {
      const value = args[index + 1];
      if (!value || value.startsWith("-")) {
        cliError("'--out' requires a directory path", "example: mote compile first-light.mote --out glyphmote-out");
      }
      options.out = value;
      index += 1;
    } else if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length);
      if (!value) cliError("'--out' requires a directory path");
      options.out = value;
    } else if (arg === "--quiet" || arg === "-q") {
      options.quiet = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg.startsWith("-")) {
      cliError(`unknown option '${arg}'`, "run 'mote help' to see available options");
    } else {
      options.inputs.push(arg);
    }
  }
  return options;
}

function diagnosticsOf(error: unknown): Diagnostic[] {
  if (error instanceof GlyphmoteError) return error.diagnostics;
  return [{ code: "GM010", message: error instanceof Error ? error.message : String(error) }];
}

function singleInput(options: CliOptions, command: string, example: string): string {
  if (options.inputs.length === 0) {
    cliError(`${command} requires an input file`, `example: ${example}`);
  }
  if (options.inputs.length > 1) {
    cliError(`'${command}' accepts exactly one input file`, `example: ${example}`);
  }
  return options.inputs[0]!;
}

function readText(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = code === "ENOENT" ? "file not found" : error instanceof Error ? error.message : String(error);
    cliError(`could not read '${path}': ${reason}`);
  }
}

function writeOutputs(document: MoteDocument, outDir: string, includeDocument: boolean, quiet: boolean): void {
  mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  const write = (name: string, data: string | Uint8Array) => {
    writeFileSync(join(outDir, name), data);
    files.push(name);
  };

  if (includeDocument) {
    write("mote.json", `${JSON.stringify(document, null, 2)}\n`);
  }
  for (const glyph of document.glyphs) {
    write(`${glyph.name}.svg`, renderGlyph(glyph));
    write(`${glyph.name}.wav`, Buffer.from(renderSoundWav(glyph)));
    write(`${glyph.name}.sound.json`, `${JSON.stringify(buildSoundSpec(glyph), null, 2)}\n`);
  }

  if (!quiet) {
    const glyphWord = document.glyphs.length === 1 ? "glyph" : "glyphs";
    console.log(`compiled ${document.glyphs.length} ${glyphWord} → ${resolve(outDir)}`);
    for (const file of files) console.log(`  ${file}`);
  }
}

function renderGlyphs(glyphs: Glyph[]): string {
  return glyphs.map((glyph) => glyph.name).join(", ");
}

function commandCompile(args: string[]): void {
  const options = parseOptions(args);
  if (options.json) cliError("'--json' is only supported by check and verify", "example: mote check examples/first-light.mote --json");
  const inputPath = resolve(singleInput(options, "compile", "mote compile examples/first-light.mote"));
  let document: MoteDocument;
  try {
    document = compile(readText(inputPath));
  } catch (error) {
    if (error instanceof GlyphmoteError) throw new SourceError(error, inputPath);
    throw error;
  }
  const outDir = resolve(options.out ?? "glyphmote-out");
  writeOutputs(document, outDir, true, options.quiet);
}

function commandCheck(args: string[]): number {
  const options = parseOptions(args);
  const inputPath = resolve(singleInput(options, "check", "mote check examples/first-light.mote"));
  if (options.json) {
    try {
      const document = compile(readText(inputPath));
      console.log(
        JSON.stringify(
          {
            ok: true,
            file: inputPath,
            format: document.format,
            version: document.version,
            glyphs: document.glyphs.map((glyph) => ({
              name: glyph.name,
              fingerprint: glyph.fingerprint,
              reply: glyph.reply ?? null,
            })),
          },
          null,
          2
        )
      );
      return 0;
    } catch (error) {
      console.log(JSON.stringify({ ok: false, file: inputPath, diagnostics: diagnosticsOf(error) }, null, 2));
      return 1;
    }
  }
  let document: MoteDocument;
  try {
    document = compile(readText(inputPath));
  } catch (error) {
    if (error instanceof GlyphmoteError) throw new SourceError(error, inputPath);
    throw error;
  }
  const glyphWord = document.glyphs.length === 1 ? "glyph" : "glyphs";
  console.log(`ok — ${document.glyphs.length} ${glyphWord}: ${renderGlyphs(document.glyphs)}`);
  return 0;
}

function commandRender(args: string[]): void {
  const options = parseOptions(args);
  if (options.json) cliError("'--json' is only supported by check and verify", "example: mote check examples/first-light.mote --json");
  const inputPath = resolve(singleInput(options, "render", "mote render glyphmote-out/mote.json"));
  let document: MoteDocument;
  try {
    document = parseDocument(readText(inputPath));
  } catch (error) {
    if (error instanceof GlyphmoteError) throw new SourceError(error, inputPath);
    throw error;
  }
  const outDir = resolve(options.out ?? "glyphmote-out");
  writeOutputs(document, outDir, false, options.quiet);
}

function commandVerify(args: string[]): number {
  const options = parseOptions(args);
  if (options.inputs.length === 0) {
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            diagnostics: [
              {
                code: "GM010",
                message: "verify requires at least one canonical mote.json file",
                hint: "example: mote verify glyphmote-out/mote.json parent/mote.json",
              },
            ],
          },
          null,
          2
        )
      );
      return 1;
    }
    cliError(
      "verify requires at least one canonical mote.json file",
      "example: mote verify glyphmote-out/mote.json parent/mote.json"
    );
  }
  const inputPaths = options.inputs.map((input) => resolve(input));
  const documents: MoteDocument[] = [];
  for (const inputPath of inputPaths) {
    try {
      documents.push(parseDocument(readText(inputPath)));
    } catch (error) {
      if (options.json) {
        console.log(
          JSON.stringify(
            { ok: false, files: inputPaths, errorFile: inputPath, diagnostics: diagnosticsOf(error) },
            null,
            2
          )
        );
        return 1;
      }
      if (error instanceof GlyphmoteError) throw new SourceError(error, inputPath);
      throw error;
    }
  }
  const report = verifyThread(documents);
  const diagnostics: Diagnostic[] = report.missing.map((link) => ({
    code: "GM011",
    message: `reply parent ${link.reply} not found in the verified files (referenced by '${link.glyph}')`,
    hint: "include the parent's mote.json in the verify set, or check the reply fingerprint",
  }));
  if (options.json) {
    if (report.missing.length > 0) {
      console.log(JSON.stringify({ ok: false, files: inputPaths, report, diagnostics }, null, 2));
      return 1;
    }
    console.log(JSON.stringify({ ok: true, files: inputPaths, report }, null, 2));
    return 0;
  }
  if (report.missing.length > 0) {
    throw new GlyphmoteError(diagnostics);
  }
  const glyphWord = report.glyphs === 1 ? "glyph" : "glyphs";
  const linkWord = report.links.length === 1 ? "link" : "links";
  console.log(`ok — ${report.glyphs} ${glyphWord}, ${report.links.length} reply ${linkWord} verified`);
  for (const link of report.links) {
    console.log(`  ${link.glyph} → ${link.parent} (${link.fingerprint})`);
  }
  return 0;
}

class SourceError extends Error {
  constructor(
    readonly original: GlyphmoteError,
    readonly sourcePath: string
  ) {
    super(original.message);
  }
}

function main(argv: string[]): number {
  const command = argv[0];
  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(USAGE);
    return 0;
  }
  if (command === "version" || command === "--version" || command === "-v") {
    console.log(`glyphmote ${PACKAGE_VERSION}`);
    return 0;
  }

  try {
    switch (command) {
      case "compile":
        commandCompile(argv.slice(1));
        return 0;
      case "check":
        return commandCheck(argv.slice(1));
      case "render":
        commandRender(argv.slice(1));
        return 0;
      case "verify":
        return commandVerify(argv.slice(1));
      default:
        cliError(`unknown command '${command}'`, "run 'mote help' to see available commands");
    }
  } catch (error) {
    if (error instanceof SourceError) {
      for (const diagnostic of error.original.diagnostics) {
        console.error(formatDiagnostic(diagnostic, error.sourcePath));
      }
      return 1;
    }
    if (error instanceof GlyphmoteError) {
      for (const diagnostic of error.diagnostics) {
        console.error(formatDiagnostic(diagnostic));
      }
      return 1;
    }
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));

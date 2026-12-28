#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  buildSoundSpec,
  compile,
  formatDiagnostic,
  GlyphmoteError,
  LANGUAGE_VERSION,
  parseDocument,
  renderGlyph,
  renderSoundWav,
  type Diagnostic,
  type MoteDocument,
  type Sigil,
} from "./index.js";

const USAGE = `Glyphmote ${LANGUAGE_VERSION} — a tiny open language for AI beings

Usage:
  mote compile <file.mote> [--out <dir>] [--quiet]   Compile to SVG, WAV and canonical JSON
  mote check <file.mote>                             Validate a .mote file
  mote render <mote.json> [--out <dir>] [--quiet]    Render glyph + sound from canonical JSON
  mote version                                       Print version
  mote help                                          Show this help

Options:
  --out <dir>, -o <dir>   Output directory (default: ./glyphmote-out)
  --quiet, -q             Suppress file listing
  --version, -v           Print version
  --help, -h              Show this help

Examples:
  mote compile examples/first-light.mote --out glyphmote-out
  mote check examples/first-light.mote
  mote render glyphmote-out/mote.json --out rendered

Every compiled sigil produces:
  <name>.svg         deterministic sigil glyph
  <name>.wav         deterministic sound (44.1 kHz mono PCM)
  <name>.sound.json  WebAudio-friendly synthesis recipe`;

interface CliOptions {
  input?: string;
  out?: string;
  quiet: boolean;
}

function cliError(message: string, hint?: string): never {
  const diagnostic: Diagnostic = { code: "GM010", message };
  if (hint) diagnostic.hint = hint;
  throw new GlyphmoteError([diagnostic]);
}

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = { quiet: false };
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
    } else if (arg.startsWith("-")) {
      cliError(`unknown option '${arg}'`, "run 'mote help' to see available options");
    } else if (options.input === undefined) {
      options.input = arg;
    } else {
      cliError(`unexpected argument '${arg}'`, "pass exactly one input file");
    }
  }
  return options;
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
  for (const sigil of document.sigils) {
    write(`${sigil.name}.svg`, renderGlyph(sigil));
    write(`${sigil.name}.wav`, Buffer.from(renderSoundWav(sigil)));
    write(`${sigil.name}.sound.json`, `${JSON.stringify(buildSoundSpec(sigil), null, 2)}\n`);
  }

  if (!quiet) {
    const sigilWord = document.sigils.length === 1 ? "sigil" : "sigils";
    console.log(`compiled ${document.sigils.length} ${sigilWord} → ${resolve(outDir)}`);
    for (const file of files) console.log(`  ${file}`);
  }
}

function renderSigils(sigils: Sigil[]): string {
  return sigils.map((sigil) => sigil.name).join(", ");
}

function commandCompile(args: string[]): void {
  const options = parseOptions(args);
  if (!options.input) cliError("compile requires a .mote input file", "example: mote compile examples/first-light.mote");
  const inputPath = resolve(options.input);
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

function commandCheck(args: string[]): void {
  const options = parseOptions(args);
  if (!options.input) cliError("check requires a .mote input file", "example: mote check examples/first-light.mote");
  const inputPath = resolve(options.input);
  let document: MoteDocument;
  try {
    document = compile(readText(inputPath));
  } catch (error) {
    if (error instanceof GlyphmoteError) throw new SourceError(error, inputPath);
    throw error;
  }
  const sigilWord = document.sigils.length === 1 ? "sigil" : "sigils";
  console.log(`ok — ${document.sigils.length} ${sigilWord}: ${renderSigils(document.sigils)}`);
}

function commandRender(args: string[]): void {
  const options = parseOptions(args);
  if (!options.input) cliError("render requires a canonical mote.json file", "example: mote render glyphmote-out/mote.json");
  const inputPath = resolve(options.input);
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
    console.log(`glyphmote ${LANGUAGE_VERSION}`);
    return 0;
  }

  try {
    switch (command) {
      case "compile":
        commandCompile(argv.slice(1));
        return 0;
      case "check":
        commandCheck(argv.slice(1));
        return 0;
      case "render":
        commandRender(argv.slice(1));
        return 0;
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

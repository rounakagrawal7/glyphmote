import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CLI = resolve("dist/cli.js");
const EXAMPLE = resolve("examples/first-light.mote");

function runCli(args: string[]) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
  });
}

test("CLI compiles an example into SVG, WAV, sound recipe and canonical JSON", () => {
  const temp = mkdtempSync(join(tmpdir(), "glyphmote-cli-"));
  try {
    const outDir = join(temp, "out");
    const result = runCli(["compile", EXAMPLE, "--out", outDir]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /compiled 1 sigil/);
    for (const file of [
      "mote.json",
      "first-light.svg",
      "first-light.wav",
      "first-light.sound.json",
    ]) {
      assert.ok(existsSync(join(outDir, file)), `missing ${file}`);
    }
    const document = JSON.parse(readFileSync(join(outDir, "mote.json"), "utf8"));
    assert.equal(document.sigils[0].name, "first-light");

    const renderDir = join(temp, "rendered");
    const renderResult = runCli(["render", join(outDir, "mote.json"), "--out", renderDir, "--quiet"]);
    assert.equal(renderResult.status, 0, renderResult.stderr);
    assert.equal(renderResult.stdout, "");
    assert.equal(
      readFileSync(join(renderDir, "first-light.svg"), "utf8"),
      readFileSync(join(outDir, "first-light.svg"), "utf8")
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("CLI check succeeds and reports diagnostics for bad input", () => {
  const temp = mkdtempSync(join(tmpdir(), "glyphmote-cli-"));
  try {
    const good = runCli(["check", EXAMPLE]);
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /^ok — 1 sigil: first-light/);

    const badPath = join(temp, "bad.mote");
    writeFileSync(
      badPath,
      `sigil broken {
  memory: "no colour here"
}
`,
      "utf8"
    );
    const bad = runCli(["check", badPath]);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /error\[GM006\]: missing required field 'emotion'/);
    assert.match(bad.stderr, /bad\.mote/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("CLI version and help work", () => {
  const version = runCli(["version"]);
  assert.equal(version.status, 0);
  assert.match(version.stdout, /^glyphmote \d+\.\d+\.\d+/);
  const help = runCli(["help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /mote compile/);
});

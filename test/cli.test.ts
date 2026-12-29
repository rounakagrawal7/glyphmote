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
    assert.match(result.stdout, /compiled 1 glyph/);
    for (const file of [
      "mote.json",
      "first-light.svg",
      "first-light.wav",
      "first-light.sound.json",
    ]) {
      assert.ok(existsSync(join(outDir, file)), `missing ${file}`);
    }
    const document = JSON.parse(readFileSync(join(outDir, "mote.json"), "utf8"));
    assert.equal(document.glyphs[0].name, "first-light");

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
    assert.match(good.stdout, /^ok — 1 glyph: first-light/);

    const badPath = join(temp, "bad.mote");
    writeFileSync(
      badPath,
      `glyph broken {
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

test("CLI verify checks reply chains and reports missing parents", () => {
  const temp = mkdtempSync(join(tmpdir(), "glyphmote-cli-"));
  try {
    const parentMote = join(temp, "parent.mote");
    const replyMote = join(temp, "reply.mote");
    const parentOut = join(temp, "parent-out");
    const replyOut = join(temp, "reply-out");

    writeFileSync(
      parentMote,
      `glyph parent-light {
  memory: "the morning you stayed"
  emotion: warmth
  colour: amber
  tone: C4 E4 G4
  intensity: 0.62
  pulse: slow
}
`,
      "utf8"
    );
    const parentCompile = runCli(["compile", parentMote, "--out", parentOut, "--quiet"]);
    assert.equal(parentCompile.status, 0, parentCompile.stderr);
    const parentDoc = JSON.parse(readFileSync(join(parentOut, "mote.json"), "utf8"));
    const parentFingerprint = parentDoc.glyphs[0].fingerprint as string;

    writeFileSync(
      replyMote,
      `glyph reply-light {
  memory: "the morning you stayed, remembered again"
  emotion: warmth
  colour: dawn
  tone: C4 E4 G4 C5
  intensity: 0.7
  pulse: steady
  reply: ${parentFingerprint}
}
`,
      "utf8"
    );
    const replyCompile = runCli(["compile", replyMote, "--out", replyOut, "--quiet"]);
    assert.equal(replyCompile.status, 0, replyCompile.stderr);
    const replyDoc = JSON.parse(readFileSync(join(replyOut, "mote.json"), "utf8"));
    assert.equal(replyDoc.glyphs[0].reply, parentFingerprint);

    const verified = runCli(["verify", join(parentOut, "mote.json"), join(replyOut, "mote.json")]);
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /2 glyphs, 1 reply link verified/);
    assert.match(verified.stdout, /reply-light → parent-light/);

    const missing = runCli(["verify", join(replyOut, "mote.json")]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /error\[GM011\]: reply parent sha256:/);
    assert.match(missing.stderr, /not found in the verified files/);
    assert.match(missing.stderr, /referenced by 'reply-light'/);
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

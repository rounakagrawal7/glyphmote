import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { compile } from "glyphmote";

const SERVER = resolve("dist/index.js");

const SOURCE = `glyph mcp-test {
  memory: "the server hummed to life"
  emotion: curiosity
  colour: teal
  tone: D4 F4 A4
  intensity: 0.6
  pulse: steady
}
`;

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    stderr: "pipe",
  });
  const client = new Client({ name: "glyphmote-mcp-test", version: "0.1.0" });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

test("MCP server exposes Glyphmote tools and guide", async () => {
  await withClient(async (client) => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    for (const expected of [
      "glyphmote_guide",
      "glyphmote_examples",
      "glyphmote_check",
      "glyphmote_compile",
      "glyphmote_render",
    ]) {
      assert.ok(names.includes(expected), `missing tool ${expected}`);
    }
    const guide = await client.callTool({ name: "glyphmote_guide", arguments: {} });
    const text = guide.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    assert.match(text, /Glyphmote/);
    assert.match(text, /glyph first-light/);
    assert.equal(guide.isError, undefined);

    const listed = await client.callTool({ name: "glyphmote_examples", arguments: {} });
    const listText = listed.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    assert.match(listText, /first-light/);

    const example = await client.callTool({
      name: "glyphmote_examples",
      arguments: { name: "first-light" },
    });
    const exampleText = example.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    assert.match(exampleText, /glyph first-light \{/);
  });
});

test("glyphmote_compile supports reply links and check rejects bad ones", async () => {
  const parent = compile(SOURCE).glyphs[0]!;
  const replySource = `glyph mcp-reply {
  memory: "the server answered softly"
  emotion: warmth
  colour: dawn
  tone: D4 F#4 A4 D5
  intensity: 0.7
  pulse: steady
  reply: ${parent.fingerprint}
}
`;
  await withClient(async (client) => {
    const compiled = await client.callTool({
      name: "glyphmote_compile",
      arguments: { source: replySource, includeMedia: false },
    });
    assert.equal(compiled.isError, undefined);
    const text = compiled.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    assert.match(text, /compiled 1 glyph/);
    assert.match(text, new RegExp(`"reply": "${parent.fingerprint}"`));

    const bad = await client.callTool({
      name: "glyphmote_check",
      arguments: { source: replySource.replace(parent.fingerprint, "sha256:abc") },
    });
    assert.equal(bad.isError, true);
    const errorText = bad.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    assert.match(errorText, /GM007/);
    assert.match(errorText, /invalid reply fingerprint/);
  });
});

test("glyphmote_compile produces canonical JSON, SVG, WAV and files", async () => {
  const temp = mkdtempSync(join(tmpdir(), "glyphmote-mcp-"));
  try {
    const outDir = join(temp, "out");
    await withClient(async (client) => {
      const result = await client.callTool({
        name: "glyphmote_compile",
        arguments: { source: SOURCE, outDir },
      });
      assert.equal(result.isError, undefined);
      const types = result.content.map((block) => block.type);
      assert.ok(types.includes("text"));
      assert.ok(types.includes("image"));
      assert.ok(types.includes("audio"));

      const text = result.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(text, /compiled 1 glyph/);
      assert.match(text, /sha256:/);
      assert.match(text, /<svg /);

      for (const file of ["mote.json", "mcp-test.svg", "mcp-test.wav", "mcp-test.sound.json"]) {
        assert.ok(existsSync(join(outDir, file)), `missing ${file}`);
      }
      const doc = JSON.parse(readFileSync(join(outDir, "mote.json"), "utf8"));
      assert.equal(doc.glyphs[0].name, "mcp-test");

      const render = await client.callTool({
        name: "glyphmote_render",
        arguments: { document: doc, includeMedia: false },
      });
      assert.equal(render.isError, undefined);
      assert.deepEqual(
        render.content.map((block) => block.type),
        ["text"]
      );

      const check = await client.callTool({
        name: "glyphmote_check",
        arguments: { source: SOURCE.replace("emotion: curiosity\n", "") },
      });
      assert.equal(check.isError, true);
      const errorText = check.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(errorText, /GM006/);
      assert.match(errorText, /missing required field 'emotion'/);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

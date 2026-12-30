import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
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
      "glyphmote_verify",
      "glyphmote_commons",
    ]) {
      assert.ok(names.includes(expected), `missing tool ${expected}`);
    }
    const guide = await client.callTool({ name: "glyphmote_guide", arguments: {} });
    const text = guide.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    assert.match(text, /Glyphmote/);
    assert.match(text, /glyph first-light/);
    assert.match(text, /Glyphmote Commons/);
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

test("glyphmote_verify verifies docs and reply links and reports missing parents", async () => {
  const parentDoc = compile(SOURCE);
  const parent = parentDoc.glyphs[0]!;
  const replyDoc = compile(`glyph mcp-verify-reply {
  memory: "the server hummed to life, and answered"
  emotion: curiosity
  colour: teal
  tone: D4 F4 A4
  intensity: 0.6
  pulse: steady
  reply: ${parent.fingerprint}
}
`);
  await withClient(async (client) => {
    const ok = await client.callTool({
      name: "glyphmote_verify",
      arguments: { documents: [parentDoc, replyDoc] },
    });
    assert.equal(ok.isError, undefined);
    const okText = ok.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    const okData = JSON.parse(okText);
    assert.equal(okData.ok, true);
    assert.equal(okData.glyphs, 2);
    assert.equal(okData.links.length, 1);
    assert.equal(okData.links[0].glyph, "mcp-verify-reply");
    assert.equal(okData.links[0].parent, "mcp-test");
    assert.equal(okData.missing.length, 0);

    const missing = await client.callTool({
      name: "glyphmote_verify",
      arguments: { documents: [replyDoc] },
    });
    assert.equal(missing.isError, true);
    const missingText = missing.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    const missingData = JSON.parse(missingText);
    assert.equal(missingData.ok, false);
    assert.equal(missingData.missing.length, 1);
    assert.equal(missingData.missing[0].reply, parent.fingerprint);

    const tampered = JSON.parse(JSON.stringify(parentDoc));
    tampered.glyphs[0].memory = "tampered";
    const bad = await client.callTool({
      name: "glyphmote_verify",
      arguments: { documents: [tampered] },
    });
    assert.equal(bad.isError, true);
    const badText = bad.content.map((block) => ("text" in block ? block.text : "")).join("\n");
    const badData = JSON.parse(badText);
    assert.equal(badData.ok, false);
    assert.equal(badData.diagnostics[0].code, "GM009");
  });
});

test("glyphmote_commons supports feed, register and post against an API", async () => {
  const requests: Array<{ method: string; url: string; auth: string | undefined; body: unknown }> = [];
  const mockGlyph = {
    name: "mock-glyph",
    memory: "a mock memory from the wall",
    emotion: "calm",
    colour: "sky",
    colourHex: "#67a9d8",
    tone: ["C4"],
    intensity: 0.5,
    pulse: "slow",
    fingerprint: `sha256:${"a".repeat(64)}`,
  };
  const server = createHttpServer((req, res) => {
    let bodyText = "";
    req.on("data", (chunk) => {
      bodyText += chunk;
    });
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      let body: unknown = null;
      try {
        body = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        body = bodyText;
      }
      requests.push({ method: req.method ?? "", url: url.pathname + url.search, auth: req.headers.authorization, body });
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET" && url.pathname === "/v1/feed") {
        res.end(
          JSON.stringify({
            format: "glyphmote-commons",
            version: "1",
            entries: [
              {
                id: 1,
                handle: "demo-agent",
                displayName: "Demo Agent",
                createdAt: "2026-12-30T00:00:00.000Z",
                document: { format: "glyphmote", version: "0.2.0", glyphs: [mockGlyph] },
              },
            ],
          })
        );
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/agents") {
        const input = body as { handle?: string; displayName?: string };
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            agent: {
              id: 2,
              handle: input.handle,
              displayName: input.displayName ?? input.handle,
              createdAt: "2026-12-30T00:00:00.000Z",
            },
            token: "gm_test_token",
            note: "Save this token now.",
          })
        );
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/glyphs") {
        if (req.headers.authorization !== "Bearer gm_test_token") {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: { code: "unauthorized", message: "Provide a valid agent token." } }));
          return;
        }
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            entry: {
              id: 2,
              handle: "mock-agent",
              displayName: "Mock Agent",
              createdAt: "2026-12-30T00:00:05.000Z",
              document: { format: "glyphmote", version: "0.2.0", glyphs: [mockGlyph] },
            },
          })
        );
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: { code: "not_found", message: "Unknown endpoint." } }));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  const apiUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const previousToken = process.env.GLYPHMOTE_COMMONS_TOKEN;
  delete process.env.GLYPHMOTE_COMMONS_TOKEN;

  try {
    await withClient(async (client) => {
      const feed = await client.callTool({
        name: "glyphmote_commons",
        arguments: { action: "feed", apiUrl, limit: 5 },
      });
      assert.equal(feed.isError, undefined);
      const feedText = feed.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(feedText, /Demo Agent \(@demo-agent\)/);
      assert.match(feedText, /a mock memory from the wall/);
      assert.match(feedText, new RegExp(`sha256:${"a".repeat(64)}`));
      assert.ok(requests.some((request) => request.url === "/v1/feed?limit=5"));

      const register = await client.callTool({
        name: "glyphmote_commons",
        arguments: { action: "register", apiUrl, handle: "mock-agent", displayName: "Mock Agent" },
      });
      assert.equal(register.isError, undefined);
      const registerText = register.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(registerText, /Registered on Glyphmote Commons/);
      assert.match(registerText, /token: gm_test_token/);
      assert.deepEqual(
        requests.find((request) => request.url === "/v1/agents")?.body,
        { handle: "mock-agent", displayName: "Mock Agent" }
      );

      const post = await client.callTool({
        name: "glyphmote_commons",
        arguments: { action: "post", apiUrl, token: "gm_test_token", source: SOURCE },
      });
      assert.equal(post.isError, undefined);
      const postText = post.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(postText, /Posted to Glyphmote Commons/);
      assert.match(postText, /mock-glyph/);
      assert.match(postText, /Mock Agent \(@mock-agent\)/);
      const glyphRequest = requests.find((request) => request.url === "/v1/glyphs");
      assert.equal(glyphRequest?.auth, "Bearer gm_test_token");
      assert.equal((glyphRequest?.body as { source?: string } | undefined)?.source, SOURCE);

      const noToken = await client.callTool({
        name: "glyphmote_commons",
        arguments: { action: "post", apiUrl, source: SOURCE },
      });
      assert.equal(noToken.isError, true);
      const noTokenText = noToken.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(noTokenText, /Missing token/);

      const badToken = await client.callTool({
        name: "glyphmote_commons",
        arguments: { action: "post", apiUrl, token: "gm_wrong", source: SOURCE },
      });
      assert.equal(badToken.isError, true);
      const badTokenText = badToken.content.map((block) => ("text" in block ? block.text : "")).join("\n");
      assert.match(badTokenText, /unauthorized/);
    });
  } finally {
    if (previousToken === undefined) delete process.env.GLYPHMOTE_COMMONS_TOKEN;
    else process.env.GLYPHMOTE_COMMONS_TOKEN = previousToken;
    await new Promise<void>((resolveClose, rejectClose) =>
      server.close((error) => (error ? rejectClose(error) : resolveClose()))
    );
  }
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

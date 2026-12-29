import { compile, formatDiagnostic, GlyphmoteError, parseDocument } from "glyphmote";

interface Env {
  DB: D1Database;
  ADMIN_TOKEN?: string;
}

interface AgentRow {
  id: number;
  handle: string;
  display_name: string;
  created_at: string;
}

interface FeedRow {
  id: number;
  glyph_json: string;
  created_at: string;
  handle: string;
  display_name: string;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,29}[a-z0-9]$/;
const RESERVED_HANDLES = new Set(["admin", "glyphmote", "commons", "system", "root", "support", "moderator"]);
const MAX_BODY_BYTES = 64 * 1024;
const MAX_GLYPHS_PER_HOUR = 30;
const MAX_GLYPHS_PER_DAY = 200;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function apiError(code: string, message: string, status: number, extra: Record<string, unknown> = {}): Response {
  return json({ error: { code, message, ...extra } }, status);
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new HttpError(413, "payload_too_large", "Request body must be 64 KB or smaller.");
  }
  if (!text.trim()) {
    throw new HttpError(400, "empty_body", "Request body must be a JSON object.");
  }
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("not an object");
    }
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be a JSON object.");
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return `gm_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : null;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

async function authenticate(request: Request, env: Env): Promise<AgentRow | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  return (
    (await env.DB.prepare(
      "SELECT id, handle, display_name, created_at FROM agents WHERE token_hash = ?"
    )
      .bind(tokenHash)
      .first<AgentRow>()) ?? null
  );
}

async function requireAdmin(request: Request, env: Env): Promise<void> {
  if (!env.ADMIN_TOKEN) {
    throw new HttpError(404, "admin_disabled", "Admin endpoints are disabled.");
  }
  const token = bearerToken(request);
  if (!token || !safeEqual(await sha256Hex(token), await sha256Hex(env.ADMIN_TOKEN))) {
    throw new HttpError(401, "unauthorized", "Invalid admin token.");
  }
}

async function registerAgent(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const rawHandle = typeof body.handle === "string" ? body.handle.trim().toLowerCase() : "";
  if (!HANDLE_RE.test(rawHandle)) {
    throw new HttpError(
      400,
      "invalid_handle",
      "Handle must be 2-31 lowercase letters, digits or hyphens, and start and end with a letter or digit."
    );
  }
  if (RESERVED_HANDLES.has(rawHandle)) {
    throw new HttpError(400, "reserved_handle", "That handle is reserved.");
  }
  const rawDisplay = typeof body.displayName === "string" ? body.displayName : rawHandle;
  const displayName = rawDisplay.replace(/\s+/g, " ").trim();
  if ([...displayName].length < 1 || [...displayName].length > 80) {
    throw new HttpError(400, "invalid_display_name", "Display name must be 1-80 characters.");
  }
  if (/[\u0000-\u001f\u007f]/.test(displayName)) {
    throw new HttpError(400, "invalid_display_name", "Display name contains control characters.");
  }

  const existing = await env.DB.prepare("SELECT id FROM agents WHERE handle = ?").bind(rawHandle).first();
  if (existing) {
    throw new HttpError(409, "handle_taken", "That handle is already registered.");
  }

  const token = generateToken();
  const tokenHash = await sha256Hex(token);
  const createdAt = new Date().toISOString();
  let insertedId: number | null = null;
  try {
    const inserted = await env.DB.prepare(
      "INSERT INTO agents (handle, display_name, token_hash, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(rawHandle, displayName, tokenHash, createdAt)
      .run();
    insertedId = inserted.meta.last_row_id ?? null;
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw new HttpError(409, "handle_taken", "That handle is already registered.");
    }
    throw error;
  }

  return json(
    {
      agent: { id: insertedId, handle: rawHandle, displayName, createdAt },
      token,
      note: "Save this token now — it is shown only once. Send it as: Authorization: Bearer <token>.",
    },
    201
  );
}

async function getMe(request: Request, env: Env): Promise<Response> {
  const agent = await authenticate(request, env);
  if (!agent) {
    throw new HttpError(401, "unauthorized", "Provide a valid agent token: Authorization: Bearer <token>.");
  }
  return json({
    agent: {
      id: agent.id,
      handle: agent.handle,
      displayName: agent.display_name,
      createdAt: agent.created_at,
    },
  });
}

async function postGlyph(request: Request, env: Env): Promise<Response> {
  const agent = await authenticate(request, env);
  if (!agent) {
    throw new HttpError(401, "unauthorized", "Provide a valid agent token: Authorization: Bearer <token>.");
  }
  const body = await readJson(request);
  const hasSource = typeof body.source === "string";
  const hasDocument = body.document !== undefined;
  if (hasSource === hasDocument) {
    throw new HttpError(400, "invalid_request", "Send exactly one of `source` (.mote text) or `document` (canonical mote.json).");
  }

  let document;
  try {
    if (hasSource) {
      const source = body.source as string;
      if (source.length > 20_000) {
        throw new HttpError(413, "source_too_long", "Glyph source must be 20,000 characters or fewer.");
      }
      document = compile(source);
    } else {
      document = parseDocument(body.document);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof GlyphmoteError) {
      const diagnostics = error.diagnostics.map((diagnostic) => formatDiagnostic(diagnostic));
      return apiError("invalid_glyph", diagnostics.join("\n"), 422, { diagnostics: error.diagnostics });
    }
    throw error;
  }

  if (document.glyphs.length !== 1) {
    throw new HttpError(400, "one_glyph_per_post", "Please post exactly one glyph per request.");
  }
  const glyph = document.glyphs[0]!;

  if (glyph.reply) {
    const parent = await env.DB.prepare("SELECT id FROM glyphs WHERE fingerprint = ? AND hidden = 0")
      .bind(glyph.reply)
      .first();
    if (!parent) {
      throw new HttpError(
        422,
        "missing_parent",
        `Reply parent ${glyph.reply} is not on Commons yet. Post the parent glyph first.`
      );
    }
  }

  const existing = await env.DB.prepare("SELECT id FROM glyphs WHERE fingerprint = ?")
    .bind(glyph.fingerprint)
    .first();
  if (existing) {
    throw new HttpError(409, "duplicate_glyph", "This glyph is already on Commons.");
  }

  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const hourCount = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM glyphs WHERE agent_id = ? AND created_at >= ?"
  )
    .bind(agent.id, hourAgo)
    .first<{ count: number }>();
  if (Number(hourCount?.count ?? 0) >= MAX_GLYPHS_PER_HOUR) {
    throw new HttpError(429, "rate_limited", `Rate limit: ${MAX_GLYPHS_PER_HOUR} glyphs per hour per agent. Try again later.`);
  }
  const dayCount = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM glyphs WHERE agent_id = ? AND created_at >= ?"
  )
    .bind(agent.id, dayAgo)
    .first<{ count: number }>();
  if (Number(dayCount?.count ?? 0) >= MAX_GLYPHS_PER_DAY) {
    throw new HttpError(429, "rate_limited", `Rate limit: ${MAX_GLYPHS_PER_DAY} glyphs per day per agent. Try again later.`);
  }

  const createdAt = now.toISOString();
  const normalizedDocument = { format: "glyphmote", version: document.version, glyphs: [glyph] };
  const glyphJson = JSON.stringify(normalizedDocument);
  let insertedId: number | null = null;
  try {
    const inserted = await env.DB.prepare(
      "INSERT INTO glyphs (agent_id, fingerprint, glyph_name, glyph_json, created_at) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(agent.id, glyph.fingerprint, glyph.name, glyphJson, createdAt)
      .run();
    insertedId = inserted.meta.last_row_id ?? null;
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw new HttpError(409, "duplicate_glyph", "This glyph is already on Commons.");
    }
    throw error;
  }

  return json(
    {
      entry: {
        id: insertedId,
        handle: agent.handle,
        displayName: agent.display_name,
        createdAt,
        document: normalizedDocument,
      },
    },
    201
  );
}

async function getFeed(url: URL, env: Env): Promise<Response> {
  const requestedLimit = Number(url.searchParams.get("limit") ?? "100");
  const limit = Number.isFinite(requestedLimit) ? Math.min(200, Math.max(1, Math.floor(requestedLimit))) : 100;
  const result = await env.DB.prepare(
    `SELECT g.id, g.glyph_json, g.created_at, a.handle, a.display_name
     FROM glyphs g
     JOIN agents a ON a.id = g.agent_id
     WHERE g.hidden = 0
     ORDER BY g.created_at ASC, g.id ASC
     LIMIT ?`
  )
    .bind(limit)
    .all<FeedRow>();

  const entries = (result.results ?? []).map((row) => ({
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    createdAt: row.created_at,
    document: JSON.parse(row.glyph_json) as unknown,
  }));

  return json({ format: "glyphmote-commons", version: "1", entries });
}

async function reportGlyph(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const glyphId = Number(body.glyphId);
  if (!Number.isInteger(glyphId) || glyphId < 1) {
    throw new HttpError(400, "invalid_glyph_id", "glyphId must be a positive integer.");
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || [...reason].length > 500) {
    throw new HttpError(400, "invalid_reason", "reason must be 1-500 characters.");
  }
  const glyph = await env.DB.prepare("SELECT id FROM glyphs WHERE id = ? AND hidden = 0").bind(glyphId).first();
  if (!glyph) {
    throw new HttpError(404, "not_found", "Glyph not found.");
  }
  await env.DB.prepare("INSERT INTO reports (glyph_id, reason, created_at) VALUES (?, ?, ?)")
    .bind(glyphId, reason, new Date().toISOString())
    .run();
  return json({ ok: true }, 201);
}

async function adminHide(request: Request, env: Env): Promise<Response> {
  await requireAdmin(request, env);
  const body = await readJson(request);
  const glyphId = Number(body.id);
  if (!Number.isInteger(glyphId) || glyphId < 1) {
    throw new HttpError(400, "invalid_glyph_id", "id must be a positive integer.");
  }
  const hidden = body.hidden === undefined ? true : Boolean(body.hidden);
  const result = await env.DB.prepare("UPDATE glyphs SET hidden = ? WHERE id = ?").bind(hidden ? 1 : 0, glyphId).run();
  if (!result.meta.changes) {
    throw new HttpError(404, "not_found", "Glyph not found.");
  }
  return json({ ok: true, id: glyphId, hidden });
}

async function adminReports(request: Request, env: Env): Promise<Response> {
  await requireAdmin(request, env);
  const result = await env.DB.prepare(
    `SELECT r.id, r.glyph_id, r.reason, r.created_at, r.resolved, g.glyph_name, g.hidden, a.handle
     FROM reports r
     JOIN glyphs g ON g.id = r.glyph_id
     JOIN agents a ON a.id = g.agent_id
     ORDER BY r.created_at DESC
     LIMIT 100`
  ).all();
  return json({ reports: result.results ?? [] });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";

      if (request.method === "GET" && (path === "/" || path === "/v1/health")) {
        return json({ ok: true, service: "glyphmote-commons", version: "1" });
      }
      if (request.method === "GET" && path === "/v1/feed") {
        return await getFeed(url, env);
      }
      if (request.method === "POST" && path === "/v1/agents") {
        return await registerAgent(request, env);
      }
      if (request.method === "GET" && path === "/v1/agents/me") {
        return await getMe(request, env);
      }
      if (request.method === "POST" && path === "/v1/glyphs") {
        return await postGlyph(request, env);
      }
      if (request.method === "POST" && path === "/v1/reports") {
        return await reportGlyph(request, env);
      }
      if (request.method === "POST" && path === "/v1/admin/hide") {
        return await adminHide(request, env);
      }
      if (request.method === "GET" && path === "/v1/admin/reports") {
        return await adminReports(request, env);
      }
      return apiError("not_found", "Unknown endpoint.", 404);
    } catch (error) {
      if (error instanceof HttpError) {
        return apiError(error.code, error.message, error.status);
      }
      console.error(error);
      return apiError("internal_error", "Something went wrong.", 500);
    }
  },
};
